import type { IngredientDef } from '../../domain/config/types';

/** 台面的分类顺序，对应 ingredients.csv 的 category 列；other 只在真有原料时才出现。 */
export const PANTRY_CATEGORIES = ['base', 'topping', 'fruit', 'syrup', 'other'] as const;

/** 一个槽位：id 是原料 id；usable=false 表示本关菜单用不到，置灰。 */
export interface PantryPageItem {
    id: string;
    usable: boolean;
}

/** 小料台的一页：分类 + 该分类下的槽位。 */
export interface PantryPage {
    /** 页 id（分类 + 页码，例如 topping-2），命中与缓存都用它区分同分类的不同页。 */
    id: string;
    /** 分类（ingredients.csv 的 category 列）。 */
    category: string;
    /** 分类名文案 key。同分类的多页共用同一个名称，页签上再补页码。 */
    nameKey: string;
    /** 本页是分类内第几页（1 起）。 */
    page: number;
    /** 这个分类一共拆成了几页。 */
    pages: number;
    items: PantryPageItem[];
}

/**
 * 把原料表按分类分组，并把超过 perPage 个的分类拆成多页 —— 槽位太密点不准，
 * 一页固定放 perPage 个，多出来的落到第二页（页签切换）。
 *
 * 三个约定：
 * - 每页列出该分类下的全部原始原料（本关菜单用不到的标记为 usable=false 并置灰），
 *   这样底部台面能一眼看到店里有哪些小料，而不是只剩当前菜单那一两个。
 * - 配方里写的是切配产物（如 ing_mango_cube）时，台面上给的是原始原料（ing_mango），
 *   切配由工作台在备料台完成。
 * - 容器（category=container）不进小料页，它们有自己固定的两个槽位。
 */
export function buildPantryPages(
    ingredients: readonly IngredientDef[],
    usable: ReadonlySet<string>,
    perPage: number,
): PantryPage[] {
    const size = Math.max(1, Math.floor(perPage));

    // 切配产物不是能直接投的料，从台面上去掉；配方引用它时由调用方映射回原始原料。
    const produced = new Set<string>();
    for (const ing of ingredients) {
        if (ing.preparedResultId) produced.add(ing.preparedResultId);
    }

    const pages: PantryPage[] = [];
    for (const category of PANTRY_CATEGORIES) {
        const items = ingredients
            .filter((ing) => ing.category === category && !produced.has(ing.id))
            .map((ing) => ({ id: ing.id, usable: usable.has(ing.id) }));
        if (category === 'other' && items.length === 0) continue;

        // 空分类也留一页（置灰页签），否则玩家会以为店里没有这一类小料。
        const pageCount = Math.max(1, Math.ceil(items.length / size));
        for (let i = 0; i < pageCount; i++) {
            pages.push({
                id: pageCount > 1 ? `${category}-${i + 1}` : category,
                category,
                nameKey: `ui.pantry.tab.${category}`,
                page: i + 1,
                pages: pageCount,
                items: items.slice(i * size, (i + 1) * size),
            });
        }
    }
    return pages;
}

/**
 * 当前页签下标：只做范围收敛，绝不主动跳到别的页。
 *
 * 玩家点了哪页就停在哪页。曾经的规则是「该页没有可用原料就自动退回同分类另一页」，
 * 但拆页之后「小料 1/2 / 小料 2/2」在部分关卡整类都用不到，于是每点一次都被弹回原页，
 * 表现就是页签点不动。范围收敛只在切关（页数变少）时兜底。
 */
export function resolvePantryIndex(tabs: readonly { id: string }[], current: number): number {
    if (tabs.length === 0) return 0;
    return current >= 0 && current < tabs.length ? current : 0;
}
