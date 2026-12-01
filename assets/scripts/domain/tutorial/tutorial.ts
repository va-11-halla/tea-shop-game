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

/** 教学步骤文案，对应录屏里的 L1 交互式教程（docs/09 §3.1）。 */
export interface TutorialStepText {
    event: string;
    text: string;
}

/** 第一关（第一日）的教程流程。 */
export const FIRST_ORDER_TUTORIAL: readonly TutorialStepText[] = [
    { event: 'launch_ingredient', text: '点下方小料，把它送上传送带' },
    { event: 'station_collect', text: '小料会被四个角的工作台收走' },
    { event: 'dish_ready', text: '甜品做好了，会自动转到出餐口交给客人' },
];

export function createTutorialSteps(steps: readonly TutorialStepText[]): TutorialSequence {
    return new TutorialSequence(steps.map((s) => s.event));
}

/** 当前步骤的提示文案；已结束时返回 null。 */
export function currentTutorialText(
    sequence: TutorialSequence,
    steps: readonly TutorialStepText[],
): string | null {
    const event = sequence.currentStep;
    if (!event) return null;
    return steps.find((s) => s.event === event)?.text ?? null;
}
