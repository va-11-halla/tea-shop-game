/**
 * 等距场景 1:1 版式预览。
 *
 * 直接引用 `presentation/world/layout.ts` 的真几何（不是另抄一份），把背景、传送带、
 * 分格线、四个工作台、带上的物品画到 1080×1920 的画布上，再用无头 Chrome 截图核版式。
 *
 * 用法：npx tsx tools/dev/preview-iso.ts [t]   →   temp/preview-iso.html
 *       t 是带子时钟（秒），给不同的值就能拍成一串帧看分格线是不是真的在走。
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { STATION_SLOT_CAPACITY, type StationRole } from '../../assets/scripts/domain/station/workstation';
import {
    PANTRY,
    PORT_POINTS,
    STATION_BOX,
    STATION_LAYOUT,
    beltPoint,
    seamSegment,
    isoBeltArtPos,
    isoBeltArtSize,
    setLayoutMode,
    stationSlotCenter,
} from '../../assets/scripts/presentation/world/layout';

const W = 1080;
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

/** 带子时钟（秒）。默认 0，只是为了出静态版式图；传参可做逐帧演示。 */
const CLOCK = Number(process.argv[2] ?? 0) || 0;
const SPEED = 0.07;

const beltPos = isoBeltArtPos();
const beltSize = isoBeltArtSize();

/** 分格线：相位落在「两格之间」，与 WorldView.drawBeltSeams 完全同源。 */
const seams = Array.from({ length: 14 }, (_, slot) => {
    const phase = slot / 14 + 0.5 / 14 + SPEED * CLOCK;
    return seamSegment(phase)!;
});

const data = {
    bgWall: b64('assets/resources/art/scene/bg_wall.jpg', 'image/jpeg'),
    bgFloor: b64('assets/resources/art/scene/bg_floor.jpg', 'image/jpeg'),
    belt: b64('assets/resources/art/scene/belt_iso.png', 'image/png'),
    beltArt: { x: px(beltPos.x), y: py(beltPos.y), w: beltSize.width, h: beltSize.height },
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
        const p = beltPoint(item.slot / 14 + SPEED * CLOCK);
        return { x: px(p.x), y: py(p.y), kind: item.kind };
    }),
    stations: STATION_LAYOUT.map((layout) => ({
        x: px(layout.center.x),
        y: py(layout.center.y),
        size: STATION_BOX.size,
        title: STATION_TITLES[layout.role] ?? layout.role,
        slots: Array.from({ length: STATION_SLOT_CAPACITY[layout.role] }, (_, index) => {
            const c = stationSlotCenter(layout.role, index);
            return { x: px(c.x), y: py(c.y) };
        }),
    })),
    ports: {
        input: { x: px(PORT_POINTS.input.x), y: py(PORT_POINTS.input.y) },
        output: { x: px(PORT_POINTS.output.x), y: py(PORT_POINTS.output.y) },
    },
    /** 底部操作区上沿：版式检查用（工作台不能压到这里）。 */
    pantryTop: py(PANTRY.tabY - PANTRY.tabHeight / 2),
};

const html = `<!doctype html>
<meta charset="utf-8">
<style>html,body{margin:0;background:#111}canvas{display:block}</style>
<canvas id="c" width="${W}" height="${H}"></canvas>
<script>
const D = ${JSON.stringify(data)};
const g = document.getElementById('c').getContext('2d');
function load(src){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src;});}
Promise.all([load(D.bgWall),load(D.bgFloor),load(D.belt)]).then(([wall,floor,belt])=>{
  g.drawImage(wall, 0, 0, 1080, 1200);
  g.drawImage(floor, 0, 1200, 1080, 1200);
  g.drawImage(belt, D.beltArt.x-D.beltArt.w/2, D.beltArt.y-D.beltArt.h/2, D.beltArt.w, D.beltArt.h);

  for(const s of D.seams){
    g.beginPath(); g.moveTo(s.x1,s.y1); g.lineTo(s.x2,s.y2);
    g.lineWidth=2; g.strokeStyle='rgba(74,68,60,0.80)'; g.stroke();
    const o=1.4;
    g.beginPath(); g.moveTo(s.x1+s.nx*o,s.y1+s.ny*o); g.lineTo(s.x2+s.nx*o,s.y2+s.ny*o);
    g.lineWidth=1; g.strokeStyle='rgba(255,250,240,0.47)'; g.stroke();
  }
  const port=(p,c)=>{g.fillStyle=c;g.beginPath();g.roundRect(p.x-52,p.y-15,104,30,12);g.fill();};
  port(D.ports.input,'rgb(120,200,140)');
  port(D.ports.output,'rgb(232,176,92)');

  for(const it of D.items){
    if(it.kind==='ingredient'){
      g.fillStyle='#d6b06c'; g.beginPath(); g.roundRect(it.x-34,it.y-34,68,68,14); g.fill();
      g.lineWidth=2; g.strokeStyle='#967444'; g.stroke();
    }else{
      g.fillStyle='#f2efe8'; g.beginPath(); g.arc(it.x,it.y,44,0,Math.PI*2); g.fill();
      g.lineWidth=3; g.strokeStyle='#b9b0a2'; g.stroke();
    }
  }
  for(const st of D.stations){
    const half=st.size/2;
    g.fillStyle='rgba(38,32,28,0.92)';
    g.beginPath(); g.roundRect(st.x-half, st.y-half, st.size, st.size, 18); g.fill();
    g.strokeStyle='rgba(120,104,86,0.9)'; g.lineWidth=2; g.stroke();
    g.fillStyle='#e8dcc6'; g.font='20px "Microsoft YaHei"'; g.textAlign='center';
    g.fillText(st.title, st.x, st.y-half+16);
    for(const s of st.slots){
      g.beginPath(); g.arc(s.x,s.y,20,0,Math.PI*2); g.fillStyle='#5a4b3c'; g.fill();
      g.beginPath(); g.arc(s.x,s.y,15,0,Math.PI*2); g.fillStyle='#f4f1e8'; g.fill();
    }
  }
  g.fillStyle='rgba(255,0,0,0.35)';
  g.fillRect(0, D.pantryTop, 1080, 4);
  window.__ready = true;
});
</script>`;

mkdirSync('temp', { recursive: true });
const out = resolve(process.cwd(), 'temp/preview-iso.html');
writeFileSync(out, html, 'utf8');
console.log(out);
