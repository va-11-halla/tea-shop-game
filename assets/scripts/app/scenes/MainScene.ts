import { _decorator, Component, director } from 'cc';
import { Bootstrap, type GameServices } from '../bootstrap/Bootstrap';
import { LevelRunner } from '../../domain/level/levelRunner';
import type { LevelStatus } from '../../domain/level/levelRules';
import type { DrinkDef } from '../../domain/config/types';
import { Hud } from '../../presentation/hud/Hud';

const { ccclass, property } = _decorator;

/** 默认最大生命。关卡数据未配置生命时使用。 */
const DEFAULT_MAX_LIVES = 3;

/**
 * 主场景装配：取得服务，启动第 1 关，每帧推进 LevelRunner 并同步 HUD。
 * 玩法规则全部在 domain 中，本组件只做装配与显示。
 */
@ccclass('MainScene')
export class MainScene extends Component {
    @property(Hud)
    hud: Hud | null = null;

    private runner: LevelRunner | null = null;
    private services: GameServices | null = null;

    start(): void {
        if (Bootstrap.services) {
            this.startWith(Bootstrap.services);
        } else {
            director.once('services-ready', () => this.startWith(Bootstrap.services!));
        }
    }

    private startWith(services: GameServices): void {
        this.services = services;
        this.createRunner();
    }

    private createRunner(enterPlaying = true): void {
        const services = this.services;
        if (!services) return;

        const level = services.config.levels[0];
        const drinks: Record<string, DrinkDef> = {};
        for (const drink of services.config.drinks) drinks[drink.id] = drink;
        this.runner = new LevelRunner(level, drinks, DEFAULT_MAX_LIVES);
        this.hud?.setTarget(level.targetMoney);
        if (enterPlaying) services.state.transitionTo('playing');
        this.syncHud();
    }

    update(dt: number): void {
        if (!this.runner) return;

        if (this.runner.status === 'playing') {
            this.runner.tick(Math.min(dt, 0.05));
        }
        // 每帧同步：生命耗尽的那一帧也要把数值刷到界面上。
        this.syncHud();

        // 状态机要求先进入 result 再重开，这里负责那一步转移。
        const state = this.services?.state;
        if (this.runner.status !== 'playing' && state && state.value === 'playing') {
            state.transitionTo('result');
        }
    }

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

    /** 外部（例如点击传送带上的杯子）调用：交付一杯饮品，返回结算金额；无匹配订单时为 null。 */
    serveDrink(drinkId: string): number | null {
        if (!this.runner) return null;
        const reward = this.runner.serve(drinkId);
        this.syncHud();
        return reward;
    }

    /** 重开本关。LevelRunner 是一次性的，直接换一个实例。 */
    restart(): void {
        const state = this.services?.state;
        if (state && state.value !== 'playing') state.transitionTo('playing');
        this.createRunner(false);
    }

    private syncHud(): void {
        if (!this.runner || !this.hud) return;
        this.hud.setMoney(this.runner.wallet.amount);
        this.hud.setLives(this.runner.lives.count);
        const next = this.runner.openOrders[0];
        this.hud.setRemainingSeconds(next ? next.patienceRemaining : 0);
    }
}
