/**
 * 玩法时钟。支持暂停，并限制单帧步长，避免切后台恢复后订单一次跳过多个状态。
 * 与 UI 动画时钟分开：玩法逻辑只使用本类返回的 dt。
 */
export class GameClock {
    private paused = false;
    private total = 0;

    constructor(private readonly maxStepSeconds: number = 0.05) {
        if (maxStepSeconds <= 0) {
            throw new Error('GameClock: maxStepSeconds 必须大于 0');
        }
    }

    get isPaused(): boolean {
        return this.paused;
    }

    get elapsedSeconds(): number {
        return this.total;
    }

    pause(): void {
        this.paused = true;
    }

    resume(): void {
        this.paused = false;
    }

    /** 传入真实帧间隔，返回本帧实际推进的玩法时间。 */
    step(rawDeltaSeconds: number): number {
        if (rawDeltaSeconds < 0 || Number.isNaN(rawDeltaSeconds)) {
            throw new Error('GameClock.step: 帧间隔无效');
        }
        if (this.paused) {
            return 0;
        }
        const delta = Math.min(rawDeltaSeconds, this.maxStepSeconds);
        this.total += delta;
        return delta;
    }
}
