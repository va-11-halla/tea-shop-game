/** 文案查找。缺失的 key 直接返回 key 本身，便于在界面上发现遗漏。 */
export class I18n {
    constructor(private readonly table: Readonly<Record<string, string>>) {}

    t(key: string): string {
        return this.table[key] ?? key;
    }
}
