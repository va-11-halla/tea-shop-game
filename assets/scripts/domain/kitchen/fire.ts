/**
 * 工位火灾（docs/00 §4.4、docs/04 §4）。火灾与「食材烧焦」是两件不同的事：
 * 烧焦是单个食材放置太久；火灾是工位本身起火，需要厨师或玩家灭火，期间该工位不可加工。
 *
 * 触发概率与持续时长原作未证实（docs/00 §12），这里做成可配置、默认关闭的形式，
 * 由关卡或运营注入；原型阶段默认不触发。
 */
export interface FireConfig {
    /** 每秒起火概率。0 表示关闭。 */
    igniteChancePerSecond: number;
    /** 火势持续多久后自动熄灭；期间工位不可用。 */
    burnSeconds: number;
}

export const FIRE_DISABLED: FireConfig = { igniteChancePerSecond: 0, burnSeconds: 8 };

export type FireState = 'none' | 'burning';

export class FireModel {
    private state: FireState = 'none';
    private remaining = 0;

    constructor(private readonly config: FireConfig = FIRE_DISABLED) {}

    get isBurning(): boolean {
        return this.state === 'burning';
    }

    get remainingSeconds(): number {
        return this.remaining;
    }

    /** 尝试起火。已经烧着或已关闭时不触发。deltaSeconds 用于把每秒概率换算到本帧。 */
    tryIgnite(deltaSeconds: number, random: () => number): boolean {
        if (this.isBurning || this.config.igniteChancePerSecond <= 0) return false;
        // 本帧起火概率 = 1 - (1 - p)^dt，避免帧率影响概率。
        const chance = 1 - Math.pow(1 - this.config.igniteChancePerSecond, deltaSeconds);
        if (random() < chance) {
            this.state = 'burning';
            this.remaining = this.config.burnSeconds;
            return true;
        }
        return false;
    }

    /** 推进火势。烧完了自动熄灭。 */
    tick(deltaSeconds: number): void {
        if (!this.isBurning) return;
        this.remaining = Math.max(0, this.remaining - deltaSeconds);
        // 浮点残差（如 2 - 1.9 - 0.1）不能残留成 1e-17，否则火永远不灭。
        if (this.remaining <= 1e-9) {
            this.remaining = 0;
            this.state = 'none';
        }
    }

    /** 主动灭火（厨师任务或道具）。返回是否真的灭掉了火。 */
    extinguish(): boolean {
        if (!this.isBurning) return false;
        this.state = 'none';
        this.remaining = 0;
        return true;
    }
}
