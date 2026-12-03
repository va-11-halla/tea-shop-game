import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
    COOK_BURN,
    COOK_READY,
    KNOCK_MAX,
    KNOCK_MIN,
    STATION_CONTACTS,
    STATION_SLOT_CAPACITY,
    STATION_STOCK_CAPACITY,
    Workstation,
    createWorkstations,
    knockOf,
    processSeconds,
    stockFills,
} from '../../assets/scripts/domain/station/workstation';
import type { IngredientDef } from '../../assets/scripts/domain/config/types';

const ing = (over: Partial<IngredientDef> & { id: string }): IngredientDef => ({
    nameKey: `ing.${over.id}`,
    category: 'x',
    requiresCooking: false,
    cookSeconds: 0,
    prepStep: 'none',
    prepSeconds: 0,
    preparedResultId: null,
    ...over,
});

const tea = ing({ id: 'tea', requiresCooking: true, cookSeconds: 3 });
const boba = ing({ id: 'boba' });
const mango = ing({ id: 'mango', prepStep: 'chop', prepSeconds: 0.9, preparedResultId: 'mango_cube' });
const mangoCube = ing({ id: 'mango_cube' });

const defs = new Map<string, IngredientDef>([tea, boba, mango, mangoCube].map((i) => [i.id, i]));

function station(role: 'prepare' | 'stove' | 'fryer' | 'boiler'): Workstation {
    const contact = STATION_CONTACTS.find((c) => c.role === role);
    return new Workstation(role, contact ? contact.phase : 0.125, defs);
}

test('占台时长：切配看 prep_seconds，烹饪看 cook_seconds，直接可用为 0', () => {
    assert.equal(processSeconds(mango), 0.9);
    assert.equal(processSeconds(tea), 3);
    assert.equal(processSeconds(boba), 0);
});

test('每味料退火候的量随工序时长变，且有上下限', () => {
    assert.equal(knockOf(boba), KNOCK_MIN, '直接可用的料退得最少');
    assert.ok(knockOf(tea) > knockOf(boba), '要烹 3 秒的料退得更多');
    assert.ok(knockOf(tea) <= KNOCK_MAX);
});

test('配方写切配产物、料槽里是原始原料时也算能填上', () => {
    assert.equal(stockFills('mango_cube', 'mango_cube', defs), true);
    assert.equal(stockFills('mango', 'mango_cube', defs), true, '整颗芒果能填芒果粒那一格');
    assert.equal(stockFills('boba', 'mango_cube', defs), false);
});

test('四个台固定存在，角色、相位与工作区数量一一对应', () => {
    const stations = createWorkstations(defs);
    assert.equal(stations.length, 4);
    const byRole = new Map(stations.map((s) => [s.role, s]));
    // 相位按示意图的方位：炸炉洞内右、蒸笼右上、灶台左上、备料台洞内左。
    assert.equal(byRole.get('fryer')?.phase, 0.125);
    assert.equal(byRole.get('boiler')?.phase, 0.375);
    assert.equal(byRole.get('stove')?.phase, 0.625);
    assert.equal(byRole.get('prepare')?.phase, 0.875);
    assert.deepEqual(
        stations.map((s) => s.capacity),
        [1, 1, 2, 2],
        '炸炉 / 蒸笼一口，灶台 / 备料台两口',
    );
    assert.equal(STATION_SLOT_CAPACITY.stove, 2);
});

test('容器先进槽：没空格就进不来，单槽台放一只就满', () => {
    const fryer = station('fryer');
    assert.equal(fryer.canAcceptContainer, true);
    assert.equal(fryer.placeContainer(1, 'dish_a', 'plate', ['tea']), 0);
    assert.equal(fryer.canAcceptContainer, false, '单槽台放一只就满');
    assert.equal(fryer.placeContainer(2, 'dish_b', 'plate', ['tea']), -1);
    assert.equal(fryer.slotAt(0)?.containerId, 1);
    assert.equal(fryer.slotAt(0)?.state, 'cooking');
});

test('容器没上台就不算「在等料」：空台与焦掉的槽都不收', () => {
    const stove = station('stove');
    assert.equal(stove.hasWorkingContainer, false, '空台不收料');
    assert.equal(stove.dishWaitingFor('tea'), null, '没有容器，这一味没有去处');

    assert.equal(stove.placeContainer(1, 'dish_a', 'bowl', ['boba', 'tea']), 0);
    assert.equal(stove.hasWorkingContainer, true, '碗放到台上了才收料');
    assert.equal(stove.dishWaitingFor('tea'), 'dish_a', '后面还要的这一味可以备进料槽');
    assert.equal(stove.dishWaitingFor('mango'), null, '配方里没有的料不备');

    assert.equal(stove.feed(0, 'boba'), true);
    assert.equal(stove.feed(0, 'tea'), true);
    stove.tick(30);
    assert.equal(stove.slotAt(0)?.state, 'burnt');
    assert.equal(stove.hasWorkingContainer, false, '焦掉的槽不再收任何料');
});

test('料槽：备料要记住是为哪道菜备的，别的菜不动它', () => {
    const stove = station('stove');
    assert.equal(stove.slotExpecting('boba'), -1);
    assert.equal(stove.push('boba', 'dish_a'), true);
    assert.equal(stove.stockCount, 1, '备料进料槽');
    assert.deepEqual(stove.stockEntries, [{ ingredientId: 'boba', dishId: 'dish_a' }]);
    assert.equal(stove.findStockFor('boba', 'dish_b'), null, '别道菜不该动这份料');
    assert.equal(stove.findStockFor('boba', 'dish_a'), 'boba');
});

test('容器上槽时把料槽里备好的料倒进去，火候从 50 往回退', () => {
    const stove = station('stove');
    stove.push('boba', 'dish_a');
    stove.placeContainer(1, 'dish_a', 'bowl', ['boba', 'tea']);
    const slot = stove.slotAt(0);
    assert.ok(slot);
    assert.equal(slot.build.placedIngredientIds.length, 1, '备好的 boba 立刻下锅');
    assert.equal(stove.stockCount, 0);
    assert.equal(slot.heat, COOK_READY - knockOf(boba));
    assert.equal(slot.state, 'cooking');
});

test('加料顺序错不给进；对的料才把火候打回中线以下', () => {
    const stove = station('stove');
    stove.placeContainer(1, 'dish_a', 'bowl', ['boba', 'tea']);
    assert.equal(stove.feed(0, 'tea'), false, '第一味是 boba，不能先放茶');
    assert.equal(stove.feed(0, 'boba'), true);
    assert.equal(stove.slotAt(0)?.build.expectedIngredientId, 'tea');
    assert.equal(stove.feed(0, 'tea'), true);
    assert.equal(stove.slotAt(0)?.build.isComplete, true);
});

test('第一味下锅之前不算火候：空碗放在台上多久都不会焦', () => {
    const stove = station('stove');
    stove.placeContainer(1, 'dish_a', 'bowl', ['boba', 'tea']);
    for (let i = 0; i < 200; i++) stove.tick(0.1);
    assert.equal(stove.slotAt(0)?.heat, 0);
    assert.equal(stove.slotAt(0)?.state, 'cooking');
});

test('料齐 + 火候走到中线 → 做好；继续不领 → 走到满圈变焦', () => {
    const stove = station('stove');
    stove.placeContainer(1, 'dish_a', 'bowl', ['boba']);
    stove.feed(0, 'boba');
    const slot = stove.slotAt(0);
    assert.ok(slot);
    assert.ok(slot.heat < COOK_READY, '加完料火候在中线以下');

    while ((stove.slotAt(0)?.state ?? 'cooking') === 'cooking') stove.tick(0.05);
    assert.equal(stove.slotAt(0)?.state, 'ready', '料齐且走到中线就是做好了');
    assert.equal(stove.takeReady(0)?.containerId, 1, '做好了就能领');
    assert.equal(stove.slotAt(0), null, '领走之后槽位空出来');

    // 再做一份，这次不领。
    stove.placeContainer(2, 'dish_a', 'bowl', ['boba']);
    stove.feed(0, 'boba');
    for (let i = 0; i < 400 && stove.slotAt(0)?.state !== 'burnt'; i++) stove.tick(0.05);
    assert.equal(stove.slotAt(0)?.state, 'burnt', '一直不领会焦');
    assert.equal(stove.takeReady(0), null, '焦掉的领不了');
    assert.equal(stove.clearBurnt(0), true, '必须先清掉');
    assert.equal(stove.slotAt(0), null);
});

test('没做好的不能领，没焦的不能清', () => {
    const stove = station('stove');
    stove.placeContainer(1, 'dish_a', 'bowl', ['boba', 'tea']);
    assert.equal(stove.takeReady(0), null, '还在做的领不了');
    assert.equal(stove.clearBurnt(0), false, '没焦的不能清');
    assert.equal(stove.slotAt(0)?.containerId, 1, '槽位还在');
});

test('料槽只收有空位且不重复的料', () => {
    const prepare = station('prepare');
    assert.equal(prepare.push('boba', 'dish_a'), true);
    assert.equal(prepare.canStock('boba', 'dish_a'), false, '同一道菜的同一味不重复收');
    assert.equal(prepare.push('boba', 'dish_a'), false);
    assert.equal(prepare.canStock('boba', 'dish_b'), true, '为另一道菜备同一味料是允许的');
    assert.equal(prepare.push('mango', 'dish_a'), true);
    assert.equal(prepare.push('mango_cube', 'dish_a'), true);

    const extra = ing({ id: 'e1' });
    defs.set('e1', extra);
    assert.equal(prepare.push('e1', 'dish_a'), true);
    assert.equal(prepare.stockCount, STATION_STOCK_CAPACITY);
    assert.equal(prepare.hasStockRoom, false);
    assert.equal(prepare.push('tea', 'dish_a'), false, '料槽满了就不再收');
});

test('同一张台的两道菜不会互相抢料：备好的料只倒进自己那道菜的槽', () => {
    const stove = station('stove');
    // 为 dish_b 备的红豆，不能被抓去填 dish_a。
    assert.equal(stove.push('boba', 'dish_b'), true);
    stove.placeContainer(1, 'dish_a', 'bowl', ['boba', 'tea']);
    assert.equal(stove.slotAt(0)?.build.placedIngredientIds.length, 0, 'dish_a 不该动 dish_b 的料');
    assert.equal(stove.stockCount, 1);

    // dish_b 上台时，这份料才被倒进去。
    stove.placeContainer(2, 'dish_b', 'bowl', ['boba']);
    assert.equal(stove.slotAt(1)?.build.placedIngredientIds.length, 1, 'dish_b 上台时才用自己那份');
    assert.equal(stove.stockCount, 0);
});

test('台上已有的份数按甜品统计，用于出餐卡显示进度', () => {
    const stove = station('stove');
    stove.placeContainer(1, 'dish_a', 'bowl', ['boba', 'tea']);
    stove.feed(0, 'boba');
    assert.equal(stove.placedCountOf('dish_a'), 1);
    assert.equal(stove.placedCountOf('dish_other'), 0);
});

test('clear 清空槽位与料槽', () => {
    const stove = station('stove');
    stove.push('boba', 'dish_a');
    stove.placeContainer(1, 'dish_a', 'bowl', ['tea']);
    assert.equal(stove.clear(), 2);
    assert.equal(stove.stockCount, 0);
    assert.equal(stove.usedSlots, 0);
    assert.equal(stove.slotAt(0), null);
});

test('火候满圈的值就是坏掉的界线', () => {
    assert.ok(COOK_BURN > COOK_READY);
});
