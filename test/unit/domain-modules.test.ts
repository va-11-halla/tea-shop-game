import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from '../../assets/scripts/domain/wallet/wallet';
import { Lives } from '../../assets/scripts/domain/lives/lives';
import { CookingStation } from '../../assets/scripts/domain/station/station';
import { IngredientItem } from '../../assets/scripts/domain/ingredient/ingredient';
import { Cup } from '../../assets/scripts/domain/plate/plate';
import { isLevelUnlocked, nextLevelNumber } from '../../assets/scripts/domain/progression/progression';
import { TutorialSequence } from '../../assets/scripts/domain/tutorial/tutorial';
import type { IngredientDef } from '../../assets/scripts/domain/config/types';

test('Wallet 只接受非负整数，余额不足时扣款失败且不变', () => {
    const wallet = new Wallet(10);
    wallet.earn(5);
    assert.equal(wallet.amount, 15);
    assert.equal(wallet.trySpend(20), false);
    assert.equal(wallet.amount, 15);
    assert.equal(wallet.trySpend(15), true);
    assert.equal(wallet.amount, 0);
    assert.throws(() => wallet.earn(-1));
    assert.throws(() => wallet.earn(1.5));
});

test('Lives 扣到 0 后进入失败状态，且不会变为负数', () => {
    const lives = new Lives(2);
    lives.lose();
    assert.equal(lives.count, 1);
    assert.equal(lives.isDepleted, false);
    lives.lose(5);
    assert.equal(lives.count, 0);
    assert.equal(lives.isDepleted, true);
});

test('Lives 上限必须为正整数', () => {
    assert.throws(() => new Lives(0));
});

test('CookingStation 工位占用时拒绝新食材，计时结束后才能取出', () => {
    const station = new CookingStation('brew');
    assert.equal(station.start('base_black_tea', 3), true);
    assert.equal(station.start('base_green_tea', 2), false);
    station.tick(2);
    assert.equal(station.take(), null);
    station.tick(1);
    assert.equal(station.take(), 'base_black_tea');
    assert.equal(station.isBusy, false);
});

const chopDef: IngredientDef = {
    id: 'fruit_mango',
    nameKey: 'ing.fruit_mango',
    category: 'fruit',
    station: 'none',
    requiresCooking: false,
    cookSeconds: 0,
    prepStep: 'chop',
    prepSeconds: 1,
    preparedResultId: 'fruit_mango_cut',
};

test('IngredientItem 切配完成前呈现原料，完成后呈现产物', () => {
    const item = new IngredientItem(chopDef);
    assert.equal(item.needsChop, true);
    assert.equal(item.currentIngredientId, 'fruit_mango');
    item.chop(0.4);
    assert.equal(item.currentIngredientId, 'fruit_mango');
    item.chop(0.6);
    assert.equal(item.needsChop, false);
    assert.equal(item.currentIngredientId, 'fruit_mango_cut');
});

test('Cup 按顺序加料，完成后上菜并变脏，清洗后才能再用', () => {
    const cup = new Cup(1);
    assert.equal(cup.begin('drink_a', ['base_black_tea', 'milk']), true);
    assert.equal(cup.addIngredient('milk'), false);
    assert.equal(cup.addIngredient('base_black_tea'), true);
    assert.equal(cup.addIngredient('milk'), true);
    assert.equal(cup.stateKind, 'ready');
    assert.equal(cup.serve(), 'drink_a');
    assert.equal(cup.stateKind, 'dirty');
    assert.equal(cup.begin('drink_a', ['base_black_tea']), false);
    assert.equal(cup.wash(), true);
    assert.equal(cup.stateKind, 'clean');
});

test('Cup 倒掉后杯子变脏，未调配的杯子不能上菜', () => {
    const cup = new Cup(2);
    assert.equal(cup.serve(), null);
    cup.begin('drink_b', ['milk']);
    assert.equal(cup.discard(), true);
    assert.equal(cup.stateKind, 'dirty');
});

test('关卡解锁需要上一关通过，第 1 关默认开放', () => {
    assert.equal(isLevelUnlocked(1, new Set()), true);
    assert.equal(isLevelUnlocked(2, new Set()), false);
    assert.equal(isLevelUnlocked(2, new Set([1])), true);
    assert.throws(() => isLevelUnlocked(0, new Set()));
});

test('nextLevelNumber 返回大于当前的最小关卡，没有则为 null', () => {
    assert.equal(nextLevelNumber([3, 1, 2], 1), 2);
    assert.equal(nextLevelNumber([1, 2, 3], 3), null);
});

test('TutorialSequence 只接受当前步骤的事件，不能跳步', () => {
    const tutorial = new TutorialSequence(['tap_belt', 'build_drink']);
    assert.equal(tutorial.report('build_drink'), false);
    assert.equal(tutorial.report('tap_belt'), true);
    assert.equal(tutorial.currentStep, 'build_drink');
    assert.equal(tutorial.report('build_drink'), true);
    assert.equal(tutorial.isFinished, true);
});

test('TutorialSequence 拒绝重复事件名', () => {
    assert.throws(() => new TutorialSequence(['a', 'a']));
});
