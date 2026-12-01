/**
 * 关卡结算的奖励倍率转盘（docs/04 §10、docs/09 §3.6）。
 *
 * 录屏可见弧形标记 x2 / x3 / x5 / x3 / x2 与激励视频按钮。
 * 指针停靠算法与广告成功回调未证实，这里实现「均匀停靠 + 基础奖励 × 倍率」的确定性模型，
 * 随机源由调用方注入，便于测试。
 */

/** 转盘上的倍率序列，顺序与录屏一致。 */
export const REWARD_MULTIPLIERS: readonly number[] = [2, 3, 5, 3, 2];

/** 基础金币奖励（录像样本 L1=70、其后 30）。原作值未证实，配置化。 */
export const DEFAULT_BASE_REWARD = 70;

export interface SpinResult {
    /** 落点索引。 */
    index: number;
    multiplier: number;
    /** 基础奖励。 */
    base: number;
    /** 基础奖励 × 倍率。 */
    total: number;
}

/** 转一次。random 返回 [0,1)，均匀映射到转盘各格。 */
export function spinMultiplier(base: number, random: () => number): SpinResult {
    if (!(base >= 0)) {
        throw new Error(`spinMultiplier: 基础奖励必须为非负数（收到 ${base}）`);
    }
    const raw = Math.floor(random() * REWARD_MULTIPLIERS.length);
    const index = Math.min(REWARD_MULTIPLIERS.length - 1, Math.max(0, raw));
    const multiplier = REWARD_MULTIPLIERS[index];
    return { index, multiplier, base, total: Math.round(base * multiplier) };
}

/**
 * 看激励视频翻倍：在已得基础上再乘一次倍率（原作「看广告 ×2」）。
 * 返回翻倍后的总额，不修改原值。
 */
export function applyAdBonus(result: SpinResult, adMultiplier = 2): number {
    if (!(adMultiplier >= 1)) {
        throw new Error(`applyAdBonus: 倍率不能小于 1（收到 ${adMultiplier}）`);
    }
    return Math.round(result.total * adMultiplier);
}
