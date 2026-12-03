/**
 * 局内界面的几何布局（设计分辨率 1080×1920，原点在画布中心）。
 * 只含数据与命中判断，不依赖引擎，便于用 node --test 直接验证。
 */
import { CONTACT_WINDOW_SLOTS, CONVEYOR_SLOT_COUNT, pointOnSquare, PORT } from '../../domain/conveyor/conveyor';
import { STATION_CONTACTS, STATION_SLOT_CAPACITY, type StationRole } from '../../domain/station/workstation';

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
 * 等距传送带的几何：菱形「走道中心线」的半宽与半高，以及相位到菱形的旋转量。
 *
 * 走道半宽 380 / 半高 237 ≈ 1.60，与正式传送带图（外沿 1018×635）的菱形比例一致。
 * `phaseTurn = 0.625` 把相位 0（投料口）转到菱形下顶点 —— 也就是画面正下方、
 * 离玩家最近的位置；相位 0.5（出餐口）随之落到上顶点，靠墙那一侧。
 * 四个工作台因此落在菱形四条边的中点外侧，视觉上仍是「四角」。
 *
 * 注意这两个数描述的是**表面菱形**（美术图里带子的外沿，r = 1）。
 * 东西真正待的那条走道在它内侧，见 ISO.walkRatio。
 */
export const ISO = {
    halfW: 380,
    halfH: 237,
    cy: -120,
    phaseTurn: 0.625,
    /**
     * 走道中心线半径 / 表面菱形半径。
     *
     * 美术图里带面（能放东西的那圈浅灰走道）在外沿之内：贴着 1.0 走，物品会骑在
     * 玻璃挡板上；0.88 时又偏到内侧洞口。0.94 是不会骑到挡板上的那一档。
     *
     * 它并不在带面正中，剩下的偏差由 walkShift 补（见下）。
     */
    walkRatio: 0.94,
    /**
     * 走道圈相对「严格等距」结果的整体偏移（屏幕像素，y 向上为正）。
     *
     * 美术图是照着等距投影画的，但不是严格的等距：把走道圈按「采样点落在浅灰走道上
     * 的比例最高」去拟合美术图，整圈要往右上挪 (4, 12) 才最贴合（0.94 那一圈直接铺
     * 上去只有 57% 的采样点在走道上，挪完 67%）。再加大只会把另一侧推出去，且检查过
     * 旋转自由度（phaseTurn ±0.04）只多 1 个百分点，说明这是平移误差、不是转角误差。
     *
     * 只作用于走道圈（物品、分格线、存取区、端口）；工作台用的是 beltPointAt(r = 1)，
     * 早已按台面单独校准过，不要跟着一起挪。
     */
    walkShift: { x: 4, y: 12 },
} as const;

/**
 * 走道带面沿法线的实际范围（以走道中心线为 0，正方向朝带子外侧）。
 *
 * 量法：在美术图 belt_iso.png 上沿走道法线每 3px 取一个颜色，找出「浅灰带面」这一段。
 * 直边处带面约 -33..+28（宽 60 上下），外侧 +30 之后是白色高光边、再往外是玻璃挡板立面；
 * 内侧 -35 以外就开始看到洞里的地面。四个转角因为带子在等距投影里被压得更开，带面能到 90 宽。
 *
 * 取值按**最窄的直边**定（-30..+26），这样任何相位都不会有半截线压到高光边或玻璃上；
 * 代价是转角处的线比带面略短一点，比「线戳出带子」好接受得多。
 *
 * 为什么不用半径比例：菱形四条边的半径方向和法线差 26°，同一相位的两个半径点连起来
 * 相对走道是斜的，必须用「法线方向偏移」画才真正垂直于走道；转角处法线取两侧切线的
 * 角平分线，正好落成圆角的径向。
 *
 * 早先按 ±20 只有 40px，两边各差 8~10px 没顶到边，看着像浮在带面上的短线；
 * 后来按 ±42 又长过头，两端戳到玻璃挡板上。这两个数字都是错的，别凭感觉改。
 */
export const ISO_SEAM_SPAN = { inner: -30, outer: 26 } as const;

/**
 * 等距模式下传送带图（含烘焙投影）的摆放。
 *
 * 图是 996×635，四周留了透明边给投影，真正的带体是中间 880×549。
 * 摆放时要把这圈留白扣掉，让「带体中心」正好落在 (centerX, centerY)。
 */
export const ISO_BELT_ART = {
    /** 整张图（含投影留白）的尺寸。 */
    width: 996,
    height: 635,
    /** 带体本身的尺寸。 */
    contentW: 880,
    contentH: 549,
    /** 图内左侧 / 上侧的透明留白（烘焙投影占用），摆放时要扣掉。 */
    padLeft: 49,
    padTop: 29,
    centerX: 0,
    centerY: ISO.cy,
} as const;

/** 把 ISO_BELT_ART 换算成「精灵节点该摆在哪」：整图中心相对带体中心的偏移。 */
export function isoBeltArtPos(): { x: number; y: number } {
    const a = ISO_BELT_ART;
    return {
        x: a.centerX + a.width / 2 - (a.padLeft + a.contentW / 2),
        y: a.centerY - a.height / 2 + (a.padTop + a.contentH / 2),
    };
}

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

/**
 * 传送带相位对应的屏幕坐标（走道中心线，也就是物品实际待的那条线）。
 *
 * 等距模式下先给相位加 `phaseTurn`，再把正交方形坐标投影成菱形：
 * `x = (u - v) × halfW / 2`，`y = cy - (u + v) × halfH / 2`。
 * 这是一个整体旋转 + 压扁，不改变沿带子的先后顺序，所以相位逻辑（谁在谁前面、
 * 接触窗口差几格）全部保持原样。
 */
export function beltPoint(phase: number): Point {
    const p = beltPointAt(phase, ISO.walkRatio);
    // 加 walkShift：把这一圈对齐到美术图实际画出来的走道上（见 ISO.walkShift 的注释）。
    // 原型模式是纯代码画的正交方形，没有这个偏差。
    if (mode !== 'iso') return p;
    return { x: p.x + ISO.walkShift.x, y: p.y + ISO.walkShift.y };
}

/**
 * 同一条相位、不同半径上的点。radius 以「表面菱形」为 1：
 * - 1.0 是美术图里带子的外沿（工作台按它定位，走道半径变了台面也不挪）；
 * - ISO.walkRatio 是走道中心线（物品、端口、存取区）；
 * - 再往外 / 往里就是分格线的两个端点。
 */
export function beltPointAt(phase: number, radius: number): Point {
    if (mode === 'iso') {
        const p = pointOnSquare(phase + ISO.phaseTurn, 1);
        return {
            x: ((p.x - p.y) * ISO.halfW * radius) / 2,
            y: ISO.cy - ((p.x + p.y) * ISO.halfH * radius) / 2,
        };
    }
    const p = pointOnSquare(phase, BELT.half);
    return { x: BELT.cx + p.x, y: BELT.cy + p.y };
}

/**
 * 一条分格线的两个端点：以走道中心线上该相位的点为基准，沿法线各撑开一段。
 *
 * 法线由相邻两个相位的连线（切线）旋转 90° 得到，所以线永远垂直于走道，
 * 在菱形边上是横线、在转角上是径向线。原型模式没有分格线，返回 null。
 */
export function seamSegment(phase: number): { inner: Point; outer: Point } | null {
    if (mode !== 'iso') return null;
    const center = beltPoint(phase);
    const before = beltPoint(phase - 0.004);
    const after = beltPoint(phase + 0.004);
    let nx = -(after.y - before.y);
    let ny = after.x - before.x;
    const length = Math.hypot(nx, ny);
    if (length < 1e-6) return null;
    nx /= length;
    ny /= length;
    return {
        inner: { x: center.x + nx * ISO_SEAM_SPAN.inner, y: center.y + ny * ISO_SEAM_SPAN.inner },
        outer: { x: center.x + nx * ISO_SEAM_SPAN.outer, y: center.y + ny * ISO_SEAM_SPAN.outer },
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
    const onBelt = beltPointAt(phase, 1);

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
