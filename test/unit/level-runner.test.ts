import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LevelRunner } from '../../assets/scripts/domain/level/levelRunner';
import type { DrinkDef, LevelDef } from '../../assets/scripts/domain/config/types';

const drinks: Record<string, DrinkDef> = {
    drink_a: { id: 'drink_a', nameKey: 'd.a', sequence: ['milk'], minPrice: 10, maxPrice: 20, patienceSeconds: 10, graceSeconds: 2 },
};

function level(overrides: Partial<LevelDef> = {}): LevelDef {
    return {
        number: 1,
        nameKey: 'lv.1',
        targetMoney: 20,
        brewCount: 1,
        boilCount: 0,
        cupCount: 1,
        firstOrderDelaySeconds: 1,
        initialOrderDelaySeconds: 1,
        orderSpawnGapSeconds: 5,
        menu: ['drink_a', 'drink_a'],
        ...overrides,
    };
}

test('LevelRunner 按延迟生成订单，且第一张订单前不生成', () => {
    const runner = new LevelRunner(level(), drinks, 3);
    runner.tick(0.5);
    assert.equal(runner.openOrders.length, 0);
    runner.tick(0.5);
    assert.equal(runner.openOrders.length, 1);
});

test('LevelRunner 交付对应饮品获得奖励，达到目标金额即胜利', () => {
    const runner = new LevelRunner(level({ targetMoney: 20 }), drinks, 3);
    runner.tick(1);
    const reward = runner.serve('drink_a');
    assert.equal(reward, 20);
    assert.equal(runner.wallet.amount, 20);
    assert.equal(runner.status, 'win');
});

test('LevelRunner 没有匹配订单时交付失败，不增加金额', () => {
    const runner = new LevelRunner(level(), drinks, 3);
    assert.equal(runner.serve('drink_a'), null);
    assert.equal(runner.wallet.amount, 0);
});

test('LevelRunner 订单超时扣除生命，生命耗尽则本关失败', () => {
    const runner = new LevelRunner(level({ menu: ['drink_a'], firstOrderDelaySeconds: 0 }), drinks, 1);
    runner.tick(0.01);
    assert.equal(runner.openOrders.length, 1);
    // 耐心 10 秒 + 宽限 2 秒，超过后订单失效并扣 1 点生命。
    runner.tick(12);
    assert.equal(runner.openOrders.length, 0);
    assert.equal(runner.lives.count, 0);
    assert.equal(runner.status, 'lose_lives');
});

test('LevelRunner 菜单耗尽且无在途订单时目标未达成', () => {
    const runner = new LevelRunner(level({ menu: ['drink_a'], firstOrderDelaySeconds: 0, targetMoney: 999 }), drinks, 3);
    runner.tick(0.01);
    runner.serve('drink_a');
    assert.equal(runner.status, 'lose_target_missed');
});

test('LevelRunner 菜单引用不存在的饮品时构造失败', () => {
    assert.throws(() => new LevelRunner(level({ menu: ['drink_x'] }), drinks, 3));
});
