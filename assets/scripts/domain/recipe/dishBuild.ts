/**
 * 一份饮品的组装状态（原作 DishBuild）。必须按配方顺序加入原料，顺序错误直接拒绝。
 *
 * 与原作的差异：原作对错误食材的处理方式未证实（docs/04 §5），这里采用「拒绝并保持状态」的
 * 保守实现，并在失败时抛出可判定的返回值，便于表现层给反馈。
 */
export class DishBuild {
    private readonly placed: string[] = [];

    constructor(
        readonly dishId: string,
        private readonly sequence: readonly string[],
    ) {
        if (sequence.length === 0) {
            throw new Error(`DishBuild: 配方不能为空（${dishId}）`);
        }
    }

    get expectedIngredientId(): string | null {
        return this.placed.length < this.sequence.length ? this.sequence[this.placed.length] : null;
    }

    get isComplete(): boolean {
        return this.placed.length === this.sequence.length;
    }

    /** 这份配方一共几味，用来显示「2/3」。 */
    get sequenceLength(): number {
        return this.sequence.length;
    }

    get placedIngredientIds(): readonly string[] {
        return this.placed;
    }

    /** 还没放进去的那几味，按顺序。工作台据此判断「这份料现在有没有人要」。 */
    get remainingIngredientIds(): readonly string[] {
        return this.sequence.slice(this.placed.length);
    }

    /** 加入下一个原料。顺序正确返回 true 并记录；否则返回 false 且状态不变。 */
    tryPlace(ingredientId: string): boolean {
        if (this.isComplete || this.expectedIngredientId !== ingredientId) {
            return false;
        }
        this.placed.push(ingredientId);
        return true;
    }
}
