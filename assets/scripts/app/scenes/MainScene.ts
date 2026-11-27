import { _decorator, Component, director } from 'cc';
import { Bootstrap, type GameServices } from '../bootstrap/Bootstrap';
import { LevelRunner } from '../../domain/level/levelRunner';
import type { LevelStatus } from '../../domain/level/levelRules';
import type { DrinkDef } from '../../domain/config/types';
import { firstUnclearedIndex } from '../../domain/progression/progression';
import { Hud } from '../../presentation/hud/Hud';

const { ccclass, property } = _decorator;

/** 默认最大生命。关卡数据未配置生命时使用。 */
const DEFAULT_MAX_LIVES = 3;

/**
 * 主场景装配：取得服务，按配置顺序推进关卡，每帧驱动 LevelRunner 并同步 HUD。
 * 玩法规则全部在 domain 中，本组件只做装配、关卡切换与显示。
 */
@ccclass('MainScene')
export class MainScene extends Component {
    @property(Hud)
    hud: Hud | null = null;

    private runner: LevelRunner | null = null;
    private services: GameServices | null = null;
    private levelIndex = 0;

    override start(): void {
        if (Bootstrap.services) {
            this.startWith(Bootstrap.services);
        } else {
            director.once('services-ready', () => this.startWith(Bootstrap.services!));
        }
    }

    private startWith(services: GameServices): void {
        this.services = services;
        this.createRunner(this.resumeLevelIndex(), true);
    }

    /** 从存档接着玩：第一个还没通过的关卡。全部通关时从第一关重新开始。 */
    private resumeLevelIndex(): number {
        const services = this.services;
        if (!services) return 0;
        const numbers = services.config.levels.map((level) => level.number);
        return firstUnclearedIndex(numbers, new Set(services.save.clearedLevels));
    }

    private createRunner(levelIndex: number, enterPlaying: boolean): void {
        const services = this.services;
        if (!services) return;

        const levels = services.config.levels;
        if (levels.length === 0) {
            console.error('MainScene: 配置里没有任何关卡');
            return;
        }

        this.levelIndex = Math.max(0, Math.min(levelIndex, levels.length - 1));
        const level = levels[this.levelIndex];

        const drinks: Record<string, DrinkDef> = {};
        for (const drink of services.config.drinks) drinks[drink.id] = drink;
        this.runner = new LevelRunner(level, drinks, DEFAULT_MAX_LIVES);

        this.hud?.setTarget(level.targetMoney, services.i18n.t(level.nameKey));
        if (enterPlaying) services.state.transitionTo('playing');
        this.syncHud();
    }

    override update(dt: number): void {
        if (!this.runner) return;

        if (this.runner.status === 'playing') {
            this.runner.tick(Math.min(dt, 0.05));
        }
        // 每帧同步：生命耗尽的那一帧也要把数值刷到界面上。
        this.syncHud();

        // 状态机要求先进入 result 再进入下一关，这里负责那一步转移。
        const state = this.services?.state;
        if (this.runner.status !== 'playing' && state && state.value === 'playing') {
            state.transitionTo('result');
        }
    }

    // ---------------------------------------------------------------- 对外查询

    /** 当前未完成的订单，供表现层画订单卡。 */
    get openOrders() {
        return this.runner ? this.runner.openOrders : [];
    }

    /** 关卡状态。表现层轮询它决定是否弹结算面板。 */
    get status(): LevelStatus {
        return this.runner ? this.runner.status : 'playing';
    }

    get earned(): number {
        return this.runner ? this.runner.wallet.amount : 0;
    }

    get targetMoney(): number {
        return this.runner ? this.runner.targetMoney : 0;
    }

    /** 本关累计错过的订单数，结算面板要显示。 */
    get missedCount(): number {
        return this.runner ? this.runner.missedCount : 0;
    }

    get levelNumber(): number {
        const levels = this.services?.config.levels ?? [];
        return levels[this.levelIndex]?.number ?? 1;
    }

    get levelName(): string {
        const services = this.services;
        const level = services?.config.levels[this.levelIndex];
        if (!services || !level) return '第 1 关';
        return services.i18n.t(level.nameKey);
    }

    /** 关卡总数，用于「第几个 / 共几个」的提示。 */
    get levelCount(): number {
        return this.services?.config.levels.length ?? 0;
    }

    get hasNextLevel(): boolean {
        return this.levelIndex + 1 < this.levelCount;
    }

    /** 取走本帧发生的订单超时事件，供表现层做飘字与红闪。 */
    drainMissedOrders() {
        return this.runner ? this.runner.drainMissedOrders() : [];
    }

    /** 错过订单的惩罚反馈：血条闪一下。 */
    flashLives(): void {
        this.hud?.flashLives();
    }

    // ---------------------------------------------------------------- 操作

    /** 外部（例如点击传送带上的杯子）调用：交付一杯饮品，返回结算金额；无匹配订单时为 null。 */
    serveDrink(drinkId: string): number | null {
        if (!this.runner) return null;
        const reward = this.runner.serve(drinkId);
        this.syncHud();
        return reward;
    }

    /** 重打当前关。LevelRunner 是一次性的，直接换一个实例。 */
    restartLevel(): void {
        this.enterPlaying();
        this.createRunner(this.levelIndex, false);
    }

    /**
     * 通关后进入下一关，并把这关记进存档。没有下一关时返回 false
     * （此时仍然会记录通关），由调用方决定是回第一关还是停在结算页。
     */
    nextLevel(): boolean {
        this.recordCleared();
        if (!this.hasNextLevel) return false;
        this.enterPlaying();
        this.createRunner(this.levelIndex + 1, false);
        return true;
    }

    /** 回到第一关，用于「全部通关」后重新开始。 */
    restartCampaign(): void {
        this.enterPlaying();
        this.createRunner(0, false);
    }

    private enterPlaying(): void {
        const state = this.services?.state;
        if (state && state.value !== 'playing') state.transitionTo('playing');
    }

    private recordCleared(): void {
        const services = this.services;
        if (!services) return;
        const number = this.levelNumber;
        if (services.save.clearedLevels.includes(number)) return;

        const clearedLevels = [...services.save.clearedLevels, number].sort((a, b) => a - b);
        const next = { ...services.save, clearedLevels };
        services.save = next;
        services.persist(next);
    }

    private syncHud(): void {
        if (!this.runner || !this.hud) return;
        this.hud.setMoney(this.runner.wallet.amount);
        this.hud.setLives(this.runner.lives.count);
        const next = this.runner.openOrders[0];
        this.hud.setRemainingSeconds(next ? next.patienceRemaining : 0);
    }
}
