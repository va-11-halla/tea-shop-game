/** 把秒数格式化为 mm:ss，用于 HUD 倒计时。负数按 0 处理。 */
export function formatSeconds(totalSeconds: number): string {
    const s = Math.max(0, Math.ceil(totalSeconds));
    const mm = Math.floor(s / 60).toString().padStart(2, '0');
    const ss = (s % 60).toString().padStart(2, '0');
    return `${mm}:${ss}`;
}
