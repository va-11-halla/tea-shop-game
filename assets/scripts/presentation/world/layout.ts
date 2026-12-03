/**
 * 局内界面的几何布局（设计分辨率 1080×1920，原点在画布中心）。
 * 只含数据与命中判断，不依赖引擎，便于用 node --test 直接验证。
 */
import { CONTACT_WINDOW_SLOTS, CONVEYOR_SLOT_COUNT, pointOnSquare, PORT } from '../../domain/conveyor/conveyor';
import { STATION_CONTACTS, STATION_SLOT_CAPACITY, type StationRole } from '../../domain/station/workstation';
import { BELT_CENTER } from './beltArt';
import { BELT_SEAM_ROWS } from './beltSeams';

/**
 * 传送带美术图的摆放参数与坐标换算，定义在 `beltArt.ts`。
 *
 * 这里只是再导出一次，让表现层继续从 `layout` 一个入口拿全部几何 —— 但真正的常量只有
 * 一份，生成分格线表的工具读的也是同一份，不会出现「工具按 A 缩放、运行时按 B 缩放」
 * 这种分格线整体偏移、却看不出是哪一步错的情况。
 */
export { ISO_BELT_ART, artToDesign, designToArt, isoBeltArtPos, isoBeltArtSize } from './beltArt';

/**
 * 布局模式。
 *
 * - `proto`：正交俯视方形环，全代码色块绘制，用于原型场景与回归测试；
 * - `iso`：等距菱形环，背景 / 传送带换成正式美术图。
 *
 * 两者共用同一套相位与玩法：模式只改变「相位 → 屏幕坐标」的映射，
 * 命中判定、订单、工作台规则全部不动。一个场景只跑一种模式，所以用模块级开关。
 */
export type LayoutMode = 'proto' | 'iso';

let mode: LayoutMode = 'proto';

/** 方形传送带：中心在 (cx, cy)，half 为中心到边的距离，trackWidth 为轨道宽度。 */
export const BELT = { cx: 0, cy: 0, half: 330, trackWidth: 90, slotRadius: 40 };

/**
 * 等距传送带的几何。
 *
 * 走道中轴线的坐标不在这里 —— 它来自 `BELT_SEAM_ROWS`（从美术图自动提取的 28 条
 * 分格线中点）。这里只剩下「环心在哪」和「带子外沿相对走道有多远」。
 *
 * 为什么不再用参数化模型：美术不是严格等距画的。把 28 条线的中点拟合成圆角菱形，
 * 残差 RMS 有 4px（美术像素），无论怎么调 cornerRatio / walkRatio，画出来的线
 * 总有一边偏内或偏外几像素。改用美术自己的坐标后，贴合是定义上成立的。
 *
 * `cy = -120` 是整个传送带的环心在画布上的高度（设计分辨率 1080×1920，原点在中心）。
 */
export const ISO = {
    /** 环心的屏幕高度（与美术图的走道中心线同源，见 `BELT_CENTER`）。 */
    cy: BELT_CENTER.y,
    /**
     * 带子外沿半径 / 走道中心线半径。
     *
     * 工作台按这个半径定位：台面要落在带子之外，才压不住带面。
     * 1.06 是从美术图量的（走道外沿比中心线多 6% 半径），
     * 再往外还有 `ISO_STATION_GAP` 的余量，所以这个数不用很精确。
     */
    outerRatio: 1.06,
} as const;

/**
 * 等距模式下工作台推到带子外沿之外时，额外让出的距离。
 *
 * 组成：带体侧壁厚度约 35px + 物品块半径 34px + 一点余量。
 * 少了这个余量，投在带上的料会被面板边缘切掉一半，看着像「料少了一块」。
 */
const ISO_STATION_GAP = 78;

/**
 * 订单卡：除了菜名与耐心，还要画清「这道甜品要哪只容器 + 哪几味小料」，
 * 所以比原来高一些。三张卡并排 = 344×3 + 14×2 = 1060，仍在 1080 宽度内。
 */
export const CARD = { width: 344, height: 210, gap: 14, y: 586, maxCount: 3 };

/** 卡片内部几何：组合行的小块尺寸与间距，绘制与命中共用。 */
export const CARD_CHIP = { width: 56, height: 44, gap: 6, containerWidth: 56, left: 8 };

/**
 * 四个工作台：贴在方形传送带内侧的四个角上，与带子外沿有约 45px 的重叠当作「接触面积」。
 * 位置由 STATION_CONTACTS 的相位决定，与玩法完全同源，避免「画在这里、判定在那里」。
 *
 * 台面里要放 1~2 个工作区（容器槽 + 两圈火候条），所以比只显示文字的版本大一圈。
 */
export let STATION_BOX = { size: 208, inset: 104, radius: 22 };

/**
 * 工作台里的一个工作区：两圈同心火候环 + 中间的数字 / √。
 * - 第一圈（内）0→50：绿转橙，料齐了走到中线就是做好；
 * - 第二圈（外）50→100：橙转红，做好没人领就开始焦，满了变焦炭。
 */
export let STATION_SLOT = {
    lap1: { inner: 20, outer: 28 },
    lap2: { inner: 33, outer: 41 },
    /** 两个槽之间的一半间距（单槽台为 0）。 */
    offset: 48,
    /** 槽中心相对台面中心的纵向偏移。 */
    liftY: 6,
    /** 台名位置。 */
    titleY: 82,
    /** 甜品名位置。 */
    nameY: -58,
    /** 命中半径：小于 offset，两个槽的判定圈不会互相抢。 */
    hitRadius: 44,
};

/**
 * 工作台的「存取区」：带子上挨着这张台的那一段（半宽 = 接触窗口的一半，单位转成圈）。
 * 容器、小料只有转进这一段才会被收走，成品点回来也只落在这一段 —— 所以要把这一段画出来。
 */
export const STATION_ZONE_HALF = CONTACT_WINDOW_SLOTS / 2 / CONVEYOR_SLOT_COUNT;

/**
 * 工作台的料槽：存着还没下锅的小料，画在台面下方一小排。
 * 之前料槽完全不可见，玩家看到的就是「小料转着转着消失了」。
 */
export let STATION_STOCK = { chipWidth: 42, chipHeight: 22, gap: 4, y: -86, max: 4 };

/**
 * 底部操作区，自上而下：
 * 分类页签（-634）→ 篮子一行（-724：两只容器 + 当前分类页的小料）→ 道具与垃圾桶（-852）。
 *
 * 容器（碗 / 碟）数量不限，所以不显示计数，只作为两个常驻槽位排在小料左边。
 */
export const PANTRY = {
    /** 分类页签：小料槽上方一行，等宽药丸。 */
    tabY: -634,
    tabHeight: 46,
    tabWidth: 150,
    tabGap: 10,
    /** 小料槽一行。 */
    y: -724,
    height: 112,
    gap: 12,
    /** 两只容器槽的中心横坐标（碗 / 碟）。 */
    containerX: [-424, -282],
    containerWidth: 132,
    /** 小料槽区域左右边界（容器槽右侧到屏幕右缘）。 */
    left: -205,
    right: 510,
    /**
     * 单页最多几个小料槽，超出的分类拆成多页（页签切换）。
     *
     * 8 格时槽宽 78.9px：图标按槽宽收号（47px）、名称 18px、工序 14px，一行仍看得清；
     * 小料（topping）现有 8 项，正好一页放下，四个分类各占一个页签，不再出现「小料 1/2」。
     */
    maxSlots: 8,
    maxWidth: 168,
} as const;

/** 道具按钮（底部左侧，两个并排）。 */
export const POWERUP = { x: -380, y: -852, width: 150, height: 84, gap: 16, count: 2 };

/** 垃圾桶（右下角）。 */
export const BIN = { x: 380, y: -852, size: 120 };

/**
 * 拖动垃圾桶时松手的判定外扩：手指落点比图标宽一圈也算命中。
 * 拖到边上就丢不掉，是玩家最容易骂人的地方，所以纵向再放宽一点。
 */
export const BIN_DROP_PAD = { x: 44, y: 48 };

/**
 * 带上物品的起手判定半径：物品块半宽 34、容器 44，取 46 让手指点得中，
 * 又不会把相邻两格（间距约 1 格 ≈ 148px）抢过来。
 */
export const BELT_ITEM_HIT_RADIUS = 46;

/** 暂停按钮（右上角）。 */
export const PAUSE_BUTTON = { x: 400, y: 860, width: 130, height: 64 };

/** 居中弹窗（开场目标、暂停）。按钮水平排列在底部。 */
export const MODAL = { width: 760, height: 620, radius: 28, padding: 40, buttonHeight: 96, buttonGap: 24, buttonBottom: 80 };

export interface Point {
    x: number;
    y: number;
}

function inRect(cx: number, cy: number, width: number, height: number, x: number, y: number, pad = 0): boolean {
    return Math.abs(x - cx) <= width / 2 + pad && Math.abs(y - cy) <= height / 2 + pad;
}

/**
 * 传送带相位对应的屏幕坐标（走道中心线，也就是物品实际待的那条线）。
 *
 * 等距模式下位置来自 `BELT_SEAM_ROWS`（美术图里 28 条分格线中点的插值）。
 * 早期版本是「相位 → 正交方形 → 等距投影」的解析映射，但那张美术不是严格等距画的，
 * 解析结果和美术总有几像素偏差；换成查表后，物品、端口、存取区、分格线全部落在
 * 美术画的那条中轴上，而且天然跟着设计分辨率等比缩放。相位语义（谁在谁前面、
 * 接触窗口差几格）没有变，变的只是「相位 → 屏幕坐标」这一步。
 */
export function beltPoint(phase: number): Point {
    return beltPointAt(phase, 1);
}

/** 分格线条数（= 数据表长度，28 条）。 */
const SEAM_COUNT = BELT_SEAM_ROWS.length;

/** 相位 → 表内的浮点下标。相位 0 对应画面正下方那条线（投料口），沿顺时针递增。 */
function seamCursor(phase: number): { i0: number; i1: number; f: number } {
    const u = (((phase % 1) + 1) % 1) * SEAM_COUNT;
    const i0 = Math.floor(u) % SEAM_COUNT;
    return { i0, i1: (i0 + 1) % SEAM_COUNT, f: u - Math.floor(u) };
}

/**
 * 同一条相位、不同半径上的点。radius 以「走道中心线」为 1：
 * - 1.0 是走道中心线（物品、端口、存取区、分格线中点）；
 * - ISO.outerRatio 是带子外沿（工作台按它定位）；
 * - 更小就是往洞里缩。
 *
 * 缩放以环心 (0, ISO.cy) 为中心，所以不管哪个机型、哪张图，整圈都是等比放大缩小。
 */
export function beltPointAt(phase: number, radius: number): Point {
    if (mode === 'iso') {
        const { i0, i1, f } = seamCursor(phase);
        const a = BELT_SEAM_ROWS[i0];
        const b = BELT_SEAM_ROWS[i1];
        const x = a[0] + (b[0] - a[0]) * f;
        const y = a[1] + (b[1] - a[1]) * f;
        return { x: x * radius, y: ISO.cy + (y - ISO.cy) * radius };
    }
    const p = pointOnSquare(phase, BELT.half);
    return { x: BELT.cx + p.x, y: BELT.cy + p.y };
}

/**
 * 一条分格线的屏幕几何。
 *
 * `inner` / `outer` 直接对美术图的 28 条线做插值：位置、方向、长度全部来自美术，
 * 所以线一定落在带面内。游戏是 14 格、美术是 28 条线，所以每条游戏线落在两条美术线
 * 之间 —— 间距均匀，观感是「每格一道缝」。
 *
 * `normal` 是垂直于缝、指向带子外侧的单位向量（屏幕空间）。画「缝的高光」时必须沿它
 * 偏移：直接给端点减一个固定的 y 值会得到一条与缝不平行的幽灵线，看着就像「线画歪了」。
 */
export interface SeamGeometry {
    inner: Point;
    outer: Point;
    /** 内端 → 外端的单位向量。 */
    dir: Point;
    /** 垂直于 `dir` 的单位向量。 */
    normal: Point;
    /** 两端点之间的距离（设计像素，约 37~52）。 */
    length: number;
}

/**
 * 相位处的一条分格线。原型模式没有分格线，返回 null。
 */
export function seamSegment(phase: number): SeamGeometry | null {
    if (mode !== 'iso') return null;
    const { i0, i1, f } = seamCursor(phase);
    const a = BELT_SEAM_ROWS[i0];
    const b = BELT_SEAM_ROWS[i1];
    const at = (index: number) => a[index] + (b[index] - a[index]) * f;
    const inner = { x: at(2), y: at(3) };
    const outer = { x: at(4), y: at(5) };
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

/**
 * 工作台中心。
 *
 * - 原型：从接触点往方形内部收 `inset`，台面贴在带子内侧四角；
 * - 等距：从菱形边中点沿「远离中心」的方向外推到带子外沿之外。
 *
 * 等距下必须推到带外，不能像原型那样贴在带子上：菱形内部是尖孔，塞不下方台；
 * 而贴在边上会把带面盖住 —— 带子每边只有 3.5 格，被面板压掉 1.5 格的话，
 * 14 个格位里有 6 个会在某一刻被挡住，玩家就看不见自己投的料走到哪了。
 *
 * 外推量 = 方台沿斜向的半投影 + 让开带体与物品的余量：
 * 轴对齐方台沿 32° 斜向的投影是 `size/2 × (cos32° + sin32°) ≈ size × 0.69`。
 */
export function stationCenter(role: StationRole): Point {
    const contact = STATION_CONTACTS.find((c) => c.role === role);
    const phase = contact ? contact.phase : 0.125;
    // 以「带子外沿」（r = 1）为基准，而不是走道中心线：走道半径是为了让物品坐正，
    // 台面位置已经按美术图校过，不该跟着一起往里挪。
    const onBelt = beltPointAt(phase, ISO.outerRatio);

    if (mode === 'iso') {
        const dx = onBelt.x;
        const dy = onBelt.y - ISO.cy;
        const len = Math.hypot(dx, dy);
        if (len < 1e-6) return onBelt;
        const halfDiagonal = STATION_BOX.size * 0.69;
        const push = halfDiagonal + ISO_STATION_GAP;
        return { x: onBelt.x + (dx / len) * push, y: onBelt.y + (dy / len) * push };
    }

    return {
        x: onBelt.x - Math.sign(onBelt.x || 1) * STATION_BOX.inset,
        y: onBelt.y - Math.sign(onBelt.y || 1) * STATION_BOX.inset,
    };
}

/** 工作台列表，按 STATION_CONTACTS 的顺序。 */
export let STATION_LAYOUT: readonly { role: StationRole; center: Point }[] = STATION_CONTACTS.map((c) => ({
    role: c.role,
    center: stationCenter(c.role),
}));

/** 某个台的第 index 个工作区中心。单槽台就落在台面正中。 */
export function stationSlotCenter(role: StationRole, index: number, capacity?: number): Point {
    const base = stationCenter(role);
    const count = capacity ?? STATION_SLOT_CAPACITY[role];
    const dx = count <= 1 ? 0 : (index - (count - 1) / 2) * STATION_SLOT.offset * 2;
    return { x: base.x + dx, y: base.y + STATION_SLOT.liftY };
}

/** 命中的工作区，没有命中返回 null。 */
export function stationSlotAt(x: number, y: number): { role: StationRole; index: number } | null {
    for (const layout of STATION_LAYOUT) {
        const capacity = STATION_SLOT_CAPACITY[layout.role];
        for (let index = 0; index < capacity; index++) {
            const c = stationSlotCenter(layout.role, index, capacity);
            const dx = x - c.x;
            const dy = y - c.y;
            if (dx * dx + dy * dy <= STATION_SLOT.hitRadius * STATION_SLOT.hitRadius) return { role: layout.role, index };
        }
    }
    return null;
}

/** 料槽里第 index 个格子的中心：count 个等宽排在台面下方正中。 */
export function stationStockCenter(role: StationRole, index: number, count: number): Point {
    const base = stationCenter(role);
    const total = count * STATION_STOCK.chipWidth + Math.max(0, count - 1) * STATION_STOCK.gap;
    return {
        x: base.x - total / 2 + STATION_STOCK.chipWidth / 2 + index * (STATION_STOCK.chipWidth + STATION_STOCK.gap),
        y: base.y + STATION_STOCK.y,
    };
}

/**
 * 某张台存取区的采样点。segments 取偶数，中间那个采样点正好落在带子的四角接触点上，
 * 折线会贴着方形的两个边画过去，不会切角。
 */
export function stationZonePoints(role: StationRole, segments = mode === 'iso' ? 18 : 8): Point[] {
    const contact = STATION_CONTACTS.find((c) => c.role === role);
    const phase = contact ? contact.phase : 0.125;
    const from = phase - STATION_ZONE_HALF;
    const span = STATION_ZONE_HALF * 2;
    return Array.from({ length: segments + 1 }, (_, i) => beltPoint(from + (span * i) / segments));
}

export function cardCenter(index: number, count: number): Point {
    return { x: (index - (count - 1) / 2) * (CARD.width + CARD.gap), y: CARD.y };
}

/** 小料槽按钮宽度：count 个槽均分一行，最宽不超过 maxWidth。 */
export function pantryButtonWidth(count: number): number {
    const slots = Math.max(1, Math.min(count, PANTRY.maxSlots));
    const rowWidth = PANTRY.right - PANTRY.left;
    return Math.min(PANTRY.maxWidth, (rowWidth - (slots - 1) * PANTRY.gap) / slots);
}

/** 小料槽从左边界开始向右排列。 */
export function pantryCenter(index: number, count: number): Point {
    const width = pantryButtonWidth(count);
    return { x: PANTRY.left + width / 2 + index * (width + PANTRY.gap), y: PANTRY.y };
}

/** 命中的小料槽下标，没有命中返回 -1。 */
export function pantryIndexAt(x: number, y: number, count: number): number {
    const width = pantryButtonWidth(count);
    for (let i = 0; i < count && i < PANTRY.maxSlots; i++) {
        const c = pantryCenter(i, count);
        if (inRect(c.x, c.y, width, PANTRY.height, x, y, 4)) return i;
    }
    return -1;
}

/** 容器槽中心。index 0 是碗，1 是碟。 */
export function containerCenter(index: number): Point {
    const x = PANTRY.containerX[index] ?? PANTRY.containerX[0];
    return { x, y: PANTRY.y };
}

/** 命中的容器槽下标，没有命中返回 -1。 */
export function containerIndexAt(x: number, y: number): number {
    for (let i = 0; i < PANTRY.containerX.length; i++) {
        const c = containerCenter(i);
        if (inRect(c.x, c.y, PANTRY.containerWidth, PANTRY.height, x, y, 4)) return i;
    }
    return -1;
}

/** 分类页签的横向中心：对齐小料槽区域，而不是整屏居中。 */
export function tabCenterX(): number {
    return (PANTRY.left + PANTRY.right) / 2;
}

/** 页签宽度：页数多时自动收窄（拆页后最多 5 个页签，150px 会顶出屏幕）。 */
export function tabWidth(count: number): number {
    const tabs = Math.max(1, count);
    const rowWidth = PANTRY.right - PANTRY.left;
    return Math.min(PANTRY.tabWidth, (rowWidth - (tabs - 1) * PANTRY.tabGap) / tabs);
}

/** 页签中心点，按数量等宽排列。 */
export function tabCenter(index: number, count: number): Point {
    const width = tabWidth(count);
    const total = count * width + Math.max(0, count - 1) * PANTRY.tabGap;
    const left = tabCenterX() - total / 2;
    return { x: left + width / 2 + index * (width + PANTRY.tabGap), y: PANTRY.tabY };
}

/** 命中的页签下标，没有命中返回 -1。 */
export function tabIndexAt(x: number, y: number, count: number): number {
    const width = tabWidth(count);
    for (let i = 0; i < count; i++) {
        const c = tabCenter(i, count);
        if (inRect(c.x, c.y, width, PANTRY.tabHeight, x, y, 4)) return i;
    }
    return -1;
}

export function powerUpCenter(index: number): Point {
    const total = POWERUP.count * POWERUP.width + (POWERUP.count - 1) * POWERUP.gap;
    return { x: POWERUP.x - total / 2 + POWERUP.width / 2 + index * (POWERUP.width + POWERUP.gap), y: POWERUP.y };
}

/** 命中的道具按钮下标，没有命中返回 -1。 */
export function powerUpIndexAt(x: number, y: number): number {
    for (let i = 0; i < POWERUP.count; i++) {
        const c = powerUpCenter(i);
        if (inRect(c.x, c.y, POWERUP.width, POWERUP.height, x, y)) return i;
    }
    return -1;
}

export function isBinHit(x: number, y: number): boolean {
    return inRect(BIN.x, BIN.y, BIN.size, BIN.size, x, y);
}

/** 拖动松手点是不是落在垃圾桶上（比图标外扩一圈，手抖也能丢进去）。 */
export function isBinDropHit(x: number, y: number): boolean {
    return inRect(BIN.x, BIN.y, BIN.size + BIN_DROP_PAD.x * 2, BIN.size + BIN_DROP_PAD.y * 2, x, y);
}

export function isPauseButtonHit(x: number, y: number): boolean {
    return inRect(PAUSE_BUTTON.x, PAUSE_BUTTON.y, PAUSE_BUTTON.width, PAUSE_BUTTON.height, x, y, 6);
}

/** 按钮宽度：count 个按钮平分弹窗内宽。 */
export function modalButtonWidth(count: number): number {
    return (MODAL.width - MODAL.padding * 2 - (count - 1) * MODAL.buttonGap) / count;
}

/** 弹窗底部按钮的中心点（居中弹窗坐标系）。 */
export function modalButtonCenters(count: number): Point[] {
    const innerWidth = MODAL.width - MODAL.padding * 2;
    const width = modalButtonWidth(count);
    const y = -MODAL.height / 2 + MODAL.buttonBottom + MODAL.buttonHeight / 2;
    return Array.from({ length: count }, (_, i) => ({
        x: -innerWidth / 2 + width / 2 + i * (width + MODAL.buttonGap),
        y,
    }));
}

/** 命中的弹窗按钮下标，没有命中返回 -1。 */
export function modalButtonAt(x: number, y: number, count: number): number {
    const width = modalButtonWidth(count);
    const centers = modalButtonCenters(count);
    for (let i = 0; i < count; i++) {
        if (inRect(centers[i].x, centers[i].y, width, MODAL.buttonHeight, x, y)) return i;
    }
    return -1;
}

/** 两个端口在屏幕上的位置（投料口在下边中点，出餐口在上边中点）。 */
export let PORT_POINTS = {
    input: beltPoint(PORT.input),
    output: beltPoint(PORT.output),
};

/**
 * 切换布局模式，并把所有「跟着模式走」的派生常量重算一遍。
 *
 * 之所以要重算而不是每次现算：`STATION_LAYOUT` / `PORT_POINTS` / `STATION_BOX` 这类
 * 值被表现层当成常量读，每个绘制方法里都算一遍既慢又容易漏。场景切换时设一次即可。
 */
export function setLayoutMode(next: LayoutMode): void {
    if (next === mode) return;
    mode = next;
    applyLayoutMode();
}

export function layoutMode(): LayoutMode {
    return mode;
}

/** 等距下工作台整体缩到 82%（170/208），火候环同步收窄，否则会顶出台面。 */
function applyLayoutMode(): void {
    if (mode === 'iso') {
        STATION_BOX = { size: 170, inset: 85, radius: 18 };
        STATION_SLOT = {
            lap1: { inner: 15, outer: 21 },
            lap2: { inner: 25, outer: 31 },
            offset: 37,
            liftY: 4,
            titleY: 64,
            nameY: -44,
            hitRadius: 33,
        };
        STATION_STOCK = { chipWidth: 32, chipHeight: 16, gap: 3, y: -66, max: 4 };
    } else {
        STATION_BOX = { size: 208, inset: 104, radius: 22 };
        STATION_SLOT = {
            lap1: { inner: 20, outer: 28 },
            lap2: { inner: 33, outer: 41 },
            offset: 48,
            liftY: 6,
            titleY: 82,
            nameY: -58,
            hitRadius: 44,
        };
        STATION_STOCK = { chipWidth: 42, chipHeight: 22, gap: 4, y: -86, max: 4 };
    }

    PORT_POINTS = {
        input: beltPoint(PORT.input),
        output: beltPoint(PORT.output),
    };
    STATION_LAYOUT = STATION_CONTACTS.map((c) => ({ role: c.role, center: stationCenter(c.role) }));
}
