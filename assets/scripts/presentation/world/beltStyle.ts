/**
 * 传送带分格线的画法（线宽 / 颜色 / 高光偏移）。
 *
 * 为什么单独抽一份：这条线在「运行时」(`WorldView.drawBeltSeams`) 和「版式预览工具」
 * (`tools/dev/preview-iso.ts`) 里各画一遍。之前两边各写一组数字，调完预览好看、
 * 进游戏又变了个样，只能靠截图肉眼比对。现在颜色和线宽只有这一份。
 *
 * 尺寸单位是**设计像素**（1080×1920 坐标系）。设计分辨率只开了 `fitHeight`，
 * 到 750×1334 这类细长小屏上整屏会缩到 0.69 倍，所以「够不够清楚」要按 0.7 倍估：
 * 线宽 3.4 → 小屏上剩 2.3 物理像素。上一版 2.0 就只剩 1.4 像素，
 * 被抗锯齿摊平后整条缝成了一道灰印 —— 这是「看着不明显」的真正原因，不是颜色不够黑。
 *
 * 颜色取「低明度 + 略偏暖」的深褐：
 * - 带面是冷调浅灰玻璃（渲染 luma 约 216），暖褐和它同时拉开明度和色相差；
 * - 美术图自己的轮廓线就是暖褐，缝跟着走才像画在同一张图上；
 * - 不用纯黑 —— 纯黑压在浅灰上像贴了一条电工胶带。
 *
 * 只画两层：深色缝芯 + 单侧沟沿高光。试过再加一圈更宽的暗晕，1:1 下会显得脏，
 * 0.7 倍下也没有明显收益，所以不做。
 */

export interface BeltSeamStyle {
    /** 缝芯线宽（设计像素）。 */
    coreWidth: number;
    /** 缝芯颜色 RGBA。 */
    coreColor: readonly [number, number, number, number];
    /** 沟沿高光线宽。 */
    rimWidth: number;
    /** 沟沿高光颜色 RGBA。 */
    rimColor: readonly [number, number, number, number];
    /** 高光沿法线偏移多少设计像素：刚好落在缝芯外侧，读成「被划开的一道沟」。 */
    rimOffset: number;
}

export const BELT_SEAM_STYLE: BeltSeamStyle = {
    coreWidth: 3.4,
    coreColor: [52, 43, 36, 252],
    rimWidth: 1.3,
    rimColor: [255, 250, 238, 170],
    rimOffset: 2.4,
};
