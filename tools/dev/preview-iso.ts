/**
 * 等距场景 1:1 版式预览。
 *
 * 这一版直接以图 1 作底图（`bg_wall.jpg` 已换成 1080×1920 的完整场景），
 * 在上面按 `isoScene.ts` 的真几何画分格线、端口、物品和四个工作区的火候环占位 ——
 * 传送带形状、料理台样式/位置/比例都与参考图一致，不再用代码拼台子。
 *
 * 用法：npx tsx tools/dev/preview-iso.ts [t] [可视宽度]   →   temp/preview-iso-<宽>.html
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STATION_SLOT_CAPACITY } from '../../assets/scripts/domain/station/workstation';
import { CONVEYOR_SLOT_COUNT } from '../../assets/scripts/domain/conveyor/conveyor';
import { PANTRY } from '../../assets/scripts/presentation/world/layout';
import {
    PORT_POINTS,
    SCENE_BG,
    SEAM_COUNT,
    SEAM_PHASES,
    beltPoint,
    seamSegment,
    stationPlacements,
    stationSlotCenter,
} from '../../assets/scripts/presentation/world/isoScene';
import { BELT_SEAM_STYLE } from '../../assets/scripts/presentation/world/beltStyle';

const W = Math.max(640, Number(process.argv[3] ?? 1080) || 1080);
const H = 1920;
const px = (x: number): number => W / 2 + x;
const py = (y: number): number => H / 2 - y;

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

/** 带子时钟（秒）。默认 0，只是为了出静态版式图；传参可做逐帧演示。 */
const CLOCK = Number(process.argv[2] ?? 0) || 0;
const SPEED = 0.07;

const data = {
    bg: b64('assets/resources/art/scene/bg_wall.jpg', 'image/jpeg'),
    /** 图 1 的 28 条分隔线，按皮带时钟整体移动。 */
    seams: SEAM_PHASES.map((phase) => {
        const s = seamSegment(phase + SPEED * CLOCK);
        return {
            x1: px(s.inner.x),
            y1: py(s.inner.y),
            x2: px(s.outer.x),
            y2: py(s.outer.y),
            nx: s.normal.x,
            ny: -s.normal.y,
        };
    }),
    seamCount: SEAM_COUNT,
    seamStyle: BELT_SEAM_STYLE,
    items: DEMO_ITEMS.map((item) => {
        const p = beltPoint(item.slot / CONVEYOR_SLOT_COUNT + SPEED * CLOCK);
        return { x: px(p.x), y: py(p.y), kind: item.kind };
    }),
    slots: stationPlacements().flatMap((placement) =>
        Array.from({ length: STATION_SLOT_CAPACITY[placement.role] }, (_, index) => {
            const c = stationSlotCenter(placement.role, index);
            return { x: px(c.x), y: py(c.y) };
        }),
    ),
    ports: {
        input: { x: px(PORT_POINTS.input.x), y: py(PORT_POINTS.input.y) },
        output: { x: px(PORT_POINTS.output.x), y: py(PORT_POINTS.output.y) },
    },
    /** 底部操作区上沿：版式检查用。 */
    pantryTop: py(PANTRY.tabY - PANTRY.tabHeight / 2),
    k: 1,
};

const html = `<!doctype html>
<meta charset="utf-8">
<style>html,body{margin:0;background:#111}canvas{display:block}</style>
<canvas id="c" width="${W}" height="${H}"></canvas>
<script>
const D = ${JSON.stringify(data)};
const g = document.getElementById('c').getContext('2d');
function load(src){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src;});}
Promise.all([load(D.bg)]).then(([bg])=>{
  // 场景图 1080 宽，画布可能更窄：居中裁切，和运行时 Canvas 的 fitHeight 一致。
  g.drawImage(bg, (${W} - ${SCENE_BG.width}) / 2, 0, ${SCENE_BG.width}, ${SCENE_BG.height});

  const port=(p,c)=>{g.fillStyle=c;g.beginPath();g.roundRect(p.x-52,p.y-15,104,30,12);g.fill();};
  port(D.ports.input,'rgb(120,200,140)');
  port(D.ports.output,'rgb(232,176,92)');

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
      g.fillStyle='#d6b06c'; g.beginPath(); g.roundRect(it.x-34,it.y-34,68,68,14); g.fill();
      g.lineWidth=2; g.strokeStyle='#967444'; g.stroke();
    }else{
      g.fillStyle='#f2efe8'; g.beginPath(); g.arc(it.x,it.y,44,0,Math.PI*2); g.fill();
      g.lineWidth=3; g.strokeStyle='#b9b0a2'; g.stroke();
    }
  }

  for(const s of D.slots){
    // 火候环占位：外圈深底 + 内圈浅盘，和运行时的 lap1/lap2 同心。
    g.beginPath(); g.arc(s.x,s.y,31,0,Math.PI*2); g.fillStyle='#2c2621'; g.fill();
    g.beginPath(); g.arc(s.x,s.y,24,0,Math.PI*2); g.fillStyle='#3c332b'; g.fill();
    g.beginPath(); g.arc(s.x,s.y,21,0,Math.PI*2); g.fillStyle='#eeE9E0'; g.fill();
  }
  g.fillStyle='rgba(255,0,0,0.35)';
  g.fillRect(0, D.pantryTop, ${W}, 4);
  window.__ready = true;
});
</script>`;

mkdirSync('temp', { recursive: true });
const out = resolve(process.cwd(), `temp/preview-iso-${W}.html`);
writeFileSync(out, html, 'utf8');
console.log(out);
