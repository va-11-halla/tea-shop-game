/**
 * 关卡解锁规则：第 1 关默认开放，第 n 关需要第 n-1 关已通过。
 * 星级等进阶规则尚未确定，暂不实现。
 */
export function isLevelUnlocked(levelNumber: number, clearedLevels: ReadonlySet<number>): boolean {
    assertLevelNumber(levelNumber);
    return levelNumber === 1 || clearedLevels.has(levelNumber - 1);
}

/** 返回大于 current 的最小关卡号；没有下一关时返回 null。 */
export function nextLevelNumber(levelNumbers: readonly number[], current: number): number | null {
    let next: number | null = null;
    for (const n of levelNumbers) {
        if (n > current && (next === null || n < next)) {
            next = n;
        }
    }
    return next;
}

/**
 * 从存档恢复时应该进入哪一关：返回第一个还没通过的关卡下标。
 * 全部通过（或存档为空）时回到第 0 关，让玩家从头再玩一遍。
 */
export function firstUnclearedIndex(
    levelNumbers: readonly number[],
    clearedLevels: ReadonlySet<number>,
): number {
    const index = levelNumbers.findIndex((number) => !clearedLevels.has(number));
    return index < 0 ? 0 : index;
}

function assertLevelNumber(levelNumber: number): void {
    if (!Number.isInteger(levelNumber) || levelNumber < 1) {
        throw new Error(`关卡号必须为正整数（收到 ${levelNumber}）`);
    }
}
