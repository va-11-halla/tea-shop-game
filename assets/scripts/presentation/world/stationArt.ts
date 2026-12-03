/**
 * 料理台的精灵图与几何量测。**本文件由工具生成，不要手改。**
 *
 * 生成命令：`python tools/dev/cut-station-art.py`
 * 输入：`design/art-spec/generated-concepts/stations/raw/*.jpg`（1024×1024 白底概念图）
 * 输出：`assets/resources/art/sprites/stations/station_<role>.png`（透明底，统一宽 200）
 *
 * 为什么要量这些数而不是拍脑袋定：
 * - `footprintH` 是立方体底面菱形的前后进深。摆台子时要让「菱形边缘」贴着传送带，
 *   不是让「图片中心」贴 —— 用错一个，四个台子就会一边陷进带子里、另一边浮在半空。
 * - `bottomY / footX / footCenterY` 定位「落地点」。精灵锚点在图片正中，
 *   而立方体只有前脚那一小块真正接触地面，不换算就会整体偏下半截。
 * - `bodyHeight` 是底面到顶面的高度，火候环要画在顶面上，就得知道顶面在哪。
 *
 * 单位统一是设计像素（1080×1920），PNG 已按目标宽度缩放好，运行时 1:1 使用。
 */
import type { StationRole } from '../../domain/station/workstation';

export interface StationArt {
    /** 精灵显示宽度（设计像素）。 */
    width: number;
    /** 精灵显示高度（设计像素）。 */
    height: number;
    /** 立方体最宽处的宽度；正常等于 `width` 减掉两侧透明边。 */
    cubeW: number;
    /** 底面菱形的前后进深（屏幕投影）。 */
    footprintH: number;
    /** 底面中心到顶面中心的距离。 */
    bodyHeight: number;
    /** PNG 内「底面菱形中心」的像素坐标（原点左上）。 */
    footX: number;
    footCenterY: number;
}

/** 每个工序对应的美术图（resources 相对路径）。 */
export const STATION_ART_PATH: Readonly<Record<StationRole, string>> = {
    prepare: 'art/sprites/stations/station_prepare',
    stove: 'art/sprites/stations/station_stove',
    fryer: 'art/sprites/stations/station_fryer',
    boiler: 'art/sprites/stations/station_boiler',
};

export const STATION_ART: Readonly<Record<StationRole, StationArt>> = {
    stove: {
        width: 201,
        height: 218,
        cubeW: 200,
        footprintH: 122.0,
        bodyHeight: 92.03,
        footX: 100.3,
        footCenterY: 153.63,
    },
    prepare: {
        width: 201,
        height: 218,
        cubeW: 200,
        footprintH: 122.0,
        bodyHeight: 92.65,
        footX: 100.45,
        footCenterY: 154.25,
    },
    fryer: {
        width: 201,
        height: 229,
        cubeW: 200,
        footprintH: 122.0,
        bodyHeight: 103.37,
        footX: 100.3,
        footCenterY: 164.97,
    },
    boiler: {
        width: 201,
        height: 246,
        cubeW: 200,
        footprintH: 122.0,
        bodyHeight: 120.72,
        footX: 100.61,
        footCenterY: 182.33,
    },
};
