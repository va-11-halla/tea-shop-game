import { Bootstrap } from '../../app/bootstrap/Bootstrap';

/**
 * 界面文案查找：从 i18n 表取值，支持 {name} 占位替换。
 * 缺失的 key 直接返回 key 本身（I18n 的既有行为），便于在界面上发现遗漏。
 */
export function ui(key: string, params?: Record<string, string | number>): string {
    let text = Bootstrap.services?.i18n.t(key) ?? key;
    if (params) {
        for (const [name, value] of Object.entries(params)) {
            text = text.split(`{${name}}`).join(String(value));
        }
    }
    return text;
}
