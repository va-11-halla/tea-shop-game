import { _decorator, Component, director } from 'cc';
import { Bootstrap, type GameServices } from '../bootstrap/Bootstrap';
import { LevelSession } from '../../domain/level/levelSession';
import type { LevelStatus } from '../../domain/level/levelRules';
import { firstUnclearedIndex } from '../../domain/progression/progression';
import { DEFAULT_PLAY_ON, revivePriceFor, type ReviveOutcome } from '../../domain/revive/playOn';
import type { BeltItem, CollectResult, InputResult } from '../../domain/level/levelSession';
import { DEFAULT_BASE_REWARD, spinMultiplier, type SpinResult } from '../../domain/level/rewardWheel';
import {
    CONTAINER_CATEGORY,
    CONTAINER_KINDS,
    type ContainerKind,
    type IngredientDef,
    type StationRole,
} from '../../domain/config/types';
import { Hud } from '../../presentation/hud/Hud';
import { preloadArt } from '../../presentation/art/ArtLibrary';
import { ui } from '../../presentation/i18n/ui';

const { ccclass, property } = _decorator;

/** 加时道具的可用阈值：订单耐心低于该比例才补满。 */
const TIMER_RESET_THRESHOLD = 0.5;

/** 台面的分类页顺序，对应 ingredients.csv 的 category 列；other 只在真有原料时才出现。 */
const PANTRY_CATEGORIES = ['base', 'topping', 'fruit', 'syrup', 'other'] as const;

/** 小料台的一页：分类 + 该分类下的槽位（usable=false 表示本关菜单用不到，置灰）。 */
export interface PantryPage {
    id: string;
    nameKey: string;
    items: { id: string; usable: boolean }[];
}

/** 切配产物 → 原始原料的反查。产物不在台面上，切配由工作台完成。 */
function rawOf(list: readonly IngredientDef[], id: string): string | null {
    for (const ing of list) {
        if (ing.preparedResultId === id) return ing.id;
    }
    return null;
}

/**
 * 主场景装配：取得服务，按配置顺序推进关卡，每帧驱动 LevelSession 并同步 HUD。
 *
 * 玩法规则全部在 domain 中（订单、四个工作台、传送带、两种失败原因），
 * 本组件只做装配、关卡切换与显示。局内没有「生命」：失败只有目标未达成与传送带死锁。
 */
@ccclass('MainScene')
export class MainScene extends Component {
    @property(Hud)
    hud: Hud | null = null;

    private session: LevelSession | null = null;
    private services: GameServices | null = null;
    private levelIndex = 0;
    /** 已点「开始营业」。未开始时显示开场目标，玩法时钟不走。 */
    private started = false;
    /** 玩家主动暂停。 */
    private paused = false;

    override start(): void {
        if (Bootstrap.services) {
            this.startWith(Bootstrap.services);
        } else {
            director.once('services-ready', () => this.startWith(Bootstrap.services!));
        }
    }

    private startWith(services: GameServices): void {
        this.services = services;
        void preloadArt(services.config.artMap);
        this.createSession(this.resumeLevelIndex(), true);
    }

    /** 从存档接着玩：第一个还没通过的关卡。全部通关时从第一关重新开始。 */
    private resumeLevelIndex(): number {
        const services = this.services;
        if (!services) return 0;
        const numbers = services.config.levels.map((level) => level.number);
        return firstUnclearedIndex(numbers, new Set(services.save.clearedLevels));
    }

    private createSession(levelIndex: number, enterPlaying: boolean): void {
        const services = this.services;
        if (!services) return;

        const levels = services.config.levels;
        if (levels.length === 0) {
            console.error('MainScene: 配置里没有任何关卡');
            return;
        }

        this.levelIndex = Math.max(0, Math.min(levelIndex, levels.length - 1));
        const level = levels[this.levelIndex];
        this.session = new LevelSession(level, services.config.dishes, services.config.ingredients);
        this.started = false;
        this.paused = false;

        this.hud?.setTarget(level.targetMoney, services.i18n.t(level.nameKey));
        this.hud?.setContainerHint();
        if (enterPlaying) services.state.transitionTo('playing');
        this.syncHud();
    }

    override update(dt: number): void {
        const session = this.session;
        if (!session) return;

        if (session.status === 'playing') {
            if (this.isRunning) session.tick(Math.min(dt, 0.05));
        } else {
            // 结束帧也要把最终数值刷到界面上。
            this.syncHud();
            const state = this.services?.state;
            if (state && state.value === 'playing') state.transitionTo('result');
            return;
        }
        this.syncHud();
    }

    // ---------------------------------------------------------------- 对外查询

    get current(): LevelSession | null {
        return this.session;
    }

    get openOrders() {
        return this.session ? this.session.openOrders : [];
    }

    get status(): LevelStatus {
        return this.session ? this.session.status : 'playing';
    }

    get earned(): number {
        return this.session ? this.session.wallet.amount : 0;
    }

    get targetMoney(): number {
        return this.session ? this.session.targetMoney : 0;
    }

    get missedCount(): number {
        return this.session ? this.session.missedCount : 0;
    }

    get levelNumber(): number {
        const levels = this.services?.config.levels ?? [];
        return levels[this.levelIndex]?.number ?? 1;
    }

    get levelName(): string {
        const services = this.services;
        const level = services?.config.levels[this.levelIndex];
        if (!services || !level) return ui('ui.main.default_level');
        return services.i18n.t(level.nameKey);
    }

    get levelCount(): number {
        return this.services?.config.levels.length ?? 0;
    }

    get hasNextLevel(): boolean {
        return this.levelIndex + 1 < this.levelCount;
    }

    /** 本局失败原因（TargetMissed / BeltDeadlock），进行中为 null。 */
    get loseReason() {
        return this.session ? this.session.loseReason : null;
    }

    /** 复活价格（下次复活的报价）。 */
    get revivePrice(): number {
        return revivePriceFor(DEFAULT_PLAY_ON, this.session ? this.session.reviveCount : 0);
    }

    /** 当前能否复活（本局失败且有可找回的订单）。 */
    get canRevive(): boolean {
        return this.session ? this.session.canRevive : false;
    }

    /** 付费复活。失败时原因见返回值，且不扣款。 */
    revive(): ReviveOutcome {
        if (!this.session) return { ok: false, reason: 'not_failed' };
        const outcome = this.session.revive(DEFAULT_PLAY_ON);
        if (outcome.ok) {
            this.enterPlaying();
            this.syncHud();
        }
        return outcome;
    }

    /** 使用加时道具：把耐心最低的订单补满。 */
    useTimerReset(): boolean {
        if (!this.session) return false;
        const ok = this.session.useTimerReset(TIMER_RESET_THRESHOLD);
        this.syncHud();
        return ok;
    }

    /** 使用加速道具。 */
    useQuickBelt(): void {
        this.session?.useQuickBelt();
    }

    /** 丢掉传送带上一件没用的东西。 */
    discardFromBelt(): boolean {
        if (!this.session) return false;
        const ok = this.session.discardFromBelt();
        this.syncHud();
        return ok;
    }

    /** 把带上的某一件东西拖进垃圾桶（按物品本身定位，不会误丢旁边的）。 */
    discardBeltItem(item: BeltItem): boolean {
        if (!this.session) return false;
        const ok = this.session.discardItem(item);
        this.syncHud();
        return ok;
    }

    /** 取走自动出餐记录，用于飘字与音效。 */
    drainServed() {
        return this.session ? this.session.drainServed() : [];
    }

    /** 结算奖励：基础 + 倍率转盘。 */
    spinReward(): SpinResult {
        return spinMultiplier(DEFAULT_BASE_REWARD, Math.random);
    }

    drainMissedOrders() {
        return this.session ? this.session.drainMissedOrders() : [];
    }

    /** 错过订单时让 HUD 闪一下作为反馈。 */
    flashMoney(): void {
        this.hud?.flashMoney();
    }

    /**
     * 本关用得到的容器类型。菜单里没有任何碗装甜品时，碗的按钮置灰，
     * 玩家一眼就知道「这关不用碗」，而不是点了没反应。
     */
    get containerUsable(): Record<ContainerKind, boolean> {
        const usable: Record<ContainerKind, boolean> = { bowl: false, plate: false };
        const services = this.services;
        const session = this.session;
        if (!services || !session) return usable;
        for (const dishId of session.level.menu) {
            const dish = services.config.dishes.find((d) => d.id === dishId);
            if (dish) usable[dish.container] = true;
        }
        return usable;
    }

    /**
     * 小料台的分类页：按 ingredients.csv 的 category 分组。
     *
     * 三个约定：
     * - 每页列出**该分类下的全部原始原料**（本关菜单用不到的标记为 usable=false 并置灰），
     *   这样底部台面能一眼看到店里有哪些小料，而不是只剩当前菜单那一两个。
     * - 配方里写的是切配产物（如 ing_mango_cube）时，台面上给的是原始原料（ing_mango），
     *   切配由工作台在备料台完成。
     * - 容器（category=container）不进小料页，它们有自己固定的两个槽位。
     */
    get pantryPages(): PantryPage[] {
        const services = this.services;
        const session = this.session;
        if (!services || !session) return [];

        // 切配产物不是能直接投的料，从台面上去掉；配方引用它时映射回原始原料。
        const produced = new Set<string>();
        for (const ing of services.config.ingredients) {
            if (ing.preparedResultId) produced.add(ing.preparedResultId);
        }

        const usable = new Set<string>();
        for (const dishId of session.level.menu) {
            const dish = services.config.dishes.find((d) => d.id === dishId);
            if (!dish) continue;
            for (const seqId of dish.sequence) {
                usable.add(rawOf(services.config.ingredients, seqId) ?? seqId);
            }
        }

        return PANTRY_CATEGORIES.map((category) => ({
            id: category,
            nameKey: `ui.pantry.tab.${category}`,
            items: services.config.ingredients
                .filter((ing) => ing.category === category && !produced.has(ing.id))
                .map((ing) => ({ id: ing.id, usable: usable.has(ing.id) })),
        })).filter((page) => page.id !== 'other' || page.items.length > 0);
    }

    /** 小料台上可用的原料 id（本关菜单用得到的，按页签顺序展开）。 */
    get pantryIngredients(): string[] {
        const result: string[] = [];
        for (const page of this.pantryPages) {
            for (const item of page.items) if (item.usable) result.push(item.id);
        }
        return result;
    }

    /** 本关是否在推进：已点「开始营业」、未暂停，且玩法仍在进行。 */
    get isRunning(): boolean {
        return this.started && !this.paused && this.status === 'playing';
    }

    /** 还没点「开始营业」，需要显示开场目标。 */
    get needsIntro(): boolean {
        return !this.started;
    }

    startLevel(): void {
        this.started = true;
    }

    pause(): void {
        if (this.started) this.paused = true;
    }

    resume(): void {
        this.paused = false;
    }

    configIngredient(ingredientId: string) {
        return this.services?.config.ingredients.find((item) => item.id === ingredientId) ?? null;
    }

    configDish(dishId: string) {
        return this.services?.config.dishes.find((dish) => dish.id === dishId) ?? null;
    }

    dishIndex(dishId: string): number {
        return this.services?.config.dishes.findIndex((dish) => dish.id === dishId) ?? -1;
    }

    /** 容器在 ingredients 表里的定义（美术 / 文案用）。 */
    containerDef(kind: ContainerKind) {
        return this.configIngredient(kind === 'bowl' ? 'ctn_bowl' : 'ctn_plate');
    }

    // ---------------------------------------------------------------- 操作

    /** 从投料口放一份小料。 */
    launchIngredient(ingredientId: string): InputResult {
        if (!this.session) return { ok: false, reason: 'no_order' };
        const def = this.configIngredient(ingredientId);
        if (def && def.category === CONTAINER_CATEGORY) return { ok: false, reason: 'use_container_slot' };
        const result = this.session.launchIngredient(ingredientId);
        this.syncHud();
        return result;
    }

    /** 从投料口放一只容器（碗 / 碟），数量不限。 */
    dispenseContainer(kind: ContainerKind): InputResult {
        if (!this.session) return { ok: false, reason: 'no_order' };
        const result = this.session.dispenseContainer(kind);
        this.syncHud();
        return result;
    }

    /** 点击工作台上的成品，把它放回传送带。 */
    collectFromStation(role: StationRole, slotIndex: number): CollectResult {
        if (!this.session) return 'empty';
        const result = this.session.collect(role, slotIndex);
        this.syncHud();
        return result;
    }

    /** 点击工作台上焦掉的甜品，清出槽位。 */
    discardStationSlot(role: StationRole, slotIndex: number): boolean {
        if (!this.session) return false;
        const ok = this.session.discardSlot(role, slotIndex);
        this.syncHud();
        return ok;
    }

    restartLevel(): void {
        this.enterPlaying();
        this.createSession(this.levelIndex, false);
    }

    nextLevel(): boolean {
        this.recordCleared();
        if (!this.hasNextLevel) return false;
        this.enterPlaying();
        this.createSession(this.levelIndex + 1, false);
        return true;
    }

    restartCampaign(): void {
        this.enterPlaying();
        this.createSession(0, false);
    }

    private enterPlaying(): void {
        const state = this.services?.state;
        if (state && state.value !== 'playing') state.transitionTo('playing');
    }

    private recordCleared(): void {
        const services = this.services;
        if (!services) return;
        const number = this.levelNumber;
        if (services.save.clearedLevels.indexOf(number) >= 0) return;

        const clearedLevels = [...services.save.clearedLevels, number].sort((a, b) => a - b);
        const next = { ...services.save, clearedLevels };
        services.save = next;
        services.persist(next);
    }

    private syncHud(): void {
        if (!this.session || !this.hud) return;
        this.hud.setMoney(this.session.wallet.amount);
        const next = this.session.openOrders[0];
        this.hud.setRemainingSeconds(next ? next.patienceRemaining : 0);
    }

    /** 本关菜单里的容器种类，调试与表现层用。 */
    get usedContainerKinds(): ContainerKind[] {
        return CONTAINER_KINDS.filter((kind) => this.containerUsable[kind]);
    }
}
