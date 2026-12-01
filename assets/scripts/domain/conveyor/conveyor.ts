/**
 * 方形传送带的纯函数模型。位置只由「槽位索引 + 经过时间」推导，不累积位移，避免长时间运行后错位。
 *
 * 相位沿传送带方向增加：投料口在下边中点（0），沿下→左→上→右转过一圈，
 * 上边中点是出餐口（0.5）。四个工作台在带子的四个角上与带子接触（见 station/workstation.ts）。
 *
 * 转速 0.07 圈/秒：一圈约 14.3 秒。原作是 0.09（11.1 秒/圈），这里主动放缓，
 * 让玩家有足够时间在「容器转到相关工作台之前」把对应小料喂进料槽，也让出餐卡上的配方看得完。
 * 四个台在角上，相邻两台相隔 0.25 圈 ≈ 3.6 秒，容器投上去后 1.8 秒碰到备料台。
 */

export const CONVEYOR_SLOT_COUNT = 14;
export const CONVEYOR_SPEED_LAPS_PER_SECOND = 0.07;

/** 端口在圈内的相位。只有投料口与出餐口两个口，左右两侧不再有口。 */
export const PORT = {
    input: 0,
    output: 0.5,
} as const;

/** 端口判定窗口，单位为「槽」：物品相位与端口相差不超过半格即视为到达端口。 */
export const PORT_WINDOW_SLOTS = 0.5;

/**
 * 工作台与带子的接触面积，单位为「槽」。
 * 两台之间相隔 3.5 格（四角均分），2 格接触面积既够物品停留，又不会两台抢同一件。
 */
export const CONTACT_WINDOW_SLOTS = 2;

/** 将任意实数映射到 [0, 1)。 */
export function wrapUnit(value: number): number {
    return value - Math.floor(value);
}

/** 槽位 slotIndex 在 clockSeconds 时刻的圈内相位，范围 [0, 1)。 */
export function slotPhase(
    slotIndex: number,
    clockSeconds: number,
    slotCount: number = CONVEYOR_SLOT_COUNT,
    speedLapsPerSecond: number = CONVEYOR_SPEED_LAPS_PER_SECOND,
): number {
    return wrapUnit(slotIndex / slotCount + speedLapsPerSecond * clockSeconds);
}

/** 两个相位在环上的最短距离，范围 [0, 0.5]（单位为圈）。 */
export function phaseDistance(a: number, b: number): number {
    const diff = Math.abs(wrapUnit(a) - wrapUnit(b));
    return Math.min(diff, 1 - diff);
}

/** 两个相位在环上的最短距离，单位为「槽」。 */
export function phaseDistanceInSlots(a: number, b: number, slotCount: number = CONVEYOR_SLOT_COUNT): number {
    return phaseDistance(a, b) * slotCount;
}

/** 端口判定窗口换算成圈数。 */
export function portWindowLaps(slotCount: number = CONVEYOR_SLOT_COUNT): number {
    return PORT_WINDOW_SLOTS / slotCount;
}

/** 工作台接触窗口换算成圈数。 */
export function contactWindowLaps(slotCount: number = CONVEYOR_SLOT_COUNT): number {
    return CONTACT_WINDOW_SLOTS / slotCount;
}

/**
 * 方形传送带上某个相位对应的坐标（以传送带中心为原点，half 为中心到边的距离）。
 * 相位 0 在下边中点，沿逆时针方向（下→左→上→右）增加，与 PORT 的约定一致。
 */
export function pointOnSquare(phase: number, half: number): { x: number; y: number } {
    const side = 2 * half;
    const p = wrapUnit(phase) * 4 * side;
    if (p < half) return { x: -p, y: -half };
    if (p < half + side) return { x: -half, y: -half + (p - half) };
    if (p < half + 2 * side) return { x: -half + (p - half - side), y: half };
    if (p < half + 3 * side) return { x: half, y: half - (p - half - 2 * side) };
    return { x: half - (p - half - 3 * side), y: -half };
}
