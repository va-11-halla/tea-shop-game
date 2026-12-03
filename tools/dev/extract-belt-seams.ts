/**
 * 从美术图生成 `beltSeams.ts` 的分格线数据。
 *
 * 输入：design/art-spec/generated-concepts/chinese_boba_line/isolated_belt_lines_only.png
 *       （只有分格线的独立图层，白底黑线）
 * 输出：assets/scripts/presentation/world/beltSeams.ts
 *
 * 为什么要走这条路：参数化模型（圆角菱形 + 等距投影）再怎么拟合，和这张美术总有
 * 几像素的系统偏差 —— 美术不是严格等距画的。而这些线本身就是美术画的，
 * 直接用它们的坐标，贴合就是定义上成立的：线一定落在带面中轴上、长度一定等于带面宽度。
 *
 * 用法：npx tsx tools/dev/extract-belt-seams.ts
 */
import { writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { artToDesign, BELT_CENTER, ISO_BELT_ART } from '../../assets/scripts/presentation/world/beltArt';

const PIVOT_X = ISO_BELT_ART.pivotX;
const PIVOT_Y = ISO_BELT_ART.pivotY;

const ART = 'design/art-spec/generated-concepts/chinese_boba_line/isolated_belt_lines_only.png';
const BELT_ART = 'assets/resources/art/scene/belt_iso.png';

// 用 python 提取线段（PIL + numpy），比在 TS 里读像素省事。
// 顺便沿每条线的方向往外射线，取带子 alpha 的最后一点当外轮廓。
const py = `
import json
from PIL import Image
import numpy as np
from collections import deque

a = np.array(Image.open(${JSON.stringify(ART)}).convert('L'))
mask = a < 200
H, W = mask.shape
seen = np.zeros_like(mask, dtype=bool)
out = []
for y in range(H):
    for x in range(W):
        if mask[y, x] and not seen[y, x]:
            q = deque([(y, x)]); seen[y, x] = True; pts = []
            while q:
                cy, cx = q.popleft(); pts.append((cx, cy))
                for dy in (-1, 0, 1):
                    for dx in (-1, 0, 1):
                        ny, nx = cy + dy, cx + dx
                        if 0 <= ny < H and 0 <= nx < W and mask[ny, nx] and not seen[ny, nx]:
                            seen[ny, nx] = True; q.append((ny, nx))
            if len(pts) >= 30:
                xs = np.array([p[0] for p in pts], float)
                ys = np.array([p[1] for p in pts], float)
                mx, my = xs.mean(), ys.mean()
                cov = np.cov(np.stack([xs - mx, ys - my]))
                w, v = np.linalg.eigh(cov)
                d = v[:, np.argmax(w)]
                t = (xs - mx) * d[0] + (ys - my) * d[1]
                out.append([mx, my,
                            mx + d[0] * t.min(), my + d[1] * t.min(),
                            mx + d[0] * t.max(), my + d[1] * t.max()])

# 带子 alpha（已经是抠好的透明底 PNG）
belt = np.array(Image.open(${JSON.stringify(BELT_ART)}).convert('RGBA'))[..., 3]
BH, BW = belt.shape

def raycast(mx, my, dx, dy):
    """从带面中点沿射线走，返回最后一个不透明像素。"""
    last = (mx, my)
    t = 0.0
    while t < 420:
        x, y = mx + dx * t, my + dy * t
        xi, yi = int(round(x)), int(round(y))
        if xi < 0 or yi < 0 or xi >= BW or yi >= BH:
            break
        if belt[yi, xi] < 40:
            break
        last = (x, y)
        t += 0.5
    return last

for s in out:
    dx = s[4] - s[2]
    dy = s[5] - s[3]
    n = (dx * dx + dy * dy) ** 0.5 or 1.0
    dx, dy = dx / n, dy / n
    # 主轴的符号是任意的，射线方向必须显式挑「背离环心」的那一头，
    # 否则往洞里走，一出门就撞到内洞的透明区，测出来的「外沿」其实是洞口边。
    # 只影响射线，不改 s[2..5] —— 表里的内/外端点顺序还管着分格线的高光朝向。
    ox, oy = (dx, dy)
    if dx * (s[0] - ${PIVOT_X}) + dy * (s[1] - ${PIVOT_Y}) < 0:
        ox, oy = -dx, -dy
    bx, by = raycast(s[0], s[1], ox, oy)
    # 一并带上「向外的单位法线」= 射线的方向，省得运行时再从点序推一次。
    s.extend([bx, by, ox, oy])

print(json.dumps(out))
`;
const raw = execFileSync('python', ['-c', py], { encoding: 'utf8', maxBuffer: 1 << 26 });
type Seg = [number, number, number, number, number, number, number, number, number, number];
const segs: Seg[] = JSON.parse(raw);

/** 用「从环心出发的角度」排序即可 —— 环是凸的，角度顺序就是沿环顺序。 */
const withAngle = segs.map((s) => {
    const m = artToDesign(s[0], s[1]);
    return { s, m, angle: Math.atan2(m.y - BELT_CENTER.y, m.x - BELT_CENTER.x) };
});
withAngle.sort((a, b) => a.angle - b.angle);

// 相位 0（投料口）要落在画面正下方，即设计坐标里 y 最小（最靠近玩家）的那条线。
let startIndex = 0;
let lowest = Infinity;
for (let i = 0; i < withAngle.length; i++) {
    const p = withAngle[i].m;
    if (p.y < lowest) {
        lowest = p.y;
        startIndex = i;
    }
}
// 从最下方那条起算，并按屏幕顺时针方向排。
const ordered = [...withAngle.slice(startIndex), ...withAngle.slice(0, startIndex)];

const rows = ordered.map(({ s }) => {
    const inner = artToDesign(s[2], s[3]);
    const outer = artToDesign(s[4], s[5]);
    const mid = artToDesign(s[0], s[1]);
    return [mid.x, mid.y, inner.x, inner.y, outer.x, outer.y].map((v) => Number(v.toFixed(2)));
});

/**
 * 外轮廓点：射线的落点 + 该处向外的单位法线。
 * 法线直接取「内端点 → 外端点」的方向，换算到设计坐标时 y 要取反（美术像素 y 向下）。
 */
const outerRows = ordered.map(({ s }) => {
    const p = artToDesign(s[6], s[7]);
    // 法线是「射线方向」而不是「内端点→外端点」：表里内/外端点的先后由 PCA 主轴决定，
    // 有一半的行是反的，拿来当法线会出现朝内的高光。美术像素 y 向下，换算要取反。
    return [p.x, p.y, s[8], -s[9]].map((v) => Number(v.toFixed(3)));
});

const body = `/**
 * 传送带分格线：28 条（美术图里的原始密度），按沿环顺序排列。
 *
 * **这张表是从美术图自动生成的，不要手改**：\`npx tsx tools/dev/extract-belt-seams.ts\`。
 * 数据源是 \`isolated_belt_lines_only.png\`（只有线的独立图层），
 * 每条线记录：中点、内端点、外端点，全部换算成设计坐标（1080×1920，原点在画布中心）。
 *
 * 为什么不再用「圆角菱形 + 等距投影」的解析模型：美术不是严格等距画的，
 * 模型和它总有几像素的系统偏差，表现为「线在带面上偏内/偏外」。而这些线是美术亲手画的，
 * 用它们的坐标，贴合就是定义上成立的 —— 线一定落在带面中轴上、长度一定等于带面宽度，
 * 而且不需要再拟合 cornerRatio / walkRatio 这些参数。
 *
 * 数组顺序：从画面正下方（投料口）起，沿屏幕顺时针。
 */
export interface BeltSeam {
    /** 中点（走道中心线）。 */
    readonly cx: number;
    readonly cy: number;
    /** 内端点。 */
    readonly ix: number;
    readonly iy: number;
    /** 外端点。 */
    readonly ox: number;
    readonly oy: number;
}

/** 每项依次是 cx, cy, ix, iy, ox, oy（紧凑存，减少文件体积）。 */
export const BELT_SEAM_ROWS: readonly (readonly number[])[] = [
${rows.map((r) => `    [${r.join(', ')}],`).join('\n')}
];

/**
 * 带子的**外轮廓**：沿每条分格线方向（内→外）射一条线，取遇到透明前的最后一点。
 *
 * 料理台要贴着带子摆，就必须知道带子真正的边在哪。早期用「走道中心线半径 × 1.06」估，
 * 但带子是圆角菱形、外沿还有一圈立面和挡板，那个比例在边中段偏小、拐角处偏大，
 * 结果四个台子两个压进带子、两个飘在半空。这里直接量美术的 alpha 边界，就没有估的了。
 *
 * 每项依次是 x, y, nx, ny：轮廓点（设计坐标）+ 该处向外的单位法线。
 */
export const BELT_OUTER_ROWS: readonly (readonly number[])[] = [
${outerRows.map((r) => `    [${r.join(', ')}],`).join('\n')}
];
`;
writeFileSync('assets/scripts/presentation/world/beltSeams.ts', body, 'utf8');
console.log(`生成 ${rows.length} 条分格线 → assets/scripts/presentation/world/beltSeams.ts`);
console.log('最下方那条（相位 0 基准）：', rows[0]);
