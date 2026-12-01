import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Conveyor, DeadlockTracker } from '../../assets/scripts/domain/conveyor/belt';
import { CONVEYOR_SPEED_LAPS_PER_SECOND, PORT } from '../../assets/scripts/domain/conveyor/conveyor';
import { FireModel } from '../../assets/scripts/domain/kitchen/fire';
import { GarbageBin } from '../../assets/scripts/domain/kitchen/bin';
import { PowerUpInventory, canUseTimerReset } from '../../assets/scripts/domain/powerup/powerUps';
import { revivePriceFor, tryRevive, DEFAULT_PLAY_ON } from '../../assets/scripts/domain/revive/playOn';
import { spinMultiplier, applyAdBonus, REWARD_MULTIPLIERS } from '../../assets/scripts/domain/level/rewardWheel';
import { Order } from '../../assets/scripts/domain/order/order';

test('Conveyor 按投料口依次占用空格，满带后拒绝放入', () => {
    const belt = new Conveyor<string>(3);
    const step = 1 / 3 / CONVEYOR_SPEED_LAPS_PER_SECOND;
    let placed = 0;
    for (let i = 0; i < 30 && placed < 3; i++) {
        if (belt.canPlaceAt(PORT.input)) {
            belt.placeAt(`item${placed}`, PORT.input);
            placed += 1;
        }
        belt.tick(step);
    }
    assert.equal(placed, 3);
    assert.equal(belt.isFull, true);
    assert.equal(belt.canPlaceAt(PORT.input), false);
});

test('DeadlockTracker 满带阻塞超过宽限时长才判定死锁', () => {
    const tracker = new DeadlockTracker(5);
    assert.equal(tracker.tick(3, true), 'warning');
    assert.equal(tracker.tick(2, true), 'deadlock');
});

test('DeadlockTracker 阻塞解除后计时清零', () => {
    const tracker = new DeadlockTracker(5);
    tracker.tick(4, true);
    assert.equal(tracker.tick(1, false), 'ok');
    assert.equal(tracker.tick(4, true), 'warning');
});

test('DeadlockTracker 宽限为 0 时立即判死锁', () => {
    const tracker = new DeadlockTracker(0);
    assert.equal(tracker.tick(0.01, true), 'deadlock');
});

test('火灾：关闭概率时不起火，手动灭火有效，烧完自动熄灭', () => {
    const off = new FireModel({ igniteChancePerSecond: 0, burnSeconds: 5 });
    assert.equal(off.tryIgnite(1, () => 0), false);
    assert.equal(off.isBurning, false);

    const on = new FireModel({ igniteChancePerSecond: 1, burnSeconds: 5 });
    assert.equal(on.tryIgnite(1, () => 0.5), true);
    assert.equal(on.isBurning, true);
    assert.equal(on.extinguish(), true);
    assert.equal(on.isBurning, false);

    const auto = new FireModel({ igniteChancePerSecond: 1, burnSeconds: 2 });
    auto.tryIgnite(1, () => 0.5);
    auto.tick(1.9);
    assert.equal(auto.isBurning, true);
    auto.tick(0.1);
    assert.equal(auto.isBurning, false);
});

test('垃圾桶三档：免费直接丢，金币不足拒绝，广告不可用拒绝', () => {
    const purse = {
        amount: 10,
        trySpend(amount: number) {
            if (this.amount < amount) return false;
            this.amount -= amount;
            return true;
        },
    };
    const noAds = { isAvailable: () => false };
    const withAds = { isAvailable: () => true };

    assert.equal(new GarbageBin({ mode: 'free', coinPrice: 0 }, purse, noAds).discard(1).ok, true);

    const coinsOk = new GarbageBin({ mode: 'coins', coinPrice: 5 }, purse, noAds).discard(2);
    assert.equal(coinsOk.ok, true);
    assert.equal(purse.amount, 5);

    const coinsFail = new GarbageBin({ mode: 'coins', coinPrice: 100 }, purse, noAds).discard(3);
    assert.equal(coinsFail.ok, false);

    assert.equal(new GarbageBin({ mode: 'ads', coinPrice: 0 }, purse, noAds).discard(4).ok, false);
    assert.equal(new GarbageBin({ mode: 'ads', coinPrice: 0 }, purse, withAds).discard(5).ok, true);
});

test('道具库存可消耗与补充，库存耗尽后不可用', () => {
    const inv = new PowerUpInventory([{ kind: 'quick_belt', unlockLevel: 1, initialStock: 2 }]);
    const def = { kind: 'quick_belt' as const, unlockLevel: 1, initialStock: 2 };
    assert.equal(inv.canUse('quick_belt', def, 1), true);
    assert.equal(inv.consume('quick_belt'), true);
    assert.equal(inv.consume('quick_belt'), true);
    assert.equal(inv.consume('quick_belt'), false);
    assert.equal(inv.canUse('quick_belt', def, 1), false);
    inv.refill('quick_belt', 1);
    assert.equal(inv.count('quick_belt'), 1);
});

test('TimerReset 只在耐心低于阈值时可用', () => {
    assert.equal(canUseTimerReset(0.3, 0.5), true);
    assert.equal(canUseTimerReset(0.8, 0.5), false);
});

test('复活价格逐次递增，金币不足时拒绝', () => {
    assert.equal(revivePriceFor(DEFAULT_PLAY_ON, 0), DEFAULT_PLAY_ON.basePriceCoins);
    assert.equal(revivePriceFor(DEFAULT_PLAY_ON, 2), DEFAULT_PLAY_ON.basePriceCoins + DEFAULT_PLAY_ON.priceIncrement * 2);

    const wallet = {
        amount: DEFAULT_PLAY_ON.basePriceCoins,
        trySpend(a: number) {
            if (this.amount < a) return false;
            this.amount -= a;
            return true;
        },
    };
    const first = tryRevive(wallet, DEFAULT_PLAY_ON, 0);
    assert.equal(first.ok, true);
    const second = tryRevive(wallet, DEFAULT_PLAY_ON, 1);
    assert.equal(second.ok, false);
});

test('复活会把订单耐心恢复到配置比例', () => {
    const order = new Order(1, 'dish_a', 10, 0, 10, 20);
    order.tick(9);
    assert.ok(order.patienceRatio < 0.2);
    order.restorePatienceTo(0.6);
    assert.ok(Math.abs(order.patienceRatio - 0.6) < 1e-9);
});

test('倍率转盘按随机源均匀落格，广告可再翻倍', () => {
    const first = spinMultiplier(100, () => 0);
    assert.equal(first.multiplier, REWARD_MULTIPLIERS[0]);
    assert.equal(first.total, 100 * REWARD_MULTIPLIERS[0]);

    const last = spinMultiplier(100, () => 0.999);
    assert.equal(last.index, REWARD_MULTIPLIERS.length - 1);

    assert.equal(applyAdBonus(first, 2), first.total * 2);
});

test('订单耐心分段与顾客表情随剩余时间变化', () => {
    const order = new Order(1, 'dish_a', 100, 0, 10, 20);
    assert.equal(order.band, 'green');
    assert.equal(order.mood, 'normal');
    order.tick(60);
    assert.equal(order.band, 'yellow');
    order.tick(25);
    assert.equal(order.band, 'red');
    assert.equal(order.mood, 'angry');
    order.complete();
    assert.equal(order.mood, 'happy');
    assert.equal(order.band, 'none');
});
