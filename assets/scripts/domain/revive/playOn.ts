/**
 * 失败后「继续玩」（docs/04 §10，原作 PlayOnConfig）。
 *
 * - 花金币复活，价格逐次递增（_priceIncrement）。
 * - 复活后把在场订单耐心恢复到 _revivePatiencePercentage。
 * 原作价格与恢复比例未证实，这里做成配置，默认值仅作原型。
 */
export interface PlayOnConfig {
    basePriceCoins: number;
    priceIncrement: number;
    /** 0 到 1，剩余订单恢复到该比例的耐心。 */
    revivePatiencePercentage: number;
}

export const DEFAULT_PLAY_ON: PlayOnConfig = {
    basePriceCoins: 50,
    priceIncrement: 25,
    revivePatiencePercentage: 0.6,
};

/** 第 n 次复活的价格（n 从 0 开始）。 */
export function revivePriceFor(config: PlayOnConfig, attempts: number): number {
    if (!Number.isInteger(attempts) || attempts < 0) {
        throw new Error(`revivePriceFor: 复活次数必须为非负整数（收到 ${attempts}）`);
    }
    return config.basePriceCoins + config.priceIncrement * attempts;
}

export interface ReviveWallet {
    readonly amount: number;
    trySpend(amount: number): boolean;
}

export type ReviveOutcome =
    | { ok: true; price: number }
    | { ok: false; reason: 'not_enough_coins' | 'not_failed' | 'nothing_to_recover' };

/**
 * 尝试复活。成功时扣费，由调用方负责恢复订单耐心并让本局继续。
 */
export function tryRevive(wallet: ReviveWallet, config: PlayOnConfig, attempts: number): ReviveOutcome {
    const price = revivePriceFor(config, attempts);
    if (wallet.amount < price) {
        return { ok: false, reason: 'not_enough_coins' };
    }
    if (!wallet.trySpend(price)) {
        return { ok: false, reason: 'not_enough_coins' };
    }
    return { ok: true, price };
}
