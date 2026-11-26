/** 埋点接口。业务代码只调用 track，具体上报方式由平台适配器决定。 */
export interface AnalyticsSink {
    track(event: string, props?: Record<string, string | number | boolean>): void;
}

/** 默认实现：不上报，仅保留在内存中，便于测试断言。 */
export class NoopAnalytics implements AnalyticsSink {
    readonly events: { event: string; props?: Record<string, string | number | boolean> }[] = [];

    track(event: string, props?: Record<string, string | number | boolean>): void {
        this.events.push({ event, props });
    }
}
