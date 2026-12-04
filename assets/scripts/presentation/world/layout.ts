/**
 * 局内界面的几何布局（设计分辨率 1080×1920，原点在画布中心）。
 * 只含数据与命中判断，不依赖引擎，便于用 node --test 直接验证。
 */
import { CONTACT_WINDOW_SLOTS, CONVEYOR_SLOT_COUNT, pointOnSquare, PORT } from '../../domain/conveyor/conveyor';
import { STATION_CONTACTS, STATION_SLOT_CAPACITY, type StationRole } from '../../domain/station/workstation';
import {
    BELT_CENTER,
    ISO_BELT_ART,
    beltPartArtRect,
    beltSplitArtY,
    isoBeltArtPos as rawBeltArtPos,
    isoBeltArtSize as rawBeltArtSize,
} from './beltArt';
import { BELT_OUTER_ROWS, BELT_SEAM_ROWS } from './beltSeams';
import { STATION_ART } from './stationArt';

/**
 * 传送带美术图的摆放参数与坐标换算，定义在 `beltArt.ts`。
 *
 * 这里只是再导出一次，让表现层继续从 `layout` 一个入口拿全部几何 —— 但真正的常量只有
 * 一份，生成分格线表的工具读的也是同一份，不会出现「工具按 A 缩放、运行时按 B 缩放」
 * 这种分格线整体偏移、却看不出是哪一步错的情况。
 */
export { ISO_BELT_ART, artToDesign, designToArt } from './beltArt';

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
 * 等距模式下，料理台的底面菱形与带子外沿之间留的空隙。
 *
 * 台子是按「底面菱形刚好贴住带子」摆的，这个值就是那一点点缝：
 * 完全贴死会在视觉上和带子的白色高光边糊在一起，留太多又像浮在半空。
 * 16 ≈ 带子外沿高光带的宽度。
 */
const ISO_STATION_GAP = 16;

/**
 * 等距模式下料理台的显示缩放（相对 201px 宽的美术原图）。
 *
 * 四台**统一 0.75**：示意图里逐台量出来的值（0.65~0.97）会让炸炉显得大、备料台显得小，
 * 玩家一眼就能看出参差。统一比例后四台是同一档体积，符合「四个料理台大小一致」的要求。
 */
const STATION_ART_SCALE: Readonly<Record<StationRole, number>> = {
    prepare: 0.75,
    stove: 0.75,
    fryer: 0.75,
    boiler: 0.75,
};

/**
 * 等距模式下料理台的**绝对摆位**（设计坐标，未套机型整体缩放）。
 *
 * 由 `示意图顶面中心 - bodyHeight × 0.75` 反推底面中心：
 * - 环外的灶台 / 蒸笼按示意图的顶面中心摆，下半截压在带子后面；
 * - 环内的备料台 / 炸炉把主体收进传送带洞里，只让最下沿落进前片栏杆后面 ——
 *   台子既完整可见，也不会盖住任何带面（用户反馈的「台子遮挡传送带」）。
 */
export const ISO_STATION_TARGETS: Readonly<Partial<Record<StationRole, readonly Point[]>>> = {
    // 灶台：左上，顶面中心取自示意图前一台。
    stove: [{ x: -255.4, y: -80.1 }],
    // 蒸笼：右上。
    boiler: [{ x: 102.7, y: -43.5 }],
    // 炸炉：洞内右侧，主体收进洞口，最下沿被前片栏杆挡住。
    fryer: [{ x: 180.0, y: -303.0 }],
    // 备料台：洞内左侧，主体收进洞口，最下沿被前片栏杆挡住。
    prepare: [{ x: -180.0, y: -299.0 }],
};

/**
 * 每个工序在哪一层：
 * - `far`：压在**整条带子**后面（环外的灶台 / 蒸笼，台脚被远端栏杆挡住）；
 * - `near`：夹在传送带的**后片和前片之间**（环内的备料台 / 炸炉），
 *   台面盖住侧带，台脚再被前片挡住。示意图就是这个层次。
 */
export const STATION_BELT_LAYER: Readonly<Record<StationRole, 'far' | 'near'>> = {
    prepare: 'near',
    fryer: 'near',
    stove: 'far',
    boiler: 'far',
};

/**
 * 世界内容（传送带 + 四张料理台）的整体缩放，1 = 不缩。
 *
 * 只开了 `fitHeight`：细长屏（19.5:9 / 21:9）左右会被裁。带子放大到 0.96 后带体半宽 489，
 * 16:9 的可视半宽 540 装得下；19.5:9 只有 443，21:9 只剩 411，会切到带边。
 *
 * 所以窄屏上把「传送带 + 台子」当一个整体等比缩小：所有坐标本来就以环心为原点算的，
 * 乘一个 k 之后带子、台子、物品、分格线仍然严丝合缝，只是整块小一点。
 * 16:9 及更宽的屏 k = 1，画面和以前完全一样。
 */
let worldScale = 1;

/**
 * 世界内容需要的半宽（设计像素）。
 *
 * 带子按 0.96 放大后，带体本身左右到 ±489 —— 这成了最宽的元素（四张台子最外沿约 ±393）。
 * 留 15px 余量，窄屏不贴死屏幕边。
 *
 * 这个数随带子缩放变：改 `ISO_BELT_ART.scale` 或 `BELT_CENTER` 之后，
 * 先跑 `test/unit/adaptive-layout.test.ts` 看实测外沿，再把常量收进来。
 */
export const WORLD_HALF_WIDTH = 504;

/** 当前的整体缩放。绘制层画线宽、贴图尺寸时也要乘它，否则线会比带子粗。 */
export function worldScaleValue(): number {
    return worldScale;
}

/** 当前可视半宽（设计像素）：台名之类的标注要按它避让屏幕边缘。 */
let viewHalfWidth = 540;

/**
 * 当前可视区的半宽。
 *
 * 默认 540 = 16:9（1080 / 2），也就是「不缩放」时的可视半宽。
 * 只有 `setViewport` 会更新它 —— 单测里直接调 `setWorldScale(k)` 时不改这个值，
 * 于是「只验缩放、不管避让」的用例不会互相污染。
 */
export function visibleHalfWidth(): number {
    return viewHalfWidth;
}

/**
 * 按可视宽度同时定下「可视半宽」和「世界缩放」。
 *
 * 运行时每帧比一次可视宽度就够了；预览工具也调它，两边算出来的是同一套数。
 */
export function setViewport(visibleWidth: number): void {
    viewHalfWidth = visibleWidth > 0 ? visibleWidth / 2 : 540;
    setWorldScale(fitWorldScale(visibleWidth));
}

/**
 * 由视口宽度决定缩不缩放。
 *
 * 下限 0.7 对应的可视宽度是 633 设计像素（≈ 1:3 的长宽比），比任何在售竖屏都窄：
 * 低于它才可能真的切边。下限存在的意义是别让一个畸形窗口把画面缩成一粒豆子，
 * 而不是「保证永远不裁」—— 真要保证，这个下限本身就会切掉 8px 的台角。
 */
export function setWorldScale(k: number): void {
    worldScale = Math.max(0.7, Math.min(1, k));
}

/**
 * 把一个标注的中点收进「可视区内、两侧各留 margin」的范围。
 *
 * 台名会比台子还宽（「灶台·本关不用」7 个字 ≈ 171px），窄屏上最边上的那个会顶出屏幕被切掉。
 * 只挪标注、不挪台子 —— 台子必须贴着带子站，那是存取区和槽位判定的前提。
 * 标注比可视区还宽时居中，至少不会一边被切成半个字。
 */
export function clampLabelX(x: number, width: number, margin = 10): number {
    const half = viewHalfWidth;
    const min = -half + width / 2 + margin;
    const max = half - width / 2 - margin;
    if (min > max) return 0;
    return Math.min(Math.max(x, min), max);
}

/**
 * 给定可视宽度（设计像素），算出世界内容需要缩到多少。
 *
 * 只开了 `fitHeight`（高永远 1920），可视宽度 = 1920 × (屏宽/屏高)，于是**屏越窄可视宽度越小**：
 * 16:9 → 1080（半宽 540，富余）、18:9 → 960、19.5:9 → 886（半宽 443，台子最外侧 426.5）、
 * 20:9 → 864、21:9 → 823（半宽 411）、折叠屏外屏更糟。
 * 按 `WORLD_HALF_WIDTH = 444` 算出来的 k 依次是 1 / 1 / 0.998 / 0.973 / 0.927。
 *
 * 所以 16:9 及更宽的屏 k = 1，画面与以前完全一致；只有更窄的屏才整块缩小。
 * 纯函数，单测直接喂宽度验证。
 */
export function fitWorldScale(visibleWidth: number): number {
    if (!(visibleWidth > 0)) return 1;
    return Math.min(1, visibleWidth / 2 / WORLD_HALF_WIDTH);
}

/**
 * 传送带精灵的显示尺寸（已按世界整体缩放）。
 *
 * 这里不再直接转发 `beltArt` 的原始值：带子贴图只创建一次，绘制层每次只是
 * 「读这两个函数、摆一下节点」。如果它们返回原始尺寸，窄屏上就会出现
 * 「台子和物品缩了、带子没缩」——两条坐标链分叉，看起来像台子陷进带子里。
 */
export function isoBeltArtSize(): { width: number; height: number } {
    const size = rawBeltArtSize();
    return { width: size.width * worldScale, height: size.height * worldScale };
}

/** 传送带精灵的位置（已按世界整体缩放，绕环心）。 */
export function isoBeltArtPos(): { x: number; y: number } {
    return scalePoint(rawBeltArtPos());
}

/**
 * 传送带拆成前后两片后，每一片的显示位置与尺寸。
 *
 * 两片共用同一张贴图、按 `beltPartArtRect` 切矩形；这里把「切片中心相对整图中心」
 * 的偏移算出来，窄屏整体缩放时两片仍然严丝合缝地拼回一张图。
 */
export function isoBeltPartLayout(part: 'back' | 'front'): {
    pos: Point;
    size: { width: number; height: number };
} {
    const rect = beltPartArtRect(part);
    const unit = ISO_BELT_ART.scale * worldScale;
    const cut = Math.round(beltSplitArtY());
    const centerArtY = part === 'back' ? cut / 2 : cut + rect.height / 2;
    const offsetY = (ISO_BELT_ART.srcH / 2 - centerArtY) * unit;
    const pos = isoBeltArtPos();
    return {
        pos: { x: pos.x, y: pos.y + offsetY },
        size: { width: rect.width * unit, height: rect.height * unit },
    };
}

/** 绕环心等比缩放一个世界坐标点。 */
function scalePoint(p: Point): Point {
    if (worldScale === 1) return p;
    return { x: p.x * worldScale, y: ISO.cy + (p.y - ISO.cy) * worldScale };
}

/**
 * 把一个「未缩放的原始世界坐标」搬到屏幕上。
 *
 * 给绘制层摆「只创建一次、之后只改位置尺寸」的节点用（传送带贴图就是这种）：
 * 它们的坐标不是每帧从 `beltPointAt` 之类的函数里拿的，得自己过一遍缩放，
 * 否则窄屏下带子会留在原尺寸、台子和物品却缩了。
 */
export function scaleWorldPoint(p: Point): Point {
    return scalePoint(p);
}

/**
 * 每个工序在局内摆几个料理台。
 *
 * 四个工序各一台（用户要求四个料理台视觉上一致，不再给 2 槽台画第二台副本身）。
 * 等距模式的位置来自 `ISO_STATION_TARGETS` 的绝对摆位。
 *
 * 注意：玩法侧每个 role 本来就只有一个 Workstation，这里只是美术副本数。
 */
export const STATION_COUNTS: Readonly<Record<StationRole, number>> = {
    prepare: 1,
    stove: 1,
    fryer: 1,
    boiler: 1,
};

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
 * 等距模式下位置来自 `BELT_SEAM_ROWS`（美术图里 28 条分格线中点）的插值，
 * 但**插值参数是弧长不是缝序号**：相位 = 走过周长的比例，见 `arcCursor`。
 * 早期版本是「相位 → 正交方形 → 等距投影」的解析映射，但那张美术不是严格等距画的，
 * 解析结果和美术总有几像素偏差；换成查表后，物品、端口、存取区、分格线全部落在
 * 美术画的那条中轴上，而且天然跟着设计分辨率等比缩放。相位语义（谁在谁前面、
 * 接触窗口差几格）没有变，变的只是「相位 → 屏幕坐标」这一步。
 */
export function beltPoint(phase: number): Point {
    return beltPointAt(phase, 1);
}

/**
 * 中心线的累积弧长表。
 *
 * 这是「平均切分」的关键：美术画的 28 条缝**不是等距的** —— 四边各 7 条，
 * 但顶点附近有两段只有 19~20 像素，长边上的段是 55~62。如果直接按「缝序号」
 * 去插值相位，14 格就会跟着美术的疏密走：转角处挤成一小格、长边处拉成一大格。
 * 上一版就是这样：14 条线的间距在 82~123 之间，看起来像「转角少了一格」。
 *
 * 改成按弧长取参数后，相位 = 走过周长的比例，14 格每格都是 total / 14 像素，
 * 物品在屏幕上也是匀速的（原来在长边上走得快、转角处慢）。
 */
const ARC = (() => {
    const count = BELT_SEAM_ROWS.length;
    const cum: number[] = [0];
    let total = 0;
    for (let i = 0; i < count; i++) {
        const a = BELT_SEAM_ROWS[i];
        const b = BELT_SEAM_ROWS[(i + 1) % count];
        total += Math.hypot(b[0] - a[0], b[1] - a[1]);
        cum.push(total);
    }
    return { cum, total };
})();

/** 传送带中心线的周长（设计像素）—— 14 格每格就是它的 1/14。 */
export const BELT_CENTER_LENGTH = ARC.total;

/**
 * 相位（沿周长的比例）→ 表内的浮点下标。
 *
 * 用二分查累积弧长，再换算成段内比例。别用 `phase × 28`：那等于假设 28 条缝
 * 在周长上均匀分布，而事实不是（顶点处两段 19px、长边 62px）。
 */
function arcCursor(phase: number): { i0: number; i1: number; f: number } {
    const count = BELT_SEAM_ROWS.length;
    const arc = (((phase % 1) + 1) % 1) * ARC.total;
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

/**
 * 同一条相位、不同半径上的点。radius 以「走道中心线」为 1：
 * - 1.0 是走道中心线（物品、端口、存取区、分格线中点）；
 * - ISO.outerRatio 是带子外沿（工作台按它定位）；
 * - 更小就是往洞里缩。
 *
 * 缩放以环心 (0, ISO.cy) 为中心，所以不管哪个机型、哪张图，整圈都是等比放大缩小。
 */
export function beltPointAt(phase: number, radius: number): Point {
    return scalePoint(beltPointAtRaw(phase, radius));
}

/** 未套整体缩放的版本：内部几何计算用它，避免重复缩放。 */
function beltPointAtRaw(phase: number, radius: number): Point {
    if (mode === 'iso') {
        const { i0, i1, f } = arcCursor(phase);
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
 * 位置由**弧长**决定（见 `arcCursor`），方向取中心线在该处的切向，长度是把美术缝的
 * inner / outer 端点**投影**到这个法向上量出来的 —— 三样都不直接插值端点坐标。
 *
 * 为什么不能直接插值：顶点处相邻两条美术缝的外沿可以差 90°（一条指向后、一条指向侧），
 * 两个端点插值到中间会撞在一起，算出来的线只有 15px，画出来就是「半截线」。
 * 投影到同一个法向上再插值，长度是标量，不会互相抵消。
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

/** 求切向时在相位两侧各取多远（单位：圈，约 3 设计像素）。 */
const SEAM_TANGENT_EPS = 0.002;

/**
 * 相位处的一条分格线。原型模式没有分格线，返回 null。
 */
export function seamSegment(phase: number): SeamGeometry | null {
    if (mode !== 'iso') return null;
    const { i0, i1, f } = arcCursor(phase);
    const a = BELT_SEAM_ROWS[i0];
    const b = BELT_SEAM_ROWS[i1];
    const center = {
        x: a[0] + (b[0] - a[0]) * f,
        y: a[1] + (b[1] - a[1]) * f,
    };

    // 方向：中心线在这一点上的切向，转 90° 得法向。顶点处切向会突变，
    // 差分出来的是「角平分线」，正好是转角处那道缝该有的朝向。
    const before = beltPointAtRaw(phase - SEAM_TANGENT_EPS, 1);
    const after = beltPointAtRaw(phase + SEAM_TANGENT_EPS, 1);
    const tx = after.x - before.x;
    const ty = after.y - before.y;
    const tLen = Math.hypot(tx, ty) || 1;
    let nx = -ty / tLen;
    let ny = tx / tLen;

    // 长度：把美术缝的两个端点投影到法向上，取**区间**，再按 f 插值。
    //
    // 不区分 inner / outer：顶点附近美术那两条缝的命名会翻转（量测时按线段方向定的），
    // 一旦按名字减，区间就变成负的，兜底压成 ±2，一条线只剩 4px。
    // 空间位置上「一个端点在带面内、一个在带面外」总是成立的，取 min / max 不受命名影响。
    const rangeOf = (row: readonly number[]) => {
        const i = (row[2] - row[0]) * nx + (row[3] - row[1]) * ny;
        const o = (row[4] - row[0]) * nx + (row[5] - row[1]) * ny;
        return { lo: Math.min(i, o), hi: Math.max(i, o) };
    };
    let ra = rangeOf(a);
    let rb = rangeOf(b);

    // 法向的正负由切向旋向决定，是随机的 —— 统一成「外沿在正侧」，
    // 否则两端点都在负侧，整条线会画到带面里面去。
    if (ra.lo + rb.lo + ra.hi + rb.hi < 0) {
        nx = -nx;
        ny = -ny;
        ra = { lo: -ra.hi, hi: -ra.lo };
        rb = { lo: -rb.hi, hi: -rb.lo };
    }
    // 顶点处斜切会把某一端投影推过中心，兜一下，别让整条线漂到带面外。
    const innerSpan = Math.min(ra.lo + (rb.lo - ra.lo) * f, -2);
    const outerSpan = Math.max(ra.hi + (rb.hi - ra.hi) * f, 2);

    const rawInner = { x: center.x + nx * innerSpan, y: center.y + ny * innerSpan };
    const rawOuter = { x: center.x + nx * outerSpan, y: center.y + ny * outerSpan };
    const dx = rawOuter.x - rawInner.x;
    const dy = rawOuter.y - rawInner.y;
    // 方向用**未缩放**长度归一化：length 乘了 worldScale，拿它当分母会让 dir 变成非常量长度。
    const rawLen = Math.hypot(dx, dy) || 1;
    return {
        inner: scalePoint(rawInner),
        outer: scalePoint(rawOuter),
        dir: { x: dx / rawLen, y: dy / rawLen },
        normal: { x: -dy / rawLen, y: dx / rawLen },
        length: rawLen * worldScale,
    };
}

/**
 * 工作台中心 = **立方体底面菱形的中心**（不是图片中心，也不是方台中心）。
 *
 * - 原型：从接触点往方形内部收 `inset`，台面贴在带子内侧四角；
 * - 等距：从带子外沿沿径向往外推，推到「底面菱形刚好贴住带子」为止。
 *
 * 等距这一版的关键是**沿径向的菱形边界距离**，不是固定外推量：
 * 立方体是等距画的，底面是个菱形，同一个中心往「左右」方向量到边是 `cubeW/2`，
 * 往「前后」方向量只有 `footprintH/2`（约三分之一）。四个台子朝向不同，
 * 用固定外推量必然有两个台子陷进带子、另外两个浮空 —— 上一版就是栽在这。
 *
 * 菱形沿单位方向 (ux, uy) 的边界距离解 `t·|ux|/a + t·|uy|/b = 1`：
 * `t = 1 / (|ux|/a + |uy|/b)`。
 */
export function stationCenter(role: StationRole): Point {
    return stationCenterAt(role, 0, 1);
}

/**
 * 第 index 个台（同一工序并排放 count 个时）的中心。
 *
 * 并排方向取「接触点处的切线」：沿带子边缘平移，台子之间的缝保持一致，
 * 而且离带子的距离不变 —— 换到法线方向就会一个比一个远，看着像扇形散开。
 */
export function stationCenterAt(role: StationRole, index: number, count: number): Point {
    // 等距模式：按示意图量出来的绝对摆位，多台各有自己的坐标。
    if (mode === 'iso') {
        const targets = ISO_STATION_TARGETS[role];
        const target = targets && (targets[index] ?? targets[targets.length - 1]);
        if (target) return scalePoint(target);
    }

    const rawBase = stationBaseCenter(role);
    if (count <= 1) return scalePoint(rawBase);

    const frame = stationEdgeFrame(role);
    const pitch = STATION_ART[role].cubeW * 1.04;
    const shift = (index - (count - 1) / 2) * pitch;
    // 粗定位在**未缩放**空间里做（轮廓表也是未缩放的），最后再统一缩放。
    const wanted = { x: rawBase.x + frame.tangent.x * shift, y: rawBase.y + frame.tangent.y * shift };

    // 带子在拐角处会转弯，沿切线直着平移会让第二台越走越离开带子。
    // 所以把粗定位的结果**投回带子边缘**：找轮廓上离它最近的相位，再按那个相位的法线摆。
    const phase = nearestOuterPhase(wanted);
    return scalePoint(stationBaseAtPhase(role, phase));
}

/** 轮廓上离 target 最近的相位（粗采样，够用；只在多台并排时调用）。 */
function nearestOuterPhase(target: Point): number {
    let best = 0;
    let bestDist = Infinity;
    const steps = 112;
    for (let i = 0; i < steps; i++) {
        const phase = i / steps;
        const p = beltOuterAt(phase).point;
        const d = (p.x - target.x) ** 2 + (p.y - target.y) ** 2;
        if (d < bestDist) {
            bestDist = d;
            best = phase;
        }
    }
    return best;
}

/**
 * 台子所在位置处的「带边坐标系」：轮廓点、边缘切向（指向相位增大方向）、向外法线。
 *
 * 轮廓与法线都查 `BELT_OUTER_ROWS`（从带子图的 alpha 边界量的），不是拿「走道中心线 × 1.06」估的：
 * 带子是圆角菱形，还有一圈立面，那个比例在边中段偏小、拐角处偏大。
 */
function stationEdgeFrame(role: StationRole, overridePhase?: number): { point: Point; tangent: Point; normal: Point } {
    const phase = overridePhase ?? contactPhase(role);

    if (mode === 'iso') {
        const edge = beltOuterAt(phase);
        // 切向 = 法线转 90°，再按「相位增大方向」定正负。
        let tx = edge.normal.y;
        let ty = -edge.normal.x;
        const ahead = beltOuterAt(phase + 0.01).point;
        if (tx * (ahead.x - edge.point.x) + ty * (ahead.y - edge.point.y) < 0) {
            tx = -tx;
            ty = -ty;
        }
        return { point: edge.point, tangent: { x: tx, y: ty }, normal: edge.normal };
    }

    const point = beltPointAt(phase, ISO.outerRatio);
    return { point, tangent: { x: 1, y: 0 }, normal: { x: 0, y: 1 } };
}

/** 带子外轮廓在相位 phase 处的位置与向外法线（查表插值）。 */
export function beltOuterAt(phase: number): { point: Point; normal: Point } {
    const { i0, i1, f } = arcCursor(phase);
    const a = BELT_OUTER_ROWS[i0];
    const b = BELT_OUTER_ROWS[i1];
    const at = (index: number) => a[index] + (b[index] - a[index]) * f;
    const nx = at(2);
    const ny = at(3);
    const len = Math.hypot(nx, ny) || 1;
    return { point: { x: at(0), y: at(1) }, normal: { x: nx / len, y: ny / len } };
}

/**
 * 单个台（不含并排偏移）的底面中心。
 *
 * 外推方向取**带子边缘的法线**，不是「从环心出发的径向」。
 * 菱形带子的边是四条直线，径向只在四个顶点处才和法线重合；
 * 用径向推，边中段会推过头（台子离带子老远）、拐角处又推不够（台子压上带面）——
 * 上一版四个台子一高一低就是这么来的。
 */
function stationBaseCenter(role: StationRole): Point {
    return stationBaseAtPhase(role, contactPhase(role));
}

/** 接触相位：每个工序和带子哪一段接触，是玩法规则，不是布局参数。 */
function contactPhase(role: StationRole): number {
    const contact = STATION_CONTACTS.find((c) => c.role === role);
    return contact ? contact.phase : 0.125;
}

function stationBaseAtPhase(role: StationRole, phase: number): Point {
    const frame = stationEdgeFrame(role, phase);
    const onBelt = frame.point;

    if (mode === 'iso') {
        const art = STATION_ART[role];
        const halfW = art.cubeW / 2;
        const halfH = art.footprintH / 2;
        // 菱形沿这个法线的边界距离：解 t·|nx|/a + t·|ny|/b = 1。
        const reach = 1 / (Math.abs(frame.normal.x) / halfW + Math.abs(frame.normal.y) / halfH);
        const push = reach + ISO_STATION_GAP;
        return { x: onBelt.x + frame.normal.x * push, y: onBelt.y + frame.normal.y * push };
    }

    return {
        x: onBelt.x - Math.sign(onBelt.x || 1) * STATION_BOX.inset,
        y: onBelt.y - Math.sign(onBelt.y || 1) * STATION_BOX.inset,
    };
}

/** 当前工序的料理台显示缩放：等距模式按示意图的实测值，原型仍 1:1。 */
export function stationArtScale(role: StationRole): number {
    return mode === 'iso' ? STATION_ART_SCALE[role] : 1;
}

/** 顶面中心：火候环画在这里。等距下是底面中心往上抬一个（缩放后的）立方体侧壁高。 */
export function stationTopCenter(role: StationRole): Point {
    const base = stationCenter(role);
    const lift = mode === 'iso' ? STATION_ART[role].bodyHeight * stationArtScale(role) : STATION_SLOT.liftY;
    return { x: base.x, y: base.y + lift * worldScale };
}

/** 第 index 个副本的顶面中心：2 槽 + 2 台的工序会把一个火候环画在每一台上。 */
export function stationTopCenterAt(role: StationRole, index: number): Point {
    const count = Math.max(1, STATION_COUNTS[role] ?? 1);
    const base = stationCenterAt(role, index, count);
    const lift = mode === 'iso' ? STATION_ART[role].bodyHeight * stationArtScale(role) : STATION_SLOT.liftY;
    return { x: base.x, y: base.y + lift * worldScale };
}

/** 环内两台的台名位置：往洞里收，避免名牌压在栏杆上。 */
const ISO_INSIDE_TITLE: Readonly<Partial<Record<StationRole, Point>>> = {
    prepare: { x: -120, y: -162 },
    fryer: { x: 120, y: -162 },
};

/** 台名位置：等距下吊在立方体最高点上方，原型仍按台面内偏移。 */
export function stationTitlePoint(role: StationRole): Point {
    if (mode === 'iso') {
        const inside = ISO_INSIDE_TITLE[role];
        if (inside) return scalePoint(inside);
    }
    const base = stationCenter(role);
    if (mode !== 'iso') return { x: base.x, y: base.y + STATION_SLOT.titleY * worldScale };
    const art = STATION_ART[role];
    const rise = (art.bodyHeight + art.footprintH / 2) * stationArtScale(role) * worldScale + 26;
    const count = Math.max(1, STATION_COUNTS[role] ?? 1);
    if (count <= 1) return { x: base.x, y: base.y + rise };
    // 两台并排时台名挂在两台中间，别只压在其中一台上。
    const peers = stationPlacements().filter((p) => p.role === role);
    return {
        x: peers.reduce((sum, p) => sum + p.center.x, 0) / peers.length,
        y: peers.reduce((sum, p) => sum + p.center.y, 0) / peers.length + rise,
    };
}

/** 精灵节点该摆的位置：把「底面菱形中心」换算成 PNG 中心（锚点在正中，按台子缩放）。 */
export function stationSpritePos(role: StationRole, center: Point): Point {
    const art = STATION_ART[role];
    const s = stationArtScale(role) * worldScale;
    return {
        x: center.x - (art.footX - art.width / 2) * s,
        y: center.y - (art.height / 2 - art.footCenterY) * s,
    };
}

/** 料理台精灵的绘制尺寸（已含台子缩放与机型整体缩放）。 */
export function stationSpriteSize(role: StationRole): { width: number; height: number } {
    const art = STATION_ART[role];
    const s = stationArtScale(role) * worldScale;
    return { width: art.width * s, height: art.height * s };
}

/** 一个要画的台位。同一工序并排时 `count > 1`，`index` 从 0 开始。 */
export interface StationPlacement {
    role: StationRole;
    index: number;
    count: number;
    /** 底面菱形中心。 */
    center: Point;
}

/**
 * 全部要画的台位。位置在等距模式下来自示意图的绝对摆位；
 * 按 y 从高到低排（远的先画），两台并排时前排才会压住后排。
 */
export function stationPlacements(): StationPlacement[] {
    const out: StationPlacement[] = [];
    for (const contact of STATION_CONTACTS) {
        const count = Math.max(1, STATION_COUNTS[contact.role] ?? 1);
        for (let index = 0; index < count; index++) {
            out.push({ role: contact.role, index, count, center: stationCenterAt(contact.role, index, count) });
        }
    }
    return out.sort((a, b) => b.center.y - a.center.y);
}

/** 工作台列表，按 STATION_CONTACTS 的顺序。 */
export let STATION_LAYOUT: readonly { role: StationRole; center: Point }[] = STATION_CONTACTS.map((c) => ({
    role: c.role,
    center: stationCenter(c.role),
}));

/** 某个台的第 index 个工作区中心。单槽台就落在顶面正中；双槽台在顶面上左右分开。 */
export function stationSlotCenter(role: StationRole, index: number, capacity?: number): Point {
    const count = capacity ?? STATION_SLOT_CAPACITY[role];
    const copies = Math.max(1, STATION_COUNTS[role] ?? 1);
    // 2 槽 + 2 台：一个火候环画在每一台上（示意图里两块案板 / 两个炉口各占一台）。
    if (mode === 'iso' && count > 1 && copies === count) return stationTopCenterAt(role, index);

    const base = stationTopCenter(role);
    // 槽位间距按**原始**台面设计：0.75 倍后顶面仍有 150px 宽，两个环放得下；
    // 再乘一次 0.75 会让两个火候环叠在一起。
    const dx = count <= 1 ? 0 : (index - (count - 1) / 2) * STATION_SLOT.offset * 2 * worldScale;
    return { x: base.x + dx, y: base.y };
}

/** 命中的工作区，没有命中返回 null。 */
export function stationSlotAt(x: number, y: number): { role: StationRole; index: number } | null {
    for (const layout of STATION_LAYOUT) {
        const capacity = STATION_SLOT_CAPACITY[layout.role];
        for (let index = 0; index < capacity; index++) {
            const c = stationSlotCenter(layout.role, index, capacity);
            const dx = x - c.x;
            const dy = y - c.y;
            const hit = STATION_SLOT.hitRadius * worldScale;
            if (dx * dx + dy * dy <= hit * hit) return { role: layout.role, index };
        }
    }
    return null;
}

/** 料槽里第 index 个格子的中心：count 个等宽排在台面正中一条。 */
export function stationStockCenter(role: StationRole, index: number, count: number): Point {
    // 双台并排时料槽画在离镜头最近的那台上，否则会被前排台子挡住。
    let base = stationCenter(role);
    const copies = Math.max(1, STATION_COUNTS[role] ?? 1);
    if (mode === 'iso' && copies > 1) {
        const peers = stationPlacements().filter((p) => p.role === role);
        base = peers.reduce((front, p) => (p.center.y < front.center.y ? p : front), peers[0]).center;
    }
    const total = count * STATION_STOCK.chipWidth + Math.max(0, count - 1) * STATION_STOCK.gap;
    // 等距下贴在立方体正面上（台前），原型下仍在方台下方。
    const y =
        mode === 'iso'
            ? base.y + STATION_ART[role].bodyHeight * 0.42 * stationArtScale(role) * worldScale
            : base.y + STATION_STOCK.y * worldScale;
    return {
        x: base.x - total / 2 + STATION_STOCK.chipWidth / 2 + index * (STATION_STOCK.chipWidth + STATION_STOCK.gap),
        y,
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
        // 火候环画在立方体**顶面**（200×122 的菱形）上，必须按菱形收：
        // 双槽时两个环在 ±33，环外径 25 —— 菱形在 |x|=33 处只剩 41 的半高，再大就压到台沿上了。
        // 上一版沿用方台面板的 31，双槽直接甩出台面，看着像两个饼挂在台子外面。
        STATION_SLOT = {
            lap1: { inner: 14, outer: 18 },
            lap2: { inner: 21, outer: 26 },
            offset: 33,
            liftY: 0,
            titleY: 64,
            nameY: -40,
            hitRadius: 33,
        };
        STATION_STOCK = { chipWidth: 30, chipHeight: 15, gap: 3, y: -66, max: 4 };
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
