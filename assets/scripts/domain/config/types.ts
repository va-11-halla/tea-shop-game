/**
 * 配置数据的运行时类型。字段名与 CSV 列名一一对应（snake_case -> camelCase）。
 * 数据契约见 docs/data-contract/tables.md。
 */

/** 工位类型。`none` 表示该食材不经过工位。 */
export type Station = 'brew' | 'boil' | 'none';

/** 预处理步骤。`chop` 表示需先处理，产物由 preparedResultId 指定。 */
export type PrepStep = 'none' | 'chop';

export interface IngredientDef {
    id: string;
    nameKey: string;
    category: string;
    station: Station;
    requiresCooking: boolean;
    cookSeconds: number;
    prepStep: PrepStep;
    prepSeconds: number;
    preparedResultId: string | null;
}

export interface DrinkDef {
    id: string;
    nameKey: string;
    /** 有序配方：按此顺序将食材加入杯中，顺序错误不可加入。 */
    sequence: string[];
    minPrice: number;
    maxPrice: number;
    patienceSeconds: number;
    graceSeconds: number;
}

export interface LevelDef {
    number: number;
    nameKey: string;
    targetMoney: number;
    brewCount: number;
    boilCount: number;
    cupCount: number;
    firstOrderDelaySeconds: number;
    initialOrderDelaySeconds: number;
    orderSpawnGapSeconds: number;
    /** 有序订单序列，允许重复。 */
    menu: string[];
}

export interface GameConfig {
    ingredients: IngredientDef[];
    drinks: DrinkDef[];
    levels: LevelDef[];
    /** 资源 id -> 相对 assets/ 的路径。 */
    artMap: Record<string, string>;
    /** 文案 key -> 中文文本。 */
    i18n: Record<string, string>;
}
