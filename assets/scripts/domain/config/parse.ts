import { hasKey } from './record';
import type {
    ContainerKind,
    DishDef,
    GameConfig,
    IngredientDef,
    LevelDef,
    PrepStep,
    StationRole,
} from './types';
import { CONTAINER_KINDS, STATION_ROLES } from './types';

/** 一行 CSV，所有字段均为字符串。 */
export type Row = Record<string, string>;

export interface RawTables {
    ingredients: Row[];
    dishes: Row[];
    levels: Row[];
    artMap: Row[];
    i18n: Row[];
}

export interface ParseResult {
    config: GameConfig;
    errors: string[];
}

const PREP_STEPS: readonly PrepStep[] = ['none', 'chop'];

/**
 * 逐字段读取一行数据，并把格式错误收集到 errors 中。
 * 出错时返回安全默认值，保证解析能跑完、一次性报出全部问题。
 */
class FieldReader {
    constructor(
        private readonly where: string,
        private readonly row: Row,
        private readonly errors: string[],
    ) {}

    text(field: string): string {
        const value = this.raw(field);
        if (value === '') {
            this.fail(field, '为空');
        }
        return value;
    }

    optionalText(field: string): string | null {
        const value = this.raw(field);
        return value === '' ? null : value;
    }

    number(field: string): number {
        const raw = this.raw(field);
        if (raw === '') {
            this.fail(field, '为空');
            return 0;
        }
        const value = Number(raw);
        if (!Number.isFinite(value)) {
            this.fail(field, `不是有效数字 "${raw}"`);
            return 0;
        }
        return value;
    }

    integer(field: string): number {
        const value = this.number(field);
        if (!Number.isInteger(value)) {
            this.fail(field, `必须为整数，实际为 ${value}`);
        }
        return value;
    }

    boolean(field: string): boolean {
        const raw = this.raw(field).toLowerCase();
        if (raw === 'true') return true;
        if (raw === 'false') return false;
        this.fail(field, `只允许 true 或 false，实际为 "${raw}"`);
        return false;
    }

    choice<T extends string>(field: string, allowed: readonly T[]): T {
        const raw = this.raw(field);
        if ((allowed as readonly string[]).indexOf(raw) >= 0) {
            return raw as T;
        }
        this.fail(field, `只允许 ${allowed.join(' / ')}，实际为 "${raw}"`);
        return allowed[0];
    }

    /** 竖线分隔的列表，例如 "a|b|c"。空字符串返回空数组，空项视为错误。 */
    list(field: string): string[] {
        const raw = this.raw(field);
        if (raw === '') return [];
        const parts = raw.split('|').map((part) => part.trim());
        if (parts.some((part) => part === '')) {
            this.fail(field, `存在空项 "${raw}"`);
        }
        return parts.filter((part) => part !== '');
    }

    private raw(field: string): string {
        return (this.row[field] ?? '').trim();
    }

    private fail(field: string, message: string): void {
        this.errors.push(`${this.where} ${field}: ${message}`);
    }
}

function rowWhere(table: string, index: number): string {
    // 第 1 行是表头，第一条数据在第 2 行。
    return `${table} 第 ${index + 2} 行`;
}

export function parseIngredients(rows: readonly Row[], errors: string[]): IngredientDef[] {
    return rows.map((row, index) => {
        const r = new FieldReader(rowWhere('ingredients.csv', index), row, errors);
        return {
            id: r.text('id'),
            nameKey: r.text('name_key'),
            category: r.text('category'),
            requiresCooking: r.boolean('requires_cooking'),
            cookSeconds: r.number('cook_seconds'),
            prepStep: r.choice<PrepStep>('prep_step', PREP_STEPS),
            prepSeconds: r.number('prep_seconds'),
            preparedResultId: r.optionalText('prepared_result'),
        };
    });
}

export function parseDishs(rows: readonly Row[], errors: string[]): DishDef[] {
    return rows.map((row, index) => {
        const r = new FieldReader(rowWhere('dishes.csv', index), row, errors);
        return {
            id: r.text('id'),
            nameKey: r.text('name_key'),
            sequence: r.list('sequence'),
            container: r.choice<ContainerKind>('container', CONTAINER_KINDS),
            station: r.choice<StationRole>('station', STATION_ROLES),
            minPrice: r.integer('min_price'),
            maxPrice: r.integer('max_price'),
            patienceSeconds: r.number('patience_seconds'),
            graceSeconds: r.number('grace_seconds'),
        };
    });
}

export function parseLevels(rows: readonly Row[], errors: string[]): LevelDef[] {
    return rows.map((row, index) => {
        const r = new FieldReader(rowWhere('levels.csv', index), row, errors);
        return {
            number: r.integer('number'),
            nameKey: r.text('name_key'),
            chapter: r.integer('chapter'),
            targetMoney: r.integer('target_money'),
            firstOrderDelaySeconds: r.number('first_order_delay_s'),
            initialOrderDelaySeconds: r.number('initial_order_delay_s'),
            orderSpawnGapSeconds: r.number('order_spawn_gap_s'),
            rosterSize: r.integer('roster_size'),
            menu: r.list('menu'),
        };
    });
}

function parseKeyValue(
    rows: readonly Row[],
    table: string,
    keyField: string,
    valueField: string,
    errors: string[],
): Record<string, string> {
    const result: Record<string, string> = {};
    rows.forEach((row, index) => {
        const where = rowWhere(table, index);
        const r = new FieldReader(where, row, errors);
        const key = r.text(keyField);
        const value = r.text(valueField);
        if (key === '') return;
        if (hasKey(result, key)) {
            errors.push(`${where} ${keyField}: 重复的 key "${key}"`);
            return;
        }
        result[key] = value;
    });
    return result;
}

/** 把 CSV 行数据转换为强类型配置。格式错误进入 errors，结构/引用错误由 validateConfig 检查。 */
export function parseGameConfig(tables: RawTables): ParseResult {
    const errors: string[] = [];
    const config: GameConfig = {
        ingredients: parseIngredients(tables.ingredients, errors),
        dishes: parseDishs(tables.dishes, errors),
        levels: parseLevels(tables.levels, errors),
        artMap: parseKeyValue(tables.artMap, 'art_map.csv', 'key', 'path', errors),
        i18n: parseKeyValue(tables.i18n, 'i18n_zh_cn.csv', 'key', 'zh_cn', errors),
    };
    return { config, errors };
}
