import { _decorator, Component, director } from 'cc';
import { Bootstrap, type GameServices } from '../bootstrap/Bootstrap';
import { LevelRunner } from '../../domain/level/levelRunner';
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
        const level = services.config.levels[0];
        this.runner = new LevelRunner(level, Object.fromEntries(services.config.drinks.map((d) => [d.id, d])), DEFAULT_MAX_LIVES);
        this.hud?.setTarget(level.targetMoney);
        this.services.state.transitionTo('playing');
        this.syncHud();
    }

    update(dt: number): void {
        if (!this.runner || this.runner.status !== 'playing') return;
        this.runner.tick(Math.min(dt, 0.05));
        this.syncHud();
    }

    /** 当前未完成的订单，供表现层画订单卡。 */
    get openOrders() {
        return this.runner ? this.runner.openOrders : [];
    }

    /** 外部（例如点击传送带上的杯子）调用：交付一杯饮品，返回结算金额；无匹配订单时为 null。 */
    serveDrink(drinkId: string): number | null {
        if (!this.runner) return null;
        const reward = this.runner.serve(drinkId);
        this.syncHud();
        return reward;
    }

    private syncHud(): void {
        if (!this.runner || !this.hud) return;
        this.hud.setMoney(this.runner.wallet.amount);
        this.hud.setLives(this.runner.lives.count);
        const next = this.runner.openOrders[0];
        this.hud.setRemainingSeconds(next ? next.patienceRemaining : 0);
    }
}
