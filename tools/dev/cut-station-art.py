"""把四张料理台的原始美术切成可直接进引擎的透明 PNG，并输出几何量测。

输入：design/art-spec/generated-concepts/stations/raw/{stove,prepare,fryer,boiler}.jpg
      1024×1024，白底，带一层烘焙好的淡蓝投影。
输出：
  assets/resources/art/sprites/stations/station_<role>.png   透明底，按底部顶点对齐
  design/art-spec/stations-geometry.json                      每张图的量测结果（给代码用）

为什么要脚本：四张图是分别生成的，尺寸/位置各有几像素到几十像素的差异。
手抠一次能用，但下次换图就全对不上了 —— 而错位的表现是「台子浮在半空 / 陷进地里」，
不看代码根本不知道是哪一个常量的锅。

量测口径（全部以「裁剪后的 PNG 像素」为单位，原点左上）：
  width      立方体最宽处的宽度（左右两个顶点之间）
  apexY      顶面最后方顶点（画面最高点）
  bottomY    立方体最低点（前脚落地处）
  footY      底面菱形的前顶点，= bottomY
  footprintH 底面菱形的高（前后方向），按 W/H = 0.61 估
  bodyTopY   底面菱形 + 侧面的分界线：顶面前顶点

用法：python tools/dev/cut-station-art.py
"""

import json
import os
from collections import deque

import numpy as np
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RAW = os.path.join(ROOT, "design", "art-spec", "generated-concepts", "stations", "raw")
OUT = os.path.join(ROOT, "assets", "resources", "art", "sprites", "stations")
GEO = os.path.join(ROOT, "design", "art-spec", "stations-geometry.json")

ROLES = ["stove", "prepare", "fryer", "boiler"]

# 四张图同一批生成，等距比例一致：顶面菱形的高 / 宽。
# 用 stove / prepare / fryer 三张能量准的取中位数（boiler 的水龙头会干扰最宽行判定）。
DIAMOND_RATIO = 0.61

# 输出边长：立方体宽度统一缩放到这个值（设计像素 1080×1920 下约 200）。
TARGET_W = 200


def load_mask(path):
    """返回 (rgb, cube_mask, shadow_mask)。

    白底用「最小通道 < 240」判掉；投影是偏冷的淡蓝灰（b 明显大于 r），单独标出来，
    后面转成半透明，避免在木地板上出现一圈白边。
    """
    rgb = np.array(Image.open(path).convert("RGB")).astype(np.int16)
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    lum = (r + g + b) / 3.0
    not_white = lum < 246
    shadow = not_white & (b - r > 6) & (lum > 110)
    cube = not_white & ~shadow
    return rgb, cube, shadow, lum


def largest_component(mask):
    """只保留最大连通域，去掉 JPEG 噪点和漂浮的小白点。"""
    h, w = mask.shape
    seen = np.zeros_like(mask, dtype=bool)
    best = []
    for y in range(h):
        row = mask[y]
        for x in range(w):
            if not row[x] or seen[y, x]:
                continue
            stack = [(y, x)]
            seen[y, x] = True
            comp = []
            while stack:
                cy, cx = stack.pop()
                comp.append((cy, cx))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < h and 0 <= nx < w and mask[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True
                            stack.append((ny, nx))
            if len(comp) > len(best):
                best = comp
    out = np.zeros_like(mask, dtype=bool)
    for y, x in best:
        out[y, x] = True
    return out


def measure(cube):
    ys, xs = np.where(cube)
    x0, x1, y0, y1 = int(xs.min()), int(xs.max()), int(ys.min()), int(ys.max())
    width = x1 - x0 + 1
    footprint_h = width * DIAMOND_RATIO
    return {
        "bbox": [x0, y0, x1, y1],
        "width": int(width),
        "height": int(y1 - y0 + 1),
        "apexY": int(y0),
        "bottomY": int(y1),
        "footX": int(round((x0 + x1) / 2)),
        "footprintH": round(footprint_h, 2),
        # 底面菱形中心 = 前顶点往画面里退半个菱形高
        "footCenterY": round(y1 - footprint_h / 2, 2),
    }


def cut(role):
    src = os.path.join(RAW, f"{role}.jpg")
    rgb, cube, shadow, lum = load_mask(src)
    cube = largest_component(cube)
    info = measure(cube)

    # 透明底：立方体用硬 alpha（外轮廓是深描边，缩放后不会出白边）
    alpha = cube.astype(np.uint8) * 255

    # 投影：颜色压成暖灰，透明度按「离白有多远」给，这样落在木地板上是阴影不是白斑
    rgba = np.dstack([rgb.astype(np.uint8), alpha])
    shadow_alpha = np.clip((246.0 - lum) / 70.0, 0.0, 1.0) * 165.0
    shade = np.zeros_like(rgba)
    shade[..., 0], shade[..., 1], shade[..., 2] = 74, 62, 50
    shade[..., 3] = np.where(shadow, shadow_alpha, 0).astype(np.uint8)

    # 先合成：阴影在下，立方体在上（立方体不透明像素直接覆盖）
    out = shade
    solid = alpha > 0
    out[solid] = rgba[solid]

    # 裁到立方体 + 阴影的并集，四周留 2px，避免缩放时被切边
    ys, xs = np.where((out[..., 3] > 0))
    x0, x1, y0, y1 = int(xs.min()) - 2, int(xs.max()) + 2, int(ys.min()) - 2, int(ys.max()) + 2
    x0, y0 = max(0, x0), max(0, y0)
    x1, y1 = min(out.shape[1] - 1, x1), min(out.shape[0] - 1, y1)
    crop = out[y0:y1 + 1, x0:x1 + 1]
    info["crop"] = [x0, y0]
    info["cropSize"] = [int(crop.shape[1]), int(crop.shape[0])]

    img = Image.fromarray(crop, "RGBA")
    scale = TARGET_W / info["width"]
    resized = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)
    resized.save(os.path.join(OUT, f"station_{role}.png"))

    # 换算到「输出 PNG 像素」的几何量测：减去裁剪偏移，再乘缩放
    def out_y(v):
        return round((v - y0) * scale, 2)

    info["out"] = {
        "width": resized.width,
        "height": resized.height,
        "scale": round(scale, 4),
        "cubeW": TARGET_W,
        "apexY": out_y(info["apexY"]),
        "bottomY": out_y(info["bottomY"]),
        "footCenterY": out_y(info["footCenterY"]),
        "footX": round((info["footX"] - x0) * scale, 2),
        "footprintH": round(info["footprintH"] * scale, 2),
    }
    print(f"{role}: 源 {info['width']}×{info['height']} → 输出 {resized.width}×{resized.height} "
          f"scale={scale:.3f} 底点 y={info['out']['bottomY']}")
    return info


def main():
    os.makedirs(OUT, exist_ok=True)
    geo = {}
    for role in ROLES:
        geo[role] = cut(role)
    with open(GEO, "w", encoding="utf-8") as f:
        json.dump(geo, f, ensure_ascii=False, indent=2)
    print("写入", GEO)
    write_ts(geo)


TS_HEAD = '''/**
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
'''

TS_TAIL = '''};
'''


def write_ts(geo):
    path = os.path.join(ROOT, "assets", "scripts", "presentation", "world", "stationArt.ts")
    lines = [TS_HEAD]
    for role in ROLES:
        g = geo[role]
        o = g["out"]
        body = o["bottomY"] - (o["apexY"] + o["footprintH"])
        lines.append(
            f"    {role}: {{\n"
            f"        width: {o['width']},\n"
            f"        height: {o['height']},\n"
            f"        cubeW: {o['cubeW']},\n"
            f"        footprintH: {o['footprintH']},\n"
            f"        bodyHeight: {round(body, 2)},\n"
            f"        footX: {o['footX']},\n"
            f"        footCenterY: {round(o['bottomY'] - o['footprintH'] / 2, 2)},\n"
            f"    }},\n"
        )
    lines.append(TS_TAIL)
    with open(path, "w", encoding="utf-8") as f:
        f.write("".join(lines))
    print("写入", path)


if __name__ == "__main__":
    main()
