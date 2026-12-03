import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ISO,
    ISO_BELT_ART,
    stationPlacements,
    stationArtScale,
    stationSpriteSize,
    stationTopCenter,
    beltOuterAt,
    beltPoint,
    beltPointAt,
    designToArt,
    isoBeltArtPos,
    isoBeltArtSize,
    isoBeltPartLayout,
    layoutMode,
    seamSegment,
    setLayoutMode,
    setViewport,
} from '../../assets/scripts/presentation/world/layout';
import { BELT_CENTER, beltPartArtRect, beltSplitArtY } from '../../assets/scripts/presentation/world/beltArt';
import { BELT_SEAM_ROWS } from '../../assets/scripts/presentation/world/beltSeams';
import { STATION_ART } from '../../assets/scripts/presentation/world/stationArt';
import { STATION_CONTACTS } from '../../assets/scripts/domain/station/workstation';

/** 分格线取 14 条（= 槽位数），相位落在两格之间。 */
const SEAM_COUNT = 14;
const seamPhases = Array.from({ length: SEAM_COUNT }, (_, slot) => slot / SEAM_COUNT + 0.5 / SEAM_COUNT);

test('原型模式没有分格线', () => {
    setLayoutMode('proto');
    assert.equal(layoutMode(), 'proto');
    for (const phase of seamPhases) assert.equal(seamSegment(phase), null);
});

test('分格线数据表：28 条、都在环上、长度合理', () => {
    assert.equal(BELT_SEAM_ROWS.length, 28);
    for (const row of BELT_SEAM_ROWS) {
        assert.equal(row.length, 6);
        const [cx, cy, ix, iy, ox, oy] = row;
        // 中点不能跑到环心附近（那是洞）。
        assert.ok(Math.hypot(cx, cy - ISO.cy) > 120, `中点离环心太近：(${cx}, ${cy})`);
        // 线长 = 带面宽度。带子美术按 `ISO_BELT_ART.scale` 缩放，判据跟着缩放走，
        // 否则调一次带子大小（比如按参考图放大到 0.90）就会误报。
        const bandScale = ISO_BELT_ART.scale / 0.72;
        const length = Math.hypot(ox - ix, oy - iy);
        assert.ok(
            length > 26 * bandScale && length < 56 * bandScale,
            `线长 ${length.toFixed(1)} 超出带面宽度范围（缩放 ${bandScale.toFixed(2)}）`,
        );
        // 端点连线必须穿过中点附近（PCA 端点略有不对称，给 2px 容差）。
        const midX = (ix + ox) / 2;
        const midY = (iy + oy) / 2;
        assert.ok(
            Math.hypot(midX - cx, midY - cy) < 2,
            `端点中点与记录的中线偏离 ${Math.hypot(midX - cx, midY - cy).toFixed(2)}`,
        );
    }
});

test('等距模式：分格线中点落在走道中心线上', () => {
    setLayoutMode('iso');
    for (const phase of [...seamPhases, 0, 0.25, 0.5, 0.75]) {
        const seam = seamSegment(phase);
        assert.ok(seam, `相位 ${phase} 应当有分格线`);
        const center = beltPoint(phase);
        const midX = (seam.inner.x + seam.outer.x) / 2;
        const midY = (seam.inner.y + seam.outer.y) / 2;
        assert.ok(
            Math.hypot(midX - center.x, midY - center.y) < 2,
            `相位 ${phase} 的中点应落在走道中心线上（偏 ${Math.hypot(midX - center.x, midY - center.y).toFixed(2)}px）`,
        );
    }
});

test('等距模式：相位连续，绕一圈首尾相接', () => {
    setLayoutMode('iso');
    let maxJump = 0;
    for (let i = 0; i < 400; i++) {
        const a = beltPoint(i / 400);
        const b = beltPoint((i + 1) / 400);
        maxJump = Math.max(maxJump, Math.hypot(b.x - a.x, b.y - a.y));
    }
    assert.ok(maxJump < 12, `相位跳变过大：${maxJump.toFixed(2)}px`);
    const head = beltPoint(0);
    const tail = beltPoint(1);
    assert.ok(Math.hypot(head.x - tail.x, head.y - tail.y) < 1e-6, '首尾应重合');
});

test('等距模式：相位 0 在画面正下方（投料口最近）', () => {
    setLayoutMode('iso');
    const zero = beltPoint(0);
    assert.ok(zero.y < ISO.cy, '相位 0 应在环心下方');
    for (let i = 1; i < 28; i++) {
        assert.ok(beltPoint(i / 28).y >= zero.y - 25, '相位 0 应是最靠下的那一格');
    }
});

test('等距模式：四台设备按示意图摆在大玻璃环的四个位置', () => {
    setLayoutMode('iso');
    const center = { x: 0, y: ISO.cy };
    assert.ok(ISO.outerRatio > 1);
    for (const phase of [0, 0.125, 0.375, 0.625, 0.875]) {
        const walk = beltPoint(phase);
        const outer = beltPointAt(phase, ISO.outerRatio);
        const walkDistance = Math.hypot(walk.x - center.x, walk.y - center.y);
        const outerDistance = Math.hypot(outer.x - center.x, outer.y - center.y);
        assert.ok(walkDistance < outerDistance, `相位 ${phase} 的走道应在外沿之内`);
    }

    const placements = stationPlacements();
    const count = (role: string) => placements.filter((p) => p.role === role).length;
    assert.equal(count('stove'), 2, '示意图里灶台是两个炉口并排');
    assert.equal(count('prepare'), 2, '示意图里备料台是两块案板并排');
    assert.equal(count('fryer'), 1);
    assert.equal(count('boiler'), 1);

    // 位置和示意图的四宫格一致：左上双灶、右上蒸笼、洞内右炸炉、洞内左备料台。
    for (const p of placements) {
        const { x, y } = p.center;
        if (p.role === 'stove') assert.ok(x < -100 && y > -150, `灶台应在左上：(${x.toFixed(0)}, ${y.toFixed(0)})`);
        if (p.role === 'boiler') assert.ok(x > 0 && y > -150, `蒸笼应在右上：(${x.toFixed(0)}, ${y.toFixed(0)})`);
        if (p.role === 'fryer') assert.ok(x > 0 && y < -200, `炸炉应在洞内右侧：(${x.toFixed(0)}, ${y.toFixed(0)})`);
        if (p.role === 'prepare') assert.ok(x < 0 && y < -200, `备料台应在洞内左侧：(${x.toFixed(0)}, ${y.toFixed(0)})`);

        // 全部贴着带子（台脚被栏杆挡住），不会飞到带子外沿之外。
        const contact = STATION_CONTACTS.find((c) => c.role === p.role);
        assert.ok(contact);
        const outer = beltOuterAt(contact.phase).point;
        const distance = Math.hypot(x - center.x, y - center.y);
        const outerDistance = Math.hypot(outer.x - center.x, outer.y - center.y);
        assert.ok(distance < outerDistance, `${p.role} 跑到带子外沿之外了`);
    }
});

test('等距模式：台子按示意图缩到实测比例，洞内台沉到带子下半部', () => {
    setLayoutMode('iso');
    for (const placement of stationPlacements()) {
        const art = STATION_ART[placement.role];
        const size = stationSpriteSize(placement.role);
        const scale = stationArtScale(placement.role);
        assert.ok(scale > 0 && scale <= 1, `${placement.role} 的缩放 ${scale} 应在 (0, 1]`);
        assert.ok(
            Math.abs(size.width - art.width * scale) < 1e-9,
            `${placement.role} 的显示宽度不是 ${scale} 倍`,
        );

        // 洞内的两台（备料台 / 炸炉）整体沉到环心以下，台脚才能被前栏挡住；
        // 环外的两台（灶台 / 蒸笼）在环心上方，下半截压在外侧带面上。
        const inside = placement.role === 'prepare' || placement.role === 'fryer';
        const centerY = ISO.cy;
        if (inside) {
            assert.ok(placement.center.y < centerY, `${placement.role} 应当沉到环心以下`);
            assert.ok(stationTopCenter(placement.role).y > placement.center.y, `${placement.role} 的顶面应在台心上方`);
        } else {
            assert.ok(placement.center.y > centerY, `${placement.role} 应当在环心上方`);
        }
    }
});

test('传送带前后两片：切片拼回整图，位置一上一下', () => {
    setLayoutMode('iso');
    setViewport(1080);
    const full = isoBeltArtSize();
    const back = isoBeltPartLayout('back');
    const front = isoBeltPartLayout('front');
    const backRect = beltPartArtRect('back');
    const frontRect = beltPartArtRect('front');

    // 两片高度拼起来必须正好是整张图（不能切丢一行，否则接缝处会闪一条透明线）。
    assert.equal(backRect.y + backRect.height, ISO_BELT_ART.srcH);
    assert.equal(frontRect.y, 0);
    assert.equal(backRect.height + frontRect.height, ISO_BELT_ART.srcH);
    assert.ok(Math.abs(back.size.height + front.size.height - full.height) < 1e-9);

    // 后片在上、前片在下，并且两片接缝落在同一处。
    assert.ok(back.pos.y > front.pos.y, '后片应该在前片上方');
    assert.ok(
        Math.abs(back.pos.y - back.size.height / 2 - (front.pos.y + front.size.height / 2)) < 1e-9,
        '两片的接缝没有对齐',
    );
    // 分界线落在画面下半部、带子前后之间。
    assert.ok(beltSplitArtY() > 0 && beltSplitArtY() < ISO_BELT_ART.srcH);
});

test('等距模式：所有坐标都以环心等比缩放（换机型只是整体缩放）', () => {
    setLayoutMode('iso');
    for (const phase of [0, 0.1, 0.37, 0.62, 0.9]) {
        const one = beltPointAt(phase, 1);
        const two = beltPointAt(phase, 2);
        assert.ok(Math.abs(two.x - one.x * 2) < 1e-9);
        assert.ok(Math.abs(two.y - (ISO.cy + (one.y - ISO.cy) * 2)) < 1e-9);
    }
});

test('切回原型模式后，坐标与分格线都还原', () => {
    setLayoutMode('proto');
    assert.equal(seamSegment(0), null);
    const input = beltPoint(0);
    assert.ok(Math.abs(input.x) < 1e-9 && input.y < 0);
    setLayoutMode('iso');
});

/**
 * 下面这几条是「分格线贴合」的护栏。
 *
 * 分格线和传送带贴图是两套东西：贴图是一张 PNG，线是运行时按相位画的。
 * 只要两边对「图放在哪、放多大」的理解有一点不同，线就会整体偏掉 ——
 * 而且偏了以后画面看上去只是「线歪了」，很难判断是哪一步错的。
 * 所以这里把三条隐含约定写成断言：环心一致、线在贴图范围内、法线垂直于缝。
 */

test('分格线表与美术图共用同一个环心（表没跟着图一起改就会挂）', () => {
    const xs = BELT_SEAM_ROWS.map((r) => r[0]);
    const ys = BELT_SEAM_ROWS.map((r) => r[1]);
    // 环是闭合的凸环，所以「左右极值的中点」就是环心。
    const centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
    const centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
    assert.ok(
        Math.abs(centerX - BELT_CENTER.x) < 2,
        `环心横向偏了 ${(centerX - BELT_CENTER.x).toFixed(2)}px`,
    );
    assert.ok(
        Math.abs(centerY - BELT_CENTER.y) < 2,
        `环心纵向偏了 ${(centerY - BELT_CENTER.y).toFixed(2)}px`,
    );
    // 换算自洽：环心换算到图内像素，必须正好是 pivot。
    const pivot = designToArt(BELT_CENTER.x, BELT_CENTER.y);
    assert.ok(Math.abs(pivot.x - ISO_BELT_ART.pivotX) < 1e-6);
    assert.ok(Math.abs(pivot.y - ISO_BELT_ART.pivotY) < 1e-6);
});

test('所有分格线端点都落在传送带贴图的显示范围内', () => {
    setLayoutMode('iso');
    const pos = isoBeltArtPos();
    const size = isoBeltArtSize();
    const left = pos.x - size.width / 2;
    const right = pos.x + size.width / 2;
    const bottom = pos.y - size.height / 2;
    const top = pos.y + size.height / 2;

    for (let slot = 0; slot < SEAM_COUNT; slot++) {
        const seam = seamSegment(slot / SEAM_COUNT + 0.5 / SEAM_COUNT);
        assert.ok(seam);
        for (const [name, point] of [
            ['内端', seam.inner],
            ['外端', seam.outer],
        ] as const) {
            assert.ok(
                point.x >= left && point.x <= right && point.y >= bottom && point.y <= top,
                `第 ${slot} 条的${name}跑出了贴图范围：(${point.x.toFixed(1)}, ${point.y.toFixed(1)})`,
            );
        }
    }
});

test('分格线的方向与法线都是单位向量，且互相垂直', () => {
    setLayoutMode('iso');
    for (let slot = 0; slot < SEAM_COUNT; slot++) {
        const seam = seamSegment(slot / SEAM_COUNT + 0.5 / SEAM_COUNT);
        assert.ok(seam);
        assert.ok(Math.abs(Math.hypot(seam.dir.x, seam.dir.y) - 1) < 1e-9);
        assert.ok(Math.abs(Math.hypot(seam.normal.x, seam.normal.y) - 1) < 1e-9);
        assert.ok(Math.abs(seam.dir.x * seam.normal.x + seam.dir.y * seam.normal.y) < 1e-9);
        // length 必须和两端点实际距离一致，否则画高光时会用错偏移比例。
        assert.ok(Math.abs(seam.length - Math.hypot(seam.outer.x - seam.inner.x, seam.outer.y - seam.inner.y)) < 1e-9);
    }
});
