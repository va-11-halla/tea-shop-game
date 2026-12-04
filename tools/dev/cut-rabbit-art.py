"""
把兔子立绘切成可动的分层零件，供 `RabbitActor` 做程序动画。

输入（白底整图，兔子约 330×600）：
    design/art-spec/generated-concepts/chinese_boba_line/isolated_idle_rabbit_original_dir_01.png  脸朝左
    design/art-spec/generated-concepts/chinese_boba_line/isolated_idle_rabbit_original_dir_02.png  脸朝右

输出（512×512 画布，脚底中心统一在 256,460）：
    assets/resources/art/sprites/characters/rabbit/rabbit_face_<left|right>_body.png
    ..._ear_l.png / ..._ear_r.png / ..._arm_r.png

为什么不直接拿整图动：
- 整图只能做「呼吸缩放」，看不出在干活；要抬手、抖耳朵必须把零件拆开单独转。
- 但零件的**导出画布必须一致**，各件才能按同一坐标叠回去 —— 所以下面所有切件都保留整张
  512 画布，只把不要的区域抹透明，运行时不需要再做任何对齐。

用法：
    python tools/dev/cut-rabbit-art.py
    python tools/dev/cut-rabbit-art.py --preview   # 额外输出 4 倍放大的切件示意图
"""

from __future__ import annotations

import argparse
import os
from collections import deque

from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SRC_DIR = os.path.join(ROOT, "design", "art-spec", "generated-concepts", "chinese_boba_line")
OUT_DIR = os.path.join(ROOT, "assets", "resources", "art", "sprites", "characters", "rabbit")

CANVAS = 512
FEET = (256, 460)
BODY_HEIGHT = 380

# 切件定义，都在**源图裁剪后的坐标**里（兔子 bbox 左上为 0,0）。
#
# 耳朵：耳廓是一整块被描边围住的区域，从 `seed` 泛洪、遇描边停，正好取形。
#
# 袖子**切不出来**，别再往回试：袖子和躯干是同一个连通域（肩线没有闭合描边），
# 按多边形硬切之后，被切走的区域只能靠模糊补，补出来是一团雾、还超出身体轮廓，
# 袖子一摆就露馅。要手部动作只能靠美术补分层件或操作姿势图，见 README。
#
# `pivot` = 该件绕哪个点转：耳朵绕耳根，袖子绕肩点。
PARTS = {
    "left": {
        "ear_l": {"seed": (95, 80), "box": (40, 0, 152, 172), "pivot": (98, 150)},
        "ear_r": {"seed": (185, 60), "box": (128, 0, 242, 172), "pivot": (186, 126)},
    },
    "right": {
        "ear_l": {"seed": (95, 70), "box": (40, 0, 152, 172), "pivot": (98, 150)},
        "ear_r": {"seed": (185, 55), "box": (128, 0, 242, 172), "pivot": (186, 126)},
    },
}

SOURCES = {
    "left": "isolated_idle_rabbit_original_dir_01.png",
    "right": "isolated_idle_rabbit_original_dir_02.png",
}

# 描边判定：深棕轮廓线的三通道之和远低于衣料，用它当泛洪的墙。
STROKE_SUM = 330


def cut_white_background(image: Image.Image, tolerance: int = 26) -> Image.Image:
    """从四边泛洪抠掉白底。

    不能用「白色像素全抹掉」：兔子脸和爪子本身接近白色，全局阈值会把身体挖空。
    只抹与画布边缘连通的白色，被轮廓线围住的白色会保留下来。
    """
    image = image.convert("RGBA")
    width, height = image.size
    pixels = image.load()
    seen = bytearray(width * height)
    queue: deque[tuple[int, int]] = deque()

    def is_white(x: int, y: int) -> bool:
        r, g, b, _ = pixels[x, y]
        return r >= 255 - tolerance and g >= 255 - tolerance and b >= 255 - tolerance

    for x in range(width):
        for y in (0, height - 1):
            if is_white(x, y) and not seen[y * width + x]:
                seen[y * width + x] = 1
                queue.append((x, y))
    for y in range(height):
        for x in (0, width - 1):
            if is_white(x, y) and not seen[y * width + x]:
                seen[y * width + x] = 1
                queue.append((x, y))

    while queue:
        x, y = queue.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if 0 <= nx < width and 0 <= ny < height and not seen[ny * width + nx] and is_white(nx, ny):
                seen[ny * width + nx] = 1
                queue.append((nx, ny))

    for y in range(height):
        row = y * width
        for x in range(width):
            if seen[row + x]:
                pixels[x, y] = (255, 255, 255, 0)
    return image


def trim_to_alpha(image: Image.Image) -> Image.Image:
    box = image.getchannel("A").point(lambda value: 255 if value > 12 else 0).getbbox()
    if box is None:
        raise SystemExit("抠图后没有剩下任何像素，检查源图是不是纯白底")
    return image.crop(box)


def normalize(image: Image.Image) -> tuple[Image.Image, float, tuple[int, int]]:
    """把兔子缩到固定高度并摆到统一脚底锚点，返回（画布, 缩放比, 左上角偏移）。"""
    scale = BODY_HEIGHT / image.height
    resized = image.resize((max(1, round(image.width * scale)), BODY_HEIGHT), Image.LANCZOS)
    left = FEET[0] - resized.width // 2
    top = FEET[1] - BODY_HEIGHT
    canvas = Image.new("RGBA", (CANVAS, CANVAS), (255, 255, 255, 0))
    canvas.alpha_composite(resized, (left, top))
    return canvas, scale, (left, top)


def region_mask(
    image: Image.Image,
    seed: tuple[int, int],
    box: tuple[int, int, int, int],
    grow: int = 3,
) -> Image.Image:
    """从 seed 泛洪到描边为止，返回该零件的蒙版（已把边界描边包含进来）。"""
    pixels = image.load()
    left, top, right, bottom = box
    seen: set[tuple[int, int]] = {seed}
    queue: deque[tuple[int, int]] = deque([seed])

    while queue:
        x, y = queue.popleft()
        for nx, ny in ((x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)):
            if not (left <= nx < right and top <= ny < bottom):
                continue
            if (nx, ny) in seen:
                continue
            r, g, b, a = pixels[nx, ny]
            if a < 32 or r + g + b < STROKE_SUM:
                continue
            seen.add((nx, ny))
            queue.append((nx, ny))

    mask = Image.new("L", image.size, 0)
    mask_pixels = mask.load()
    for x, y in seen:
        mask_pixels[x, y] = 255
    # 膨胀几像素，把围住这块的描边一起留住，否则零件会缺一圈轮廓线。
    return mask.filter(ImageFilter.MaxFilter(grow * 2 + 1))


def polygon_mask(
    size: tuple[int, int],
    points: list[tuple[int, int]],
    scale: float,
    offset: tuple[int, int],
) -> Image.Image:
    """把源坐标下的多边形换算到画布并栅格化成蒙版；边缘轻微羽化，转起来不会有锯齿。

    当前没有零件用多边形（耳朵走泛洪），留着给以后补的姿势图切袖子/手臂用。
    """
    left, top = offset
    shape = [(left + x * scale, top + y * scale) for x, y in points]
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).polygon(shape, fill=255)
    return mask.filter(ImageFilter.GaussianBlur(0.6))


def patch_hole(canvas: Image.Image, mask: Image.Image) -> None:
    """把切走的区域用同形蒙版模糊填回去。

    补不成像素级完美，但袖子摆开 ±10° 时露出的是一条窄缝，模糊后的同色布面
    读起来就是「袖子下面的衣服」，而不是白洞。
    """
    blurred = canvas.filter(ImageFilter.GaussianBlur(10))
    canvas.paste(blurred, (0, 0), mask)


def slice_part(canvas: Image.Image, mask: Image.Image) -> Image.Image:
    """保留蒙版内的像素，其余透明；画布尺寸不变，叠回去就是原位置。"""
    part = Image.new("RGBA", canvas.size, (255, 255, 255, 0))
    part.paste(canvas, (0, 0), mask)
    return part


def build(face: str, source_name: str, preview: bool) -> None:
    source = Image.open(os.path.join(SRC_DIR, source_name))
    cut = trim_to_alpha(cut_white_background(source))
    canvas, scale, (left, top) = normalize(cut)
    print(f"[{face}] 源 {source.size} → 兔子 {cut.size} → 画布缩放 {scale:.3f}，左上角 ({left},{top})")

    def to_pivot(spec: dict) -> tuple[float, float]:
        pivot_x, pivot_y = spec["pivot"]
        return (left + pivot_x * scale, top + pivot_y * scale)

    print(f"[{face}] 枢轴（512 画布坐标）")
    body = canvas.copy()
    for name, spec in PARTS[face].items():
        pivot = to_pivot(spec)
        print(f"    {name:6s} ({pivot[0]:.1f}, {pivot[1]:.1f})")

        if "polygon" in spec:
            mask = polygon_mask(canvas.size, spec["polygon"], scale, (left, top))
            part = slice_part(canvas, mask)
            part.save(os.path.join(OUT_DIR, f"rabbit_face_{face}_{name}.png"))
            patch_hole(body, mask)
            if preview:
                clipped = mask.getbbox() or (0, 0, CANVAS, CANVAS)
                part.crop(clipped).resize(
                    ((clipped[2] - clipped[0]) * 4, (clipped[3] - clipped[1]) * 4), Image.NEAREST
                ).save(os.path.join(ROOT, f".probe_{face}_{name}.png"))
            continue

        seed_x, seed_y = spec["seed"]
        box = spec["box"]
        seed = (round(left + seed_x * scale), round(top + seed_y * scale))
        bounds = (
            round(left + box[0] * scale),
            round(top + box[1] * scale),
            round(left + box[2] * scale),
            round(top + box[3] * scale),
        )
        mask = region_mask(canvas, seed, bounds)
        part = slice_part(canvas, mask)
        part.save(os.path.join(OUT_DIR, f"rabbit_face_{face}_{name}.png"))

        if preview:
            clipped = mask.getbbox() or (0, 0, CANVAS, CANVAS)
            part.crop(clipped).resize(
                ((clipped[2] - clipped[0]) * 4, (clipped[3] - clipped[1]) * 4), Image.NEAREST
            ).save(os.path.join(ROOT, f".probe_{face}_{name}.png"))

    body.save(os.path.join(OUT_DIR, f"rabbit_face_{face}_body.png"))
    if preview:
        body.save(os.path.join(ROOT, f".probe_{face}_body.png"))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--preview", action="store_true", help="额外输出放大的切件示意图到项目根目录")
    args = parser.parse_args()

    os.makedirs(OUT_DIR, exist_ok=True)
    for face, source_name in SOURCES.items():
        build(face, source_name, args.preview)
    print(f"\n完成，输出目录：{os.path.relpath(OUT_DIR, ROOT)}")


if __name__ == "__main__":
    main()
