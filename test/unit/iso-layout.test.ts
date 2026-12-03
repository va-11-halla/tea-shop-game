import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    ISO,
    ISO_SEAM_SPAN,
    STATION_LAYOUT,
    beltPoint,
    beltPointAt,
    layoutMode,
    seamSegment,
    setLayoutMode,
} from '../../assets/scripts/presentation/world/layout';

/** 分格线取 14 条（= 槽位数），相位落在两格之间。 */
const SEAM_COUNT = 14;
const seamPhases = Array.from({ length: SEAM_COUNT }, (_, slot) => slot / SEAM_COUNT + 0.5 / SEAM_COUNT);

test('原型模式没有分格线', () => {
    setLayoutMode('proto');
    assert.equal(layoutMode(), 'proto');
    for (const phase of seamPhases) assert.equal(seamSegment(phase), null);
});

test('等距模式：分格线垂直于走道，并铺满整条带面', () => {
    setLayoutMode('iso');
    const spanLength = ISO_SEAM_SPAN.outer - ISO_SEAM_SPAN.inner;
    // 美术图实测直边处带面约 -33..+28（宽 60 上下），线取 -30..+26：铺满带面又不压到外侧高光边。
    assert.ok(spanLength >= 44 && spanLength <= 70, `跨度应铺满带面（实际 ${spanLength}px）`);

    for (const phase of [...seamPhases, 0, 0.125, 0.25, 0.5, 0.75, 0.875]) {
        const seam = seamSegment(phase);
        assert.ok(seam, `相位 ${phase} 应当有分格线`);

        // 与走道走向（切线）垂直：点积≈0。
        const before = beltPoint(phase - 0.004);
        const after = beltPoint(phase + 0.004);
        const tx = after.x - before.x;
        const ty = after.y - before.y;
        const sx = seam.outer.x - seam.inner.x;
        const sy = seam.outer.y - seam.inner.y;
        const cosine = Math.abs(tx * sx + ty * sy) / (Math.hypot(tx, ty) * Math.hypot(sx, sy));
        assert.ok(cosine < 1e-6, `相位 ${phase} 的分格线应当是横线（cos=${cosine}）`);

        // 跨度固定：不管在直边还是转角，都是同一条走道的宽度。
        assert.ok(Math.abs(Math.hypot(sx, sy) - spanLength) < 1e-6, `相位 ${phase} 的跨度应恒定`);

        // 中点几乎落在走道中心线上（带面外侧比内侧宽几像素，所以允许 4px 的偏心）。
        const center = beltPoint(phase);
        const midX = (seam.inner.x + seam.outer.x) / 2;
        const midY = (seam.inner.y + seam.outer.y) / 2;
        assert.ok(
            Math.hypot(midX - center.x, midY - center.y) < 4,
            `相位 ${phase} 的中点应基本落在走道中心线上（偏 ${Math.hypot(midX - center.x, midY - center.y).toFixed(2)}px）`,
        );
    }
});

test('等距模式：分格线不跑出传送带图的画面', () => {
    setLayoutMode('iso');
    // 单条线最多 56px，转角处贴边走也不会超出美术图的带体范围（内容半宽 440 / 半高 274.5）。
    for (const phase of seamPhases) {
        const seam = seamSegment(phase);
        assert.ok(seam);
        for (const end of [seam.inner, seam.outer]) {
            assert.ok(Math.abs(end.x) <= 440, `相位 ${phase} 的 x 越界（${end.x}）`);
            assert.ok(Math.abs(end.y - ISO.cy) <= 274.5, `相位 ${phase} 的 y 越界（${end.y}）`);
        }
    }
});

test('等距模式：物品走道在带子外沿内侧', () => {
    setLayoutMode('iso');
    assert.ok(ISO.walkRatio > 0 && ISO.walkRatio < 1);
    const center = { x: 0, y: ISO.cy };
    for (const phase of [0, 0.125, 0.375, 0.625, 0.875]) {
        const walk = beltPoint(phase);
        const outer = beltPointAt(phase, 1);
        const walkDistance = Math.hypot(walk.x - center.x, walk.y - center.y);
        const outerDistance = Math.hypot(outer.x - center.x, outer.y - center.y);
        assert.ok(walkDistance < outerDistance, `相位 ${phase} 的走道应在外沿之内`);
    }
});

test('等距模式：工作台仍在走道之外，不会压住带面', () => {
    setLayoutMode('iso');
    const center = { x: 0, y: ISO.cy };
    const walkRadius = Math.hypot(beltPoint(0.125).x - center.x, beltPoint(0.125).y - center.y);
    for (const station of STATION_LAYOUT) {
        const distance = Math.hypot(station.center.x - center.x, station.center.y - center.y);
        assert.ok(distance > walkRadius, `${station.role} 应当落在走道之外（${distance} > ${walkRadius}）`);
    }
});

test('切回原型模式后，坐标与分格线都还原', () => {
    setLayoutMode('proto');
    assert.equal(seamSegment(0), null);
    // 原型：投料口在下边中点（方形环，y 为负）。
    const input = beltPoint(0);
    assert.ok(Math.abs(input.x) < 1e-9 && input.y < 0);
    setLayoutMode('iso');
});
