import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    CONVEYOR_SLOT_COUNT,
    findPickupSlot,
    phaseDistanceInSlots,
    slotPhase,
    wrapUnit,
} from '../../assets/scripts/domain/conveyor/conveyor';

test('wrapUnit 将任意实数映射到 [0, 1)', () => {
    assert.equal(wrapUnit(1.25), 0.25);
    assert.equal(wrapUnit(-0.25), 0.75);
    assert.equal(wrapUnit(0), 0);
});

test('一整圈后相位回到起点，位移不累积漂移', () => {
    const lapSeconds = 1 / 0.09;
    const start = slotPhase(3, 0);
    const afterOneLap = slotPhase(3, lapSeconds);
    assert.ok(Math.abs(start - afterOneLap) < 1e-9);
});

test('环上最短距离跨越 0/1 接缝时取较短一侧', () => {
    assert.ok(Math.abs(phaseDistanceInSlots(0.99, 0.01) - 0.02 * CONVEYOR_SLOT_COUNT) < 1e-9);
});

test('取物吸附只选中范围内且有食材的槽位', () => {
    const occupied = new Set([5]);
    const tapPhase = slotPhase(5, 0);
    assert.equal(findPickupSlot(tapPhase, 0, (i) => occupied.has(i)), 5);
    assert.equal(findPickupSlot(tapPhase, 0, () => false), null);
});

test('距离超过吸附范围时不取物', () => {
    const tapPhase = slotPhase(2, 0) + 1.5 / CONVEYOR_SLOT_COUNT;
    assert.equal(findPickupSlot(tapPhase, 0, (i) => i === 2), null);
});
