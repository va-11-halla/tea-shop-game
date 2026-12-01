// 一次性数据迁移：把原始资料的数据表转换为奶茶主题。数值原样保留，只替换 id 与名称。
// 用法：node scripts/migrate-original-tables.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const project = join(here, '..');
const sourceDir = 'D:/games/teacooking/data/tables';
const outDir = join(project, 'assets', 'resources', 'configs', 'raw');

function readCsv(path) {
    const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '');
    const lines = text.trim().split(/\r?\n/);
    const header = lines[0].split(',');
    return lines.slice(1).map((line) => {
        const cells = line.split(',');
        const row = {};
        header.forEach((name, i) => (row[name] = (cells[i] ?? '').trim()));
        return row;
    });
}

/** 主题映射：原作 id -> 奶茶 id / 中文名 / 分类。 */
const FOOD_MAP = {
    food_burger_bun: ['ing_tea_black', '黑茶底', 'base'],
    food_burger_cheese: ['ing_milk_foam', '奶盖', 'foam'],
    food_burger_meat: ['ing_boba', '黑糖珍珠', 'topping'],
    food_burger_tomato: ['ing_mango', '芒果', 'fruit'],
    food_burger_tomato_cut: ['ing_mango_dice', '芒果丁', 'fruit'],
    food_fries_chicken: ['ing_coconut_jelly', '椰果', 'topping'],
    food_fries_jalapeno: ['ing_lime', '青柠片', 'fruit'],
    food_fries_onion: ['ing_taro_ball', '芋圆', 'topping'],
    food_fries_potato: ['ing_sweet_potato', '红薯', 'fruit'],
    food_fries_potato_cut: ['ing_sweet_potato_cube', '红薯块', 'fruit'],
    food_hotdog_bun: ['ing_cup_base', '特调茶底', 'base'],
    food_hotdog_cheese: ['ing_cream', '淡奶油', 'foam'],
    food_hotdog_onion: ['ing_osmanthus', '桂花', 'topping'],
    food_hotdog_onion_cut: ['ing_osmanthus_flake', '桂花碎', 'topping'],
    food_hotdog_sausage: ['ing_pudding', '布丁', 'topping'],
    food_plate: ['cup', '杯子', 'plate'],
};

/** 原作工位 -> 奶茶工位。Stove=Fryer=Boiler 分别对应冲泡台、打冰台、煮制台。 */
const STATION_MAP = { Stove: 'stove', Fryer: 'fryer', Boiler: 'boiler', None: 'none' };

const DISH_MAP = {
    dish_burger_cheeseburger: ['drink_boba_cheese', '芝士黑糖奶茶'],
    dish_burger_classic: ['drink_boba_classic', '经典黑糖奶茶'],
    dish_burger_deluxe: ['drink_boba_deluxe', '豪华黑糖奶茶'],
    dish_burger_steak: ['drink_boba_pure', '纯珍珠奶茶'],
    dish_burger_tomato: ['drink_mango_boba', '芒果黑糖奶茶'],
    dish_fries_chicken: ['drink_coconut_fruit', '椰果果茶'],
    dish_fries_classic: ['drink_fruit_classic', '经典果茶'],
    dish_fries_jalapeno: ['drink_lime_fruit', '青柠果茶'],
    dish_fries_onion: ['drink_taro_fruit', '芋圆果茶'],
    dish_fries_the_coop: ['drink_triple_fruit', '三重果茶'],
    dish_fries_the_dipper: ['drink_double_fruit', '双料果茶'],
    dish_fries_the_overload: ['drink_overload_fruit', '超载果茶'],
    dish_fries_the_rodeo: ['drink_rodeo_fruit', '牛仔果茶'],
    dish_hotdog_cheese: ['drink_pudding_cheese', '芝士布丁特调'],
    dish_hotdog_classic: ['drink_pudding_classic', '经典布丁特调'],
    dish_hotdog_onion: ['drink_osmanthus_pudding', '桂花布丁特调'],
    dish_hotdog_the_works: ['drink_pudding_works', '全料布丁特调'],
};

function mapFoodId(id) {
    return FOOD_MAP[id]?.[0] ?? id;
}

const foods = readCsv(join(sourceDir, 'foods.csv'));
const dishes = readCsv(join(sourceDir, 'dishes.csv'));
const levelsFull = readCsv(join(sourceDir, 'levels_full.csv'));

const ingredientRows = [];
const i18n = [];
for (const f of foods) {
    const [nid, zh, cat] = FOOD_MAP[f.id] ?? [f.id, f.id, 'misc'];
    const prepStep = f.prep_step === 'Chop' ? 'chop' : 'none';
    const station = f.requires_cooking === 'True' ? STATION_MAP[f.station] : 'none';
    ingredientRows.push({
        id: nid,
        name_key: `ing.${nid}`,
        category: cat,
        station,
        requires_cooking: f.requires_cooking === 'True' ? 'true' : 'false',
        cook_seconds: f.requires_cooking === 'True' ? f.cook_add_s : '0',
        prep_step: prepStep,
        prep_seconds: prepStep === 'chop' ? f.chop_s : '0',
        prepared_result: f.prepared_result ? mapFoodId(f.prepared_result) : '',
    });
    i18n.push([`ing.${nid}`, zh]);
}

const drinkRows = [];
for (const d of dishes) {
    const [nid, zh] = DISH_MAP[d.id] ?? [d.id, d.id];
    const sequence = d.sequence.split('>').map((s) => mapFoodId(s.trim())).join('|');
    drinkRows.push({
        id: nid,
        name_key: `drink.${nid}`,
        sequence,
        min_price: d.min_price,
        max_price: d.max_price,
        patience_seconds: d.patience_s,
        grace_seconds: d.grace_s,
    });
    i18n.push([`drink.${nid}`, zh]);
}

// 第一阶段只做前 3 关，数值与正式表一致；roster_size 原作未证实，取 3。
const LEVEL_NAMES = ['第一天', '第二天', '第三天'];
const levelRows = [];
levelsFull.slice(0, 3).forEach((l, index) => {
    const menu = l.menu.split('|').map((s) => DISH_MAP[s.trim()]?.[0] ?? s.trim());
    levelRows.push({
        number: l.number,
        name_key: `level.${l.number}.name`,
        chapter: l.chapter,
        target_money: l.target_money,
        plate_count: l.plate_count,
        stove_count: l.stove_count,
        fryer_count: l.fryer_count,
        boiler_count: l.boiler_count,
        first_order_delay_s: l.first_order_delay_s,
        initial_order_delay_s: l.initial_order_delay_s,
        order_spawn_gap_s: l.order_spawn_gap_s,
        roster_size: '3',
        menu: menu.join('|'),
    });
    i18n.push([`level.${l.number}.name`, LEVEL_NAMES[index] ?? `第 ${l.number} 天`]);
});

function toCsv(columns, rows) {
    const lines = [columns.join(',')];
    for (const row of rows) lines.push(columns.map((c) => row[c] ?? '').join(','));
    return `${lines.join('\n')}\n`;
}

mkdirSync(outDir, { recursive: true });
writeFileSync(
    join(outDir, 'ingredients.csv'),
    toCsv(
        ['id', 'name_key', 'category', 'station', 'requires_cooking', 'cook_seconds', 'prep_step', 'prep_seconds', 'prepared_result'],
        ingredientRows,
    ),
    'utf8',
);
writeFileSync(
    join(outDir, 'drinks.csv'),
    toCsv(['id', 'name_key', 'sequence', 'min_price', 'max_price', 'patience_seconds', 'grace_seconds'], drinkRows),
    'utf8',
);
writeFileSync(
    join(outDir, 'levels.csv'),
    toCsv(
        [
            'number', 'name_key', 'chapter', 'target_money', 'plate_count', 'stove_count', 'fryer_count',
            'boiler_count', 'first_order_delay_s', 'initial_order_delay_s', 'order_spawn_gap_s', 'roster_size', 'menu',
        ],
        levelRows,
    ),
    'utf8',
);

const i18nRows = i18n.map(([key, zh_cn]) => ({ key, zh_cn }));
writeFileSync(
    join(outDir, 'i18n_zh_cn.csv'),
    toCsv(['key', 'zh_cn'], i18nRows),
    'utf8',
);

// 美术映射：食材与饮品各指向一张占位图，正式美术替换时只改 path。
const ART_COLORS = [
    'ing', 'drink',
];
const artRows = [];
for (const row of ingredientRows) artRows.push({ key: row.id, path: `art/sprites/ingredients/${row.id}.png` });
for (const row of drinkRows) artRows.push({ key: row.id, path: `art/sprites/drinks/${row.id}.png` });
writeFileSync(join(outDir, 'art_map.csv'), toCsv(['key', 'path'], artRows), 'utf8');

console.log(`食材 ${ingredientRows.length}，饮品 ${drinkRows.length}，关卡 ${levelRows.length}，文案 ${i18nRows.length}`);
console.log('未映射的食材:', Object.keys(FOOD_MAP).length, '源食材', foods.length);
