/** 冲泡台与煮制台共用的工位逻辑：一次只加工一个食材，时长走完后取出。 */
export type StationKind = 'brew' | 'boil';

export class CookingStation {
    private ingredientId: string | null = null;
    private remaining = 0;

    constructor(readonly kind: StationKind) {}

    get isBusy(): boolean {
        return this.ingredientId !== null;
    }

    get isReady(): boolean {
        return this.ingredientId !== null && this.remaining === 0;
    }

    /** 工位空闲时开始加工，返回 false 表示工位已被占用。 */
    start(ingredientId: string, seconds: number): boolean {
        assertNonNegative(seconds, 'start');
        if (this.ingredientId !== null) {
            return false;
        }
        this.ingredientId = ingredientId;
        this.remaining = seconds;
        return true;
    }

    tick(deltaSeconds: number): void {
        assertNonNegative(deltaSeconds, 'tick');
        if (this.ingredientId === null) {
            return;
        }
        this.remaining = Math.max(0, this.remaining - deltaSeconds);
    }

    /** 取出已完成的食材，未完成时返回 null。 */
    take(): string | null {
        if (!this.isReady) {
            return null;
        }
        const id = this.ingredientId;
        this.ingredientId = null;
        return id;
    }
}

function assertNonNegative(value: number, where: string): void {
    if (!(value >= 0)) {
        throw new Error(`CookingStation.${where}: 时长必须为非负数（收到 ${value}）`);
    }
}
