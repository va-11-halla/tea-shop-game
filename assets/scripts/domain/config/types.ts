/**
 * 配置数据的运行时类型。字段与 CSV 列一一对应。
 *
 * 题材：国风中式甜品店。玩家投小料上带，四角的四个工作台自动取料、组合、烹饪，
 * 做好的甜品留在台上等玩家点回带子，转到上方出餐口自动交付订单。
 */

/**
 * 工作台角色，也是菜品的出菜台。
 *
 * 每道甜品固定在一张台上从头做到尾（`dishes.csv` 的 `station` 列），
 * 所以「容器转到自己那张台」才会被取上去，不需要在台之间搬家。
 */
export type StationRole = 'prepare' | 'stove' | 'fryer' | 'boiler';

export const STATION_ROLES: readonly StationRole[] = ['prepare', 'stove', 'fryer', 'boiler'];

/** 预处理步骤。`chop` 表示需先切配，产物由 preparedResultId 指定。 */
export type PrepStep = 'none' | 'chop';

/** 容器：甜品碗 / 瓷碟。容器数量不限，但每道甜品只用其中一种。 */
export type ContainerKind = 'bowl' | 'plate';

export const CONTAINER_KINDS: readonly ContainerKind[] = ['bowl', 'plate'];

/** 容器在 ingredients.csv 里的行 id（用于美术与文案映射）。 */
export const CONTAINER_ITEMS: Readonly<Record<ContainerKind, string>> = {
    bowl: 'ctn_bowl',
    plate: 'ctn_plate',
};

/** 容器在 ingredients 表里的分类名。该分类的原料不进小料台，只作为容器按钮出现。 */
export const CONTAINER_CATEGORY = 'container';

export interface IngredientDef {
    id: string;
    nameKey: string;
    category: string;
    requiresCooking: boolean;
    cookSeconds: number;
    prepStep: PrepStep;
    prepSeconds: number;
    preparedResultId: string | null;
}

export interface DishDef {
    id: string;
    nameKey: string;
    /** 有序配方：必须按此顺序加入，顺序错误不可加入。 */
    sequence: string[];
    /** 这道甜品要装在哪只容器里。 */
    container: ContainerKind;
    /** 这道甜品在哪张台从头做到尾。 */
    station: StationRole;
    minPrice: number;
    maxPrice: number;
    patienceSeconds: number;
    graceSeconds: number;
}

export interface LevelDef {
    number: number;
    nameKey: string;
    chapter: number;
    targetMoney: number;
    firstOrderDelaySeconds: number;
    initialOrderDelaySeconds: number;
    orderSpawnGapSeconds: number;
    /** 同屏在场订单上限。 */
    rosterSize: number;
    menu: string[];
}

export interface GameConfig {
    ingredients: IngredientDef[];
    dishes: DishDef[];
    levels: LevelDef[];
    artMap: Record<string, string>;
    i18n: Record<string, string>;
}
