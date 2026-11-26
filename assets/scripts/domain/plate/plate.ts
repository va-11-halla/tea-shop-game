import { RecipeBuild } from '../recipe/recipe';

/** 杯子状态：clean 可调配，filling 调配中，ready 已完成待上菜，dirty 需清洗。 */
export type CupState = 'clean' | 'filling' | 'ready' | 'dirty';

export class Cup {
    private state: CupState = 'clean';
    private build: RecipeBuild | null = null;
    private drinkId: string | null = null;

    constructor(readonly id: number) {}

    get stateKind(): CupState {
        return this.state;
    }

    get currentDrinkId(): string | null {
        return this.drinkId;
    }

    /** 只有干净杯子可以开始调配。 */
    begin(drinkId: string, sequence: readonly string[]): boolean {
        if (this.state !== 'clean') {
            return false;
        }
        this.build = new RecipeBuild(sequence);
        this.drinkId = drinkId;
        this.state = 'filling';
        return true;
    }

    /** 顺序错误返回 false；配方完成后杯子进入 ready。 */
    addIngredient(ingredientId: string): boolean {
        if (this.state !== 'filling' || this.build === null) {
            return false;
        }
        if (!this.build.tryPlace(ingredientId)) {
            return false;
        }
        if (this.build.isComplete) {
            this.state = 'ready';
        }
        return true;
    }

    /** 上菜并返回饮品 id。只有 ready 状态可以上菜。 */
    serve(): string | null {
        if (this.state !== 'ready' || this.drinkId === null) {
            return null;
        }
        const served = this.drinkId;
        this.reset('dirty');
        return served;
    }

    /** 倒掉调配中或已完成的饮品，杯子变脏。 */
    discard(): boolean {
        if (this.state !== 'filling' && this.state !== 'ready') {
            return false;
        }
        this.reset('dirty');
        return true;
    }

    wash(): boolean {
        if (this.state !== 'dirty') {
            return false;
        }
        this.state = 'clean';
        return true;
    }

    private reset(next: CupState): void {
        this.state = next;
        this.build = null;
        this.drinkId = null;
    }
}
