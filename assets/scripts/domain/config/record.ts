/** 安全地判断对象自有键，避免 "constructor" 等原型属性被误判为已存在。 */
export function hasKey(map: Readonly<Record<string, unknown>>, key: string): boolean {
    return Object.prototype.hasOwnProperty.call(map, key);
}
