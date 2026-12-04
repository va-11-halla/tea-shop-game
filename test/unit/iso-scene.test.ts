/**
 * 图 1 还原场景的几何：圆角矩形传送带路径 + 四台料理台的实测摆位。
 *
 * 这些数字是页面版式的唯一真源；预览工具和运行时都读同一份。
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    BELT_CENTER_LENGTH,
    ISO_STATIONS,
    PORT_POINTS,
    SEAM_COUNT,
    SEAM_PHASES,
    beltPoint,
    seamSegment,
    stationPlacements,
    stationSlotAt,
    stationSlotCenter,
    stationStockCenter,
} from '../../assets/scripts/presentation/world/isoScene';
import { STATION_CONTACTS, STATION_SLOT_CAPACITY } from '../../assets/scripts/domain/station/workstation';

const near = (a: number, b: number, eps = 1e-6): boolean => Math.abs(a - b) <= eps;

test('四台料理台：位置、尺寸、图层与工作区数量', () => {
    const placements = stationPlacements();
    assert.equal(placements.length, 4);
    const roles = placements.map((p) => p.role);
    assert.deepEqual([...roles].sort(), ['boiler', 'fryer', 'prepare', 'stove']);

    // 图层按图 2：灶台/蒸笼在传送带后面，备料台/炸炉夹在带子前后两片之间。
    assert.equal(ISO_STATIONS.stove.layer, 'far');
    assert.equal(ISO_STATIONS.boiler.layer, 'far');
    assert.equal(ISO_STATIONS.prepare.layer, 'near');
    assert.equal(ISO_STATIONS.fryer.layer, 'near');

    for (const role of roles) {
        const spec = ISO_STATIONS[role];
        assert.equal(spec.slots.length, STATION_SLOT_CAPACITY[role], `${role} 的工作区数量不对`);
        assert.ok(spec.size.width > 0 && spec.size.height > 0);
        // 精灵中心 + 半个尺寸要落在设计画布（1080×1920）里。
        assert.ok(Math.abs(spec.center.x) + spec.size.width / 2 <= 540, `${role} 横向超出画布`);
        assert.ok(Math.abs(spec.center.y) + spec.size.height / 2 <= 960, `${role} 纵向超出画布`);
    }

    // 图 1 里灶台是双炉、备料台是双案板，都比单炉/单板宽。
    assert.ok(ISO_STATIONS.stove.size.width > ISO_STATIONS.fryer.size.width);
    assert.ok(ISO_STATIONS.prepare.size.width > ISO_STATIONS.fryer.size.width);
});

test('工作区：每个槽都能命中自己，两个槽不会互相抢', () => {
    for (const contact of STATION_CONTACTS) {
        const role = contact.role;
        const capacity = STATION_SLOT_CAPACITY[role];
        for (let index = 0; index < capacity; index++) {
            const c = stationSlotCenter(role, index);
            const hit = stationSlotAt(c.x, c.y);
            assert.ok(hit, `${role} 的槽 ${index} 没有命中`);
            assert.equal(hit?.role, role);
            assert.equal(hit?.index, index);
        }
    }
    // 画布正中（洞中央）不属于任何工作区。
    assert.equal(stationSlotAt(0, -220), null);
});

test('传送带路径：沿图 1 的格线表闭合，28 条分隔线', () => {
    // 图 1 的格线数是 28；分隔线相位表长度必须一致。
    assert.equal(SEAM_COUNT, 28);
    assert.equal(SEAM_PHASES.length, 28);
    for (let i = 1; i < SEAM_PHASES.length; i++) {
        assert.ok(SEAM_PHASES[i] > SEAM_PHASES[i - 1], '格线相位应当递增');
    }
    assert.ok(SEAM_PHASES[0] >= 0 && SEAM_PHASES[SEAM_PHASES.length - 1] < 1);

    // 首尾闭合、相位连续（路径就是 28 个中点的弧长插值）。
    const head = beltPoint(0);
    const tail = beltPoint(1);
    assert.ok(Math.abs(head.x - tail.x) < 1e-6 && Math.abs(head.y - tail.y) < 1e-6);
    let maxJump = 0;
    for (let i = 0; i < 400; i++) {
        const a = beltPoint(i / 400);
        const b = beltPoint((i + 1) / 400);
        maxJump = Math.max(maxJump, Math.hypot(b.x - a.x, b.y - a.y));
    }
    assert.ok(maxJump < 12, `相位跳变过大：${maxJump.toFixed(2)}`);

    // 环心约在 (-17.6, -218.7)：相位 0 偏下、0.5 偏上、0.25 偏右、0.75 偏左。
    const bottom = beltPoint(0);
    const top = beltPoint(0.5);
    const right = beltPoint(0.25);
    const left = beltPoint(0.75);
    const cy = -218.7;
    const cx = -17.6;
    assert.ok(bottom.y < cy, `相位 0 应在下半圈：${bottom.y.toFixed(1)}`);
    assert.ok(top.y > cy, `相位 0.5 应在上半圈：${top.y.toFixed(1)}`);
    assert.ok(right.x > cx, `相位 0.25 应在右半圈：${right.x.toFixed(1)}`);
    assert.ok(left.x < cx, `相位 0.75 应在左半圈：${left.x.toFixed(1)}`);

    // 每条分隔线都要横跨带面：长度落在合理范围，端点方向稳定。
    for (const phase of SEAM_PHASES) {
        const seg = seamSegment(phase);
        assert.ok(seg.length > 28 && seg.length < 75, `线长 ${seg.length.toFixed(1)} 不合理`);
        assert.ok(Math.abs(Math.hypot(seg.dir.x, seg.dir.y) - 1) < 1e-6);
        assert.ok(Math.abs(seg.dir.x * seg.normal.x + seg.dir.y * seg.normal.y) < 1e-6);
    }

    // 28 格的平均弧长（周长 / 28）。
    const cell = BELT_CENTER_LENGTH / SEAM_COUNT;
    assert.ok(cell > 50 && cell < 90, `单格弧长 ${cell.toFixed(1)} 不合理`);
});

test('端口与料槽：投料口/出餐口跟着路径，料槽围绕锚点排开', () => {
    assert.ok(near(PORT_POINTS.input.x, beltPoint(0).x) && near(PORT_POINTS.input.y, beltPoint(0).y));
    assert.ok(near(PORT_POINTS.output.x, beltPoint(0.5).x) && near(PORT_POINTS.output.y, beltPoint(0.5).y));

    for (const role of ['stove', 'boiler', 'prepare', 'fryer'] as const) {
        const a = stationStockCenter(role, 0, 4);
        const b = stationStockCenter(role, 3, 4);
        assert.ok(b.x > a.x, `${role} 的料槽没有从左往右排`);
        assert.ok(near(a.y, b.y), `${role} 的料槽不在同一行`);
    }
});
