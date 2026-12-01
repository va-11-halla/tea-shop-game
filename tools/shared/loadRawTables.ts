import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RawTables } from '../../assets/scripts/domain/config/parse';
import { parseCsv } from './csv';

/** 策划维护的原始表目录（相对项目根）。 */
export const RAW_CONFIG_DIR = join('assets', 'resources', 'configs', 'raw');

/** 由 export:data 生成的运行时 JSON（相对项目根）。 */
export const GENERATED_CONFIG_PATH = join('assets', 'resources', 'configs', 'generated', 'game-config.json');

export const RAW_FILES = {
    ingredients: 'ingredients.csv',
    dishes: 'dishes.csv',
    levels: 'levels.csv',
    artMap: 'art_map.csv',
    i18n: 'i18n_zh_cn.csv',
} as const;

/** 读取全部原始 CSV。rootDir 默认为当前工作目录（npm 脚本总是在项目根执行）。 */
export function loadRawTables(rootDir: string = process.cwd()): RawTables {
    const load = (file: string) =>
        parseCsv(readFileSync(join(rootDir, RAW_CONFIG_DIR, file), 'utf8'), file);

    return {
        ingredients: load(RAW_FILES.ingredients),
        dishes: load(RAW_FILES.dishes),
        levels: load(RAW_FILES.levels),
        artMap: load(RAW_FILES.artMap),
        i18n: load(RAW_FILES.i18n),
    };
}
