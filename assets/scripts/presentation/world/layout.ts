/**
 * 局内界面的几何布局（设计分辨率 1080×1920，原点在画布中心）。
 * 只含数据与命中判断，不依赖引擎，便于用 node --test 直接验证。
 */
import { CONTACT_WINDOW_SLOTS, CONVEYOR_SLOT_COUNT, pointOnSquare, PORT } from '../../domain/conveyor/conveyor';
import { STATION_CONTACTS, STATION_SLOT_CAPACITY, type StationRole } from '../../domain/station/workstation';

/** 方形传送带：中心在 (cx, cy)，half 为中心到边的距离，trackWidth 为轨道宽度。 */
export const BELT = { cx: 0, cy: 0, half: 330, trackWidth: 90, slotRadius: 40 };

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
export const STATION_BOX = { size: 208, inset: 104, radius: 22 };

/**
 * 工作台里的一个工作区：两圈同心火候环 + 中间的数字 / √。
 * - 第一圈（内）0→50：绿转橙，料齐了走到中线就是做好；
 * - 第二圈（外）50→100：橙转红，做好没人领就开始焦，满了变焦炭。
 */
export const STATION_SLOT = {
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
export const STATION_STOCK = { chipWidth: 42, chipHeight: 22, gap: 4, y: -86, max: 4 };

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
     * 5 格时槽宽 133px、图标 52px，一行看得清；挤到 9 格槽宽只剩 72px，
     * 图标和工序文字都得缩号，玩家反而点不准。所以小料（topping）9 项拆成 5 + 4 两页。
     */
    maxSlots: 5,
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

/** 传送带相位对应的屏幕坐标。 */
export function beltPoint(phase: number): Point {
    const p = pointOnSquare(phase, BELT.half);
    return { x: BELT.cx + p.x, y: BELT.cy + p.y };
}

/** 工作台中心：从接触相位取带子上的点，再往方框内部收 inset。 */
export function stationCenter(role: StationRole): Point {
    const contact = STATION_CONTACTS.find((c) => c.role === role);
    const phase = contact ? contact.phase : 0.125;
    const onBelt = beltPoint(phase);
    return {
        x: onBelt.x - Math.sign(onBelt.x || 1) * STATION_BOX.inset,
        y: onBelt.y - Math.sign(onBelt.y || 1) * STATION_BOX.inset,
    };
}

/** 工作台列表，按 STATION_CONTACTS 的顺序。 */
export const STATION_LAYOUT: readonly { role: StationRole; center: Point }[] = STATION_CONTACTS.map((c) => ({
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
export function stationZonePoints(role: StationRole, segments = 8): Point[] {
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
export const PORT_POINTS = {
    input: beltPoint(PORT.input),
    output: beltPoint(PORT.output),
};
