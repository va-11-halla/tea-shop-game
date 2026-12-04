"""生成兔子分层动画预览页（自包含 HTML，file:// 直接可看）。

为什么不用 fetch 读枢轴表：`file://` 下 fetch 会被 CORS 挡掉，所以把
`rabbit_rig.json` 内联进 HTML；图仍走相对路径，浏览器可以正常加载。

用法：
    python tools/dev/render-rabbit-preview.py          # 只生成 HTML
    python tools/dev/render-rabbit-preview.py --gif    # 顺带出两张动图
"""

from __future__ import annotations

import argparse
import json
import os
import subprocess

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
RIG = os.path.join(ROOT, "assets", "resources", "art", "sprites", "characters", "rabbit", "rabbit_rig.json")
OUT = os.path.join(ROOT, "design", "art-spec", "rabbit-rig-preview.html")
CHROME = r"C:\Program Files\Google\Chrome\Application\chrome.exe"

TEMPLATE = r"""<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>兔子分层动画预览</title>
<style>
    html, body { margin: 0; padding: 0; background: #2b2118; }
    #stage {
        position: relative; width: 1080px; height: 1920px;
        overflow: hidden; transform-origin: 0 0;
        font-family: "Microsoft YaHei", sans-serif;
    }
    #bg { position: absolute; inset: 0; width: 1080px; height: 1920px; }
    .rabbit { position: absolute; }
    .part {
        position: absolute; background-repeat: no-repeat; background-size: 100% 100%;
        will-change: transform;
    }
    #hud {
        position: absolute; left: 0; right: 0; bottom: 0; padding: 18px 24px 26px;
        background: linear-gradient(to top, rgba(20,14,10,.92), rgba(20,14,10,0));
        color: #f6ece0; display: flex; flex-direction: column; gap: 12px;
    }
    #hud .row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
    #hud button {
        font: inherit; font-size: 22px; padding: 10px 20px; border-radius: 12px;
        border: 1px solid rgba(255,255,255,.28); background: rgba(255,255,255,.1);
        color: #f6ece0; cursor: pointer;
    }
    #hud button.on { background: #c96a3d; border-color: #e08a5c; }
    #hud label { font-size: 21px; opacity: .8; min-width: 64px; }
    #hud input[type=range] { flex: 1; min-width: 200px; }
    .badge { font-size: 20px; opacity: .65; }
    body.zoom #stage { transform: scale(2.0); }
</style>
</head>
<body>
<div id="stage">
    <img id="bg" src="../art-spec/scene-iso-scene-preview.png" alt="">
    <div id="hud">
        <div class="row">
            <label>姿势</label>
            <button data-pose="idle">空手待机</button>
            <button data-pose="hold">手持布夹</button>
            <span class="badge" id="poseInfo"></span>
        </div>
        <div class="row">
            <label>情绪</label>
            <button data-mood="idle">待机</button>
            <button data-mood="busy">干活</button>
            <button data-mood="cheer">完成</button>
            <button data-mood="sour">糊了</button>
        </div>
        <div class="row">
            <label>火候</label>
            <input id="heat" type="range" min="0" max="100" value="0">
            <span class="badge" id="speedInfo">1.00×</span>
        </div>
    </div>
</div>
<script>
const RIG = __RIG__;

// 四只兔子站在四台旁（底图像素坐标，脚底点）
const SPOTS = [
    { x: 338, y: 1036, face: 1 },   // 灶台
    { x: 604, y: 982,  face: -1 },  // 蒸笼台
    { x: 430, y: 1200, face: 1 },   // 备料台
    { x: 540, y: 1146, face: -1 },  // 炸物台
];

const HOLD_ON = { cloth: 'arm_l', tongs: 'arm_r' };
const BASE_DIR = '../../assets/resources/art/sprites/characters/rabbit/';

// 和 RabbitActor.ts 的 MOTION 表一一对应
const MOTION = {
    idle:  { breathAmp: 0.012, breathFreq: 0.42, headAmp: 1.1, headFreq: 0.22,
             earAmp: 3.0, earFreq: 0.35, armAmpL: 1.6, armAmpFreqL: 0.30,
             armAmpR: 1.2, armAmpFreqR: 0.26, lean: 0, bob: 0, bobFreq: 0.42 },
    busy:  { breathAmp: 0.020, breathFreq: 1.10, headAmp: 3.4, headFreq: 1.10,
             earAmp: 9.0, earFreq: 1.50, armAmpL: 7.0, armAmpFreqL: 1.35,
             armAmpR: 6.0, armAmpFreqR: 1.20, lean: 5, bob: 7, bobFreq: 1.10 },
    cheer: { breathAmp: 0.030, breathFreq: 1.60, headAmp: 6.0, headFreq: 1.50,
             earAmp: 14.0, earFreq: 1.60, armAmpL: 5.0, armAmpFreqL: 1.40,
             armAmpR: 5.0, armAmpFreqR: 1.40, lean: -4, bob: 5, bobFreq: 1.50 },
    sour:  { breathAmp: 0.010, breathFreq: 0.24, headAmp: 2.2, headFreq: 0.30,
             earAmp: -16.0, earFreq: 0.25, armAmpL: 1.2, armAmpFreqL: 0.20,
             armAmpR: 1.2, armAmpFreqR: 0.20, lean: -7, bob: -2, bobFreq: 0.24 },
};

const params = new URLSearchParams(location.search);
const state = {
    pose: params.get('pose') || 'hold',
    mood: params.get('mood') || 'idle',
    heat: +(params.get('heat') || 0),
    clock: 0,
};

/** 把一套姿势的分层图搭成 DOM；工具挂到手上（和 Cocos 端同一个结构）。 */
function buildPose(poseKey) {
    const doc = RIG[poseKey];
    const [W, H] = doc.size;
    const root = document.createElement('div');
    root.style.position = 'relative';
    root.style.width = W + 'px';
    root.style.height = H + 'px';

    const made = {};
    for (const l of doc.layers) {
        const el = document.createElement('div');
        el.className = 'part';
        el.style.width = W + 'px';
        el.style.height = H + 'px';
        el.style.backgroundImage = `url(${BASE_DIR}${l.file})`;
        // anchorY 是 Cocos 约定（原点在左下），CSS 从顶部算，所以要翻一次
        el.style.transformOrigin = `${l.anchorX * 100}% ${(1 - l.anchorY) * 100}%`;
        made[l.part] = { el, l };
    }
    const leftOf = (n) => n.l.posX + W / 2 - n.l.anchorX * W;
    const topOf = (n) => H / 2 - n.l.posY - (1 - n.l.anchorY) * H;

    for (const l of doc.layers) {
        const n = made[l.part];
        const host = made[HOLD_ON[l.part]];
        if (host) {
            host.el.appendChild(n.el);
            n.el.style.left = (leftOf(n) - leftOf(host)) + 'px';
            n.el.style.top = (topOf(n) - topOf(host)) + 'px';
        } else {
            root.appendChild(n.el);
            n.el.style.left = leftOf(n) + 'px';
            n.el.style.top = topOf(n) + 'px';
        }
    }
    // 脚底参考点：身体层的枢轴
    const body = made.body;
    return { root, nodes: made, W, H, footX: body.l.posX + W / 2, footY: H / 2 - body.l.posY };
}

/** 一只兔子：容器按「脚底落在站位点」摆放，内部再整体缩放。 */
function makeRabbit(host, spot, scale) {
    const poses = {};
    for (const key of Object.keys(RIG)) {
        const built = buildPose(key);
        built.root.style.position = 'absolute';
        // 朝右的兔子整体水平镜像：scaleX 取负，left 要补偿回 2×footX×scale，
        // 否则脚底会甩到站位点左边去
        const flip = spot.face < 0;
        built.root.style.left = ((flip ? 1 : -1) * built.footX * scale) + 'px';
        built.root.style.top = (-built.footY * scale) + 'px';
        // 缩放原点必须是 root 自己的左上角：root 内部坐标是「未缩放画布」，
        // 写 footX*scale 会让缩放中心落在错误的位置，零件就散开了
        built.root.style.transformOrigin = '0 0';
        built.root.style.transform = `scale(${flip ? -scale : scale}, ${scale})`;
        built.root.style.display = 'none';
        host.appendChild(built.root);
        poses[key] = built;
    }
    host.style.left = (spot.x - 0) + 'px';
    host.style.top = (spot.y - 0) + 'px';
    host.style.width = '0px';
    host.style.height = '0px';
    return { host, poses, spot, scale };
}

const rabbits = [];
{
    const stage = document.getElementById('stage');
    const scale = 176 / 512;   // RABBIT_HEIGHT=176，画布 512 高
    for (const spot of SPOTS) {
        const host = document.createElement('div');
        host.className = 'rabbit';
        stage.insertBefore(host, document.getElementById('hud'));
        rabbits.push(makeRabbit(host, spot, scale));
    }
}

function poseKeyOf(pose) { return pose === 'hold' ? 'work' : 'idle'; }

function applyPose() {
    for (const r of rabbits) {
        const want = poseKeyOf(state.pose);
        for (const [key, built] of Object.entries(r.poses)) {
            built.root.style.display = key === want ? 'block' : 'none';
        }
    }
    document.getElementById('poseInfo').textContent =
        state.pose === 'hold' ? '举着白布 / 夹子（跟随手部）' : '双手垂在身前';
}

let current = { ...MOTION.idle };

function frame(now) {
    const dt = Math.min(0.05, (now - (frame.last || now)) / 1000);
    frame.last = now;
    state.clock += dt * (1 + state.heat / 100 * 0.45);

    const target = MOTION[state.mood];
    for (const k of Object.keys(target)) current[k] += (target[k] - current[k]) * Math.min(1, dt * 6);

    const m = current;
    const t = state.clock;
    const breath = Math.sin(t * m.breathFreq * Math.PI * 2) * 0.5 + 0.5;
    const bob = Math.sin(t * m.bobFreq * Math.PI * 2) * m.bob;
    const headAngle = Math.sin(t * m.headFreq * Math.PI * 2) * m.headAmp;
    const earL = -Math.sin(t * m.earFreq * Math.PI * 2) * m.earAmp;
    const earR = -Math.sin(t * m.earFreq * Math.PI * 2 + 1.15) * m.earAmp;
    const armL = Math.sin(t * m.armAmpFreqL * Math.PI * 2) * m.armAmpL;
    const armR = Math.sin(t * m.armAmpFreqR * Math.PI * 2 + 0.8) * m.armAmpR;

    for (const r of rabbits) {
        const built = r.poses[poseKeyOf(state.pose)];
        const n = built.nodes;
        const set = (name, tf) => { if (n[name]) n[name].el.style.transform = tf; };
        set('body', `translateY(${bob}px) scale(${1 + breath * m.breathAmp * 2}, ${1 + breath * m.breathAmp})`);
        set('head', `rotate(${headAngle}deg)`);
        set('ear_l', `rotate(${earL}deg)`);
        set('ear_r', `rotate(${earR}deg)`);
        set('arm_l', `rotate(${armL}deg)`);
        set('arm_r', `rotate(${armR}deg)`);
        const sgn = r.spot.face < 0 ? -1 : 1;
        built.root.style.transform =
            `scale(${sgn * 176 / 512}, ${176 / 512}) rotate(${sgn * m.lean * 0.35}deg)`;
    }
    document.getElementById('speedInfo').textContent =
        (1 + state.heat / 100 * 0.45).toFixed(2) + '×';
    requestAnimationFrame(frame);
}

document.querySelectorAll('[data-pose]').forEach((btn) => {
    btn.onclick = () => {
        state.pose = btn.dataset.pose;
        document.querySelectorAll('[data-pose]').forEach((b) => b.classList.toggle('on', b === btn));
        applyPose();
    };
});
document.querySelectorAll('[data-mood]').forEach((btn) => {
    btn.onclick = () => {
        state.mood = btn.dataset.mood;
        document.querySelectorAll('[data-mood]').forEach((b) => b.classList.toggle('on', b === btn));
    };
});
document.getElementById('heat').oninput = (e) => { state.heat = +e.target.value; };

// 按钮态跟随 URL 参数，截图脚本靠 `?pose=idle&mood=busy` 指定要拍哪一态
document.querySelector(`[data-pose="${state.pose}"]`)?.classList.add('on');
document.querySelector(`[data-mood="${state.mood}"]`)?.classList.add('on');
document.getElementById('heat').value = state.heat;
applyPose();
requestAnimationFrame(frame);
</script>
</body>
</html>
"""


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--gif", action="store_true", help="顺带截两张动图")
    args = ap.parse_args()

    with open(RIG, encoding="utf-8") as fp:
        rig = json.load(fp)
    html = TEMPLATE.replace("__RIG__", json.dumps(rig, ensure_ascii=False))
    with open(OUT, "w", encoding="utf-8", newline="\n") as fp:
        fp.write(html)
    print("预览页 ->", OUT)

    if args.gif and os.path.exists(CHROME):
        from PIL import Image

        tmp = os.path.join(ROOT, "temp", "rabbit_preview")
        os.makedirs(tmp, exist_ok=True)
        base = "file:///" + OUT.replace(os.sep, "/")
        # 只拍一只兔子：裁掉场景，放大看动作细节
        CROP = (540, 754, 700, 1014)
        SIZE = ((CROP[2] - CROP[0]) * 2, (CROP[3] - CROP[1]) * 2)

        def shot(query: str, budget: int, out: str) -> None:
            subprocess.run(
                [CHROME, "--headless", "--disable-gpu", "--hide-scrollbars",
                 "--window-size=1080,1920", f"--screenshot={out}",
                 f"--virtual-time-budget={budget}", f"{base}?{query}"],
                check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
            )

        for name, query, frames, step, start in (
            ("hold-idle", "pose=hold&mood=idle", 12, 110, 700),
            ("idle-plain", "pose=idle&mood=idle", 12, 110, 700),
            ("hold-busy", "pose=hold&mood=busy&heat=60", 10, 70, 700),
        ):
            imgs = []
            for i in range(frames):
                path = os.path.join(tmp, f"{name}_{i:02d}.png")
                shot(query, start + i * step, path)
                frame = Image.open(path).convert("RGB").crop(CROP).resize(SIZE, Image.LANCZOS)
                # 64 色够用：整张图是平涂国风，颜色本来就少，压下来体积掉一半
                imgs.append(frame.quantize(colors=64, method=Image.MEDIANCUT))
            dst = os.path.join(ROOT, "design", "art-spec", f"rabbit-{name}.gif")
            imgs[0].save(dst, save_all=True, append_images=imgs[1:], duration=int(step),
                         loop=0, optimize=True)
            print(f"动图 -> {dst}  {os.path.getsize(dst) // 1024} KB")

        for name, query in (("hold", "pose=hold&mood=idle"), ("idle", "pose=idle&mood=idle")):
            out = os.path.join(tmp, f"{name}.png")
            shot(query, 900, out)
            print("截屏 ->", out)


if __name__ == "__main__":
    main()
