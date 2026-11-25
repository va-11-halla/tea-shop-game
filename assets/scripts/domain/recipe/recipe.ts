/**
 * 饮品配方的组装状态。食材必须按 sequence 的顺序加入，错误顺序直接拒绝。
 * 本类不依赖引擎，可在单元测试中直接运行。
 */
export class RecipeBuild {
    private readonly placed: string[] = [];

    constructor(private readonly sequence: readonly string[]) {
        if (sequence.length === 0) {
            throw new Error('RecipeBuild: 配方不能为空');
        }
    }

    /** 下一个允许加入的食材 id；配方已完成时为 null。 */
    get expectedIngredientId(): string | null {
        return this.placed.length < this.sequence.length ? this.sequence[this.placed.length] : null;
    }

    get isComplete(): boolean {
        return this.placed.length === this.sequence.length;
    }

    get placedIngredientIds(): readonly string[] {
        return this.placed;
    }

    /** 尝试加入食材。顺序正确返回 true 并记录；否则返回 false 且状态不变。 */
    tryPlace(ingredientId: string): boolean {
        if (this.expectedIngredientId !== ingredientId) {
            return false;
        }
        this.placed.push(ingredientId);
        return true;
    }
}
