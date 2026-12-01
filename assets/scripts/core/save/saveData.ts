/**
 * 存档结构与版本迁移。存档只保存进度与设置，不保存本局中的临时状态。
 * 底层读写通过 infra/storage 注入，本文件不依赖 cc。
 */

export const SAVE_VERSION = 1;

export interface SaveData {
    version: number;
    clearedLevels: number[];
    musicOn: boolean;
    sfxOn: boolean;
}

export function createDefaultSave(): SaveData {
    return { version: SAVE_VERSION, clearedLevels: [], musicOn: true, sfxOn: true };
}

/** 解析并校验存档。结构不合法时返回默认存档，避免损坏数据导致启动失败。 */
export function parseSave(raw: string | null): SaveData {
    if (!raw) {
        return createDefaultSave();
    }
    let data: unknown;
    try {
        data = JSON.parse(raw);
    } catch {
        return createDefaultSave();
    }
    if (!isSaveShape(data)) {
        return createDefaultSave();
    }
    return migrate(data);
}

export function serializeSave(save: SaveData): string {
    return JSON.stringify(save);
}

function migrate(save: SaveData): SaveData {
    // 目前只有版本 1，后续版本在这里按顺序补迁移步骤。
    return { ...save, version: SAVE_VERSION };
}

function isSaveShape(value: unknown): value is SaveData {
    if (typeof value !== 'object' || value === null) return false;
    const v = value as Record<string, unknown>;
    return (
        typeof v.version === 'number' &&
        Array.isArray(v.clearedLevels) &&
        v.clearedLevels.every((n) => Number.isInteger(n)) &&
        typeof v.musicOn === 'boolean' &&
        typeof v.sfxOn === 'boolean'
    );
}
