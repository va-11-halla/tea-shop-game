import { hasKey } from './record';
import type { DrinkDef, GameConfig, IngredientDef } from './types';

/** 单个工位的最大数量。超出时视为数据错误。 */
export const MAX_STATION_COUNT = 3;

interface ValidationContext {
    ingredients: Map<string, IngredientDef>;
    drinks: Map<string, DrinkDef>;
    i18n: Readonly<Record<string, string>>;
    artMap: Readonly<Record<string, string>>;
    errors: string[];
}

/**
 * 检查配置的结构与引用关系，返回全部问题的文字描述。空数组表示通过。
 * 运行时加载与构建前校验都使用这一份规则。
 */
export function validateConfig(config: GameConfig): string[] {
    const errors: string[] = [];
    const ctx: ValidationContext = {
        ingredients: indexById(config.ingredients, 'ingredients.csv', errors),
        drinks: indexById(config.drinks, 'drinks.csv', errors),
        i18n: config.i18n,
        artMap: config.artMap,
        errors,
    };

    for (const ingredient of config.ingredients) {
        validateIngredient(ingredient, ctx);
    }
    for (const drink of config.drinks) {
        validateDrink(drink, ctx);
    }
    validateLevels(config, ctx);
    validateArtCoverage(config, ctx);

    return errors;
}

function indexById<T extends { id: string }>(
    items: readonly T[],
    table: string,
    errors: string[],
): Map<string, T> {
    const map = new Map<string, T>();
    for (const item of items) {
        if (item.id === '') continue;
        if (map.has(item.id)) {
            errors.push(`${table}: id 重复 "${item.id}"`);
        } else {
            map.set(item.id, item);
        }
    }
    return map;
}

function checkName(ctx: ValidationContext, where: string, nameKey: string): void {
    if (nameKey !== '' && !hasKey(ctx.i18n, nameKey)) {
        ctx.errors.push(`${where}: name_key "${nameKey}" 在 i18n_zh_cn.csv 中不存在`);
    }
}

function validateIngredient(ing: IngredientDef, ctx: ValidationContext): void {
    const where = `ingredients.csv「${ing.id}」`;

    if (ing.requiresCooking && ing.station === 'none') {
        ctx.errors.push(`${where}: requires_cooking=true 时 station 不能为 none`);
    }
    if (!ing.requiresCooking && ing.station !== 'none') {
        ctx.errors.push(`${where}: requires_cooking=false 时 station 必须为 none（当前为 ${ing.station}）`);
    }
    if (ing.cookSeconds < 0) {
        ctx.errors.push(`${where}: cook_seconds 不能为负数`);
    }
    if (ing.requiresCooking && ing.cookSeconds <= 0) {
        ctx.errors.push(`${where}: 需要烹饪时 cook_seconds 必须大于 0`);
    }

    if (ing.prepStep === 'chop') {
        if (ing.prepSeconds <= 0) {
            ctx.errors.push(`${where}: prep_step=chop 时 prep_seconds 必须大于 0`);
        }
        if (ing.preparedResultId === null) {
            ctx.errors.push(`${where}: prep_step=chop 时必须填写 prepared_result`);
        } else if (ing.preparedResultId === ing.id) {
            ctx.errors.push(`${where}: prepared_result 不能指向自身`);
        } else if (!ctx.ingredients.has(ing.preparedResultId)) {
            ctx.errors.push(`${where}: prepared_result "${ing.preparedResultId}" 不存在`);
        }
    } else {
        if (ing.preparedResultId !== null) {
            ctx.errors.push(`${where}: prep_step=none 时 prepared_result 必须为空`);
        }
        if (ing.prepSeconds !== 0) {
            ctx.errors.push(`${where}: prep_step=none 时 prep_seconds 必须为 0`);
        }
    }

    checkName(ctx, where, ing.nameKey);
}

function validateDrink(drink: DrinkDef, ctx: ValidationContext): void {
    const where = `drinks.csv「${drink.id}」`;

    if (drink.sequence.length === 0) {
        ctx.errors.push(`${where}: sequence 不能为空`);
    }
    for (const ingredientId of drink.sequence) {
        const ing = ctx.ingredients.get(ingredientId);
        if (!ing) {
            ctx.errors.push(`${where}: sequence 引用了不存在的食材 "${ingredientId}"`);
        } else if (ing.prepStep === 'chop') {
            ctx.errors.push(
                `${where}: sequence 中的 "${ingredientId}" 需先切配，应改用 "${ing.preparedResultId}"`,
            );
        }
    }

    if (drink.minPrice < 0) {
        ctx.errors.push(`${where}: min_price 不能为负数`);
    }
    if (drink.minPrice > drink.maxPrice) {
        ctx.errors.push(`${where}: min_price (${drink.minPrice}) 大于 max_price (${drink.maxPrice})`);
    }
    if (drink.patienceSeconds <= 0) {
        ctx.errors.push(`${where}: patience_seconds 必须大于 0`);
    }
    if (drink.graceSeconds < 0) {
        ctx.errors.push(`${where}: grace_seconds 不能为负数`);
    }

    checkName(ctx, where, drink.nameKey);
}

function validateLevels(config: GameConfig, ctx: ValidationContext): void {
    const seenNumbers = new Set<number>();

    for (const level of config.levels) {
        const where = `levels.csv 第 ${level.number} 关`;

        if (seenNumbers.has(level.number)) {
            ctx.errors.push(`${where}: 关卡号重复`);
        }
        seenNumbers.add(level.number);

        if (level.targetMoney <= 0) {
            ctx.errors.push(`${where}: target_money 必须大于 0`);
        }
        for (const [field, value] of [
            ['brew_count', level.brewCount],
            ['boil_count', level.boilCount],
        ] as const) {
            if (value < 0 || value > MAX_STATION_COUNT) {
                ctx.errors.push(`${where}: ${field} 必须在 0 到 ${MAX_STATION_COUNT} 之间`);
            }
        }
        if (level.cupCount < 1) {
            ctx.errors.push(`${where}: cup_count 至少为 1`);
        }
        if (level.firstOrderDelaySeconds < 0 || level.initialOrderDelaySeconds < 0) {
            ctx.errors.push(`${where}: 首单与初始延迟不能为负数`);
        }
        if (level.orderSpawnGapSeconds <= 0) {
            ctx.errors.push(`${where}: order_spawn_gap_s 必须大于 0`);
        }
        if (level.menu.length === 0) {
            ctx.errors.push(`${where}: menu 不能为空`);
        }

        // 菜单中用到的需烹饪工位，关卡必须配置至少 1 个对应工位。
        const needs = { brew: false, boil: false };
        for (const drinkId of level.menu) {
            const drink = ctx.drinks.get(drinkId);
            if (!drink) {
                ctx.errors.push(`${where}: menu 引用了不存在的饮品 "${drinkId}"`);
                continue;
            }
            for (const ingredientId of drink.sequence) {
                const ing = ctx.ingredients.get(ingredientId);
                if (ing && ing.requiresCooking && (ing.station === 'brew' || ing.station === 'boil')) {
                    needs[ing.station] = true;
                }
            }
        }
        if (needs.brew && level.brewCount === 0) {
            ctx.errors.push(`${where}: 菜单需要 brew 工位，但 brew_count 为 0`);
        }
        if (needs.boil && level.boilCount === 0) {
            ctx.errors.push(`${where}: 菜单需要 boil 工位，但 boil_count 为 0`);
        }

        checkName(ctx, where, level.nameKey);
    }
}

function validateArtCoverage(config: GameConfig, ctx: ValidationContext): void {
    const ids = [...config.ingredients.map((i) => i.id), ...config.drinks.map((d) => d.id)];
    for (const id of ids) {
        if (id === '') continue;
        if (!hasKey(ctx.artMap, id)) {
            ctx.errors.push(`art_map.csv: 缺少 "${id}" 的美术映射`);
        }
    }
}
