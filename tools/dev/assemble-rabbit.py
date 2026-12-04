"""把拆件图拼回可动角色，输出「装配成品图 + 分层件 + 枢轴表」。

背景：单层立绘切不出手臂（肩线描边不闭合，切走的地方补不回来），所以之前只能做
整体摆动。这次别人给了一版分层拆件图，四张原图对应关系是

    静止版  isolated_idle_rabbit_original_dir_01.png  ←  image-1796385123790-ttdqoa.png
    动作版  isolated_action_rabbit_tongs_02.png       ←  image-1796384682922-2w2qck.png

两套拆件图都是「白底 + 零件分开摆」，所以能按连通域一键分离，再按枢轴摆回原姿势。

坐标约定
--------
* 画布 = 源图尺寸（动作版 1024×1024、静止版 1376×768），原点左上、y 向下。
* `pivot` 是**裁切图的局部坐标**（相对该件自己的左上角），就是旋转中心。
* `at` 是**该枢轴在画布上的位置**。
* `angle` 是顺时针角度（PIL rotate 的反方向，这里统一取负号）。

用法
----
    python tools/dev/assemble-rabbit.py            # 生成成品图 + 分层件
    python tools/dev/assemble-rabbit.py --probe    # 额外标注枢轴点，便于对位
"""

from __future__ import annotations

import argparse
import json
import os
from collections import deque

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# 拆件图放在 source/ 下而不是 generated-concepts/：后者被 .gitignore 排除（86MB 概念稿），
# 换台机器就装配不出来了。source/ 里的版本做过 256 色量化，平涂图肉眼无差。
SRC = os.path.join(ROOT, "design", "art-spec", "source", "character_rabbit")
OUT = os.path.join(ROOT, "assets", "resources", "art", "sprites", "characters", "rabbit")
TMP = os.path.join(ROOT, "temp", "parts")

SOURCES = {
    "work": "image-1796384682922-2w2qck.png",
    "idle": "image-1796385123790-ttdqoa.png",
}

# 拆件图里零件的落位（按连通域面积从大到小自动命名，见 build() 里的 NAMES）。
# 每项：at = 枢轴在画布上的位置，pivot = 枢轴在裁切图里的局部位置，angle = 初始旋转角。
#
# 枢轴的取法：耳朵取耳根、头取颈根、袖子取肩点、工具取握持点、身体取脚底中线。
# 这些数值是「先按原图关节坐标估、再叠图看偏差」迭代出来的，不是猜的。
RIG = {
    "work": {
        # 身体：脚底中线站在画布 y=930 的地面线上
        "body": {"pivot": (160, 368), "at": (532, 880), "angle": 0.0},
        # 头：颈根压在领口上沿，颈根局部 (120,285)
        "head": {"pivot": (120, 285), "at": (492, 500), "angle": 0.0},
        # 耳朵：耳根在头顶内部 20px 处
        "ear_a": {"pivot": (58, 160), "at": (572, 296), "angle": 10.0},
        "ear_b": {"pivot": (52, 155), "at": (462, 300), "angle": -8.0},
        # 袖子：肩点对齐肩关节，再按原图腕点方向微调
        "arm_b": {"pivot": (150, 22), "at": (506, 468), "angle": 2.0, "scale": 0.82},
        "arm_a": {"pivot": (105, 22), "at": (614, 520), "angle": -6.0, "scale": 0.88},
        # 工具：握持点贴住爪子
        "cloth": {"pivot": (92, 148), "at": (378, 546), "angle": -8.0, "scale": 0.62},
        "tongs": {"pivot": (250, 60), "at": (622, 622), "angle": -14.0, "scale": 0.55},
    },
    "idle": {
        # 静止版：站直、双手垂在身前，没有任何工具
        "body": {"pivot": (135, 288), "at": (655, 672), "angle": 0.0},
        "head": {"pivot": (120, 226), "at": (638, 398), "angle": 0.0},
        "ear_a": {"pivot": (46, 148), "at": (604, 242), "angle": -6.0},
        "ear_b": {"pivot": (46, 146), "at": (690, 228), "angle": 8.0},
        "arm_a": {"pivot": (95, 10), "at": (591, 408), "angle": 0.0, "scale": 0.75},
        "arm_b": {"pivot": (55, 10), "at": (741, 408), "angle": 0.0, "scale": 0.75},
    },
}

# 连通域面积从大到小的名字（动作版 9 件、静止版 6 件）
NAMES = {
    9: ["body", "head", "arm_a", "arm_b", "cloth", "tongs", "ear_a", "ear_b", "stick"],
    6: ["body", "head", "arm_a", "arm_b", "ear_a", "ear_b"],
}

# 绘制顺序：先耳后头（耳根被头压住），身体在头下，袖子在身体上，工具最前
ORDER = ["ear_b", "ear_a", "body", "head", "arm_b", "cloth", "arm_a", "tongs", "stick"]


def cut_white(im: Image.Image, tol: int = 10) -> Image.Image:
    """从四边泛洪抠白底。

    不能按「近白即透明」全局处理 —— 兔脸、爪子本身就是近白色，全局阈值会把身体挖空。
    只删和画布边界连通的白色像素，被描边围住的白色区域自然保留。
    """
    im = im.convert("RGBA")
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    dq: deque[tuple[int, int]] = deque()

    def is_bg(p) -> bool:
        r, g, b, a = p
        return a < 8 or (r >= 255 - tol and g >= 255 - tol and b >= 255 - tol)

    for x in range(w):
        for y in (0, h - 1):
            if is_bg(px[x, y]) and not seen[y * w + x]:
                seen[y * w + x] = 1
                dq.append((x, y))
    for y in range(h):
        for x in (0, w - 1):
            if is_bg(px[x, y]) and not seen[y * w + x]:
                seen[y * w + x] = 1
                dq.append((x, y))
    while dq:
        x, y = dq.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx] and is_bg(px[nx, ny]):
                seen[ny * w + nx] = 1
                dq.append((nx, ny))
    for y in range(h):
        base = y * w
        for x in range(w):
            if seen[base + x]:
                px[x, y] = (255, 255, 255, 0)
    return im


def components(im: Image.Image, min_area: int = 300):
    """按 4 邻接拆连通域，返回 [(面积, bbox)]，面积降序。"""
    w, h = im.size
    px = im.load()
    seen = bytearray(w * h)
    out = []
    for y0 in range(h):
        for x0 in range(w):
            if seen[y0 * w + x0] or px[x0, y0][3] < 16:
                continue
            dq = deque([(x0, y0)])
            seen[y0 * w + x0] = 1
            cells = []
            while dq:
                x, y = dq.popleft()
                cells.append((x, y))
                for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
                    if 0 <= nx < w and 0 <= ny < h and not seen[ny * w + nx] and px[nx, ny][3] >= 16:
                        seen[ny * w + nx] = 1
                        dq.append((nx, ny))
            if len(cells) >= min_area:
                xs = [c[0] for c in cells]
                ys = [c[1] for c in cells]
                out.append((len(cells), (min(xs), min(ys), max(xs), max(ys))))
    out.sort(reverse=True)
    return out


def split_parts(face: str) -> dict[str, Image.Image]:
    """抠白底 + 按连通域裁出每件，返回 {名字: RGBA 裁切图}。"""
    src = os.path.join(SRC, SOURCES[face])
    im = cut_white(Image.open(src))
    comps = components(im)
    names = NAMES.get(len(comps))
    if not names:
        raise SystemExit(f"{face}: 连通域 {len(comps)} 个，没有对应的命名表")
    parts = {}
    for name, (_, box) in zip(names, comps):
        parts[name] = im.crop(box)
    return parts


def compose(
    face: str,
    parts: dict[str, Image.Image],
    canvas_size: tuple[int, int],
    only: str | None = None,
) -> tuple[Image.Image, dict[str, tuple[float, float]]]:
    """按 RIG 把各件旋转、就位、叠起来。

    返回 (成品画布, {件名: 枢轴在画布上的坐标})。
    `only` 只画一件，用于导出分层资源（每件都导出到同一张全幅画布上，
    这样 Cocos 里所有节点 position 相同、只靠 anchor 定位）。
    """
    canvas = Image.new("RGBA", canvas_size, (255, 255, 255, 0))
    pivots: dict[str, tuple[float, float]] = {}
    for name in ORDER:
        if only is not None and name != only:
            continue
        if name not in parts:
            continue
        spec = RIG.get(face, {}).get(name)
        if not spec:
            continue
        piece = parts[name]
        scale = spec.get("scale", 1.0)
        if scale != 1.0:
            piece = piece.resize(
                (max(1, round(piece.width * scale)), max(1, round(piece.height * scale))),
                Image.LANCZOS,
            )
        # 先补一圈透明边再旋转：PIL 的 rotate 不扩画布，袖子绕肩点转 20° 就会把
        # 甩出去的那半截直接裁掉（之前右袖整只消失就是这个原因）。
        pad = round(max(piece.width, piece.height) * 0.8) + 2
        padded = Image.new("RGBA", (piece.width + pad * 2, piece.height + pad * 2), (255, 255, 255, 0))
        padded.alpha_composite(piece, (pad, pad))
        piece = padded

        px = spec["pivot"][0] * scale + pad
        py = spec["pivot"][1] * scale + pad
        angle = spec["angle"]
        if angle:
            piece = piece.rotate(-angle, resample=Image.BICUBIC, center=(px, py))
        left = round(spec["at"][0] - px)
        top = round(spec["at"][1] - py)
        canvas.alpha_composite(piece, (left, top))
        pivots[name] = (spec["at"][0], spec["at"][1])
    return canvas, pivots


# 导出到 Cocos 时用的名字
EXPORT_NAME = {
    "body": "body",
    "head": "head",
    "cloth": "cloth",
    "tongs": "tongs",
}


def export_name(name: str, pivot: tuple[float, float], pivots: dict[str, tuple[float, float]]) -> str:
    """按枢轴在画面上的左右给耳朵/手臂命名。

    不能按 `ear_a`/`arm_a` 这类连通域序号命名 —— 静止版和动作版的面积排序不同，
    同一个 key 在一张图里是左耳、另一张里是右耳，直接映射会左右颠倒。
    """
    if name not in ("ear_a", "ear_b", "arm_a", "arm_b"):
        return EXPORT_NAME.get(name, name)
    prefix = "ear" if name.startswith("ear") else "arm"
    partner = {"ear_a": "ear_b", "ear_b": "ear_a", "arm_a": "arm_b", "arm_b": "arm_a"}[name]
    if partner not in pivots:
        return f"{prefix}_l"
    other = pivots[partner]
    return f"{prefix}_l" if pivot[0] < other[0] else f"{prefix}_r"
POSE_DIR = {"idle": "pose_idle", "work": "pose_hold"}
TARGET_H = 512  # 统一缩放：整只兔子（含耳）高 512 像素


def export(face: str, parts: dict[str, Image.Image], rig: dict) -> dict:
    """导出全幅分层图 + 锚点表。

    所有件导出到**同一块裁切框**（整只兔子的 bbox），所以每张 PNG 尺寸一致、
    坐标天然对齐；Cocos 里把 sprite 的 anchor 设成枢轴比例就能绕关节转。
    """
    flat_canvas, pivots = compose(face, parts, Image.open(os.path.join(SRC, SOURCES[face])).size)
    bbox = flat_canvas.getbbox()
    if not bbox:
        raise SystemExit(f"{face}: 拼装结果是空的")
    ratio = TARGET_H / (bbox[3] - bbox[1])
    out_w = round((bbox[2] - bbox[0]) * ratio)
    out_h = round((bbox[3] - bbox[1]) * ratio)

    dest = os.path.join(OUT, POSE_DIR[face])
    os.makedirs(dest, exist_ok=True)

    layers = []
    for name in ORDER:
        if name not in parts or name not in rig:
            continue
        single, _ = compose(face, parts, flat_canvas.size, only=name)
        single = single.crop(bbox).resize((out_w, out_h), Image.LANCZOS)
        px, py = pivots[name]
        out_name = export_name(name, (px, py), pivots)
        png = f"{out_name}.png"
        single.save(os.path.join(dest, png))

        # 枢轴在统一画布上的位置（左上原点、y 向下）
        ux = (px - bbox[0]) * ratio
        uy = (py - bbox[1]) * ratio
        layers.append(
            {
                "part": out_name,
                "file": f"{POSE_DIR[face]}/{png}",
                # 节点位置与锚点都相对「画布中心、y 向上」，Cocos 拿到直接能用：
                # 节点 position 定位枢轴，anchor 让 sprite 绕枢轴转
                "posX": round(ux - out_w / 2, 2),
                "posY": round(out_h / 2 - uy, 2),
                "anchorX": round(ux / out_w, 4),
                "anchorY": round(1 - uy / out_h, 4),
            }
        )
        print(f"  {out_name:6s} {out_w}×{out_h} pivot=({px:.0f},{py:.0f})")

    return {"size": [out_w, out_h], "layers": layers}


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--probe", action="store_true", help="在成品图上标出各枢轴点")
    args = ap.parse_args()

    os.makedirs(TMP, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)

    rig_doc = {}
    for face, specs in RIG.items():
        parts = split_parts(face)
        src = Image.open(os.path.join(SRC, SOURCES[face]))
        canvas, _ = compose(face, parts, src.size)

        # 成品图（白底，便于肉眼检查）
        flat = Image.new("RGB", canvas.size, (255, 255, 255))
        flat.paste(canvas, (0, 0), canvas)
        flat.save(os.path.join(TMP, f"assembled_{face}.png"))

        # 透明成品 + 分层件
        canvas.save(os.path.join(TMP, f"assembled_{face}_alpha.png"))
        for name, piece in parts.items():
            piece.save(os.path.join(TMP, f"{face}_{name}.png"))

        if args.probe:
            dbg = flat.copy()
            d = ImageDraw.Draw(dbg)
            for name, spec in specs.items():
                x, y = spec["at"]
                d.ellipse([x - 5, y - 5, x + 5, y + 5], outline=(255, 0, 0), width=2)
                d.text((x + 7, y - 5), name, fill=(200, 0, 0))
            dbg.save(os.path.join(TMP, f"assembled_{face}_probe.png"))

        print(f"[{face}] 件数 {len(parts)}，画布 {canvas.size}，导出：")
        rig_doc[face] = export(face, parts, specs)

    with open(os.path.join(OUT, "rabbit_rig.json"), "w", encoding="utf-8", newline="\n") as fp:
        json.dump(rig_doc, fp, ensure_ascii=False, indent=2)
        fp.write("\n")
    print("枢轴表 ->", os.path.join(OUT, "rabbit_rig.json"))


if __name__ == "__main__":
    main()
