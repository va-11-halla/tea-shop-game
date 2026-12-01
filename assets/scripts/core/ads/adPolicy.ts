/**
 * 广告展示规则（与平台无关）。平台 SDK 的调用在 infra/ads 中实现。
 * 规则：每局结束最多展示一次插屏广告，且两次展示之间至少间隔 minIntervalSeconds。
 */
export class AdPolicy {
    private lastShownAt: number | null = null;

    constructor(private readonly minIntervalSeconds: number = 120) {
        if (minIntervalSeconds < 0) {
            throw new Error('AdPolicy: 间隔不能为负数');
        }
    }

    /** nowSeconds 为单调递增的时间戳（秒）。返回 true 表示允许展示，并记录本次时间。 */
    tryShow(nowSeconds: number): boolean {
        if (this.lastShownAt !== null && nowSeconds - this.lastShownAt < this.minIntervalSeconds) {
            return false;
        }
        this.lastShownAt = nowSeconds;
        return true;
    }
}
