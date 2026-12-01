import { hasKey } from './record';
import type { DishDef, GameConfig, IngredientDef } from './types';
import { CONTAINER_CATEGORY, CONTAINER_ITEMS, CONTAINER_KINDS } from './types';

interface ValidationContext {
    ingredients: Map<string, IngredientDef>;
    dishes: Map<string, DishDef>;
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
        dishes: indexById(config.dishes, 'dishes.csv', errors),
        i18n: config.i18n,
        artMap: config.artMap,
        errors,
    };

    validateContainers(config, ctx);
    for (const ingredient of config.ingredients) {
        validateIngredient(ingredient, ctx);
    }
    for (const dish of config.dishes) {
        validateDish(dish, ctx);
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

/** 两种容器（碗 / 碟）必须在 ingredients 表里有对应行，界面与美术映射才有东西可查。 */
function validateContainers(config: GameConfig, ctx: ValidationContext): void {
    for (const kind of CONTAINER_KINDS) {
        const id = CONTAINER_ITEMS[kind];
        const def = ctx.ingredients.get(id);
        if (!def) {
            ctx.errors.push(`ingredients.csv: 缺少容器行 "${id}"（${kind} 的容器）`);
            continue;
        }
        if (def.category !== CONTAINER_CATEGORY) {
            ctx.errors.push(`ingredients.csv「${id}」: 容器行的 category 必须为 ${CONTAINER_CATEGORY}`);
        }
    }
    // 界面上只画两种容器按钮：多出来的容器行没有入口，等于配置写错了。
    const rows = config.ingredients.filter((i) => i.category === CONTAINER_CATEGORY);
    if (rows.length !== CONTAINER_KINDS.length) {
        ctx.errors.push(
            `ingredients.csv: category=${CONTAINER_CATEGORY} 的行必须是 ${CONTAINER_KINDS.length} 行（碗 / 碟），实际 ${rows.length} 行`,
        );
    }
}

function validateIngredient(ing: IngredientDef, ctx: ValidationContext): void {
    const where = `ingredients.csv「${ing.id}」`;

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

function validateDish(dish: DishDef, ctx: ValidationContext): void {
    const where = `dishes.csv「${dish.id}」`;

    if (dish.sequence.length === 0) {
        ctx.errors.push(`${where}: sequence 不能为空`);
    }
    for (const ingredientId of dish.sequence) {
        const ing = ctx.ingredients.get(ingredientId);
        if (!ing) {
            ctx.errors.push(`${where}: sequence 引用了不存在的原料 "${ingredientId}"`);
        } else if (ing.prepStep === 'chop') {
            ctx.errors.push(`${where}: sequence 中的 "${ingredientId}" 需先切配，应改用 "${ing.preparedResultId}"`);
        } else if (ing.category === CONTAINER_CATEGORY) {
            ctx.errors.push(`${where}: sequence 中不能包含容器（容器由 container 列指定）`);
        }
    }

    if (dish.minPrice < 0) {
        ctx.errors.push(`${where}: min_price 不能为负数`);
    }
    if (dish.minPrice > dish.maxPrice) {
        ctx.errors.push(`${where}: min_price (${dish.minPrice}) 大于 max_price (${dish.maxPrice})`);
    }
    if (dish.patienceSeconds <= 0) {
        ctx.errors.push(`${where}: patience_seconds 必须大于 0`);
    }
    if (dish.graceSeconds < 0) {
        ctx.errors.push(`${where}: grace_seconds 不能为负数`);
    }

    checkName(ctx, where, dish.nameKey);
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
        if (level.rosterSize < 1) {
            ctx.errors.push(`${where}: roster_size 至少为 1`);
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

        // 每一关都至少要有一道碗装甜品和一道碟装甜品可选，否则容器按钮有一半是废的。
        // 同时按 menu 的最低收益核算：menu 就是本关的订单序列（OrderSpawner 逐条消耗），
        // 目标金额超过全菜单最低收益之和，这一关数学上不可能通过。
        const kinds = new Set<string>();
        let minIncome = 0;
        for (const dishId of level.menu) {
            const dish = ctx.dishes.get(dishId);
            if (!dish) {
                ctx.errors.push(`${where}: menu 引用了不存在的甜品 "${dishId}"`);
                continue;
            }
            kinds.add(dish.container);
            minIncome += dish.minPrice;
        }
        for (const kind of CONTAINER_KINDS) {
            if (!kinds.has(kind)) {
                ctx.errors.push(`${where}: menu 里没有 ${kind} 装盘的甜品，容器按钮会有一半用不上`);
            }
        }
        if (minIncome > 0 && level.targetMoney > minIncome) {
            ctx.errors.push(
                `${where}: target_money ${level.targetMoney} 超过本关菜单的最低收益之和 ${minIncome}，不可能达成`,
            );
        }

        checkName(ctx, where, level.nameKey);
    }
}

function validateArtCoverage(config: GameConfig, ctx: ValidationContext): void {
    const ids = [...config.ingredients.map((i) => i.id), ...config.dishes.map((d) => d.id)];
    for (const id of ids) {
        if (id === '') continue;
        if (!hasKey(ctx.artMap, id)) {
            ctx.errors.push(`art_map.csv: 缺少 "${id}" 的美术映射`);
        }
    }
}
