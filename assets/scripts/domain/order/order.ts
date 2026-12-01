/**
 * 单张订单。耐心耗尽后进入宽限期，宽限期结束即超时失效。
 *
 * 奖励公式为本项目的设计假设：耐心越多，奖励越接近 maxPrice，线性插值到 minPrice。
 * 原作的精确插值与取整规则未能从反编译代码确认，见 docs/00 第 12 节。
 */

/** 订单耐心分段，对应原作 OrderPatienceBand（docs/03 §130）。 */
export type PatienceBand = 'none' | 'green' | 'yellow' | 'red';

/** 顾客表情，对应原作 CustomerMood（docs/03 §131）。 */
export type CustomerMood = 'normal' | 'happy' | 'angry' | 'rage';

/** 分段阈值：剩余比例高于 0.5 绿、高于 0.2 黄，否则红。阈值为本项目的设计假设。 */
const GREEN_THRESHOLD = 0.5;
const YELLOW_THRESHOLD = 0.2;

/** 按剩余耐心比例线性插值奖励，比例会被夹到 [0, 1]。结果四舍五入为整数。 */
export function rewardFor(minPrice: number, maxPrice: number, patienceRatio: number): number {
    if (minPrice > maxPrice) {
        throw new Error(`rewardFor: minPrice (${minPrice}) 大于 maxPrice (${maxPrice})`);
    }
    const ratio = Math.min(1, Math.max(0, patienceRatio));
    return Math.round(minPrice + (maxPrice - minPrice) * ratio);
}

export class Order {
    private elapsed = 0;
    private completed = false;
    private frozen = false;

    constructor(
        readonly id: number,
        readonly dishId: string,
        private readonly patienceSeconds: number,
        private readonly graceSeconds: number,
        private readonly minPrice: number,
        private readonly maxPrice: number,
    ) {
        if (patienceSeconds <= 0) {
            throw new Error(`Order ${id}: patienceSeconds 必须大于 0`);
        }
        if (graceSeconds < 0) {
            throw new Error(`Order ${id}: graceSeconds 不能为负数`);
        }
    }

    /** 推进计时。冻结或已完成时不计时。 */
    tick(deltaSeconds: number): void {
        if (deltaSeconds < 0) {
            throw new Error('Order.tick: deltaSeconds 不能为负数');
        }
        if (!this.frozen && !this.completed) {
            this.elapsed += deltaSeconds;
        }
    }

    freeze(frozen: boolean): void {
        this.frozen = frozen;
    }

    /** 把耐心恢复到指定百分比（原作复活用 _revivePatiencePercentage）。 */
    restorePatienceTo(percentage: number): void {
        const clamped = Math.min(1, Math.max(0, percentage));
        this.elapsed = this.patienceSeconds * (1 - clamped);
    }

    get isCompleted(): boolean {
        return this.completed;
    }

    get patienceRemaining(): number {
        return Math.max(0, this.patienceSeconds - this.elapsed);
    }

    /** 剩余耐心比例，0 到 1。 */
    get patienceRatio(): number {
        return this.patienceSeconds > 0 ? this.patienceRemaining / this.patienceSeconds : 0;
    }

    /** 超过耐心与宽限期之和后，订单失效。 */
    get isExpired(): boolean {
        return this.elapsed >= this.patienceSeconds + this.graceSeconds;
    }

    /** 耐心分段，供订单卡着色（原作 OrderPatienceBand）。 */
    get band(): PatienceBand {
        if (this.completed) return 'none';
        const ratio = this.patienceRatio;
        if (ratio > GREEN_THRESHOLD) return 'green';
        if (ratio > YELLOW_THRESHOLD) return 'yellow';
        return 'red';
    }

    /** 顾客表情。完成时开心；耐心见底暴怒；其余按分段映射。 */
    get mood(): CustomerMood {
        if (this.completed) return 'happy';
        if (this.isExpired) return 'rage';
        const band = this.band;
        if (band === 'red') return 'angry';
        return 'normal';
    }

    get currentReward(): number {
        return rewardFor(this.minPrice, this.maxPrice, this.patienceRatio);
    }

    /** 完成订单并返回奖励。已完成或已超时的订单不能再完成。 */
    complete(): number {
        if (this.completed) {
            throw new Error(`Order ${this.id}: 已完成，不能重复结算`);
        }
        if (this.isExpired) {
            throw new Error(`Order ${this.id}: 已超时，不能完成`);
        }
        this.completed = true;
        return this.currentReward;
    }
}
