import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    CONVEYOR_SLOT_COUNT,
    CONVEYOR_SPEED_LAPS_PER_SECOND,
    PORT,
    contactWindowLaps,
    phaseDistance,
    pointOnSquare,
    slotPhase,
    wrapUnit,
} from '../../assets/scripts/domain/conveyor/conveyor';
import { Conveyor } from '../../assets/scripts/domain/conveyor/belt';

test('wrapUnit 将任意实数映射到 [0, 1)', () => {
    assert.equal(wrapUnit(1.25), 0.25);
    assert.equal(wrapUnit(-0.25), 0.75);
    assert.equal(wrapUnit(0), 0);
});

test('一整圈后相位回到起点，位移不累积漂移', () => {
    const lap = 1 / CONVEYOR_SPEED_LAPS_PER_SECOND;
    assert.ok(Math.abs(slotPhase(3, 0) - slotPhase(3, lap)) < 1e-9);
    assert.ok(Math.abs(slotPhase(3, 0) - slotPhase(3, lap * 10)) < 1e-9);
});

test('传送带 0.07 圈/秒（比原作 0.09 放缓）与 14 格', () => {
    assert.equal(CONVEYOR_SPEED_LAPS_PER_SECOND, 0.07);
    assert.equal(CONVEYOR_SLOT_COUNT, 14);
    // 一圈约 14.3 秒：留给玩家在容器转到相关台之前把料喂进去的时间。
    const lap = 1 / CONVEYOR_SPEED_LAPS_PER_SECOND;
    assert.ok(lap > 14 && lap < 15, `一圈应约 14.3 秒，实际 ${lap.toFixed(2)}`);
});

test('环上最短距离跨越 0/1 接缝时取较短一侧', () => {
    assert.ok(Math.abs(phaseDistance(0.95, 0.05) - 0.1) < 1e-9);
    assert.ok(Math.abs(phaseDistance(0.1, 0.6) - 0.5) < 1e-9);
});

test('只保留投料口与出餐口：下边中点与上边中点', () => {
    const h = 330;
    const close = (a: { x: number; y: number }, b: { x: number; y: number }) =>
        Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.y - b.y) < 1e-9;
    assert.ok(close(pointOnSquare(PORT.input, h), { x: 0, y: -h }), '投料口在下边中点');
    assert.ok(close(pointOnSquare(PORT.output, h), { x: 0, y: h }), '出餐口在上边中点');
    assert.ok(close(pointOnSquare(0.125, h), { x: -h, y: -h }), '四个角是工作台的接触点');
    assert.deepEqual(Object.keys(PORT).sort(), ['input', 'output'], '不再有左右两个口');
});

test('方形传送带：任意相位都落在方形边界上', () => {
    const h = 330;
    for (let i = 0; i < 100; i++) {
        const p = pointOnSquare(i / 100, h);
        assert.ok(Math.abs(Math.max(Math.abs(p.x), Math.abs(p.y)) - h) < 1e-6, `相位 ${i / 100} 不在边界上`);
    }
});

test('接触窗口为 2 格，四角相邻两台相距 3.5 格不会抢同一件物品', () => {
    const windowSlots = contactWindowLaps() * CONVEYOR_SLOT_COUNT;
    assert.ok(Math.abs(windowSlots - 2) < 1e-9, '接触面积 2 格');
    const cornerGap = 0.25 * CONVEYOR_SLOT_COUNT;
    assert.ok(cornerGap > windowSlots, `四角间隔 ${cornerGap} 格必须大于接触窗口 ${windowSlots} 格`);
});

test('Conveyor 默认 14 格，满了之后不能再放入', () => {
    const belt = new Conveyor<string>();
    assert.equal(belt.slotCount, CONVEYOR_SLOT_COUNT);
    assert.equal(belt.isFull, false);
    const placed: number[] = [];
    for (let i = 0; i < 40 && placed.length < CONVEYOR_SLOT_COUNT; i++) {
        if (belt.canPlaceAt(PORT.input)) placed.push(belt.placeAt(`item${placed.length}`, PORT.input));
        belt.tick(1 / CONVEYOR_SLOT_COUNT / CONVEYOR_SPEED_LAPS_PER_SECOND);
    }
    assert.equal(placed.length, CONVEYOR_SLOT_COUNT);
    assert.equal(belt.isFull, true);
    assert.equal(belt.canPlaceAt(PORT.input), false);
});

test('投料口放入的物品随带子转到出餐口', () => {
    const belt = new Conveyor<string>();
    assert.equal(belt.placeAt('a', PORT.input) >= 0, true);
    assert.equal(belt.canPlaceAt(PORT.input), false, '同一端口紧接着放入应被拒绝');

    let reached = false;
    for (let i = 0; i < 400 && !reached; i++) {
        belt.tick(0.05);
        reached = belt.entriesAt(PORT.output).some((e) => e.item === 'a');
    }
    assert.equal(reached, true, '半圈约 5.6 秒后应到达出餐口');
});

test('placeAfter 沿前进方向找最近的空格，不会落在原地', () => {
    const belt = new Conveyor<string>(14);
    const slot = belt.placeAfter('x', 0.5);
    assert.ok(slot >= 0, '带子有空位时应当放下');
    const phase = belt.phaseOf(slot);
    assert.ok(phase > 0.5, `放回点应在接触窗口之后（实际相位 ${phase}）`);
    assert.ok(phase - 0.5 >= 1.2 / 14 - 1e-9, '至少间隔 1.2 格，避免被同一台立刻抓回去');
});

test('placeAfter 跨过 0/1 接缝时也能找到空格', () => {
    const belt = new Conveyor<string>(14);
    const slot = belt.placeAfter('x', 0.95);
    assert.ok(slot >= 0);
    const phase = belt.phaseOf(slot);
    assert.ok(phase < 0.95, `跨接缝后相位应绕回 0 附近（实际 ${phase}）`);
});

test('带子塞满时 placeAfter 返回 -1，工作台只能继续占着容器', () => {
    const belt = new Conveyor<string>(4);
    const step = 1 / 4 / CONVEYOR_SPEED_LAPS_PER_SECOND;
    for (const item of ['a', 'b', 'c', 'd']) {
        belt.placeAt(item, 0);
        belt.tick(step);
    }
    assert.equal(belt.isFull, true);
    assert.equal(belt.placeAfter('e', 0.5), -1);
});

test('placeInZone 只在自己那张台的存取区里放，落点离接触点不超过 1 格', () => {
    const belt = new Conveyor<string>(14);
    for (const center of [0.125, 0.375, 0.625, 0.875]) {
        belt.clear();
        const slot = belt.placeInZone('x', center, 1);
        assert.ok(slot >= 0, `相位 ${center} 应当能放下`);
        const gap = phaseDistance(belt.phaseOf(slot), center) * CONVEYOR_SLOT_COUNT;
        assert.ok(gap <= 1 + 1e-9, `相位 ${center} 落点离台 ${gap.toFixed(2)} 格`);
    }
});

test('placeInZone 跨 0/1 接缝时区域跟着绕一圈', () => {
    const belt = new Conveyor<string>(14);
    const slot = belt.placeInZone('x', 0.99, 1);
    assert.ok(slot >= 0);
    const gap = phaseDistance(belt.phaseOf(slot), 0.99) * CONVEYOR_SLOT_COUNT;
    assert.ok(gap <= 1 + 1e-9, `实际 ${gap.toFixed(2)} 格`);
});

test('placeInZone 区域内占满就返回 -1，不去抢区域外的空格', () => {
    const belt = new Conveyor<string>(14);
    const center = 0.375;
    let filled = 0;
    for (let i = 0; i < CONVEYOR_SLOT_COUNT; i++) {
        if (phaseDistance(belt.phaseOf(i), center) * CONVEYOR_SLOT_COUNT <= 1 + 1e-9) {
            belt.placeAt(`f${i}`, belt.phaseOf(i));
            filled += 1;
        }
    }
    assert.ok(filled >= 1, '区域内至少有一格');
    assert.equal(belt.isFull, false, '区域外还空着');
    assert.equal(belt.placeInZone('x', center, 1), -1);
});
