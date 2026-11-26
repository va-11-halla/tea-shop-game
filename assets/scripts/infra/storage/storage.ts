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
