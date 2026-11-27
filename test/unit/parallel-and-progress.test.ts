import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CookingStation } from '../../assets/scripts/domain/station/station';
import { LevelRunner } from '../../assets/scripts/domain/level/levelRunner';
import { firstUnclearedIndex } from '../../assets/scripts/domain/progression/progression';
import type { DrinkDef, LevelDef } from '../../assets/scripts/domain/config/types';

const drinks: Record<string, DrinkDef> = {
    drink_a: { id: 'drink_a', nameKey: 'd.a', sequence: ['milk'], minPrice: 10, maxPrice: 20, patienceSeconds: 10, graceSeconds: 2 },
};

function level(overrides: Partial<LevelDef> = {}): LevelDef {
    return {
        number: 1,
        nameKey: 'lv.1',
        targetMoney: 999,
        brewCount: 1,
        boilCount: 0,
        cupCount: 1,
        firstOrderDelaySeconds: 0,
        initialOrderDelaySeconds: 0,
        orderSpawnGapSeconds: 60,
        menu: ['drink_a', 'drink_a'],
        ...overrides,
    };
}

// ---------------------------------------------------------------- 并行加工位

test('CookingStation 容量 2 时两份食材同时加工，满了才拒绝', () => {
    const station = new CookingStation('brew', 2);
    assert.equal(station.capacity, 2);
    assert.equal(station.start('base_black_tea', 3, 'cup1'), true);
    assert.equal(station.start('base_green_tea', 1, 'cup2'), true);
    assert.equal(station.activeCount, 2);
    assert.equal(station.isFull, true);
    assert.equal(station.start('base_black_tea', 1, 'cup3'), false);
});

test('CookingStation 先完成的先取出，tag 能对回对应的杯子', () => {
    const station = new CookingStation('brew', 2);
    station.start('base_black_tea', 3, 'cup1');
    station.start('base_green_tea', 1, 'cup2');

    station.tick(1);
    // 短的那份已经好了，长的还差 2 秒。
    const first = station.takeJob();
    assert.equal(first?.ingredientId, 'base_green_tea');
    assert.equal(first?.tag, 'cup2');
    assert.equal(station.activeCount, 1);

    station.tick(2);
    const second = station.takeJob();
    assert.equal(second?.ingredientId, 'base_black_tea');
    assert.equal(second?.tag, 'cup1');
    assert.equal(second?.totalSeconds, 3);
    assert.equal(station.takeJob(), null);
    assert.equal(station.isFull, false);
});

test('CookingStation 的 jobsView 随计时实时更新，供表现层画进度', () => {
    const station = new CookingStation('boil', 2);
    station.start('pearl_raw', 4, 'cup1');
    assert.equal(station.jobsView.length, 1);
    assert.equal(station.jobsView[0].remainingSeconds, 4);
    assert.equal(station.jobsView[0].totalSeconds, 4);

    station.tick(2.5);
    assert.equal(station.jobsView[0].remainingSeconds, 1.5);
    assert.equal(station.isReady, false);
});

test('CookingStation 默认容量为 1，clear 后可以重新占位', () => {
    const station = new CookingStation('brew');
    assert.equal(station.capacity, 1);
    assert.equal(station.start('milk', 1), true);
    assert.equal(station.start('milk', 1), false);

    station.clear();
    assert.equal(station.activeCount, 0);
    assert.equal(station.start('milk', 1), true);
});

test('CookingStation 容量必须是正整数', () => {
    assert.throws(() => new CookingStation('brew', 0));
    assert.throws(() => new CookingStation('brew', 1.5));
});

// ---------------------------------------------------------------- 错过订单惩罚

test('订单超时会被记录成事件，带生命损失与原来的卡片位置', () => {
    const runner = new LevelRunner(level(), drinks, 3);
    runner.tick(0.01);
    assert.equal(runner.openOrders.length, 2, '延迟都为 0 时应同帧生成两张订单');

    // 耐心 10 + 宽限 2，超过即失效。
    runner.tick(12);
    assert.equal(runner.openOrders.length, 0);
    assert.equal(runner.missedCount, 2);
    assert.equal(runner.lives.count, 1);

    const missed = runner.drainMissedOrders();
    assert.equal(missed.length, 2);
    // 从后往前扫，所以先报后一张卡。
    assert.deepEqual(missed.map((item) => item.orderId), [2, 1]);
    assert.deepEqual(missed.map((item) => item.slotIndex), [1, 0]);
    assert.deepEqual(missed.map((item) => item.livesLost), [1, 1]);
    assert.equal(missed[0].drinkId, 'drink_a');
});

test('生命不足时不扣成负数，事件里的 livesLost 反映真实扣减', () => {
    const runner = new LevelRunner(level(), drinks, 1);
    runner.tick(0.01);
    runner.tick(12);

    const missed = runner.drainMissedOrders();
    assert.deepEqual(missed.map((item) => item.livesLost), [1, 0]);
    assert.equal(runner.lives.count, 0);
    assert.equal(runner.status, 'lose_lives');
});

test('错过事件取一次就清空，没有新超时时返回空数组', () => {
    const runner = new LevelRunner(level(), drinks, 3);
    runner.tick(0.01);
    runner.tick(12);
    assert.equal(runner.drainMissedOrders().length, 2);
    assert.deepEqual(runner.drainMissedOrders(), []);
    // 累计数不清零，结算面板要用。
    assert.equal(runner.missedCount, 2);
});

test('正常交付不产生错过事件', () => {
    const runner = new LevelRunner(level({ menu: ['drink_a'] }), drinks, 3);
    runner.tick(0.01);
    runner.serve('drink_a');
    assert.equal(runner.missedCount, 0);
    assert.deepEqual(runner.drainMissedOrders(), []);
});

// ---------------------------------------------------------------- 关卡推进

test('firstUnclearedIndex 从第一关往后找第一个没过的关', () => {
    const levels = [1, 2, 3];
    assert.equal(firstUnclearedIndex(levels, new Set()), 0);
    assert.equal(firstUnclearedIndex(levels, new Set([1])), 1);
    assert.equal(firstUnclearedIndex(levels, new Set([1, 2])), 2);
});

test('全部通关或没有关卡时，firstUnclearedIndex 回到第 0 关', () => {
    assert.equal(firstUnclearedIndex([1, 2, 3], new Set([1, 2, 3])), 0);
    assert.equal(firstUnclearedIndex([], new Set()), 0);
});
