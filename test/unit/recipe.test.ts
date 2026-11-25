import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RecipeBuild } from '../../assets/scripts/domain/recipe/recipe';
import { TaskLadder, DEFAULT_CHEF_PRIORITY } from '../../assets/scripts/domain/chef/taskLadder';

test('RecipeBuild 只接受配方中的下一个食材', () => {
    const build = new RecipeBuild(['base', 'milk', 'ice']);
    assert.equal(build.tryPlace('milk'), false);
    assert.equal(build.tryPlace('base'), true);
    assert.equal(build.expectedIngredientId, 'milk');
    assert.equal(build.tryPlace('milk'), true);
    assert.equal(build.tryPlace('ice'), true);
    assert.equal(build.isComplete, true);
    assert.equal(build.tryPlace('ice'), false);
});

test('RecipeBuild 拒绝空配方', () => {
    assert.throws(() => new RecipeBuild([]));
});

test('TaskLadder 按默认优先级选择任务', () => {
    const ladder = new TaskLadder();
    assert.equal(ladder.select(new Set(['belt', 'wash'])), 'wash');
    assert.equal(ladder.select(new Set(['belt', 'serve'])), 'serve');
    assert.equal(ladder.select(new Set()), 'idle');
});

test('TaskLadder 构造时拒绝缺项或重复项', () => {
    assert.throws(() => new TaskLadder(['serve', 'serve', 'wash', 'belt'] as never));
    assert.throws(() => new TaskLadder(['serve', 'wash', 'belt'] as never));
    assert.equal(DEFAULT_CHEF_PRIORITY.length, 4);
});
