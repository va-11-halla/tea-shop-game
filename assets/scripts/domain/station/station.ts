/**
 * 冲泡台与煮制台共用的工位逻辑。
 *
 * 一个工位有若干加工位（capacity），可以同时加工多份食材：
 * 玩家不必等前一杯煮完，就能把下一杯的料一起下锅。
 * 每份任务带一个调用方自定义的 tag，用来把加工结果绑回具体那一杯。
 */
export type StationKind = 'brew' | 'boil';

export interface StationJob {
    /** 开始加工时传入的标识，由调用方解释；未指定时为空串。 */
    readonly tag: string;
    readonly ingredientId: string;
    readonly totalSeconds: number;
    readonly remainingSeconds: number;
}

interface MutableJob {
    tag: string;
    ingredientId: string;
    totalSeconds: number;
    remainingSeconds: number;
}

export class CookingStation {
    private readonly jobs: MutableJob[] = [];

    constructor(
        readonly kind: StationKind,
        /** 同时能加工的数量。至少 1。 */
        readonly capacity = 1,
    ) {
        if (!Number.isInteger(capacity) || capacity < 1) {
            throw new Error(`CookingStation: capacity 必须为正整数（收到 ${capacity}）`);
        }
    }

    /** 在制任务的快照，按开始顺序排列。表现层直接拿它画进度。 */
    get jobsView(): readonly StationJob[] {
        return this.jobs;
    }

    get activeCount(): number {
        return this.jobs.length;
    }

    get isBusy(): boolean {
        return this.jobs.length > 0;
    }

    /** 没有空余加工位。 */
    get isFull(): boolean {
        return this.jobs.length >= this.capacity;
    }

    /** 至少有一份已经好了，可以取出。 */
    get isReady(): boolean {
        return this.jobs.some((job) => job.remainingSeconds === 0);
    }

    /**
     * 占用一个加工位开始加工，返回 false 表示工位已满。
     * tag 用来把完成结果对回是哪一杯，表现层据此回填配方。
     */
    start(ingredientId: string, seconds: number, tag = ''): boolean {
        assertNonNegative(seconds, 'start');
        if (this.isFull) {
            return false;
        }
        this.jobs.push({ tag, ingredientId, totalSeconds: seconds, remainingSeconds: seconds });
        return true;
    }

    tick(deltaSeconds: number): void {
        assertNonNegative(deltaSeconds, 'tick');
        for (const job of this.jobs) {
            job.remainingSeconds = Math.max(0, job.remainingSeconds - deltaSeconds);
        }
    }

    /** 取出最早完成的一份（带 tag），都还没好时返回 null。 */
    takeJob(): StationJob | null {
        const index = this.jobs.findIndex((job) => job.remainingSeconds === 0);
        if (index < 0) {
            return null;
        }
        const [job] = this.jobs.splice(index, 1);
        return job;
    }

    /** 取出最早完成的食材 id。不需要区分归谁时用这个。 */
    take(): string | null {
        return this.takeJob()?.ingredientId ?? null;
    }

    /** 清空所有在制任务，用于开新一局。 */
    clear(): void {
        this.jobs.length = 0;
    }
}

function assertNonNegative(value: number, where: string): void {
    if (!(value >= 0)) {
        throw new Error(`CookingStation.${where}: 时长必须为非负数（收到 ${value}）`);
    }
}
