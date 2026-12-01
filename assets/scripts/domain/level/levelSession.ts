import type { ContainerKind, DishDef, IngredientDef, LevelDef, StationRole } from '../config/types';
import { CONTAINER_CATEGORY } from '../config/types';
import { OrderSpawner, type LevelStatus } from './levelRules';
import { Wallet } from '../wallet/wallet';
import { Order } from '../order/order';
import { Conveyor } from '../conveyor/belt';
import { CONTACT_WINDOW_SLOTS, PORT, PORT_WINDOW_SLOTS } from '../conveyor/conveyor';
import { Workstation, createWorkstations } from '../station/workstation';
import { QUICK_BELT_SECONDS, QUICK_BELT_SPEED_FACTOR } from '../powerup/powerUps';
import { DEFAULT_PLAY_ON, tryRevive, type PlayOnConfig, type ReviveOutcome } from '../revive/playOn';

/** 局内失败原因。对齐原作 LoseReason（docs/04 §10），不含生命耗尽。 */
export type LoseReason = 'TargetMissed' | 'BeltDeadlock';

/**
 * 卡死宽限：带子满且这么多秒内毫无进展才判负。
 * 必须大于「物品从投料口转一圈回到投料口」的时间（1 / 0.07 ≈ 14.3 秒），否则刚投上去就会被误判。
 */
const DEFAULT_DEADLOCK_GRACE_SECONDS = 32;

/**
 * 硬死锁宽限：带满且**没有任何一件物品会被工作台接收**、台上也没有活时，
 * 局面已经不可能推进（例如把 14 格全塞成没人要的料），给几秒缓冲直接判负。
 */
const HARD_DEADLOCK_GRACE_SECONDS = 3;

/** 同一种原料在传送带上最多压几份：狂点不至于把格子塞满，也不影响正常提前备料。 */
const MAX_SAME_INGREDIENT_ON_BELT = 2;

/** 同一道甜品同时在途（带上 + 台上）的份数上限：容器不限量，但带子与槽位有限，防止刷屏。 */
const MAX_INFLIGHT_PER_DISH = 2;

/**
 * 同时在场的待出餐订单上限。
 *
 * 卡片区只画三张（见 layout.CARD.maxCount），所以订单也最多挂三张：
 * 一张超时或交付后腾出的位子，会立刻推下一张进来，玩家永远只看得到三张。
 */
export const MAX_OPEN_ORDERS = 3;

/** 工作台接触窗口的半宽（单位：格），与 conveyor 的约定一致。 */
const CONTACT_HALF_SLOTS = CONTACT_WINDOW_SLOTS / 2;

/**
 * 传送带上的物品：小料，或容器。
 *
 * 容器在投出时就绑定了某张待提交订单的甜品（`dishId` 非空），在带子上只负责「走到自己那张台」。
 * `complete` 标记这只容器里的甜品已经做好了 —— 那是玩家从台面上点回来的成品，
 * 只等转到出餐口自动交付，工作台不会再把它抢回去。
 */
export type BeltItem =
    | { kind: 'ingredient'; ingredientId: string }
    | { kind: 'container'; containerId: number; containerKind: ContainerKind; dishId: string; complete: boolean };

export interface SessionOptions {
    /** 卡死持续多少秒判负。 */
    deadlockGraceSeconds?: number;
}

export interface MissedOrder {
    orderId: number;
    dishId: string;
}

/** 自动出餐的记录，供表现层飘字与音效使用。 */
export interface ServedDish {
    dishId: string;
    reward: number;
    /** 出餐时物品在带上的相位，表现层据此定位飘字。 */
    phase: number;
}

/** 投料 / 发容器的结果。reason 为失败原因。 */
export interface InputResult {
    ok: boolean;
    reason?: 'no_order' | 'input_busy' | 'enough_on_belt' | 'no_ingredient' | 'use_container_slot';
}

/** 从工作台领走成品的结果。 */
export type CollectResult = 'ok' | 'empty' | 'not_ready' | 'no_room';

/**
 * 一局游戏。
 *
 * 流程：玩家从下方投料口放容器与小料 → 方形传送带转动 → 容器走到「它那张台」时被放进工作区 →
 * 玩家投的小料转到同一张台的**存取区**时被喂进容器，火候条开始走 → 料齐且火候回到中线即做好 →
 * **玩家点击台上的成品**把它放回该台存取区的带子上 → 转到上方出餐口自动交付。
 *
 * 每张台只跟带子上挨着它的那一段（存取区，见 conveyor.CONTACT_WINDOW_SLOTS）打交道：
 * 容器和小料必须转进这一段才会被收走，成品点回来也只会落回这一段。
 *
 * 一台有 1~2 个工作区：成品没人领、或者焦掉没人清，那个槽位就一直被占着，
 * 新的容器上不了台 —— 这是玩家必须动手的节拍。
 */
export class LevelSession {
    readonly wallet = new Wallet(0);
    readonly belt = new Conveyor<BeltItem>();
    private readonly stations: readonly Workstation[];
    private readonly stationByRole = new Map<StationRole, Workstation>();
    private readonly ingredients: Map<string, IngredientDef>;
    private readonly dishes: Map<string, DishDef>;
    private readonly spawner: OrderSpawner;
    private readonly orders: Order[] = [];
    private readonly missedQueue: MissedOrder[] = [];
    /** 本局已错过、尚未被复活找回的订单，按错过先后排列。 */
    private readonly expiredOrders: MissedOrder[] = [];
    private readonly servedQueue: ServedDish[] = [];
    private readonly deadlockGraceSeconds: number;
    private nextOrderId = 1;
    private nextContainerId = 1;
    private missed = 0;
    private stuckSeconds = 0;
    private hardStuckSeconds = 0;
    private lastProgress = '';
    private droppedFromBelt = 0;
    private servedTotal = 0;
    private collectedTotal = 0;
    private burntTotal = 0;
    private endReason: LoseReason | null = null;
    private quickBeltRemaining = 0;
    private reviveAttempts = 0;

    constructor(
        readonly level: LevelDef,
        dishList: readonly DishDef[],
        ingredientList: readonly IngredientDef[],
        options: SessionOptions = {},
    ) {
        this.dishes = new Map(dishList.map((d) => [d.id, d]));
        this.ingredients = new Map(ingredientList.map((i) => [i.id, i]));
        for (const dishId of level.menu) {
            if (!this.dishes.has(dishId)) {
                throw new Error(`LevelSession: 关卡 ${level.number} 引用了不存在的甜品 "${dishId}"`);
            }
        }
        this.stations = createWorkstations(this.ingredients);
        for (const station of this.stations) this.stationByRole.set(station.role, station);
        this.deadlockGraceSeconds = options.deadlockGraceSeconds ?? DEFAULT_DEADLOCK_GRACE_SECONDS;
        this.spawner = new OrderSpawner(level.menu, {
            firstDelaySeconds: level.firstOrderDelaySeconds,
            initialDelaySeconds: level.initialOrderDelaySeconds,
            spawnGapSeconds: level.orderSpawnGapSeconds,
        });
    }

    /** 订单槽上限：配置的 rosterSize 与「卡片区最多三张」取小。 */
    private get orderLimit(): number {
        return Math.max(1, Math.min(this.level.rosterSize, MAX_OPEN_ORDERS));
    }

    get openOrders(): readonly Order[] {
        return this.orders;
    }

    get targetMoney(): number {
        return this.level.targetMoney;
    }

    get missedCount(): number {
        return this.missed;
    }

    /** 四个工作台，表现层按这个顺序画在四个角。 */
    get stationList(): readonly Workstation[] {
        return this.stations;
    }

    stationOf(role: StationRole): Workstation | null {
        return this.stationByRole.get(role) ?? null;
    }

    get status(): LevelStatus {
        if (this.wallet.amount >= this.level.targetMoney) {
            return 'win';
        }
        if (this.endReason === 'BeltDeadlock') {
            return 'lose_belt_deadlock';
        }
        if (this.endReason === 'TargetMissed') {
            return 'lose_target_missed';
        }
        return 'playing';
    }

    get loseReason(): LoseReason | null {
        return this.endReason;
    }

    drainMissedOrders(): MissedOrder[] {
        const drained = this.missedQueue.slice();
        this.missedQueue.length = 0;
        return drained;
    }

    drainServed(): ServedDish[] {
        return this.servedQueue.splice(0);
    }

    tick(deltaSeconds: number): void {
        if (this.status !== 'playing') return;
        if (!(deltaSeconds >= 0)) {
            throw new Error(`LevelSession.tick: 时长必须为非负数（收到 ${deltaSeconds}）`);
        }

        // 1) 订单计时与超时清理。
        for (const order of this.orders) order.tick(deltaSeconds);
        for (let i = this.orders.length - 1; i >= 0; i--) {
            const order = this.orders[i];
            if (order.isExpired) {
                this.orders.splice(i, 1);
                this.missed += 1;
                const record = { orderId: order.id, dishId: order.dishId };
                this.missedQueue.push(record);
                this.expiredOrders.push(record);
            }
        }

        // 2) 生成本帧到期订单。槽位满时暂停生成，菜单保留到有空位为止。
        const freeSlots = this.orderLimit - this.orders.length;
        for (const dishId of this.spawner.advance(deltaSeconds, freeSlots)) {
            const def = this.dishes.get(dishId);
            if (!def) continue;
            this.orders.push(
                new Order(this.nextOrderId++, dishId, def.patienceSeconds, def.graceSeconds, def.minPrice, def.maxPrice),
            );
        }

        // 3) 带子推进。加速道具生效时带子与工作台一起加速。
        const speed = this.quickBeltRemaining > 0 ? QUICK_BELT_SPEED_FACTOR : 1;
        const dt = deltaSeconds * speed;
        this.belt.tick(dt);
        if (this.quickBeltRemaining > 0) {
            this.quickBeltRemaining = Math.max(0, this.quickBeltRemaining - deltaSeconds);
        }

        // 4) 出餐口：玩家点回来的成品转到上方就交付。先结算，当帧的成品能立刻走。
        this.serveAtOutputs();

        // 5) 四个工作台：推进火候，接新容器，收小料。
        for (const station of this.stations) this.stepStation(station, dt);

        // 6) 卡死判定：带满且连续若干秒毫无进展。
        const blocked = this.belt.isFull;
        const signature = this.progressSignature();
        const progressed = signature !== this.lastProgress;
        this.lastProgress = signature;

        const hardStuck = blocked && !progressed && !this.beltHasRelevantItem() && !this.stationsHaveWork();
        this.hardStuckSeconds = hardStuck ? this.hardStuckSeconds + deltaSeconds : 0;
        if (this.hardStuckSeconds >= HARD_DEADLOCK_GRACE_SECONDS) {
            this.endReason = 'BeltDeadlock';
            return;
        }

        if (blocked && !progressed) {
            this.stuckSeconds += deltaSeconds;
            if (this.stuckSeconds >= this.deadlockGraceSeconds) {
                this.endReason = 'BeltDeadlock';
                return;
            }
        } else {
            this.stuckSeconds = 0;
        }

        // 7) 菜单耗尽且没有在场订单，之后不会再有收入 → 目标未达成。
        if (this.spawner.remainingCount === 0 && this.orders.length === 0 && this.wallet.amount < this.level.targetMoney) {
            this.endReason = 'TargetMissed';
        }
    }

    // ---------------------------------------------------------------- 工作台

    /** 推进一台：火候先走，空槽再接容器，最后收小料。 */
    private stepStation(station: Workstation, dt: number): void {
        station.tick(dt);
        if (station.canAcceptContainer) this.takeContainer(station);
        this.takeIngredient(station);
    }

    /**
     * 从接触区取一只容器进工作区。
     *
     * 只有「这道甜品所属的那张台」才会接它，其它台一律放它过去。
     * 台面没有空槽时也不接 —— 做好的甜品不点走，就一直占着那一格。
     */
    private takeContainer(station: Workstation): boolean {
        for (const entry of this.belt.entriesAt(station.phase, CONTACT_HALF_SLOTS)) {
            const item = entry.item;
            if (item.kind !== 'container') continue;
            if (item.complete) continue;
            const dish = this.dishes.get(item.dishId);
            if (!dish || dish.station !== station.role) continue;
            if (!station.canAcceptContainer) return false;
            const index = station.placeContainer(item.containerId, dish.id, item.containerKind, dish.sequence);
            if (index < 0) continue;
            this.belt.remove(entry.slot);
            return true;
        }
        return false;
    }

    /**
     * 从存取区收一份小料。
     *
     * 三种情况，顺序不能反：
     * 1. 有槽正在等这一味 → 直接下锅（火候往回退），这是最明确的指令；
     * 2. 这张台确实在为某道甜品备料（有容器朝这张台来 / 有订单等着这张台的这道甜品）
     *    → 收进料槽，并记下它是为哪道甜品备的；
     * 3. 都不成立 → **不收**，让它继续转。
     *
     * 第 3 条是这次改的关键。原来只要「本关菜单里有任何一道甜品用到它」就收，
     * 玩家为 A 单投的料会被一张根本没这道订单的台吞进看不见的料槽，
     * 看到的现象就是「小料转着转着消失了」，而该用它的那张台进度条一直不动。
     */
    private takeIngredient(station: Workstation): boolean {
        for (const entry of this.belt.entriesAt(station.phase, CONTACT_HALF_SLOTS)) {
            const item = entry.item;
            if (item.kind !== 'ingredient') continue;

            const slotIndex = station.slotExpecting(item.ingredientId);
            if (slotIndex >= 0) {
                if (!station.feed(slotIndex, item.ingredientId)) continue;
                this.belt.remove(entry.slot);
                return true;
            }
            const dishId = this.stationDishWaiting(station.role, item.ingredientId);
            if (!dishId) continue;
            if (!station.push(item.ingredientId, dishId)) continue;
            this.belt.remove(entry.slot);
            return true;
        }
        return false;
    }

    /**
     * 这张台有没有一道「正等着这一味」的甜品，有就返回它的 id。
     *
     * 两个来源：带上正朝这张台来的容器（最急），以及场上等着这张台出菜的订单。
     * 都没有就说明这味料现在投早了，不该被任何台收走 —— 让它继续跟着带子转，
     * 等玩家把容器放上去，转回来时自然会被收下去。
     */
    private stationDishWaiting(role: StationRole, ingredientId: string): string | null {
        // 台上正在做的那几份：剩下的配方里还要它，就先备着（做一道菜中间补料的主要路径）。
        const station = this.stationByRole.get(role);
        if (station) {
            for (const slot of station.slots) {
                if (!slot || slot.state === 'burnt') continue;
                if (slot.build.remainingIngredientIds.some((expected) => this.fills(expected, ingredientId))) {
                    return slot.dishId;
                }
            }
        }
        for (const entry of this.belt.entries()) {
            const item = entry.item;
            if (item.kind !== 'container' || item.complete) continue;
            const dish = this.dishes.get(item.dishId);
            if (!dish || dish.station !== role) continue;
            if (dish.sequence.some((expected) => this.fills(expected, ingredientId))) return dish.id;
        }
        for (const order of this.orders) {
            const dish = this.dishes.get(order.dishId);
            if (!dish || dish.station !== role) continue;
            if (dish.sequence.some((expected) => this.fills(expected, ingredientId))) return dish.id;
        }
        return null;
    }

    // ---------------------------------------------------------------- 领取 / 清理

    /**
     * 玩家点击台上的成品，把它放回传送带。
     *
     * 落点优先选**这张台自己的存取区**（工作台旁边挨着的那一段带子）里最近的空格：
     * 成品必须跟着带子转到上方出餐口才结算，点一下不等于直接交付。
     * 原来用「前方最近的空格」，而灶台前方最近的空格经常正好是出餐口，
     * 一放上去当帧就被结算，看起来就像点了就提交。
     *
     * 存取区被占满时**向外逐格放宽**，找离台最近的一个空格（仍是「旁边最近的空位」的意思），
     * 免得成品卡在台上烧焦；整条带子都满了才返回 no_room（成品仍留在台上）。
     */
    collect(role: StationRole, slotIndex: number): CollectResult {
        const station = this.stationByRole.get(role);
        if (!station) return 'empty';
        const slot = station.slotAt(slotIndex);
        if (!slot) return 'empty';
        if (slot.state !== 'ready') return 'not_ready';

        const item: BeltItem = {
            kind: 'container',
            containerId: slot.containerId,
            containerKind: slot.containerKind,
            dishId: slot.dishId,
            complete: true,
        };
        let placed = this.belt.placeInZone(item, station.phase, CONTACT_HALF_SLOTS);
        const widest = Math.ceil(this.belt.slotCount / 2);
        for (let span = CONTACT_HALF_SLOTS + 1; placed < 0 && span <= widest; span += 1) {
            placed = this.belt.placeInZone(item, station.phase, span);
        }
        if (placed < 0) return 'no_room';

        station.takeReady(slotIndex);
        this.collectedTotal += 1;
        return 'ok';
    }

    /** 玩家点击焦掉的甜品，清出槽位。只有 burnt 的能清。 */
    discardSlot(role: StationRole, slotIndex: number): boolean {
        const station = this.stationByRole.get(role);
        if (!station) return false;
        const cleared = station.clearBurnt(slotIndex);
        if (cleared) this.burntTotal += 1;
        return cleared;
    }

    // ---------------------------------------------------------------- 出餐

    /**
     * 出餐口：玩家点回来的成品经过时，若有对应订单则结算。
     *
     * 顺手清掉「订单已经错过、成品再也交不出去」的残局，否则它会占着格子转到天荒地老，
     * 把带子越堵越满。
     */
    private serveAtOutputs(): void {
        for (const entry of this.belt.entriesAt(PORT.output, PORT_WINDOW_SLOTS)) {
            const item = entry.item;
            if (item.kind !== 'container' || !item.complete) continue;

            const index = this.orders.findIndex((o) => o.dishId === item.dishId);
            if (index < 0) {
                // 对应订单已经错过：成品作废，腾出带位。
                this.belt.remove(entry.slot);
                this.droppedFromBelt += 1;
                continue;
            }
            this.belt.remove(entry.slot);
            const [order] = this.orders.splice(index, 1);
            const reward = order.complete();
            this.wallet.earn(reward);
            this.servedTotal += 1;
            this.servedQueue.push({ dishId: item.dishId, reward, phase: entry.phase });
        }
    }

    // ---------------------------------------------------------------- 玩家操作

    /**
     * 投料口放一份小料。
     *
     * 只要「场上有订单用得到它」就允许投 —— 不要求一定是当前正等着的那一味，
     * 也不要求那道菜已经开工。玩家可以先备料、也可以为还没开始做的单子提前攒料。
     * 唯一的约束是同一种料在带上最多 2 份，超出提示「够了」。
     */
    launchIngredient(ingredientId: string): InputResult {
        const def = this.ingredients.get(ingredientId);
        if (!def) return { ok: false, reason: 'no_ingredient' };
        if (def.category === CONTAINER_CATEGORY) return { ok: false, reason: 'use_container_slot' };
        if (this.orders.length === 0) return { ok: false, reason: 'no_order' };
        if (!this.isWanted(ingredientId)) return { ok: false, reason: 'no_order' };
        if (!this.belt.canPlaceAt(PORT.input)) return { ok: false, reason: 'input_busy' };
        const sameOnBelt = this.belt
            .entries()
            .filter((e) => e.item.kind === 'ingredient' && e.item.ingredientId === ingredientId).length;
        if (sameOnBelt >= MAX_SAME_INGREDIENT_ON_BELT) return { ok: false, reason: 'enough_on_belt' };
        this.belt.placeAt({ kind: 'ingredient', ingredientId }, PORT.input);
        return { ok: true };
    }

    /**
     * 投料口放一只容器。
     *
     * 投出的同时就**读取当前待提交的餐品**：按耐心最急优先，挑一张容器类型对得上、
     * 且还没有人在做的订单，把这道甜品绑在这只容器上。容器带着这张订单在带上转，
     * 转到这张订单所属的工作台才会被放上台面开工。
     */
    dispenseContainer(kind: ContainerKind): InputResult {
        const candidates = this.orders
            .filter((order) => this.dishes.get(order.dishId)?.container === kind)
            .sort((a, b) => a.patienceRatio - b.patienceRatio);
        if (candidates.length === 0) return { ok: false, reason: 'no_order' };
        if (!this.belt.canPlaceAt(PORT.input)) return { ok: false, reason: 'input_busy' };

        let blocked = false;
        for (const order of candidates) {
            const dish = this.dishes.get(order.dishId);
            if (!dish || dish.sequence.length === 0) continue;
            const inFlight = this.inFlightDishCount(dish.id);
            if (inFlight >= this.orderCountOf(dish.id) || inFlight >= MAX_INFLIGHT_PER_DISH) {
                blocked = true;
                continue;
            }

            const containerId = this.nextContainerId++;
            this.belt.placeAt(
                { kind: 'container', containerId, containerKind: kind, dishId: dish.id, complete: false },
                PORT.input,
            );
            return { ok: true };
        }
        return { ok: false, reason: blocked ? 'enough_on_belt' : 'no_order' };
    }

    /** 垃圾桶：丢掉带上一件没用的东西（订单已错过的成品 → 没人要的料 → 最旧的料 → 容器）。 */
    discardFromBelt(): boolean {
        const entries = this.belt.entries();
        if (entries.length === 0) return false;

        let pick: (typeof entries)[number] | null = null;
        for (const entry of entries) {
            const item = entry.item;
            if (item.kind !== 'container' || !item.complete) continue;
            if (this.orders.some((o) => o.dishId === item.dishId)) continue;
            pick = entry;
            break;
        }
        if (!pick) {
            for (const entry of entries) {
                const item = entry.item;
                if (item.kind === 'container' && item.complete) {
                    pick = entry;
                    break;
                }
            }
        }
        if (!pick) {
            for (const entry of entries) {
                const item = entry.item;
                if (item.kind === 'ingredient' && !this.isWanted(item.ingredientId)) {
                    pick = entry;
                    break;
                }
            }
        }
        if (!pick) pick = entries.find((entry) => entry.item.kind === 'ingredient') ?? entries[0];

        this.belt.remove(pick.slot);
        return true;
    }

    /** 因配置上永远接不住而丢弃的原料数，用于调试统计。 */
    get droppedCount(): number {
        return this.droppedFromBelt;
    }

    /** 本局已成功出餐的单数（含自动交付），用于数值模拟与调试。 */
    get servedCount(): number {
        return this.servedTotal;
    }

    /** 玩家从台面上点回传送带的成品数。 */
    get collectedCount(): number {
        return this.collectedTotal;
    }

    /** 焦掉被清的份数。 */
    get burntCount(): number {
        return this.burntTotal;
    }

    /** 加速道具剩余秒数，HUD 显示用。 */
    get quickBeltSecondsLeft(): number {
        return this.quickBeltRemaining;
    }

    useQuickBelt(): void {
        this.quickBeltRemaining = QUICK_BELT_SECONDS;
    }

    /** 把最早一张、且耐心低于阈值的订单耐心恢复满。返回是否成功。 */
    useTimerReset(thresholdPercent: number): boolean {
        const target = this.orders
            .filter((o) => o.patienceRatio <= thresholdPercent)
            .sort((a, b) => a.patienceRatio - b.patienceRatio)[0];
        if (!target) return false;
        target.restorePatienceTo(1);
        return true;
    }

    /** 把某张订单的甜品换成指定菜单甜品（秘密菜谱）。 */
    useSecretDish(orderId: number, dishId: string): boolean {
        if (this.level.menu.indexOf(dishId) < 0) return false;
        const order = this.orders.find((o) => o.id === orderId);
        if (!order) return false;
        const def = this.dishes.get(dishId);
        if (!def) return false;
        const index = this.orders.indexOf(order);
        this.orders[index] = new Order(
            order.id,
            dishId,
            def.patienceSeconds,
            def.graceSeconds,
            def.minPrice,
            def.maxPrice,
        );
        return true;
    }

    // ---------------------------------------------------------------- 查询

    /** 传送带上所有物品的快照，表现层绘制用。 */
    get beltEntries() {
        return this.belt.entries();
    }

    /** 菜单里用到的台（本关哪几张台有活），表现层据此把闲置的台画成未启用。 */
    get activeRoles(): Set<string> {
        const roles = new Set<string>();
        for (const dishId of this.level.menu) {
            const dish = this.dishes.get(dishId);
            if (dish) roles.add(dish.station);
        }
        return roles;
    }

    /** 这道甜品在哪张台上做。 */
    stationRoleOf(dishId: string): StationRole | null {
        return this.dishes.get(dishId)?.station ?? null;
    }

    /** 这道甜品已经做到第几味（台上正做着的那份；没有就是 0）。 */
    placedCountOf(dishId: string): number {
        for (const station of this.stations) {
            const count = station.placedCountOf(dishId);
            if (count > 0) return count;
        }
        return 0;
    }

    /** 这份原料是不是配方里那一味（配方写切配产物，台面给原始原料）。 */
    fills(expectedId: string, ingredientId: string): boolean {
        if (expectedId === ingredientId) return true;
        return this.ingredients.get(ingredientId)?.preparedResultId === expectedId;
    }

    // ---------------------------------------------------------------- 内部判定

    private orderCountOf(dishId: string): number {
        return this.orders.filter((o) => o.dishId === dishId).length;
    }

    /** 场上（带上 + 台上）已经开工的同款甜品数，用来避免同一张订单重复开工。 */
    private inFlightDishCount(dishId: string): number {
        let count = 0;
        for (const entry of this.belt.entries()) {
            if (entry.item.kind === 'container' && entry.item.dishId === dishId) count += 1;
        }
        for (const station of this.stations) {
            for (const slot of station.slots) {
                if (slot && slot.dishId === dishId) count += 1;
            }
        }
        return count;
    }

    /**
     * 这份原料在场上还有没有去处。
     *
     * 判定放宽到「本关菜单里有任何一道甜品用到它」—— 包括还没刷出来的订单。
     * 原来要求「正好是下一味、且那道菜已经开工」，会把「做三道菜里的第二、第三味」全挡掉，
     * 玩家看到的就是「明明出餐卡上有这一味，却点不动」。
     */
    private isWanted(ingredientId: string): boolean {
        for (const order of this.orders) {
            const dish = this.dishes.get(order.dishId);
            if (!dish) continue;
            if (dish.sequence.some((expected) => this.fills(expected, ingredientId))) return true;
        }
        for (const dishId of this.level.menu) {
            const dish = this.dishes.get(dishId);
            if (!dish) continue;
            if (dish.sequence.some((expected) => this.fills(expected, ingredientId))) return true;
        }
        return false;
    }

    /**
     * 带上还有没有「跟本关菜单有关」的东西。
     *
     * 硬死锁用它而不是「现在能不能被接收」：料「现在没人要」是常态
     * （比如容器还没放上去、那张台的两个槽都占着），等一下就有人要了，
     * 不该 3 秒就判负。只有整条带子塞满跟菜单完全无关的垃圾，才是真的救不回来。
     */
    private beltHasRelevantItem(): boolean {
        for (const entry of this.belt.entries()) {
            const item = entry.item;
            if (item.kind === 'container') return true;
            for (const dishId of this.level.menu) {
                const dish = this.dishes.get(dishId);
                if (dish && dish.sequence.some((expected) => this.fills(expected, item.ingredientId))) return true;
            }
        }
        return false;
    }

    /** 台上还有没有「能往前走」的活：在做的、等领取的，焦掉的不算。 */
    private stationsHaveWork(): boolean {
        return this.stations.some((station) => station.slots.some((slot) => slot !== null && slot.state !== 'burnt'));
    }

    /** 进展指纹：这些数值任何一个变了，就说明局面还在推进。 */
    private progressSignature(): string {
        const parts: (string | number)[] = [
            this.wallet.amount,
            this.orders.length,
            this.missed,
            this.droppedFromBelt,
            this.belt.occupiedCount,
        ];
        for (const station of this.stations) {
            const slots = station.slots
                .map((slot) => (slot ? `${slot.state[0]}${Math.floor(slot.heat / 5)}` : '-'))
                .join(',');
            parts.push(`${station.role}:${station.stockCount}:${slots}`);
        }
        return parts.join('|');
    }

    // ---------------------------------------------------------------- 复活

    get reviveCount(): number {
        return this.reviveAttempts;
    }

    get canRevive(): boolean {
        return (
            (this.status === 'lose_target_missed' || this.status === 'lose_belt_deadlock') &&
            this.expiredOrders.length > 0
        );
    }

    /**
     * 失败后复活（扣金币）。复活会：
     * - 把错过的订单按先后排回订单槽，耐心恢复到配置比例；
     * - 清空传送带与工作台（没做完的、焦掉的全部丢掉），避免堵死。
     */
    revive(config: PlayOnConfig = DEFAULT_PLAY_ON): ReviveOutcome {
        if (this.status === 'playing' || this.status === 'win') {
            return { ok: false, reason: 'not_failed' };
        }
        if (this.expiredOrders.length === 0) {
            return { ok: false, reason: 'nothing_to_recover' };
        }
        const outcome = tryRevive(this.wallet, config, this.reviveAttempts);
        if (!outcome.ok) return outcome;
        this.reviveAttempts += 1;
        this.endReason = null;
        this.stuckSeconds = 0;
        this.hardStuckSeconds = 0;

        this.belt.clear();
        for (const station of this.stations) station.clear();
        for (const order of this.orders) {
            order.restorePatienceTo(config.revivePatiencePercentage);
        }
        while (this.orders.length < this.orderLimit && this.expiredOrders.length > 0) {
            const record = this.expiredOrders.shift();
            if (!record) break;
            const def = this.dishes.get(record.dishId);
            if (!def) continue;
            const order = new Order(record.orderId, record.dishId, def.patienceSeconds, def.graceSeconds, def.minPrice, def.maxPrice);
            order.restorePatienceTo(config.revivePatiencePercentage);
            this.orders.push(order);
        }
        return outcome;
    }
}
