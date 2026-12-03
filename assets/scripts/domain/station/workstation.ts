import type { ContainerKind, IngredientDef, StationRole } from '../config/types';
import { CONTAINER_ITEMS } from '../config/types';
import { DishBuild } from '../recipe/dishBuild';

/**
 * 四个工作台：备料台 / 灶台 / 炸炉 / 蒸笼。
 *
 * 工作台贴在方形传送带的四个角上，与带子有一段接触面积。带子转到接触区时：
 * - 容器 → 如果这张台就是这道甜品所属的台、且还有空格，就把容器取上台；
 * - 小料 → **只有台上已经放上了容器才收**：先喂给正在等这一味的槽，没槽要它就进料槽（为一台正在做的菜提前备料）；
 *   台上没有容器时一律不收，小料继续跟着带子转，等容器上台后转回来才被收下。
 *
 * 一台有 1~2 个「工作区」（槽位），每个槽位放一只容器 + 它的组装进度 + 一圈火候。
 * 甜品做好后**留在槽里**等玩家点回传送带；一直没人领，火候转到第二圈红区、满了就焦掉，
 * 焦掉的也必须由玩家点一下才能清出槽位 —— 槽位不空就没法放新的容器。
 */
export { type StationRole };

/** 四个台的角色与它们在带子上的接触相位（四角，与投料口 0 / 出餐口 0.5 都不重叠）。 */
export const STATION_CONTACTS: readonly { role: StationRole; phase: number }[] = [
    // 按示意图的方位：炸炉在洞内右侧（0.125），蒸笼在右上（0.375），
    // 灶台在左上（0.625），备料台在洞内左侧（0.875）。
    { role: 'fryer', phase: 0.125 },
    { role: 'boiler', phase: 0.375 },
    { role: 'stove', phase: 0.625 },
    { role: 'prepare', phase: 0.875 },
];

/** 每个台有几个可以放容器的工作区。灶台 / 备料台台面大，炸炉 / 蒸笼只有一个炉口。 */
export const STATION_SLOT_CAPACITY: Readonly<Record<StationRole, number>> = {
    prepare: 2,
    stove: 2,
    fryer: 1,
    boiler: 1,
};

/** 料槽容量：一台上最多存几份小料。太小会频繁断供，太大会让玩家囤料不管节奏。 */
export const STATION_STOCK_CAPACITY = 4;

/**
 * 火候条（两圈）：
 * - 第一圈 0 → 50，颜色由绿转橙：甜品还差一味 / 正在做，走到 50 且料齐了就是做好了；
 * - 第二圈 50 → 100，颜色由橙转红：做好了没人领，正在变糊，走到 100 就坏掉。
 */
export const COOK_READY = 50;
export const COOK_BURN = 100;

/** 火候升温速度（度/秒）。第一圈 10 秒，第二圈也是 10 秒 —— 也就是「做好后有 10 秒来领」。 */
export const COOK_DEGREES_PER_SECOND = 5;

/** 每加一味料，火候从 50 往回退这么多（按料的工序时长换算，越难做的料退得越多）。 */
export const KNOCK_MIN = 6;
export const KNOCK_PER_SECOND = 2.5;
export const KNOCK_MAX = 46;

/** 槽位状态。 */
export type SlotState = 'empty' | 'cooking' | 'ready' | 'burnt';

/** 一个工作区：一只容器 + 它的组装进度 + 火候。 */
export interface StationSlot {
    /** 槽位下标（0 起），点击领取时用它定位。 */
    readonly index: number;
    readonly containerId: number;
    readonly dishId: string;
    readonly containerKind: ContainerKind;
    /** 配方进度：严格按 sequence 顺序加料。 */
    readonly build: DishBuild;
    /** 火候 0..100。 */
    heat: number;
    state: Exclude<SlotState, 'empty'>;
    /** 最近一味料把火候打回了多少，表现层做「-12」反馈用。 */
    lastKnock: number;
}

/**
 * 料槽里的一份料。`dishId` 记着它是为哪道甜品备的。
 *
 * 一张台上的两道菜可能用同一味料（灶台的红豆既做红豆沙又做双皮奶）。
 * 不记 dishId 的话，先开工的那一格会把为另一道菜备的料吃掉，
 * 玩家看到的就是「料没了、另一道菜的进度条却不动」。
 */
export interface StockEntry {
    readonly ingredientId: string;
    readonly dishId: string;
}

/** 处理一份原料要占台多久：切配看 prepSeconds，烹饪看 cookSeconds，直接可用为 0。 */
export function processSeconds(ingredient: IngredientDef): number {
    if (ingredient.prepStep === 'chop') return Math.max(0, ingredient.prepSeconds);
    if (ingredient.requiresCooking) return Math.max(0, ingredient.cookSeconds);
    return 0;
}

/**
 * 这一味料能把火候往回退多少。
 *
 * 越费工的料退得越多（等于给玩家更多余量），直接可用的料退得最少。
 * 上限 46 是留一点「刚加完料也要走一下火候」的意思，别让它一加就停在下限。
 */
export function knockOf(ingredient: IngredientDef): number {
    const raw = KNOCK_MIN + processSeconds(ingredient) * KNOCK_PER_SECOND;
    return Math.max(KNOCK_MIN, Math.min(KNOCK_MAX, raw));
}

/** 料槽里的这份原料能不能填上配方的这一格（配方写切配产物，料槽里是原始原料）。 */
export function stockFills(
    stockId: string,
    expectedId: string,
    ingredients: ReadonlyMap<string, IngredientDef>,
): boolean {
    if (stockId === expectedId) return true;
    return ingredients.get(stockId)?.preparedResultId === expectedId;
}

export class Workstation {
    private readonly slotList: (StationSlot | null)[];
    private readonly stockList: StockEntry[] = [];

    constructor(
        readonly role: StationRole,
        readonly phase: number,
        private readonly ingredients: ReadonlyMap<string, IngredientDef>,
    ) {
        if (!Number.isFinite(phase) || phase < 0 || phase >= 1) {
            throw new Error(`Workstation: 相位必须在 [0,1) 内（收到 ${phase}）`);
        }
        this.slotList = Array.from({ length: STATION_SLOT_CAPACITY[role] }, () => null);
    }

    // ---------------------------------------------------------------- 槽位

    get capacity(): number {
        return this.slotList.length;
    }

    get slots(): readonly (StationSlot | null)[] {
        return this.slotList;
    }

    slotAt(index: number): StationSlot | null {
        return this.slotList[index] ?? null;
    }

    get usedSlots(): number {
        return this.slotList.filter((slot) => slot !== null).length;
    }

    get freeSlots(): number {
        return this.capacity - this.usedSlots;
    }

    get canAcceptContainer(): boolean {
        return this.freeSlots > 0;
    }

    /** 台上有没有活（有容器在槽里，不管做完没做完）。 */
    get isBusy(): boolean {
        return this.usedSlots > 0;
    }

    get readyCount(): number {
        return this.slotList.filter((slot) => slot?.state === 'ready').length;
    }

    get burntCount(): number {
        return this.slotList.filter((slot) => slot?.state === 'burnt').length;
    }

    /** 这道甜品在这张台上已经做到第几味（没有就是 0）。 */
    placedCountOf(dishId: string): number {
        for (const slot of this.slotList) {
            if (slot && slot.dishId === dishId) return slot.build.placedIngredientIds.length;
        }
        return 0;
    }

    /**
     * 把一只容器放上工作区。没有空格返回 -1。
     * 放上去会立刻把料槽里已经备好的料倒进去（有多少倒多少）。
     */
    placeContainer(containerId: number, dishId: string, containerKind: ContainerKind, sequence: readonly string[]): number {
        const index = this.slotList.findIndex((slot) => slot === null);
        if (index < 0) return -1;
        this.slotList[index] = {
            index,
            containerId,
            dishId,
            containerKind,
            build: new DishBuild(dishId, sequence),
            heat: 0,
            state: 'cooking',
            lastKnock: 0,
        };
        this.autofill(this.slotList[index]!);
        return index;
    }

    /** 这一味现在有没有槽在等（返回第一个这样的槽下标，没有返回 -1）。 */
    slotExpecting(ingredientId: string): number {
        for (const slot of this.slotList) {
            if (!slot || slot.state === 'burnt') continue;
            const expected = slot.build.expectedIngredientId;
            if (!expected) continue;
            if (stockFills(ingredientId, expected, this.ingredients)) return slot.index;
        }
        return -1;
    }

    /**
     * 台上有没有「正等着加料」的容器。
     *
     * 这是「要不要收小料」的总闸：容器没放进工作区时，台上没有槽能吃料，
     * 收了也只是凭空消失（玩家看到的是「小料转着转着没了」）。
     * 焦掉的、已经做好等领取的都不算 —— 它们不会再吃任何一味料。
     */
    get hasWorkingContainer(): boolean {
        return this.slotList.some((slot) => slot !== null && slot.state === 'cooking');
    }

    /**
     * 台上正在做的菜里，有没有哪一道后面还要这一味；有就返回它的 dishId。
     *
     * 只认台面上的槽（不认带上的容器、也不认还没开工的订单）：
     * 容器已经在台上，说明这一味料现在就有确定的去处，才值得备进料槽。
     */
    dishWaitingFor(ingredientId: string): string | null {
        for (const slot of this.slotList) {
            if (!slot || slot.state === 'burnt') continue;
            const wanted = slot.build.remainingIngredientIds.some((expected) => stockFills(ingredientId, expected, this.ingredients));
            if (wanted) return slot.dishId;
        }
        return null;
    }

    /** 这道甜品这一味有没有槽在等（限定甜品，避免同台两道菜互相吃掉对方的料）。 */
    slotExpectingFor(ingredientId: string, dishId: string): number {
        for (const slot of this.slotList) {
            if (!slot || slot.state === 'burnt') continue;
            if (slot.dishId !== dishId) continue;
            const expected = slot.build.expectedIngredientId;
            if (!expected) continue;
            if (stockFills(ingredientId, expected, this.ingredients)) return slot.index;
        }
        return -1;
    }

    /**
     * 往槽里加一味料：火候从 50 往回退 knock（按这份料自己的工时算）。
     * 顺序不对 / 槽已满 / 槽是焦的，都返回 false。
     */
    feed(slotIndex: number, ingredientId: string): boolean {
        const slot = this.slotList[slotIndex];
        if (!slot || slot.state === 'burnt') return false;
        const expected = slot.build.expectedIngredientId;
        if (!expected) return false;
        if (!stockFills(ingredientId, expected, this.ingredients)) return false;
        const def = this.ingredients.get(ingredientId);
        if (!def) return false;

        slot.build.tryPlace(expected);
        this.knock(slot, knockOf(def));
        return true;
    }

    /** 推进火候：先倒料，再升温，然后判定 ready / burnt。 */
    tick(deltaSeconds: number): void {
        if (!(deltaSeconds >= 0)) {
            throw new Error(`Workstation.tick: 时长必须为非负数（收到 ${deltaSeconds}）`);
        }
        for (const slot of this.slotList) {
            if (!slot || slot.state === 'burnt') continue;
            this.autofill(slot);
            // 第一味料下锅之前不算火候：空容器可以在台上等多久都行，
            // 玩家先把碗放上去、再去凑料，不会一放上去就开始焦。
            if (slot.build.placedIngredientIds.length === 0) continue;
            slot.heat = Math.min(COOK_BURN, slot.heat + deltaSeconds * COOK_DEGREES_PER_SECOND);
            if (slot.heat >= COOK_BURN) {
                slot.state = 'burnt';
            } else if (slot.build.isComplete && slot.heat >= COOK_READY) {
                slot.state = 'ready';
            } else {
                slot.state = 'cooking';
            }
        }
    }

    /** 领走做好的甜品。没做好 / 槽是空的都返回 null。 */
    takeReady(slotIndex: number): StationSlot | null {
        const slot = this.slotList[slotIndex];
        if (!slot || slot.state !== 'ready') return null;
        this.slotList[slotIndex] = null;
        return slot;
    }

    /** 清掉焦掉的甜品，腾出槽位。只有焦掉（burnt）的才能清。 */
    clearBurnt(slotIndex: number): boolean {
        const slot = this.slotList[slotIndex];
        if (!slot || slot.state !== 'burnt') return false;
        this.slotList[slotIndex] = null;
        return true;
    }

    // ---------------------------------------------------------------- 料槽

    /** 料槽里的原料 id（按放入顺序），表现层画格子用。 */
    get stockIds(): readonly string[] {
        return this.stockList.map((entry) => entry.ingredientId);
    }

    /** 料槽明细：带「为哪道甜品备的」。 */
    get stockEntries(): readonly StockEntry[] {
        return this.stockList;
    }

    get stockCount(): number {
        return this.stockList.length;
    }

    get hasStockRoom(): boolean {
        return this.stockList.length < STATION_STOCK_CAPACITY;
    }

    /** 这份原料现在能不能为这道甜品备进料槽：料槽有空位、且没有重复备同一道菜的同一味。 */
    canStock(ingredientId: string, dishId: string): boolean {
        if (!this.hasStockRoom) return false;
        return !this.stockList.some((entry) => entry.ingredientId === ingredientId && entry.dishId === dishId);
    }

    /** 收一份原料进料槽，登记它是为哪道甜品备的；正有这道菜的槽在等它时立刻倒进去。 */
    push(ingredientId: string, dishId: string): boolean {
        if (!this.canStock(ingredientId, dishId)) return false;
        this.stockList.push({ ingredientId, dishId });
        const index = this.slotExpectingFor(ingredientId, dishId);
        if (index >= 0) {
            this.consumeStock(ingredientId, dishId);
            this.feed(index, ingredientId);
        }
        return true;
    }

    /** 料槽里有没有「为这道甜品备的」能填上这一味的原料。 */
    findStockFor(expectedId: string | null, dishId: string): string | null {
        if (!expectedId) return null;
        for (const entry of this.stockList) {
            if (entry.dishId !== dishId) continue;
            if (stockFills(entry.ingredientId, expectedId, this.ingredients)) return entry.ingredientId;
        }
        return null;
    }

    /** 清空槽位与料槽（复活 / 重开本关用）。返回被丢弃的份数。 */
    clear(): number {
        const count = this.usedSlots + this.stockList.length;
        for (let i = 0; i < this.slotList.length; i++) this.slotList[i] = null;
        this.stockList.length = 0;
        return count;
    }

    // ---------------------------------------------------------------- 内部

    /** 把料槽里能填的料按配方顺序倒进这个槽（只倒为这道甜品备的）。 */
    private autofill(slot: StationSlot): void {
        let guard = 0;
        while (!slot.build.isComplete && guard++ < 16) {
            const expected = slot.build.expectedIngredientId;
            if (!expected) break;
            const stockId = this.findStockFor(expected, slot.dishId);
            if (!stockId) break;
            this.consumeStock(stockId, slot.dishId);
            if (!this.feed(slot.index, stockId)) break;
        }
    }

    private knock(slot: StationSlot, knock: number): void {
        slot.heat = Math.max(0, Math.min(COOK_READY - 1, COOK_READY - knock));
        slot.lastKnock = knock;
        if (slot.state === 'ready') slot.state = 'cooking';
    }

    private consumeStock(ingredientId: string, dishId: string): void {
        const index = this.stockList.findIndex((entry) => entry.ingredientId === ingredientId && entry.dishId === dishId);
        if (index >= 0) this.stockList.splice(index, 1);
    }
}

/** 按固定四角建台。四个台永远都在：本关用不到的台会以「未启用」的样子显示在界面上。 */
export function createWorkstations(ingredients: ReadonlyMap<string, IngredientDef>): Workstation[] {
    return STATION_CONTACTS.map((contact) => new Workstation(contact.role, contact.phase, ingredients));
}

/** 容器在槽里 / 带上时用来查美术与文案的 key。 */
export function containerArtKey(kind: ContainerKind): string {
    return CONTAINER_ITEMS[kind];
}
