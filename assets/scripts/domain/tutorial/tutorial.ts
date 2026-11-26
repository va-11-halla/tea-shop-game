/**
 * 新手引导步骤。每一步对应一个事件名，只有事件与当前步骤一致时才推进，顺序错误的操作不会跳步。
 */
export class TutorialSequence {
    private index = 0;

    constructor(private readonly steps: readonly string[]) {
        if (steps.length === 0) {
            throw new Error('TutorialSequence: 步骤不能为空');
        }
        if (new Set(steps).size !== steps.length) {
            throw new Error('TutorialSequence: 步骤事件名不能重复');
        }
    }

    get currentStep(): string | null {
        return this.index < this.steps.length ? this.steps[this.index] : null;
    }

    get isFinished(): boolean {
        return this.index >= this.steps.length;
    }

    /** 事件匹配当前步骤时推进，返回是否推进。 */
    report(event: string): boolean {
        if (this.currentStep !== event) {
            return false;
        }
        this.index += 1;
        return true;
    }

    skip(): void {
        this.index = this.steps.length;
    }
}
