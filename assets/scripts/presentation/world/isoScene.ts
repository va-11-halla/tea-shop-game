/**
 * 等距场景的「图 1 还原」几何：整张场景底图铺满画布，传送带和四台料理台都已在底图里。
 *
 * 这里只剩两类运行时要用的数据：
 * - 传送带的**圆角矩形中心线**（物品、分格线、端口、存取区都沿它走）；
 * - 四个料理台的**精灵中心 / 尺寸 / 工作区中心 / 料槽锚点**（从图 1 逐台量出来）。
 *
 * 为什么不再用美术图反推分格线：这一版按用户要求把图 1 当唯一真值，传送带是圆角矩形，
 * 不是旧菱形，旧的分格线表对不上；改成解析圆角矩形后，弧长、相位、端口都自洽。
 */
import type { StationRole } from '../../domain/station/workstation';
import { CONTACT_WINDOW_SLOTS, CONVEYOR_SLOT_COUNT } from '../../domain/conveyor/conveyor';
import { STATION_CONTACTS, STATION_SLOT_CAPACITY } from '../../domain/station/workstation';
import { BELT_SCENE_DIVISIONS, BELT_SCENE_PHASES, BELT_SCENE_ROWS } from './beltScene';

export interface Point {
    x: number;
    y: number;
}

/** 场景底图（图 1 放大到 1080×1920）铺满画布。 */
export const SCENE_BG = { width: 1080, height: 1920, x: 0, y: 0 } as const;

/** 端口：投料口在下边中点（0），出餐口在上边中点（0.5）。 */
export const PORT_PHASE = { input: 0, output: 0.5 } as const;

export interface StationSpec {
    role: StationRole;
    layer: 'far' | 'near';
    /** 精灵中心（设计坐标，图 1 量得）。 */
    center: Point;
    /** 精灵显示尺寸（设计坐标）。 */
    size: { width: number; height: number };
    /** 每个工作区的中心：灶台=两个炉口，备料台=两块案板，蒸笼/炸炉=一个。 */
    slots: readonly Point[];
    /** 料槽那一排的中心（画在台子前脸上）。 */
    stock: Point;
}

/**
 * 四台料理台的实测数据（图 1 941×1672 → 设计 1080×1920，×1.148）。
 *
 * - 精灵中心/尺寸：把图 2 分解出来的独立素材按「暖色包围盒」对齐到图 1 的位置；
 * - 工作区中心：灶台=两处炉火、备料台=两块白板、蒸笼=顶面中心、炸炉=油面中心；
 * - 图层：灶台/蒸笼压在传送带后面；备料台/炸炉夹在带子前后两片之间。
 */
export const ISO_STATIONS: Readonly<Record<StationRole, StationSpec>> = {
    stove: {
        role: 'stove',
        layer: 'far',
        center: { x: -198.0, y: -23.4 },
        size: { width: 266.3, height: 237.6 },
        slots: [
            { x: -249.2, y: -10.2 },
            { x: -162.9, y: 38.8 },
        ],
        stock: { x: -198.0, y: -125.0 },
    },
    boiler: {
        role: 'boiler',
        layer: 'far',
        center: { x: 120.0, y: -2.2 },
        size: { width: 192.9, height: 236.4 },
        slots: [{ x: 119.4, y: 59.4 }],
        stock: { x: 120.0, y: -105.0 },
    },
    prepare: {
        role: 'prepare',
        layer: 'near',
        center: { x: -259.4, y: -275.6 },
        size: { width: 283.5, height: 257.1 },
        slots: [
            { x: -307.2, y: -197.7 },
            { x: -213.9, y: -251.9 },
        ],
        stock: { x: -260.0, y: -380.0 },
    },
    fryer: {
        role: 'fryer',
        layer: 'near',
        center: { x: 256.7, y: -277.4 },
        size: { width: 185.9, height: 212.4 },
        slots: [{ x: 256.7, y: -229.1 }],
        stock: { x: 257.0, y: -375.0 },
    },
};

/** 一个要画的台位（四个工序各一台）。 */
export interface StationPlacement {
    role: StationRole;
    index: number;
    count: number;
    center: Point;
}

export function stationPlacements(): StationPlacement[] {
    return STATION_CONTACTS.map((c) => ({ role: c.role, index: 0, count: 1, center: ISO_STATIONS[c.role].center }));
}

/** 按 STATION_CONTACTS 顺序的台子列表，给命中判断用。 */
export const STATION_LAYOUT: readonly { role: StationRole; center: Point }[] = STATION_CONTACTS.map((c) => ({
    role: c.role,
    center: ISO_STATIONS[c.role].center,
}));

export function stationCenter(role: StationRole): Point {
    return ISO_STATIONS[role].center;
}

/** 精灵节点位置：直接就是量出来的中心（锚点居中）。 */
export function stationSpritePos(_role: StationRole, center: Point): Point {
    return center;
}

/** 精灵显示尺寸（设计像素）。 */
export function stationSpriteSize(role: StationRole): { width: number; height: number } {
    return ISO_STATIONS[role].size;
}

/** 第 index 个工作区中心（灶台两个炉口 / 备料台两块案板各一个）。 */
export function stationSlotCenter(role: StationRole, index: number): Point {
    const slots = ISO_STATIONS[role].slots;
    return slots[Math.min(index, slots.length - 1)];
}

/** 工作区命中半径（设计像素）。 */
export const SLOT_HIT_RADIUS = 45;

export function stationSlotAt(x: number, y: number): { role: StationRole; index: number } | null {
    for (const layout of STATION_LAYOUT) {
        const capacity = STATION_SLOT_CAPACITY[layout.role];
        for (let index = 0; index < capacity; index++) {
            const c = stationSlotCenter(layout.role, index);
            if ((x - c.x) ** 2 + (y - c.y) ** 2 <= SLOT_HIT_RADIUS ** 2) return { role: layout.role, index };
        }
    }
    return null;
}

/** 料槽第 index 格的中心：围绕 `stock` 锚点排成一行。 */
export function stationStockCenter(role: StationRole, index: number, count: number): Point {
    const anchor = ISO_STATIONS[role].stock;
    const chip = STOCK_CHIP;
    const total = count * chip.width + Math.max(0, count - 1) * chip.gap;
    return {
        x: anchor.x - total / 2 + chip.width / 2 + index * (chip.width + chip.gap),
        y: anchor.y,
    };
}

/** 料槽格子的尺寸（与 Workstations 的画法共用）。 */
export const STOCK_CHIP = { width: 30, height: 15, gap: 3 } as const;

// ------------------------------------------------------------------ 图 1 的分格线表

const wrapUnit = (value: number): number => value - Math.floor(value);

/** 中线累积弧长（按表内顺序）。 */
const ARC = (() => {
    const rows = BELT_SCENE_ROWS;
    const cum: number[] = [0];
    let total = 0;
    for (let i = 0; i < rows.length; i++) {
        const a = rows[i];
        const b = rows[(i + 1) % rows.length];
        total += Math.hypot(b[0] - a[0], b[1] - a[1]);
        cum.push(total);
    }
    return { cum, total };
})();

/** 中心线周长（设计像素）。 */
export const BELT_CENTER_LENGTH = ARC.total;

/** 相位 = 沿中线走过的弧长比例 → 表内浮点下标。 */
function arcCursor(phase: number): { i0: number; i1: number; f: number } {
    const count = BELT_SCENE_ROWS.length;
    const arc = wrapUnit(phase) * ARC.total;
    let lo = 0;
    let hi = count - 1;
    while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (ARC.cum[mid] <= arc) lo = mid;
        else hi = mid - 1;
    }
    const span = ARC.cum[lo + 1] - ARC.cum[lo] || 1;
    return { i0: lo, i1: (lo + 1) % count, f: (arc - ARC.cum[lo]) / span };
}

/** 相位对应的带面中心线坐标 —— 就是图 1 格线表的 28 个中点插值，物品严格沿带子走。 */
export function beltPoint(phase: number): Point {
    const { i0, i1, f } = arcCursor(phase);
    const a = BELT_SCENE_ROWS[i0];
    const b = BELT_SCENE_ROWS[i1];
    return { x: a[0] + (b[0] - a[0]) * f, y: a[1] + (b[1] - a[1]) * f };
}

export interface SeamGeometry {
    inner: Point;
    outer: Point;
    dir: Point;
    normal: Point;
    length: number;
}

/** 相位处的分隔线（两端点由格线表的内/外端点插值，天然贴合带面）。 */
export function seamSegment(phase: number): SeamGeometry {
    const { i0, i1, f } = arcCursor(phase);
    const a = BELT_SCENE_ROWS[i0];
    const b = BELT_SCENE_ROWS[i1];
    const inner = { x: a[2] + (b[2] - a[2]) * f, y: a[3] + (b[3] - a[3]) * f };
    const outer = { x: a[4] + (b[4] - a[4]) * f, y: a[5] + (b[5] - a[5]) * f };
    const dx = outer.x - inner.x;
    const dy = outer.y - inner.y;
    const length = Math.hypot(dx, dy) || 1;
    return {
        inner,
        outer,
        dir: { x: dx / length, y: dy / length },
        normal: { x: -dy / length, y: dx / length },
        length,
    };
}

/** 图 1 的 28 条格线相位：运行时分隔线按「相位 + 皮带时钟」移动。 */
export const SEAM_PHASES = BELT_SCENE_PHASES;
export const SEAM_COUNT = BELT_SCENE_DIVISIONS;

/** 端口标记位置。 */
export const PORT_POINTS = {
    input: beltPoint(PORT_PHASE.input),
    output: beltPoint(PORT_PHASE.output),
} as const;

/**
 * 某张台存取区的采样点：沿中心线取接触窗口那一段。
 * 段数为偶数，中间点正好落在接触相位上。
 */
export function stationZonePoints(role: StationRole, segments = 18): Point[] {
    const contact = STATION_CONTACTS.find((c) => c.role === role);
    const phase = contact ? contact.phase : 0.125;
    const half = CONTACT_WINDOW_SLOTS / 2 / CONVEYOR_SLOT_COUNT;
    return Array.from({ length: segments + 1 }, (_, i) => beltPoint(phase - half + (half * 2 * i) / segments));
}
