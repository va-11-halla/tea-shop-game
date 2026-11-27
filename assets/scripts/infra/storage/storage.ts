/** 键值存储接口。平台实现见 storage 下的具体适配器。 */
export interface KeyValueStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

/** 内存实现，用于测试与平台不可用时的降级。 */
export class MemoryStorage implements KeyValueStorage {
    private readonly map = new Map<string, string>();

    getItem(key: string): string | null {
        return this.map.get(key) ?? null;
    }

    setItem(key: string, value: string): void {
        this.map.set(key, value);
    }
}

/** 只依赖 getItem/setItem 的最小接口，避免为浏览器类型引入 DOM lib。 */
interface StorageLike {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

function resolveLocalStorage(): StorageLike | null {
    const scope = globalThis as unknown as { localStorage?: StorageLike };
    return scope.localStorage ?? null;
}

/**
 * 浏览器与微信小游戏环境下的 localStorage 适配。
 * 隐私模式、配额写满、没有 localStorage 的平台都静默降级，不让存档问题打断启动。
 */
export class WebStorage implements KeyValueStorage {
    private readonly backing: StorageLike | null;

    constructor() {
        this.backing = resolveLocalStorage();
    }

    /** 底层存储是否真的可用。不可用时由调用方换成 MemoryStorage。 */
    get isAvailable(): boolean {
        return this.backing !== null;
    }

    getItem(key: string): string | null {
        try {
            return this.backing?.getItem(key) ?? null;
        } catch {
            return null;
        }
    }

    setItem(key: string, value: string): void {
        try {
            this.backing?.setItem(key, value);
        } catch {
            // 配额不足或隐私模式：本局照常玩，只是这次进度不留痕。
        }
    }
}

/** 优先用持久化存储，不可用时退回内存。 */
export function createStorage(): KeyValueStorage {
    const web = new WebStorage();
    return web.isAvailable ? web : new MemoryStorage();
}
