/**
 * 等距场景 1:1 版式预览。
 *
 * 直接引用 `presentation/world/layout.ts` 的真几何（不是另抄一份），把背景、传送带、
 * 分格线、四个工作台、带上的物品画到 1080×1920 的画布上，再用无头 Chrome 截图核版式。
 *
 * 用法：npx tsx tools/dev/preview-iso.ts [t] [可视宽度]   →   temp/preview-iso-<宽>.html
 *       t 是带子时钟（秒），给不同的值就能拍成一串帧看分格线是不是真的在走；
 *       可视宽度模拟不同机型：只开 fitHeight 时高永远 1920，宽 = 1920 × 宽高比
 *       （16:9 → 1080、19.5:9 → 886、21:9 → 823），窄屏会自动触发整体缩放。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STATION_SLOT_CAPACITY, type StationRole } from '../../assets/scripts/domain/station/workstation';
import { CONVEYOR_SLOT_COUNT } from '../../assets/scripts/domain/conveyor/conveyor';
import {
    PANTRY,
    PORT_POINTS,
    STATION_BELT_LAYER,
    stationPlacements,
    stationSpritePos,
    stationSpriteSize,
    stationTitlePoint,
    beltPoint,
    seamSegment,
    isoBeltArtPos,
    isoBeltArtSize,
    setLayoutMode,
    stationSlotCenter,
    clampLabelX,
    setViewport,
    worldScaleValue,
} from '../../assets/scripts/presentation/world/layout';
import { BELT_SEAM_STYLE } from '../../assets/scripts/presentation/world/beltStyle';
import { STATION_ART_PATH } from '../../assets/scripts/presentation/world/stationArt';
import { beltSplitArtY } from '../../assets/scripts/presentation/world/beltArt';

/**
 * 可视宽度（设计像素）。高固定 1920 —— 就是 `fitHeight` 的行为。
 * 不给参数时按 16:9 出图，和以前完全一样。
 */
const W = Math.max(640, Number(process.argv[3] ?? 1080) || 1080);
const H = 1920;
const px = (x: number): number => W / 2 + x;
const py = (y: number): number => H / 2 - y;

const STATION_TITLES: Record<StationRole, string> = {
    prepare: '备料台',
    stove: '灶台',
    fryer: '炸炉',
    boiler: '蒸笼',
};

/** 带上摆几件东西，用来核对「物品是不是坐在格子里」。 */
const DEMO_ITEMS: readonly { slot: number; kind: 'ingredient' | 'pot' }[] = [
    { slot: 0, kind: 'ingredient' },
    { slot: 3, kind: 'ingredient' },
    { slot: 6, kind: 'pot' },
    { slot: 9, kind: 'ingredient' },
];

function b64(path: string, mime: string): string {
    return `data:${mime};base64,${readFileSync(resolve(process.cwd(), path)).toString('base64')}`;
}

setLayoutMode('iso');
// 缩放必须在算几何之前定下来：下面这些常量都是「算一次」的。
setViewport(W);
const K = worldScaleValue();

/** 台名避让屏幕边缘：直接用 layout 里的规则，和运行时同源。 */
const clampTitle = clampLabelX;

/** 带子时钟（秒）。默认 0，只是为了出静态版式图；传参可做逐帧演示。 */
const CLOCK = Number(process.argv[2] ?? 0) || 0;
const SPEED = 0.07;

const beltPos = isoBeltArtPos();
const beltSize = isoBeltArtSize();

/** 传送带前后分界线在画布上的 y（图内美术像素 → 画布像素）。 */
const beltCutY = py(beltPos.y) - beltSize.height / 2 + (beltSplitArtY() / 768) * beltSize.height;

/** 分格线：相位落在「两格之间」，与 WorldView.drawBeltSeams 完全同源。 */
const seams = Array.from({ length: CONVEYOR_SLOT_COUNT }, (_, slot) => {
    const phase = slot / CONVEYOR_SLOT_COUNT + 0.5 / CONVEYOR_SLOT_COUNT + SPEED * CLOCK;
    return seamSegment(phase)!;
});

const data = {
    bgWall: b64('assets/resources/art/scene/bg_wall.jpg', 'image/jpeg'),
    bgFloor: b64('assets/resources/art/scene/bg_floor.jpg', 'image/jpeg'),
    belt: b64('assets/resources/art/scene/belt_iso.png', 'image/png'),
    beltArt: { x: px(beltPos.x), y: py(beltPos.y), w: beltSize.width, h: beltSize.height },
    /** 传送带前后分界线（画布 y）：后片画到这条线，前片从这条线往下画。 */
    beltCutY,
    seams: seams.map((s) => ({
        x1: px(s.inner.x),
        y1: py(s.inner.y),
        x2: px(s.outer.x),
        y2: py(s.outer.y),
        // 高光沿法线偏移（屏幕坐标系里 y 向下，所以法线的 y 取反）。
        nx: s.normal.x,
        ny: -s.normal.y,
    })),
    items: DEMO_ITEMS.map((item) => {
        const p = beltPoint(item.slot / CONVEYOR_SLOT_COUNT + SPEED * CLOCK);
        return { x: px(p.x), y: py(p.y), kind: item.kind };
    }),
    stations: stationPlacements().map((placement) => {
        const pos = stationSpritePos(placement.role, placement.center);
        const size = stationSpriteSize(placement.role);
        const title = stationTitlePoint(placement.role);
        const label = STATION_TITLES[placement.role] ?? placement.role;
        // 和运行时一样按字数估底板宽度，再收进安全区。
        const chipW = (label.length * 21 + 24) * K;
        return {
            role: placement.role,
            // far = 压在整条带子后面；near = 夹在传送带前后两片之间。
            layer: STATION_BELT_LAYER[placement.role],
            x: px(pos.x),
            y: py(pos.y),
            w: size.width,
            h: size.height,
            title: { x: px(clampTitle(title.x, chipW)), y: py(title.y) },
            label,
            slots: (() => {
                const capacity = STATION_SLOT_CAPACITY[placement.role];
                const paired = placement.count > 1 && capacity > 1 && placement.count === capacity;
                const indexes = paired
                    ? placement.index < capacity
                        ? [placement.index]
                        : []
                    : placement.index === 0
                      ? Array.from({ length: capacity }, (_, i) => i)
                      : [];
                return indexes.map((index) => {
                    const c = stationSlotCenter(placement.role, index, capacity);
                    return { x: px(c.x), y: py(c.y) };
                });
            })(),
        };
    }),
    stationArt: Object.fromEntries(
        Object.entries(STATION_ART_PATH).map(([role, path]) => [role, b64(`assets/resources/${path}.png`, 'image/png')]),
    ),
    ports: {
        input: { x: px(PORT_POINTS.input.x), y: py(PORT_POINTS.input.y) },
        output: { x: px(PORT_POINTS.output.x), y: py(PORT_POINTS.output.y) },
    },
    /** 底部操作区上沿：版式检查用（工作台不能压到这里）。 */
    pantryTop: py(PANTRY.tabY - PANTRY.tabHeight / 2),
    seamStyle: BELT_SEAM_STYLE,
    /** 当前整体缩放：预览里的线宽、物品尺寸、环半径都要跟运行时一样乘它。 */
    k: K,
};

const html = `<!doctype html>
<meta charset="utf-8">
<style>html,body{margin:0;background:#111}canvas{display:block}</style>
<canvas id="c" width="${W}" height="${H}"></canvas>
<script>
const D = ${JSON.stringify(data)};
const g = document.getElementById('c').getContext('2d');
function load(src){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src;});}
Promise.all([load(D.bgWall),load(D.bgFloor),load(D.belt),...Object.values(D.stationArt).map(load)]).then(([wall,floor,belt])=>{
  const artImg = (role) => { const i = new Image(); i.src = D.stationArt[role]; return i; };
  const drawStations = (layer) => {
    for(const st of D.stations){
      if(st.layer !== layer) continue;
      const img = artImg(st.role);
      g.drawImage(img, st.x-st.w/2, st.y-st.h/2, st.w, st.h);
    }
  };
  g.drawImage(wall, 0, 0, 1080, 1200);
  g.drawImage(floor, 0, 1200, 1080, 1200);

  const bx = D.beltArt.x-D.beltArt.w/2, by = D.beltArt.y-D.beltArt.h/2;
  // 环外台 → 传送带后片 → 环内台 → 传送带前片（与运行时同一套分层）。
  drawStations('far');
  g.save(); g.beginPath(); g.rect(0, 0, ${W}, D.beltCutY); g.clip();
  g.drawImage(belt, bx, by, D.beltArt.w, D.beltArt.h);
  g.restore();
  drawStations('near');
  g.save(); g.beginPath(); g.rect(0, D.beltCutY, ${W}, ${H}-D.beltCutY); g.clip();
  g.drawImage(belt, bx, by, D.beltArt.w, D.beltArt.h);
  g.restore();

  const port=(p,c)=>{g.fillStyle=c;g.beginPath();g.roundRect(p.x-52*D.k,p.y-15*D.k,104*D.k,30*D.k,12*D.k);g.fill();};
  port(D.ports.input,'rgb(120,200,140)');
  port(D.ports.output,'rgb(232,176,92)');

  // 分格线样式与运行时同源（beltStyle.ts），这里只负责按参数画。
  // 也跟运行时一样最后画：端口色块 / 存取区不该盖住刻痕。
  const S = D.seamStyle;
  const rgba = (c) => 'rgba(' + c[0] + ',' + c[1] + ',' + c[2] + ',' + (c[3] / 255) + ')';
  for(const s of D.seams){
    const line=(d,w,col)=>{
      g.beginPath(); g.moveTo(s.x1+s.nx*d,s.y1+s.ny*d); g.lineTo(s.x2+s.nx*d,s.y2+s.ny*d);
      g.lineWidth=w; g.strokeStyle=rgba(col); g.stroke();
    };
    line(0, S.coreWidth, S.coreColor);
    line(S.rimOffset, S.rimWidth, S.rimColor);
  }

  for(const it of D.items){
    if(it.kind==='ingredient'){
      g.fillStyle='#d6b06c'; g.beginPath(); g.roundRect(it.x-34*D.k,it.y-34*D.k,68*D.k,68*D.k,14*D.k); g.fill();
      g.lineWidth=2*D.k; g.strokeStyle='#967444'; g.stroke();
    }else{
      g.fillStyle='#f2efe8'; g.beginPath(); g.arc(it.x,it.y,44*D.k,0,Math.PI*2); g.fill();
      g.lineWidth=3; g.strokeStyle='#b9b0a2'; g.stroke();
    }
  }
  for(const st of D.stations){
    g.fillStyle='#f6e8d0'; g.font='bold '+(21*D.k)+'px "Microsoft YaHei"'; g.textAlign='center';
    g.lineWidth=4; g.strokeStyle='rgba(40,30,22,0.75)';
    g.strokeText(st.label, st.title.x, st.title.y);
    g.fillText(st.label, st.title.x, st.title.y);
    for(const s of st.slots){
      // 火候环占位：外圈深底 + 内圈浅盘，和运行时的 lap1/lap2 同心。
      g.beginPath(); g.arc(s.x,s.y,31*D.k,0,Math.PI*2); g.fillStyle='#2c2621'; g.fill();
      g.beginPath(); g.arc(s.x,s.y,24*D.k,0,Math.PI*2); g.fillStyle='#3c332b'; g.fill();
      g.beginPath(); g.arc(s.x,s.y,21*D.k,0,Math.PI*2); g.fillStyle='#eeE9E0'; g.fill();
    }
  }
  g.fillStyle='rgba(255,0,0,0.35)';
  g.fillRect(0, D.pantryTop, 1080, 4);
  window.__ready = true;
});
</script>`;

mkdirSync('temp', { recursive: true });
const out = resolve(process.cwd(), `temp/preview-iso-${W}.html`);
writeFileSync(out, html, 'utf8');
console.log(out);
