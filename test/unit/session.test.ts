import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DishBuild } from '../../assets/scripts/domain/recipe/dishBuild';
import { LevelSession, MAX_OPEN_ORDERS } from '../../assets/scripts/domain/level/levelSession';
import { CONVEYOR_SLOT_COUNT, phaseDistance } from '../../assets/scripts/domain/conveyor/conveyor';
import type { StationRole } from '../../assets/scripts/domain/config/types';
import type { DishDef, IngredientDef, LevelDef } from '../../assets/scripts/domain/config/types';
import type { StationSlot } from '../../assets/scripts/domain/station/workstation';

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

const dish = (over: Partial<DishDef> & { id: string }): DishDef => ({
    nameKey: `dish.${over.id}`,
    sequence: [],
    container: 'bowl',
    station: 'stove',
    minPrice: 10,
    maxPrice: 20,
    patienceSeconds: 10,
    graceSeconds: 1,
    ...over,
});

const level = (over: Partial<LevelDef> = {}): LevelDef => ({
    number: 1,
    nameKey: 'level.1.name',
    chapter: 1,
    targetMoney: 100,
    firstOrderDelaySeconds: 0,
    initialOrderDelaySeconds: 1,
    orderSpawnGapSeconds: 2,
    rosterSize: 3,
    menu: ['dish_a'],
    ...over,
});

const tea = ing({ id: 'tea', requiresCooking: true, cookSeconds: 3 });
const boba = ing({ id: 'boba' });
const mango = ing({ id: 'mango', prepStep: 'chop', prepSeconds: 0.9, preparedResultId: 'mango_cube' });
const mangoCube = ing({ id: 'mango_cube' });
const extra = ing({ id: 'extra' });
const bowl = ing({ id: 'ctn_bowl', category: 'container' });
const plate = ing({ id: 'ctn_plate', category: 'container' });

/** 两味都在灶台上做（菜级 station 决定，不再按料的工序分台）。 */
const baseDish = dish({ id: 'dish_a', sequence: ['boba', 'tea'], station: 'stove' });

const ALL_INGREDIENTS = [tea, boba, mango, mangoCube, extra, bowl, plate];

/** 反复推进时钟并尝试动作，直到成功或超过上限。用于等待投料口转到空位。 */
function act(s: LevelSession, attempt: () => { ok: boolean }, maxTicks = 4000): boolean {
    for (let i = 0; i < maxTicks; i++) {
        if (attempt().ok) return true;
        s.tick(0.05);
    }
    return false;
}

/** 推进若干秒。 */
function run(s: LevelSession, seconds: number, step = 0.05): void {
    const ticks = Math.round(seconds / step);
    for (let i = 0; i < ticks; i++) s.tick(step);
}

/** 推进到条件成立，最多 seconds 秒。 */
function waitFor(s: LevelSession, predicate: () => boolean, seconds = 40): boolean {
    const ticks = Math.round(seconds / 0.05);
    for (let i = 0; i < ticks; i++) {
        if (predicate()) return true;
        s.tick(0.05);
    }
    return predicate();
}

/** 台上正在做这道甜品的那一格。 */
function slotOf(s: LevelSession, dishId: string): { role: StationRole; index: number; slot: StationSlot } | null {
    for (const station of s.stationList) {
        for (const slot of station.slots) {
            if (slot && slot.dishId === dishId) return { role: station.role, index: slot.index, slot };
        }
    }
    return null;
}

function stationOf(s: LevelSession, role: StationRole) {
    const found = s.stationList.find((station) => station.role === role);
    assert.ok(found, `找不到 ${role}`);
    return found;
}

test('DishBuild 严格按配方顺序接受原料，不能跳过也不能跳步', () => {
    const build = new DishBuild('dish_a', ['boba', 'tea']);
    assert.equal(build.tryPlace('tea'), false);
    assert.equal(build.tryPlace('boba'), true);
    assert.equal(build.expectedIngredientId, 'tea');
    assert.equal(build.tryPlace('tea'), true);
    assert.equal(build.isComplete, true);
    assert.equal(build.tryPlace('tea'), false);
});

test('没放容器时料一直跟着带子转，四张台都不收', () => {
    // 这里是「容器没放到工作台，小料不可以放上去」的那条规则：
    // 以前只要某张台有单在等这一味就先收进料槽，玩家看到的是「小料转着转着消失了」。
    const s = new LevelSession(
        level({ menu: ['dish_a'] }),
        [{ ...baseDish, patienceSeconds: 400 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);
    assert.equal(s.openOrders.length, 1);

    assert.equal(act(s, () => s.launchIngredient('tea')), true);
    // 转满一整圈（转速 0.07 圈/秒 ≈ 14.3 秒）：没有任何一张台该收它。
    run(s, 15);

    for (const station of s.stationList) {
        assert.equal(station.stockCount, 0, `${station.role} 上没有容器，不该收料`);
        assert.equal(station.usedSlots, 0);
    }
    assert.equal(s.beltEntries.filter((e) => e.item.kind === 'ingredient').length, 1, '料应当还在带上转');
    assert.equal(s.droppedCount, 0);

    // 菜单里没有的料根本投不出去，更不会被谁收走。
    assert.equal(s.launchIngredient('extra').reason, 'no_order');
});

test('容器上台之后，为这道菜后面那几味备的料才会进这张台的料槽', () => {
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: ['dish_a'] }),
        [{ ...baseDish, patienceSeconds: 400 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);

    assert.equal(act(s, () => s.dispenseContainer('bowl')), true, '容器先上带');
    assert.ok(waitFor(s, () => slotOf(s, 'dish_a') !== null, 25), '容器应当进灶台的工作区');

    // 灶台此刻等的是第一味（boba），先投第二味（tea）：下不了锅，但可以备进料槽。
    assert.equal(act(s, () => s.launchIngredient('tea')), true);
    const stove = stationOf(s, 'stove');
    assert.ok(waitFor(s, () => stove.stockCount === 1, 30), '容器在台上，后面的料可以备进料槽');
    assert.deepEqual(
        stove.stockEntries.map((entry) => `${entry.dishId}:${entry.ingredientId}`),
        ['dish_a:tea'],
        '备料要记清是为哪道甜品备的',
    );
    for (const role of ['prepare', 'fryer', 'boiler'] as const) {
        assert.equal(stationOf(s, role).stockCount, 0, `${role} 没有这张单，不该收`);
    }
    assert.equal(s.beltEntries.filter((e) => e.item.kind === 'ingredient').length, 0, '带上的料已被收走');
});

test('先放容器再投料：料转到那张台的存取区才被收下，别的台不碰', () => {
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: ['dish_a'] }),
        [{ ...baseDish, patienceSeconds: 400 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);

    assert.equal(act(s, () => s.dispenseContainer('bowl')), true, '容器先上带');
    run(s, 1.2);
    assert.equal(act(s, () => s.launchIngredient('boba')), true);
    run(s, 1.2);
    assert.equal(act(s, () => s.launchIngredient('tea')), true);

    assert.ok(waitFor(s, () => slotOf(s, 'dish_a') !== null, 25), '容器应当进灶台的工作区');
    assert.ok(
        waitFor(s, () => (slotOf(s, 'dish_a')?.slot.build.placedIngredientIds.length ?? 0) === 2, 30),
        '两味料都该被收下并下锅',
    );
    assert.equal(stationOf(s, 'prepare').stockCount, 0, '备料台不该收灶台的料');
    assert.equal(stationOf(s, 'stove').stockCount, 0, '收下的料会立刻倒进碗里，不在料槽里积压');
    assert.equal(s.beltEntries.filter((e) => e.item.kind === 'ingredient').length, 0, '带上的料都被收走了');
});

test('完整一单：放容器 → 容器上台 → 加料 → 火候到中线 → 点回带子 → 转到出餐口才交付', () => {
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: ['dish_a'] }),
        [{ ...baseDish, patienceSeconds: 400 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);

    // 1) 先把容器放上带子。
    assert.equal(act(s, () => s.dispenseContainer('bowl')), true);

    // 2) 再投两味料，让它们跟在容器后面。
    assert.ok(waitFor(s, () => s.belt.canPlaceAt(0), 5));
    assert.equal(act(s, () => s.launchIngredient('boba')), true);
    assert.equal(act(s, () => s.launchIngredient('tea')), true);

    // 3) 容器自己走到灶台，被放进工作区。
    assert.ok(waitFor(s, () => slotOf(s, 'dish_a') !== null, 25), '碗应当进灶台的工作区');

    // 4) 火候走到中线且料齐 → 做好。
    assert.ok(waitFor(s, () => slotOf(s, 'dish_a')?.slot.state === 'ready', 30), '料齐后应当做好');
    const placed = slotOf(s, 'dish_a');
    assert.ok(placed);
    assert.equal(placed.slot.build.placedIngredientIds.length, 2, '两味都在里面');

    // 5) 玩家点一下，成品放回**这张台的存取区**，不是直接结算。
    const stove = stationOf(s, 'stove');
    assert.equal(s.collect(placed.role, placed.index), 'ok');
    assert.equal(slotOf(s, 'dish_a'), null, '槽位腾出来了');
    assert.equal(s.collectedCount, 1);
    assert.equal(s.servedCount, 0, '点一下只是放回带子，不能当成交付');

    const onBelt = s.beltEntries.filter((e) => e.item.kind === 'container' && e.item.complete);
    assert.equal(onBelt.length, 1, '成品应当在带子上');
    const item = onBelt[0];
    assert.ok(item, '成品条目');
    assert.ok(
        phaseDistance(item.phase, stove.phase) * 14 <= 1 + 1e-9,
        `成品应当落在灶台的存取区里（相位差 ${(phaseDistance(item.phase, stove.phase) * 14).toFixed(2)} 格）`,
    );

    // 6) 成品转到出餐口才自动交付。
    assert.ok(waitFor(s, () => s.servedCount > 0, 30), '成品应当转到出餐口交付');
    assert.equal(s.openOrders.length, 0);
    assert.ok(s.wallet.amount >= baseDish.minPrice);
});

test('四张台点回的成品都落在自己那张台的存取区里，而不是出餐口', () => {
    // 灶台在左上角、出餐口在上边中点，只隔 3.5 格。以前用「前方最近的空格」，
    // 而格位相位间隔正好 1 格，最近的那个空格经常就是出餐口本身 —— 一放上去当帧结算，
    // 表现上就是「点一下直接提交」。
    const only = ing({ id: 'only' });
    const roles = ['prepare', 'stove', 'fryer', 'boiler'] as const;
    const dishes = roles.map((role) =>
        dish({ id: `dish_${role}`, sequence: ['only'], station: role, container: 'bowl', patienceSeconds: 400 }),
    );
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: dishes.map((d) => d.id) }),
        dishes,
        [only, bowl, plate],
    );
    s.tick(0.01);

    for (const role of roles) {
        const station = stationOf(s, role);
        const index = station.placeContainer(100, `dish_${role}`, 'bowl', ['only']);
        assert.ok(index >= 0, `${role} 应当有空槽`);
        assert.equal(station.feed(index, 'only'), true);
        run(s, 3);
        assert.equal(station.slotAt(index)?.state, 'ready', `${role} 应当做好`);

        for (let i = 0; i < s.belt.slotCount; i++) s.belt.remove(i); // 清空带子，让落点只由台决定
        const before = s.servedCount;
        assert.equal(s.collect(role, index), 'ok', `${role} 应当能领下来`);
        assert.equal(s.servedCount, before, `${role} 放下当帧不该交付`);

        const entry = s.beltEntries.find((e) => e.item.kind === 'container' && e.item.complete);
        assert.ok(entry, `${role} 的成品应当在带子上`);
        const gap = phaseDistance(entry.phase, station.phase) * CONVEYOR_SLOT_COUNT;
        assert.ok(gap <= 1 + 1e-9, `${role} 的成品离台 ${gap.toFixed(2)} 格，应在存取区内`);
    }
});

test('存取区被占满时成品改放区域外最近的一格，整条带子都满才 no_room', () => {
    const only = ing({ id: 'only' });
    const one = dish({ id: 'dish_x', sequence: ['only'], station: 'stove', container: 'bowl', patienceSeconds: 400 });
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: Array.from({ length: 6 }, () => 'dish_x') }),
        [one],
        [only, bowl, plate],
    );
    s.tick(0.01);
    const station = stationOf(s, 'stove');
    const index = station.placeContainer(100, 'dish_x', 'bowl', ['only']);
    station.feed(index, 'only');
    run(s, 3);
    assert.equal(station.slotAt(index)?.state, 'ready');

    // 把灶台存取区里的格位全占掉（只留远处空位）：成品要退到区域前方去。
    for (let i = 0; i < s.belt.slotCount; i++) {
        if (phaseDistance(s.belt.phaseOf(i), station.phase) * CONVEYOR_SLOT_COUNT <= 1.5) {
            s.belt.placeAt({ kind: 'ingredient', ingredientId: 'ghost' }, s.belt.phaseOf(i));
        }
    }
    assert.equal(s.belt.isFull, false, '只占了存取区那几格');
    assert.equal(s.collect('stove', index), 'ok', '存取区满了也要能领下来');
    const gap = (() => {
        const entry = s.beltEntries.find((e) => e.item.kind === 'container' && e.item.complete);
        return entry ? phaseDistance(entry.phase, station.phase) * CONVEYOR_SLOT_COUNT : -1;
    })();
    assert.ok(gap > 1.5, `应当退到存取区前方（实际 ${gap.toFixed(2)} 格）`);

    // 整条带子塞满：领不下来，成品仍留在台上。
    const again = station.placeContainer(101, 'dish_x', 'bowl', ['only']);
    station.feed(again, 'only');
    run(s, 3);
    for (let i = 0; i < s.belt.slotCount; i++) {
        if (!s.belt.get(i)) s.belt.placeAt({ kind: 'ingredient', ingredientId: 'ghost' }, s.belt.phaseOf(i));
    }
    assert.equal(s.belt.isFull, true);
    assert.equal(s.collect('stove', again), 'no_room');
    assert.equal(station.slotAt(again)?.state, 'ready', '领不下来时成品还在台上');
});

test('容器只进自己那张台：别的台让它转过去', () => {
    const boilerDish = dish({ id: 'dish_b', sequence: ['boba'], station: 'boiler', patienceSeconds: 400 });
    const s = new LevelSession(level({ targetMoney: 5000, menu: ['dish_b'] }), [boilerDish], ALL_INGREDIENTS);
    s.tick(0.01);
    assert.equal(act(s, () => s.dispenseContainer('bowl')), true);

    // 蒸笼在 0.375，起点到它之间先经过炸炉（0.125）：别的台不该把碗截走。
    run(s, 2);
    assert.equal(stationOf(s, 'fryer').usedSlots, 0, '炸炉不该接蒸笼的碗');
    assert.equal(stationOf(s, 'stove').usedSlots, 0, '灶台不该接蒸笼的碗');
    assert.equal(stationOf(s, 'prepare').usedSlots, 0, '备料台不该接蒸笼的碗');
    assert.equal(s.beltEntries.filter((e) => e.item.kind === 'container').length, 1, '容器还在带上');

    assert.ok(waitFor(s, () => slotOf(s, 'dish_b') !== null, 15), '最终应当进蒸笼');
    assert.equal(slotOf(s, 'dish_b')?.role, 'boiler');
});

test('没放容器时投的料留在带上；容器上台后转回来才被收下', () => {
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: ['dish_a'] }),
        [{ ...baseDish, patienceSeconds: 400 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);

    // 1) 先投第一味：台上没有容器，谁都不该收它。
    assert.equal(act(s, () => s.launchIngredient('boba')), true);
    run(s, 7);
    assert.equal(stationOf(s, 'stove').stockCount, 0, '没有容器，料槽不收料');
    assert.equal(s.beltEntries.filter((e) => e.item.kind === 'ingredient').length, 1, '料还在带上转');

    // 2) 容器上台后，之前投的那味料转回来才被收下。
    assert.equal(act(s, () => s.dispenseContainer('bowl')), true);
    assert.ok(waitFor(s, () => slotOf(s, 'dish_a') !== null, 25), '容器应当进灶台');
    assert.ok(
        waitFor(s, () => (slotOf(s, 'dish_a')?.slot.build.placedIngredientIds.length ?? 0) >= 1, 30),
        '之前投的料转回来应当被收下',
    );
    assert.equal(s.beltEntries.filter((e) => e.item.kind === 'ingredient').length, 0, '料已经被收走了');
    assert.equal(stationOf(s, 'stove').stockCount, 0, '收下的料会立刻下锅，不在料槽里积压');
});

test('切配产物按原始原料投：整颗芒果能填芒果粒那一格', () => {
    const fruitDish = dish({
        id: 'dish_m',
        sequence: ['mango_cube'],
        station: 'prepare',
        minPrice: 50,
        maxPrice: 50,
        patienceSeconds: 400,
    });
    const s = new LevelSession(level({ targetMoney: 5000, menu: ['dish_m'] }), [fruitDish], ALL_INGREDIENTS);
    s.tick(0.01);

    assert.equal(act(s, () => s.dispenseContainer('bowl')), true, '容器先上带，料才有去处');
    assert.ok(waitFor(s, () => s.belt.canPlaceAt(0), 5));
    assert.equal(act(s, () => s.launchIngredient('mango')), true);

    let served = false;
    for (let i = 0; i < 4000 && !served; i++) {
        s.tick(0.05);
        const slot = slotOf(s, 'dish_m');
        if (slot && slot.slot.state === 'ready') s.collect(slot.role, slot.index);
        served = s.drainServed().length > 0;
    }
    assert.equal(served, true, '切配完成后照常出餐');
});

test('成品不领就占着槽位：单槽的炸炉放不下第二只容器', () => {
    const fry = dish({ id: 'dish_f', sequence: ['boba'], station: 'fryer', container: 'plate', patienceSeconds: 400 });
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: ['dish_f', 'dish_f'], rosterSize: 3 }),
        [fry],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);
    run(s, 0.5);
    assert.equal(act(s, () => s.dispenseContainer('plate')), true);
    assert.ok(waitFor(s, () => slotOf(s, 'dish_f') !== null, 30), '第一只应当进炸炉');
    // 炸炉只有一口，先把容器放上去再投料。
    assert.ok(act(s, () => s.launchIngredient('boba')));
    assert.ok(waitFor(s, () => slotOf(s, 'dish_f')?.slot.state === 'ready', 30), '应当做好');

    // 第二只容器：槽位被成品占着，进不了台。
    run(s, 1.2);
    assert.equal(act(s, () => s.dispenseContainer('plate')), true);
    assert.ok(waitFor(s, () => s.beltEntries.some((e) => e.item.kind === 'container' && !e.item.complete), 25));
    assert.equal(stationOf(s, 'fryer').usedSlots, 1, '槽位仍被成品占着');
    assert.equal(s.collectedCount, 0);

    // 点走成品之后，第二只才能进台。
    const first = slotOf(s, 'dish_f');
    assert.ok(first);
    assert.equal(s.collect(first.role, first.index), 'ok');
    assert.ok(waitFor(s, () => stationOf(s, 'fryer').usedSlots === 1, 30), '腾出槽位后新容器才进得来');
});

test('同时最多挂三张订单，超时后立刻推下一张', () => {
    const quick = dish({ id: 'dish_q', sequence: ['boba'], station: 'stove', patienceSeconds: 3, graceSeconds: 0 });
    const menu = Array.from({ length: 12 }, () => 'dish_q');
    const s = new LevelSession(
        level({
            targetMoney: 100000,
            menu,
            rosterSize: 5, // 配置给 5，也要被卡片区的 3 张压住
            initialOrderDelaySeconds: 0.2,
            orderSpawnGapSeconds: 0.2,
        }),
        [quick],
        ALL_INGREDIENTS,
    );

    let maxOpen = 0;
    let emptyAfterExpire = 0;
    // 只跑 7.5 秒：菜单有 12 单，这段时间最多派 5 单，绝不会派空。
    for (let i = 0; i < 150; i++) {
        const before = s.openOrders.map((order) => order.id);
        s.tick(0.05);
        const after = s.openOrders.map((order) => order.id);
        maxOpen = Math.max(maxOpen, after.length);
        const expired = before.filter((id) => after.indexOf(id) < 0).length;
        // 有订单超时的这一帧，位子就该被下一单填上，不能空着等。
        if (expired > 0 && after.length < MAX_OPEN_ORDERS) emptyAfterExpire += 1;
    }
    assert.equal(maxOpen, MAX_OPEN_ORDERS, `同时在场的订单应当恰好压到 ${MAX_OPEN_ORDERS} 张（实测 ${maxOpen}）`);
    assert.ok(s.missedCount >= 1, '耐心只有 3 秒，应当有订单超时');
    assert.equal(emptyAfterExpire, 0, '超时腾出的位子当帧就补下一单，不会出现空槽');
});

test('一直不领会焦：焦了领不动，必须点掉才能继续做', () => {
    const fry = dish({ id: 'dish_f', sequence: ['boba'], station: 'fryer', container: 'plate', patienceSeconds: 400 });
    const s = new LevelSession(level({ targetMoney: 5000, menu: ['dish_f'] }), [fry], ALL_INGREDIENTS);
    s.tick(0.01);
    run(s, 0.5);
    assert.equal(act(s, () => s.dispenseContainer('plate')), true);
    assert.ok(waitFor(s, () => slotOf(s, 'dish_f') !== null, 30));
    assert.ok(act(s, () => s.launchIngredient('boba')));
    assert.ok(waitFor(s, () => slotOf(s, 'dish_f')?.slot.state === 'ready', 30));

    // 火候第二圈走满 = 焦掉。
    assert.ok(waitFor(s, () => slotOf(s, 'dish_f')?.slot.state === 'burnt', 30), '放着不管应当焦掉');
    const burnt = slotOf(s, 'dish_f');
    assert.ok(burnt);
    assert.equal(s.collect(burnt.role, burnt.index), 'not_ready', '焦掉的领不走');
    assert.equal(s.discardSlot(burnt.role, burnt.index), true, '点一下清掉');
    assert.equal(slotOf(s, 'dish_f'), null);
    assert.equal(s.burntCount, 1);
});

test('小料可点性：菜单里有的料不该被判成「用不到」，哪怕正在做第一味', () => {
    const three = dish({ id: 'dish_3', sequence: ['boba', 'tea', 'mango_cube'], station: 'stove', patienceSeconds: 400 });
    const s = new LevelSession(level({ targetMoney: 5000, menu: ['dish_3'] }), [three], ALL_INGREDIENTS);
    s.tick(0.01);

    // 碗先上台，但一碗料都还没放。
    run(s, 0.5);
    assert.equal(act(s, () => s.dispenseContainer('bowl')), true);
    assert.ok(waitFor(s, () => slotOf(s, 'dish_3') !== null, 25));
    assert.equal(slotOf(s, 'dish_3')?.slot.build.placedIngredientIds.length, 0);

    // 第一味到之前，第二、第三味都该能投：这正是之前「明明菜单里有却点不动」的场景。
    assert.equal(act(s, () => s.launchIngredient('tea')), true, '第二味应当能投');
    assert.equal(act(s, () => s.launchIngredient('mango')), true, '第三味（要切配的果料）也应当能投');
    // 菜单里没有的料才拒绝。
    assert.equal(s.launchIngredient('extra').reason, 'no_order');
});

test('切配产物按原始原料投：整颗芒果能填芒果粒那一格', () => {
    const fruitDish = dish({
        id: 'dish_m',
        sequence: ['mango_cube'],
        station: 'prepare',
        minPrice: 50,
        maxPrice: 50,
        patienceSeconds: 400,
    });
    const s = new LevelSession(level({ targetMoney: 5000, menu: ['dish_m'] }), [fruitDish], ALL_INGREDIENTS);
    s.tick(0.01);

    assert.equal(act(s, () => s.dispenseContainer('bowl')), true, '容器先上带，料才有去处');
    assert.ok(waitFor(s, () => s.belt.canPlaceAt(0), 5));
    assert.equal(act(s, () => s.launchIngredient('mango')), true);

    let served = false;
    for (let i = 0; i < 4000 && !served; i++) {
        s.tick(0.05);
        const slot = slotOf(s, 'dish_m');
        if (slot && slot.slot.state === 'ready') s.collect(slot.role, slot.index);
        served = s.drainServed().length > 0;
    }
    assert.equal(served, true, '切配完成后照常出餐');
});

test('容器投出时读取当前待提交餐品：不同类型订单各绑各的甜品', () => {
    const plateDish = dish({ id: 'dish_p', sequence: ['boba'], container: 'plate', patienceSeconds: 400 });
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: ['dish_a', 'dish_p'] }),
        [{ ...baseDish, patienceSeconds: 400 }, plateDish],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);
    run(s, 0.5);

    assert.equal(act(s, () => s.dispenseContainer('bowl')), true);
    run(s, 1.5);
    assert.equal(act(s, () => s.dispenseContainer('plate')), true);

    const bound = s.beltEntries
        .filter((e) => e.item.kind === 'container')
        .map((e) => (e.item.kind === 'container' ? `${e.item.containerKind}:${e.item.dishId}` : ''));
    assert.ok(bound.includes('bowl:dish_a'), `碗应当绑碗装甜品（实得 ${bound.join(',')}）`);
    assert.ok(bound.includes('plate:dish_p'), `碟应当绑碟装甜品（实得 ${bound.join(',')}）`);
});

test('容器类型必须与甜品一致：本关只做碗装时，碟子投不上去', () => {
    const s = new LevelSession(level({ menu: ['dish_a'] }), [baseDish], ALL_INGREDIENTS);
    s.tick(0.01);
    assert.equal(s.dispenseContainer('plate').reason, 'no_order');
    assert.equal(s.dispenseContainer('bowl').ok, true);
});

test('容器不是小料：用投小料的接口投容器会被拒绝', () => {
    const s = new LevelSession(level({ menu: ['dish_a'] }), [baseDish], ALL_INGREDIENTS);
    s.tick(0.01);
    assert.equal(s.launchIngredient('ctn_bowl').reason, 'use_container_slot');
});

test('没有订单时既不能投料也不能发容器', () => {
    const s = new LevelSession(level({ initialOrderDelaySeconds: 1000 }), [baseDish], ALL_INGREDIENTS);
    assert.equal(s.launchIngredient('boba').reason, 'no_order');
    assert.equal(s.dispenseContainer('bowl').reason, 'no_order');
});

test('投料口没有空位时拒绝投放，不会丢料', () => {
    const s = new LevelSession(level({ menu: ['dish_a'] }), [baseDish], ALL_INGREDIENTS);
    s.tick(0.01);
    assert.equal(s.launchIngredient('boba').ok, true);
    assert.equal(s.launchIngredient('tea').reason, 'input_busy');
    run(s, 3);
    assert.equal(act(s, () => s.launchIngredient('tea')), true, '稍等片刻还能补投');
    assert.equal(s.droppedCount, 0, '被拒绝的料不该被静默丢弃');
});

test('同一种小料在带上最多 2 份，防止狂点把带子塞满', () => {
    const s = new LevelSession(
        level({ menu: ['dish_a', 'dish_a', 'dish_a'], rosterSize: 3 }),
        [{ ...baseDish, patienceSeconds: 400 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);
    let accepted = 0;
    let maxOnBelt = 0;
    for (let i = 0; i < 400; i++) {
        if (s.launchIngredient('boba').ok) accepted += 1;
        s.tick(0.05);
        const onBelt = s.beltEntries.filter(
            (e) => e.item.kind === 'ingredient' && e.item.ingredientId === 'boba',
        ).length;
        maxOnBelt = Math.max(maxOnBelt, onBelt);
    }
    assert.ok(accepted >= 1, '正常投料不该被挡住');
    assert.ok(maxOnBelt <= 2, `同一种料在带上最多 2 份（实测 ${maxOnBelt}）`);
});

test('本关用不到的台会被标成未启用', () => {
    const s = new LevelSession(level({ menu: ['dish_a'] }), [baseDish], ALL_INGREDIENTS);
    const roles = s.activeRoles;
    assert.equal(roles.has('stove'), true);
    assert.equal(roles.has('prepare'), false);
    assert.equal(roles.has('fryer'), false);
    assert.equal(roles.has('boiler'), false);
});

test('垃圾桶能丢掉带上没用的东西，丢完带子空出来', () => {
    const s = new LevelSession(level({ menu: ['dish_a'] }), [baseDish], ALL_INGREDIENTS);
    s.tick(0.01);
    assert.equal(s.discardFromBelt(), false, '空带子没得丢');
    assert.equal(act(s, () => s.dispenseContainer('bowl')), true);
    run(s, 1);
    assert.equal(s.discardFromBelt(), true);
    assert.equal(s.beltEntries.length, 0);
});

test('拖进垃圾桶只丢掉被拖的那一件，旁边的物品不受影响', () => {
    const s = new LevelSession(level({ menu: ['dish_a'] }), [baseDish], ALL_INGREDIENTS);
    s.tick(0.01);
    assert.equal(act(s, () => s.launchIngredient('boba')), true);
    run(s, 0.5);
    assert.equal(act(s, () => s.launchIngredient('tea')), true);

    const items = s.beltEntries.map((entry) => entry.item);
    assert.equal(items.length, 2, '带上应当有两件料');
    const dragged = items[0];
    assert.ok(dragged);

    assert.equal(s.discardItem(dragged), true);
    assert.equal(s.beltEntries.length, 1, '只少了一件');
    assert.equal(s.beltEntries[0]?.item, items[1], '丢的必须是被拖的那一件');
    assert.equal(s.discardCount, 1);
    assert.equal(s.discardItem(dragged), false, '已经不在带上了，再丢一次无效');
});

test('带子被没人要的东西塞满时，3 秒硬死锁判负而不是永远 playing', () => {
    const s = new LevelSession(
        level({ targetMoney: 5000, menu: ['dish_a'] }),
        [{ ...baseDish, patienceSeconds: 400 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);

    const step = 1 / 14 / 0.07;
    for (let i = 0; i < 400 && !s.belt.isFull; i++) {
        s.belt.placeAt({ kind: 'ingredient', ingredientId: 'ghost' }, 0);
        s.tick(step);
    }
    assert.equal(s.belt.isFull, true, '14 格应当塞满');

    let elapsed = 0;
    while (s.status === 'playing' && elapsed < 12) {
        s.tick(0.1);
        elapsed += 0.1;
    }
    assert.equal(s.status, 'lose_belt_deadlock');
    assert.ok(elapsed <= 6, `硬死锁应当在几秒内收敛（实际 ${elapsed.toFixed(1)} 秒）`);
});

test('菜单耗尽且没赚够目标 → 目标未达成', () => {
    const s = new LevelSession(
        level({ targetMoney: 100000 }),
        [{ ...baseDish, patienceSeconds: 5 }],
        ALL_INGREDIENTS,
    );
    s.tick(0.01);
    for (let i = 0; i < 400 && s.status === 'playing'; i++) s.tick(0.1);
    assert.equal(s.status, 'lose_target_missed');
    assert.equal(s.missedCount, 1);
});

test('复活：没有失败或没有可找回的订单时不扣款', () => {
    const s = new LevelSession(level({ targetMoney: 100 }), [baseDish], ALL_INGREDIENTS);
    s.wallet.earn(60);
    assert.deepEqual(s.revive(), { ok: false, reason: 'not_failed' });
    assert.equal(s.wallet.amount, 60);
});

test('复活：找回错过的订单，并清空带子与工作台，避免堵死', () => {
    const paying = dish({
        id: 'dish_p',
        sequence: ['boba'],
        container: 'plate',
        station: 'prepare',
        minPrice: 50,
        maxPrice: 50,
        patienceSeconds: 200,
    });
    const s = new LevelSession(level({ targetMoney: 100, menu: ['dish_p'] }), [paying], ALL_INGREDIENTS);
    s.wallet.earn(60);
    s.tick(0.01);
    for (let i = 0; i < 3000 && s.status === 'playing'; i++) s.tick(0.1);
    assert.equal(s.status, 'lose_target_missed');
    assert.equal(s.canRevive, true);

    // 失败后带子上还有东西（模拟玩家乱投留下的残局）。
    s.belt.placeAt({ kind: 'ingredient', ingredientId: 'boba' }, 0);

    assert.deepEqual(s.revive(), { ok: true, price: 50 });
    assert.equal(s.wallet.amount, 10);
    assert.equal(s.status, 'playing');
    assert.equal(s.beltEntries.length, 0, '复活清场');
    assert.ok(s.stationList.every((station) => station.stockCount === 0 && station.usedSlots === 0));
    assert.equal(s.openOrders.length, 1);
});

test('复活：金币不足时拒绝且不改变失败状态', () => {
    const s = new LevelSession(level({ targetMoney: 100 }), [baseDish], ALL_INGREDIENTS);
    s.tick(0.01);
    for (let i = 0; i < 300 && s.status === 'playing'; i++) s.tick(0.1);
    assert.equal(s.status, 'lose_target_missed');
    assert.deepEqual(s.revive(), { ok: false, reason: 'not_enough_coins' });
    assert.equal(s.status, 'lose_target_missed');
});

test('订单里的甜品不存在时构造期就报错', () => {
    assert.throws(() => new LevelSession(level({ menu: ['nope'] }), [baseDish], ALL_INGREDIENTS), /不存在的甜品/);
});
