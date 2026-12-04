#!/usr/bin/env python3
"""重出 `design/art-spec/` 里的两张传送带成品图。

    python tools/dev/render-belt-preview.py

产出：
  design/art-spec/scene-iso-belt-preview.png   1:1 的 1080×1920 版式图（t = 0）
  design/art-spec/belt-seams-motion.gif        分格线走一整格的逐帧动图（裁到带子区域）

做法：先让 `tools/dev/preview-iso.ts` 用真几何生成 HTML，再用无头 Chrome 截图，
最后用 PIL 拼成 GIF。几何完全来自 `layout.ts`，所以这两张图和游戏里跑的是同一套坐标。
"""
import os
import shutil
import subprocess
import sys
import tempfile

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"
# preview-iso.ts 的文件名带可视宽度；成品图固定按 16:9（1080 宽）出。
HTML = os.path.join(ROOT, "temp", "preview-iso-1080.html")
SPEC = os.path.join(ROOT, "design", "art-spec")
# Windows 上同时存在 npx（Git Bash 脚本）和 npx.cmd，which("npx") 会先拿到前者，
# cmd.exe 执行不了。优先取 .cmd。
NPX = (shutil.which("npx.cmd") if sys.platform == "win32" else None) or shutil.which("npx") or "npx"

# 带子在图上的区域（1080×1920 画布坐标），做成 GIF 时裁到这里，不然文件太大。
CROP = (250, 820, 1010, 1400)
# 一格 = 1/14 圈；SPEED 是「每秒转多少圈」的系数，和 preview-iso.ts 里保持一致。
FRAMES = 15
CELL_SECONDS = 1.0 / 14 / 0.07


def shoot(clock: float, out: str) -> None:
    subprocess.run([NPX, "tsx", "tools/dev/preview-iso.ts", str(clock)], cwd=ROOT, check=True,
                   stdout=subprocess.DEVNULL, shell=sys.platform == "win32")
    subprocess.run(
        [CHROME, "--headless", "--disable-gpu", "--hide-scrollbars",
         "--window-size=1080,1920", f"--screenshot={out}", "--virtual-time-budget=4000",
         "file:///" + HTML.replace("\\", "/")],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def main() -> int:
    if not os.path.exists(CHROME):
        print(f"找不到 Chrome：{CHROME}", file=sys.stderr)
        return 1
    os.makedirs(SPEC, exist_ok=True)

    tmp = tempfile.mkdtemp(prefix="belt-preview-")
    still = os.path.join(tmp, "frame0.png")
    shoot(0, still)
    Image.open(still).save(os.path.join(SPEC, "scene-iso-belt-preview.png"))
    print("scene-iso-belt-preview.png 已更新（1080×1920）")

    frames = []
    for i in range(FRAMES):
        clock = CELL_SECONDS * i / (FRAMES - 1)
        path = os.path.join(tmp, f"f{i:02d}.png")
        shoot(round(clock, 4), path)
        # 转 128 色调色板再进 GIF：全彩 15 帧会到 3MB 以上，量化后不到 1MB，肉眼看不出差别。
        frames.append(
            Image.open(path).convert("RGB").crop(CROP).convert("P", palette=Image.ADAPTIVE, colors=128)
        )

    gif = os.path.join(SPEC, "belt-seams-motion.gif")
    frames[0].save(gif, save_all=True, append_images=frames[1:], duration=90, loop=0, optimize=True)
    print(f"belt-seams-motion.gif 已更新（{FRAMES} 帧，{frames[0].width}×{frames[0].height}）")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
