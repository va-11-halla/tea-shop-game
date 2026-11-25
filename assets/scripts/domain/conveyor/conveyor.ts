/**
 * 环形传送带的纯函数模型。位置只由「槽位索引 + 经过时间」推导，不累积位移，避免长时间运行后错位。
 * 数值来自原研究资料 docs/03（14 格、0.09 圈/秒、取物吸附 0.7 格），属于可调参数，集中放在这里。
 */

export const CONVEYOR_SLOT_COUNT = 14;
export const CONVEYOR_SPEED_LAPS_PER_SECOND = 0.09;
export const PICKUP_GENEROSITY_SLOTS = 0.7;

/** 将任意实数映射到 [0, 1)。 */
export function wrapUnit(value: number): number {
    return value - Math.floor(value);
}

/** 槽位 slotIndex 在 elapsedSeconds 时刻的圈内相位，范围 [0, 1)。 */
export function slotPhase(
    slotIndex: number,
    elapsedSeconds: number,
    slotCount: number = CONVEYOR_SLOT_COUNT,
    speedLapsPerSecond: number = CONVEYOR_SPEED_LAPS_PER_SECOND,
): number {
    return wrapUnit(slotIndex / slotCount + speedLapsPerSecond * elapsedSeconds);
}

/** 两个相位在环上的最短距离，单位为「槽」。 */
export function phaseDistanceInSlots(a: number, b: number, slotCount: number = CONVEYOR_SLOT_COUNT): number {
    const diff = Math.abs(wrapUnit(a) - wrapUnit(b));
    return Math.min(diff, 1 - diff) * slotCount;
}

/**
 * 在点击相位附近查找可取物的槽位。
 * 只考虑 isOccupied 为 true 的槽位，且距离不超过吸附范围；多个候选时取最近者（相等时取较小索引）。
 */
export function findPickupSlot(
    tapPhase: number,
    elapsedSeconds: number,
    isOccupied: (slotIndex: number) => boolean,
    slotCount: number = CONVEYOR_SLOT_COUNT,
    speedLapsPerSecond: number = CONVEYOR_SPEED_LAPS_PER_SECOND,
    generositySlots: number = PICKUP_GENEROSITY_SLOTS,
): number | null {
    let best: number | null = null;
    let bestDistance = Number.POSITIVE_INFINITY;

    for (let slot = 0; slot < slotCount; slot++) {
        if (!isOccupied(slot)) continue;
        const distance = phaseDistanceInSlots(
            tapPhase,
            slotPhase(slot, elapsedSeconds, slotCount, speedLapsPerSecond),
            slotCount,
        );
        if (distance <= generositySlots && distance < bestDistance) {
            best = slot;
            bestDistance = distance;
        }
    }
    return best;
}
