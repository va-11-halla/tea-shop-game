/**
 * 单张订单。耐心耗尽后进入宽限期，宽限期结束即超时失效。
 *
 * 奖励公式为本项目的设计假设：耐心越多，奖励越接近 maxPrice，线性插值到 minPrice。
 * 原作的精确插值与取整规则未能从反编译代码确认，见 docs/00 第 12 节。
 */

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
        readonly drinkId: string,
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

    get isCompleted(): boolean {
        return this.completed;
    }

    get patienceRemaining(): number {
        return Math.max(0, this.patienceSeconds - this.elapsed);
    }

    /** 超过耐心与宽限期之和后，订单失效。 */
    get isExpired(): boolean {
        return this.elapsed >= this.patienceSeconds + this.graceSeconds;
    }

    get currentReward(): number {
        return rewardFor(this.minPrice, this.maxPrice, this.patienceRemaining / this.patienceSeconds);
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
