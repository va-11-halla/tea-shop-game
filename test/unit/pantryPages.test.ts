import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PANTRY } from '../../assets/scripts/presentation/world/layout';
import { PANTRY_CATEGORIES, buildPantryPages, resolvePantryIndex } from '../../assets/scripts/presentation/world/pantryPages';
import type { IngredientDef } from '../../assets/scripts/domain/config/types';

function ing(id: string, category: string, preparedResultId: string | null = null): IngredientDef {
    return {
        id,
        nameKey: `ing.${id}`,
        category,
        requiresCooking: false,
        cookSeconds: 0,
        prepStep: preparedResultId ? 'chop' : 'none',
        prepSeconds: 0,
        preparedResultId,
    };
}

/** 小料 8 项 —— 去掉炸鲜奶后正好一页装下，不再拆页。 */
const TOPPINGS = [
    'ing_taro_ball',
    'ing_sago',
    'ing_grass_jelly',
    'ing_lotus_seed',
    'ing_tremella',
    'ing_red_date',
    'ing_sesame_ball',
    'ing_taro_cake',
];

const INGREDIENTS: IngredientDef[] = [
    ing('ing_red_bean', 'base'),
    ...TOPPINGS.map((id) => ing(id, 'topping')),
    ing('ing_mango', 'fruit', 'ing_mango_cube'),
    ing('ing_mango_cube', 'fruit'),
    ing('ing_lychee', 'fruit'),
    ing('ing_osmanthus_syrup', 'syrup'),
    ing('ctn_bowl', 'container'),
];

test('小料 8 项一页放下，不再出现「小料 1/2」', () => {
    const pages = buildPantryPages(INGREDIENTS, new Set(TOPPINGS), PANTRY.maxSlots);
    const toppingPages = pages.filter((page) => page.category === 'topping');

    assert.equal(toppingPages.length, 1, '小料只占一页');
    assert.equal(toppingPages[0]?.items.length, 8, '一页 8 个');
    assert.deepEqual(
        toppingPages[0]?.items.map((item) => item.id),
        TOPPINGS,
        '页内顺序与原料表一致',
    );
    for (const page of pages) {
        assert.ok(page.items.length <= PANTRY.maxSlots, `${page.id} 不超过单页容量`);
    }
});

test('分类不跨页混排，页内顺序与原料表一致', () => {
    const pages = buildPantryPages(INGREDIENTS, new Set(), PANTRY.maxSlots);
    const seen: string[] = [];
    for (const page of pages) {
        const groups = page.items.map((item) => INGREDIENTS.find((i) => i.id === item.id)?.category);
        assert.equal(new Set(groups).size, 1, `${page.id} 只放一个分类`);
        seen.push(...page.items.map((item) => item.id));
    }
    // 每个原料只出现一次。
    assert.equal(new Set(seen).size, seen.length, '没有重复槽位');
});

test('页 id 单页分类沿用分类名；仍支持把超量分类拆页', () => {
    const pages = buildPantryPages(INGREDIENTS, new Set(), PANTRY.maxSlots);
    assert.deepEqual(
        pages.map((page) => page.id),
        ['base', 'topping', 'fruit', 'syrup'],
    );
    assert.deepEqual(
        pages.map((page) => `${page.page}/${page.pages}`),
        ['1/1', '1/1', '1/1', '1/1'],
    );

    // 单页容量调小后拆页逻辑仍在：小料 8 项按 3 个一页切成 3 页。
    const split = buildPantryPages(INGREDIENTS, new Set(), 3).filter((page) => page.category === 'topping');
    assert.deepEqual(
        split.map((page) => `${page.id} ${page.page}/${page.pages}`),
        ['topping-1 1/3', 'topping-2 2/3', 'topping-3 3/3'],
    );
});

test('切配产物不上台面，配方引用它时由调用方映射回原始原料', () => {
    const pages = buildPantryPages(INGREDIENTS, new Set(), PANTRY.maxSlots);
    const ids = pages.flatMap((page) => page.items.map((item) => item.id));
    assert.ok(!ids.includes('ing_mango_cube'), '切配产物不在台面上');
    assert.ok(ids.includes('ing_mango'), '原始芒果在台面上');
});

test('空分类仍留一个置灰页签；other 没有原料时不出现；容器不进小料页', () => {
    const pages = buildPantryPages(INGREDIENTS, new Set(), PANTRY.maxSlots);
    const syrup = pages.find((page) => page.category === 'syrup');
    assert.ok(syrup, '浇头只有 1 项也占一页');
    assert.equal(syrup?.items.length, 1);
    assert.ok(!pages.some((page) => page.category === 'other'), 'other 无原料时不出现');
    assert.ok(!pages.some((page) => page.category === 'container'), '容器不进小料页');

    // 小料全空也给一页，玩家知道这类存在但本关用不到。
    const empty = buildPantryPages([], new Set(), PANTRY.maxSlots);
    assert.deepEqual(
        empty.map((page) => page.id),
        ['base', 'topping', 'fruit', 'syrup'],
    );
});

test('分类顺序固定：底料 → 小料 → 果料 → 浇头', () => {
    assert.deepEqual([...PANTRY_CATEGORIES], ['base', 'topping', 'fruit', 'syrup', 'other']);
    const pages = buildPantryPages(INGREDIENTS, new Set(), PANTRY.maxSlots);
    const order = pages.map((page) => page.category).filter((c, i, list) => list.indexOf(c) === i);
    assert.deepEqual(order, ['base', 'topping', 'fruit', 'syrup']);
});

test('页签下标只做范围收敛：玩家选哪页就停在哪页', () => {
    // 用小容量构造多页，验证「整页都是置灰料」时也停得住。
    const pages = buildPantryPages(INGREDIENTS, new Set(), 3);
    const tabs = pages.map((page) => ({ id: page.id }));

    const toppingPages = pages.filter((page) => page.category === 'topping');
    assert.ok(toppingPages.length > 1, '小料被拆成多页（前提）');
    const secondTopping = pages.findIndex((page) => page.category === 'topping' && page.page === 2);
    assert.equal(resolvePantryIndex(tabs, secondTopping), secondTopping);

    // 原地：任何合法下标都原样返回。
    for (let i = 0; i < tabs.length; i++) assert.equal(resolvePantryIndex(tabs, i), i);

    // 越界（切关后页数变少）回到第 0 页。
    assert.equal(resolvePantryIndex(tabs, tabs.length), 0);
    assert.equal(resolvePantryIndex(tabs, -1), 0);
    assert.equal(resolvePantryIndex([], 3), 0);
});
