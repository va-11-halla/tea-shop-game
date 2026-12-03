/**
 * 等距传送带：美术图的摆放参数 + 美术像素 ⇄ 设计坐标的换算。
 *
 * 单独拆一个文件，是为了让「生成分格线表的工具」和「运行时的布局」读同一份常量。
 * 之前两边各写一份 `0.72 / 695.7 / 355.9`，只要有人改了缩放或重画了美术，
 * 分格线就会整体偏掉 —— 而画面看起来只是「线歪了」，很难查到根因。
 *
 * 这里只有数据与纯函数：不依赖引擎，也不 import 其它模块（避免和 `layout` 成环）。
 *
 * 坐标系约定：
 * - **设计坐标**：1080×1920，原点在画布中心，y 轴向上；
 * - **美术像素**：图内像素，原点在左上角，y 轴向下。
 */

/**
 * 传送带环心在设计坐标里的位置。
 *
 * 这个环心有两个用途：一是摆图（走道中心线必须落在它上面），
 * 二是当所有「半径缩放」的原点 —— 物品、工作台、存取区、分格线都以它为中心等比放大，
 * 所以换机型时整圈一起缩放，不会有谁相对谁跑偏。
 *
 * `y = -219`：按示意图的构图，带子整体压到画面下半部（环心约在屏高 60% 处），
 * 上方留出墙面与货架，下方留出前景地面。改这里必须重跑
 * `npx tsx tools/dev/extract-belt-seams.ts`，分格线表是拿它换算的。
 */
export const BELT_CENTER = { x: 0, y: -219 } as const;

/**
 * 等距传送带图的摆放参数。
 *
 * 图是 1376×768（带体 1018×637，四周留透明边给立面和投影）。摆放不看外框，
 * 只看「图内走道中心线在哪」—— 那个点（`pivotX / pivotY`）必须落在 `BELT_CENTER`。
 */
export const ISO_BELT_ART = {
    /** 美术图原始像素尺寸。 */
    srcW: 1376,
    srcH: 768,
    /** 美术像素 → 游戏像素的显示缩放。0.96 = 带体宽度约占屏宽 90%，与示意图的构图一致。 */
    scale: 0.96,
    /** 图内走道中心线的位置（美术像素，左上角为原点）。 */
    pivotX: 695.7,
    pivotY: 355.9,
} as const;

/**
 * 场景里传送带精灵的显示尺寸（设计坐标）。
 *
 * 宽高都由同一张图按同一个 `scale` 算出来，所以长宽比天然等于原图（1376:768），
 * 放到任何分辨率下都不会被拉扁。
 */
export function isoBeltArtSize(): { width: number; height: number } {
    return { width: ISO_BELT_ART.srcW * ISO_BELT_ART.scale, height: ISO_BELT_ART.srcH * ISO_BELT_ART.scale };
}

/**
 * 精灵节点该摆在哪：让图内的走道中心线正好落在 `BELT_CENTER`。
 *
 * 精灵锚点在中心，所以要从「图的中心」倒算：图心与走道中心线在图内差了多少像素，
 * 乘上缩放就是设计坐标里的偏移。
 */
export function isoBeltArtPos(): { x: number; y: number } {
    const a = ISO_BELT_ART;
    return {
        x: BELT_CENTER.x - (a.pivotX - a.srcW / 2) * a.scale,
        y: BELT_CENTER.y + (a.pivotY - a.srcH / 2) * a.scale,
    };
}

/** 图内像素 → 设计坐标。和 `designToArt` 互为逆运算。 */
export function artToDesign(artX: number, artY: number): { x: number; y: number } {
    const a = ISO_BELT_ART;
    return {
        x: BELT_CENTER.x + (artX - a.pivotX) * a.scale,
        y: BELT_CENTER.y - (artY - a.pivotY) * a.scale,
    };
}

/** 设计坐标 → 图内像素。分格线表是拿它反推出来的，所以线一定落在图上画的那个位置。 */
export function designToArt(x: number, y: number): { x: number; y: number } {
    const a = ISO_BELT_ART;
    return {
        x: a.pivotX + (x - BELT_CENTER.x) / a.scale,
        y: a.pivotY - (y - BELT_CENTER.y) / a.scale,
    };
}

/**
 * 传送带贴图的前后分界线（设计坐标 y）。
 *
 * 带子要拆成「后片 / 台子 / 前片」三层：后片（远端栏杆 + 侧带的上半）在台子后面，
 * 前片（近端栏杆 + 侧带的下半）在台子前面。分界线定在 -330：
 * - 比备料台 / 炸炉的台面低，台子能盖住侧带（示意图里就是台子压住带子）；
 * - 又高于台脚，台子的最下沿仍然会被前片挡住，读起来还是「坐在环里」。
 */
export const BELT_SPLIT_Y = -330;

/** 分界线在贴图里是第几行（美术像素，原点左上）。 */
export function beltSplitArtY(): number {
    return designToArt(0, BELT_SPLIT_Y).y;
}

/** 贴图前后两片在纹理里的矩形（美术像素，原点左下 —— Cocos 的 SpriteFrame.rect 约定）。 */
export function beltPartArtRect(part: 'back' | 'front'): { x: number; y: number; width: number; height: number } {
    const cut = Math.round(beltSplitArtY());
    const width = ISO_BELT_ART.srcW;
    const height = ISO_BELT_ART.srcH;
    // 图内 y 向下；Cocos 纹理坐标 y 向上，所以「上半张」的 rect 从 H-cut 起。
    return part === 'back'
        ? { x: 0, y: height - cut, width, height: cut }
        : { x: 0, y: 0, width, height: height - cut };
}
