import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Wallet } from '../../assets/scripts/domain/wallet/wallet';
import { IngredientItem } from '../../assets/scripts/domain/ingredient/ingredient';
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

const chopDef: IngredientDef = {
    id: 'ing_mango',
    nameKey: 'ing.ing_mango',
    category: 'fruit',
    requiresCooking: false,
    cookSeconds: 0,
    prepStep: 'chop',
    prepSeconds: 1,
    preparedResultId: 'ing_mango_dice',
};

test('IngredientItem 切配完成前呈现原料，完成后呈现产物', () => {
    const item = new IngredientItem(chopDef);
    assert.equal(item.needsChop, true);
    assert.equal(item.currentIngredientId, 'ing_mango');
    item.chop(0.4);
    assert.equal(item.currentIngredientId, 'ing_mango');
    item.chop(0.6);
    assert.equal(item.needsChop, false);
    assert.equal(item.currentIngredientId, 'ing_mango_dice');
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
    const tutorial = new TutorialSequence(['tap_belt', 'build_dish']);
    assert.equal(tutorial.report('build_dish'), false);
    assert.equal(tutorial.report('tap_belt'), true);
    assert.equal(tutorial.currentStep, 'build_dish');
    assert.equal(tutorial.report('build_dish'), true);
    assert.equal(tutorial.isFinished, true);
});

test('TutorialSequence 拒绝重复事件名', () => {
    assert.throws(() => new TutorialSequence(['a', 'a']));
});
