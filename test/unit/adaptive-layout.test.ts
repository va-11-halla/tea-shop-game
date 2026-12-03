/**
 * 多机型适配：世界整体缩放。
 *
 * 只开了 `fitHeight`，所以高永远是 1920 设计像素，可视宽度 = 1920 × 屏幕宽高比。
 * 屏越窄，可视宽度越小；而贴着传送带往外站的料理台最外侧到 ±443 ——
 * 19.5:9 刚好卡住，21:9 就会被左右切掉台角。
 *
 * 这里的测试守两件事：
 * 1. 常见机型下四张台子都完整落在屏内（切边是最刺眼的适配事故）；
 * 2. 缩放是「整块等比」的：带子、台子、物品之间的相对关系一个像素都没变，
 *    否则会出现「台子缩了、带子没缩」这种怎么看都不对、又很难定位的画面。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    BELT_CENTER_LENGTH,
    ISO_BELT_ART,
    WORLD_HALF_WIDTH,
    clampLabelX,
    fitWorldScale,
    isoBeltArtPos,
    isoBeltArtSize,
    beltPoint,
    seamSegment,
    setLayoutMode,
    setViewport,
    setWorldScale,
    stationCenterAt,
    stationPlacements,
    stationTitlePoint,
    stationSpritePos,
    stationSpriteSize,
    worldScaleValue,
} from '../../assets/scripts/presentation/world/layout';
import { STATION_ART } from '../../assets/scripts/presentation/world/stationArt';
import { CONVEYOR_SLOT_COUNT } from '../../assets/scripts/domain/conveyor/conveyor';

setLayoutMode('iso');

/** 设计高度（fitHeight 保证它不变）。 */
const DESIGN_HEIGHT = 1920;

/**
 * 常见竖屏机型：名、**宽 / 高**（竖屏所以都 < 1）。
 *
 * 这个方向很容易写反：写成高/宽会让可视宽度算出 3000+，所有用例都走 k = 1 空转，
 * 看起来全绿、其实一条都没验到。
 */
const DEVICES: readonly { name: string; ratio: number }[] = [
    { name: '16:9（老机型）', ratio: 9 / 16 },
    { name: '18:9（全面屏）', ratio: 9 / 18 },
    { name: '19.5:9（iPhone 14）', ratio: 9 / 19.5 },
    { name: '20:9（小米 13）', ratio: 9 / 20 },
    { name: '21:9（Xperia）', ratio: 9 / 21 },
    { name: '3:4（iPad 竖屏）', ratio: 3 / 4 },
];

function visibleWidth(ratio: number): number {
    return DESIGN_HEIGHT * ratio;
}

/** 恢复成不缩放，免得状态漏给下一个用例。 */
function resetScale(): void {
    setWorldScale(1);
    setViewport(DESIGN_HEIGHT * (9 / 16));
}

test('可视宽度越窄，缩放系数越小；宽屏不放大', () => {
    assert.equal(fitWorldScale(1080), 1, '16:9 应该完全不缩');
    assert.equal(fitWorldScale(1440), 1, '4:3 更宽，也不该放大');
    assert.ok(fitWorldScale(886) < 1, '19.5:9 需要缩一点');
    assert.ok(fitWorldScale(823) < fitWorldScale(886), '21:9 应该比 19.5:9 缩得更多');
    // 非法输入不能把整块世界干掉。
    assert.equal(fitWorldScale(0), 1);
    assert.equal(fitWorldScale(Number.NaN), 1);
});

test('缩放下限兜住畸形窗口，但不该低到让画面对不上', () => {
    setWorldScale(0.1);
    assert.equal(worldScaleValue(), 0.7);
    setWorldScale(3);
    assert.equal(worldScaleValue(), 1, '再宽的屏也不放大，否则台子会糊');
    resetScale();
});

test('常见机型下四张料理台都完整落在屏内', () => {
    // 先确认这批用例真的走到了缩放的路径：全是 k = 1 的话下面一条都验不到。
    const scaled = DEVICES.filter((d) => fitWorldScale(visibleWidth(d.ratio)) < 1);
    assert.ok(scaled.length >= 3, `这批机型里应该有多台需要缩放，实际只有 ${scaled.length} 台`);

    for (const device of DEVICES) {
        const width = visibleWidth(device.ratio);
        const half = width / 2;
        setWorldScale(fitWorldScale(width));

        for (const placement of stationPlacements()) {
            const center = stationSpritePos(placement.role, placement.center);
            const size = stationSpriteSize(placement.role);
            const left = center.x - size.width / 2;
            const right = center.x + size.width / 2;
            assert.ok(left >= -half, `${device.name} ${placement.role} 左沿 ${left.toFixed(1)} 超出 ${-half}`);
            assert.ok(right <= half, `${device.name} ${placement.role} 右沿 ${right.toFixed(1)} 超出 ${half}`);
        }
        resetScale();
    }
});

test('台子外沿需要的半宽就是 WORLD_HALF_WIDTH 的依据', () => {
    setWorldScale(1);
    let extent = 0;
    for (const placement of stationPlacements()) {
        const center = stationSpritePos(placement.role, placement.center);
        const size = stationSpriteSize(placement.role);
        extent = Math.max(extent, Math.abs(center.x - size.width / 2), Math.abs(center.x + size.width / 2));
    }
    // 常量比实测略大一点留余量；但大太多说明有人改了台子却没同步，窄屏会白缩一圈。
    assert.ok(extent <= WORLD_HALF_WIDTH, `实测外沿 ${extent.toFixed(1)} 超过常量 ${WORLD_HALF_WIDTH}`);
    assert.ok(WORLD_HALF_WIDTH - extent < 20, `余量 ${(WORLD_HALF_WIDTH - extent).toFixed(1)} 偏大，常量该更新了`);
    resetScale();
});

test('分格线端点始终落在传送带贴图范围内（任何缩放）', () => {
    for (const k of [1, 0.91, 0.8, 0.7]) {
        setWorldScale(k);
        const pos = isoBeltArtPos();
        const size = isoBeltArtSize();
        const left = pos.x - size.width / 2;
        const right = pos.x + size.width / 2;
        const bottom = pos.y - size.height / 2;
        const top = pos.y + size.height / 2;

        for (let slot = 0; slot < 14; slot++) {
            const seam = seamSegment(slot / 14 + 0.5 / 14);
            assert.ok(seam);
            for (const point of [seam.inner, seam.outer]) {
                assert.ok(
                    point.x >= left && point.x <= right && point.y >= bottom && point.y <= top,
                    `k=${k} 第 ${slot} 条分格线跑出了贴图：(${point.x.toFixed(1)}, ${point.y.toFixed(1)})`,
                );
            }
        }
        resetScale();
    }
});

test('带子贴图与台子同比例缩放，不会出现「台子缩了带子没缩」', () => {
    setWorldScale(1);
    const fullSize = isoBeltArtSize();
    const fullPos = isoBeltArtPos();

    setWorldScale(0.8);
    const smallSize = isoBeltArtSize();
    const smallPos = isoBeltArtPos();

    assert.ok(Math.abs(smallSize.width / fullSize.width - 0.8) < 1e-9);
    assert.ok(Math.abs(smallSize.height / fullSize.height - 0.8) < 1e-9);
    // 位置绕环心缩：环心自己不动，其余按比例靠近环心。
    assert.ok(Math.abs(smallPos.x - fullPos.x * 0.8) < 1e-6);
    resetScale();
});

test('缩放不动「台子相对带子的位置关系」', () => {
    setWorldScale(1);
    const origin = stationPlacements().map((p) => ({ role: p.role, ...p.center }));

    setWorldScale(0.75);
    const scaled = stationPlacements().map((p) => ({ role: p.role, ...p.center }));

    assert.equal(origin.length, scaled.length);
    for (let i = 0; i < origin.length; i += 1) {
        assert.equal(origin[i].role, scaled[i].role);
        // 台心绕环心等比缩到 0.75（环心的 y 见 STATION_ART 的测量基准）。
        const expectedX = origin[i].x * 0.75;
        assert.ok(Math.abs(scaled[i].x - expectedX) < 1e-6, `${origin[i].role} 的 x 没按比例缩`);
    }
    resetScale();
});

test('四张台子的美术宽度一致，并排时才能真的拼在一起', () => {
    const widths = Object.values(STATION_ART).map((art) => art.cubeW);
    assert.equal(new Set(widths).size, 1, `四张台的 cubeW 不一致：${widths.join(' / ')}`);
    assert.ok(Math.abs(ISO_BELT_ART.scale - 0.72) < 1e-9, '带子图的缩放变了，分格线表要重新生成');
});

test('最外侧的台名会被收进屏内，不会切掉半个字', () => {
    // 最长的一种台名是「备料台·本关不用」7 个字 = 7 × 21 + 24 的底板（见 Workstations）。
    const longNameChip = 7 * 21 + 24;
    for (const device of DEVICES) {
        const width = visibleWidth(device.ratio);
        setViewport(width);
        const half = width / 2;
        const chip = longNameChip * worldScaleValue();

        for (const placement of stationPlacements()) {
            const title = stationTitlePoint(placement.role);
            const x = clampLabelX(title.x, chip);
            assert.ok(
                x - chip / 2 >= -half - 1e-6,
                `${device.name} ${placement.role} 的台名左边被切：${(x - chip / 2).toFixed(1)} < ${(-half).toFixed(0)}`,
            );
            assert.ok(
                x + chip / 2 <= half + 1e-6,
                `${device.name} ${placement.role} 的台名右边被切：${(x + chip / 2).toFixed(1)} > ${half.toFixed(0)}`,
            );
        }
        resetScale();
    }
    // 够宽的时候不该挪动标注，否则台名会和台子对不齐。
    setViewport(1440);
    assert.equal(clampLabelX(300, 171), 300);
    resetScale();
});

test('一个工序摆两台时，两台沿带边并排、都还在原来那一段带子上', () => {
    setViewport(DESIGN_HEIGHT * (9 / 16));
    const center = { x: 0, y: -120 };
    const one = stationCenterAt('stove', 0, 1);
    const left = stationCenterAt('stove', 0, 2);
    const right = stationCenterAt('stove', 1, 2);

    // 间距约等于一个立方体宽 —— 切边对齐才叫「拼在一起」。
    // 不要断言「第二台在右边」：切向方向随所在的边而变，灶台这段边是从右上顶点往右下走，
    // 所以 index 变大的那一台反而在屏幕左边。方向由带子决定，不是固定朝右。
    const pitch = Math.hypot(right.x - left.x, right.y - left.y);
    assert.ok(pitch > 150 && pitch < 260, `两台间距 ${pitch.toFixed(1)} 不像「拼在一起」的间距`);

    // 两台都要留在原来那一段带子上：不能有一个被投到环的对面去。
    // 注意**不能**用「到环心距离相等」来判断贴不贴带 —— 菱形边上这个距离本来就不是常数
    // （顶点处大、边中点处小），拿它当标准反而会误判。
    const mid = { x: (left.x + right.x) / 2, y: (left.y + right.y) / 2 };
    assert.ok(Math.hypot(mid.x - one.x, mid.y - one.y) < 90, `两台的位置离单台太远：${mid.x.toFixed(1)}, ${mid.y.toFixed(1)}`);
    const dirOne = { x: one.x - center.x, y: one.y - center.y };
    for (const [name, p] of [['左', left], ['右', right]] as const) {
        const dot = (p.x - center.x) * dirOne.x + (p.y - center.y) * dirOne.y;
        assert.ok(dot > 0, `${name}台被投到了环心的另一侧`);
    }
    resetScale();
});

test('14 格沿周长平均切分，转角处不压扁、也不出半截线', () => {
    setViewport(DESIGN_HEIGHT * (9 / 16));
    const count = CONVEYOR_SLOT_COUNT;
    assert.equal(count, 14, `传送带格数应该是 14（现在是 ${count}）`);

    const segs = [];
    for (let slot = 0; slot < count; slot++) {
        const seg = seamSegment(slot / count + 0.5 / count);
        assert.ok(seg, `第 ${slot} 格的分格线没有生成`);
        segs.push(seg!);
    }

    // 每条线都得是完整的一刀。顶点处相邻两条美术缝的外沿差 90°，
    // 早期版本直接插值端点，插出来的线只有 15px，画面上是「半截线」。
    for (let i = 0; i < segs.length; i++) {
        assert.ok(segs[i].length > 30, `第 ${i} 格的分格线只有 ${segs[i].length.toFixed(1)}px，像半截线`);
    }

    // 线中点必须压在物品走的那条中心线上，否则物品会偏到格子边上。
    for (let i = 0; i < segs.length; i++) {
        const seg = segs[i];
        const mid = { x: (seg.inner.x + seg.outer.x) / 2, y: (seg.inner.y + seg.outer.y) / 2 };
        const onBelt = beltPoint(i / count + 0.5 / count);
        const off = Math.hypot(mid.x - onBelt.x, mid.y - onBelt.y);
        assert.ok(off < 6, `第 ${i} 格的线中点离中心线 ${off.toFixed(1)}px`);
    }

    // 相邻两格的长度要接近：沿弧长等分之后，弦长在转角处会略小，但不该差出一大截。
    const gaps: number[] = [];
    for (let i = 0; i < segs.length; i++) {
        const a = segs[i];
        const b = segs[(i + 1) % segs.length];
        const ma = { x: (a.inner.x + a.outer.x) / 2, y: (a.inner.y + a.outer.y) / 2 };
        const mb = { x: (b.inner.x + b.outer.x) / 2, y: (b.inner.y + b.outer.y) / 2 };
        gaps.push(Math.hypot(mb.x - ma.x, mb.y - ma.y));
    }
    const min = Math.min(...gaps);
    const max = Math.max(...gaps);
    assert.ok(max / min < 1.2, `格距不均匀：最短 ${min.toFixed(1)}、最长 ${max.toFixed(1)}`);
    // 平均值应该接近「周长 / 14」——差太多说明相位不是按弧长走的。
    const avg = gaps.reduce((x, y) => x + y, 0) / gaps.length;
    const expected = BELT_CENTER_LENGTH / count;
    assert.ok(Math.abs(avg - expected) / expected < 0.08, `平均格距 ${avg.toFixed(1)}，期望约 ${expected.toFixed(1)}`);

    resetScale();
});
