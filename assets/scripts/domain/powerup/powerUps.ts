/**
 * 局内道具（docs/04 §11）。
 *
 * - TimerReset：订单剩余时间低于阈值时可用，把该订单耐心恢复到满。
 * - QuickBelt：传送带加速一段时间（本版无传送带运输，改为厨房加工加速）。
 * - SecretDish：把下一张订单换成菜单里的自选饮品。
 *
 * 库存与消耗由 PowerUpInventory 管理；解锁按关卡（_unlockLevel）。
 */
export type PowerUpKind = 'timer_reset' | 'quick_belt' | 'secret_dish';

export const POWER_UP_KINDS: readonly PowerUpKind[] = ['timer_reset', 'quick_belt', 'secret_dish'];

export interface PowerUpDef {
    kind: PowerUpKind;
    /** 解锁所需关卡；达到即解锁。 */
    unlockLevel: number;
    /** 初始库存。 */
    initialStock: number;
}

export class PowerUpInventory {
    private readonly stock = new Map<PowerUpKind, number>();

    constructor(defs: readonly PowerUpDef[]) {
        for (const def of defs) {
            this.stock.set(def.kind, def.initialStock);
        }
    }

    count(kind: PowerUpKind): number {
        return this.stock.get(kind) ?? 0;
    }

    /** 关卡达到解锁条件且还有库存。 */
    canUse(kind: PowerUpKind, def: PowerUpDef, currentLevel: number): boolean {
        return this.count(kind) > 0 && currentLevel >= def.unlockLevel;
    }

    /** 消耗一个。没有库存时返回 false。 */
    consume(kind: PowerUpKind): boolean {
        const left = this.count(kind);
        if (left <= 0) return false;
        this.stock.set(kind, left - 1);
        return true;
    }

    /** 补充库存（看广告/购买后调用）。 */
    refill(kind: PowerUpKind, amount: number): void {
        if (!(amount >= 0)) {
            throw new Error(`PowerUpInventory.refill: 数量必须为非负数（收到 ${amount}）`);
        }
        this.stock.set(kind, this.count(kind) + amount);
    }
}

/** TimerReset 的可用阈值：剩余耐心低于该比例才允许使用的判断。 */
export function canUseTimerReset(patienceRatio: number, thresholdPercent: number): boolean {
    return patienceRatio <= thresholdPercent;
}

/** QuickBelt 的加速倍率与持续时长。原作值未证实，取常见配置。 */
export const QUICK_BELT_SPEED_FACTOR = 2;
export const QUICK_BELT_SECONDS = 10;
