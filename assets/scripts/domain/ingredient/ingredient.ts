import type { IngredientDef } from '../config/types';

/**
 * 单个食材实例。需要切配（prepStep 为 chop）的食材，切完后对外呈现为 preparedResultId 对应的食材。
 * 配方序列应使用产物 id，例如 fruit_mango_cut。
 */
export class IngredientItem {
    private choppingLeft: number;

    constructor(private readonly def: IngredientDef) {
        this.choppingLeft = def.prepStep === 'chop' ? def.prepSeconds : 0;
    }

    get needsChop(): boolean {
        return this.choppingLeft > 0;
    }

    /** 切配完成后，对外呈现的食材 id。 */
    get currentIngredientId(): string {
        if (this.def.prepStep === 'chop' && !this.needsChop && this.def.preparedResultId) {
            return this.def.preparedResultId;
        }
        return this.def.id;
    }

    /** 推进切配计时。无需切配或已切完时无效果。 */
    chop(deltaSeconds: number): void {
        if (!(deltaSeconds >= 0)) {
            throw new Error(`IngredientItem.chop: 时长必须为非负数（收到 ${deltaSeconds}）`);
        }
        this.choppingLeft = Math.max(0, this.choppingLeft - deltaSeconds);
    }
}
