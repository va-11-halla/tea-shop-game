/** 把秒数格式化为 mm:ss，用于 HUD 倒计时。负数按 0 处理。 */
export function formatSeconds(totalSeconds: number): string {
    const s = Math.max(0, Math.ceil(totalSeconds));
    const mm = Math.floor(s / 60);
    const ss = s % 60;
    return `${mm < 10 ? '0' : ''}${mm}:${ss < 10 ? '0' : ''}${ss}`;
}
