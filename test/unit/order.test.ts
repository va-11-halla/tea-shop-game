import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Order, rewardFor } from '../../assets/scripts/domain/order/order';
import { OrderSpawner, evaluateLevel } from '../../assets/scripts/domain/level/levelRules';

test('rewardFor 按耐心比例在 min 与 max 之间插值并夹紧', () => {
    assert.equal(rewardFor(10, 30, 1), 30);
    assert.equal(rewardFor(10, 30, 0), 10);
    assert.equal(rewardFor(10, 30, 0.5), 20);
    assert.equal(rewardFor(10, 30, 2), 30);
    assert.equal(rewardFor(10, 30, -1), 10);
});

test('rewardFor 在 min 大于 max 时抛错', () => {
    assert.throws(() => rewardFor(30, 10, 1));
});

test('订单耐心耗尽后进入宽限期，宽限期结束后超时', () => {
    const order = new Order(1, 'drink_a', 10, 5, 10, 30);
    order.tick(10);
    assert.equal(order.isExpired, false);
    order.tick(4.9);
    assert.equal(order.isExpired, false);
    order.tick(0.1);
    assert.equal(order.isExpired, true);
});

test('冻结时订单不计时', () => {
    const order = new Order(1, 'drink_a', 10, 0, 10, 30);
    order.freeze(true);
    order.tick(100);
    assert.equal(order.patienceRemaining, 10);
    order.freeze(false);
    order.tick(4);
    assert.equal(order.patienceRemaining, 6);
});

test('订单只能完成一次，超时后不能完成', () => {
    const done = new Order(1, 'drink_a', 10, 0, 10, 30);
    assert.equal(done.complete(), 30);
    assert.throws(() => done.complete());

    const late = new Order(2, 'drink_a', 10, 0, 10, 30);
    late.tick(10);
    assert.throws(() => late.complete());
});

test('OrderSpawner 按首单、次单、常规间隔的顺序生成', () => {
    const spawner = new OrderSpawner(['a', 'b', 'c'], {
        firstDelaySeconds: 1,
        initialDelaySeconds: 2,
        spawnGapSeconds: 3,
    });
    assert.deepEqual(spawner.advance(0.5), []);
    assert.deepEqual(spawner.advance(0.5), ['a']);
    assert.deepEqual(spawner.advance(1.9), []);
    assert.deepEqual(spawner.advance(0.1), ['b']);
    assert.deepEqual(spawner.advance(3), ['c']);
    assert.equal(spawner.remainingCount, 0);
});

test('OrderSpawner 单步跨越多个间隔时一次返回全部订单', () => {
    const spawner = new OrderSpawner(['a', 'b', 'c'], {
        firstDelaySeconds: 0,
        initialDelaySeconds: 1,
        spawnGapSeconds: 1,
    });
    assert.deepEqual(spawner.advance(10), ['a', 'b', 'c']);
});

test('evaluateLevel 达标优先，其次堵死，最后菜单耗尽', () => {
    const base = { targetMoney: 100, earned: 0, menuRemaining: 2, openOrders: 1, beltDeadlocked: false };
    assert.equal(evaluateLevel({ ...base, earned: 100 }), 'win');
    assert.equal(evaluateLevel({ ...base, beltDeadlocked: true }), 'lose_belt_deadlock');
    assert.equal(evaluateLevel({ ...base, menuRemaining: 0, openOrders: 0 }), 'lose_target_missed');
    assert.equal(evaluateLevel({ ...base, menuRemaining: 0, openOrders: 1 }), 'playing');
});
