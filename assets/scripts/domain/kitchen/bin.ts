/**
 * 垃圾桶（docs/04 §9）。用来丢掉做错或多做的饮品，避免传送带堵死。
 * 三档变现：Free（免费）/ Coins（花金币）/ Ads（看激励视频），由配置决定当前档位。
 */
export type BinMode = 'free' | 'coins' | 'ads';

export interface BinPolicy {
    mode: BinMode;
    /** mode 为 coins 时的单次价格。 */
    coinPrice: number;
}

/** 一次丢弃操作的结果。 */
export type DiscardOutcome =
    | { ok: true; cupId: number; mode: BinMode; cost: number }
    | { ok: false; reason: 'not_enough_coins' | 'ads_unavailable' | 'no_cup' };

/** 钱包最小接口，避免垃圾桶直接依赖 Wallet 具体实现。 */
export interface CoinPurse {
    readonly amount: number;
    trySpend(amount: number): boolean;
}

/** 广告最小接口，返回是否看完（看完才算免费丢掉）。 */
export interface RewardedAdSource {
    isAvailable(): boolean;
}

export class GarbageBin {
    constructor(
        private readonly policy: BinPolicy,
        private readonly purse: CoinPurse,
        private readonly ads: RewardedAdSource,
    ) {}

    get mode(): BinMode {
        return this.policy.mode;
    }

    /** 当前这一下丢弃是否可用（不看金币/广告细节，只看档位是否满足）。 */
    canUse(): boolean {
        if (this.policy.mode === 'free') return true;
        if (this.policy.mode === 'coins') return this.purse.amount >= this.policy.coinPrice;
        return this.ads.isAvailable();
    }

    /**
     * 尝试丢弃一杯。成功时扣费（若为 coins 档）。
     * 调用方负责从厨房真正移除那杯并交回杯子清洗。
     */
    discard(cupId: number): DiscardOutcome {
        if (this.policy.mode === 'free') {
            return { ok: true, cupId, mode: 'free', cost: 0 };
        }
        if (this.policy.mode === 'coins') {
            if (!this.purse.trySpend(this.policy.coinPrice)) {
                return { ok: false, reason: 'not_enough_coins' };
            }
            return { ok: true, cupId, mode: 'coins', cost: this.policy.coinPrice };
        }
        if (!this.ads.isAvailable()) {
            return { ok: false, reason: 'ads_unavailable' };
        }
        return { ok: true, cupId, mode: 'ads', cost: 0 };
    }
}
