import { CONVEYOR_SLOT_COUNT, PORT, phaseDistance, portWindowLaps, slotPhase, wrapUnit } from './conveyor';

/** 传送带上某一格的物品快照。 */
export interface ConveyorEntry<T> {
    slot: number;
    phase: number;
    item: T;
}

/**
 * 方形传送带的占格判定。时间由 tick 推进，所以物品跟着带子一起转动：
 * 投料按「投料口窗口」、出餐按「出餐口窗口」、工作台取放按「接触窗口」判定。
 */
export class Conveyor<T> {
    private readonly slots: (T | null)[];
    private clock = 0;

    constructor(readonly slotCount: number = CONVEYOR_SLOT_COUNT) {
        if (!Number.isInteger(slotCount) || slotCount < 1) {
            throw new Error(`Conveyor: 格数必须为正整数（收到 ${slotCount}）`);
        }
        this.slots = Array.from({ length: slotCount }, () => null);
    }

    /** 推进带子时钟。 */
    tick(deltaSeconds: number): void {
        if (!(deltaSeconds >= 0)) {
            throw new Error(`Conveyor.tick: 时长必须为非负数（收到 ${deltaSeconds}）`);
        }
        this.clock += deltaSeconds;
    }

    get occupiedCount(): number {
        return this.slots.filter((s) => s !== null).length;
    }

    get isFull(): boolean {
        return this.occupiedCount === this.slotCount;
    }

    get(slot: number): T | null {
        return this.slots[slot] ?? null;
    }

    phaseOf(slot: number): number {
        return slotPhase(slot, this.clock, this.slotCount);
    }

    /** 所有有物品的格子，按槽位顺序。 */
    entries(): ConveyorEntry<T>[] {
        const result: ConveyorEntry<T>[] = [];
        for (let slot = 0; slot < this.slotCount; slot++) {
            const item = this.slots[slot];
            if (item !== null) result.push({ slot, phase: this.phaseOf(slot), item });
        }
        return result;
    }

    /** 当前位于端口 / 接触窗口内的物品。windowSlots 为半宽（单位：格）。 */
    entriesAt(phase: number, windowSlots: number = 0.5): ConveyorEntry<T>[] {
        const window = windowSlots / this.slotCount;
        return this.entries().filter((entry) => phaseDistance(entry.phase, phase) <= window);
    }

    /** 端口处是否有一个空格可以放入物品。 */
    canPlaceAt(port: number = PORT.input): boolean {
        return this.findFreeSlotAt(port) >= 0;
    }

    /** 在端口处放入物品，返回格子下标；端口处没有空格时返回 -1。 */
    placeAt(item: T, port: number = PORT.input): number {
        const slot = this.findFreeSlotAt(port);
        if (slot < 0) return -1;
        this.slots[slot] = item;
        return slot;
    }

    /**
     * 以 centerPhase 为中心、前后各 halfSlots 格的「区域」内找最近的空格放入。
     *
     * 这是工作台把成品放回带子的正确入口：成品只会落在自己那张台的存取区里。
     * 原来用 placeAfter 找「前方最近的空格」，而格位的相位间隔正好是 1 格，
     * 灶台前方最近的空格经常**就是出餐口**——成品一放上去当帧就被结算，看起来像直接提交。
     * 区域内没有空格返回 -1。
     */
    placeInZone(item: T, centerPhase: number, halfSlots: number): number {
        let ahead = -1;
        let aheadDistance = Number.POSITIVE_INFINITY;
        let behind = -1;
        let behindDistance = Number.POSITIVE_INFINITY;

        for (let slot = 0; slot < this.slotCount; slot++) {
            if (this.slots[slot] !== null) continue;
            const forward = wrapUnit(this.phaseOf(slot) - centerPhase) * this.slotCount;
            const backward = this.slotCount - forward;
            if (forward <= halfSlots && forward < aheadDistance) {
                aheadDistance = forward;
                ahead = slot;
            }
            if (backward <= halfSlots && backward < behindDistance) {
                behindDistance = backward;
                behind = slot;
            }
        }
        // 一样近时放在上游：成品会从台子跟前经过，玩家看得见它确实回到了带子上。
        const best = behind >= 0 && behindDistance <= aheadDistance ? behind : ahead;
        if (best < 0) return -1;
        this.slots[best] = item;
        return best;
    }

    /**
     * 沿带子前进方向，从 fromPhase 之后找最近的空格放入物品。
     * 通用接口：需要「放下之后一定在下游」时用它（例如避免同一台立刻把东西抓回去）。
     * 工作台交付成品不用它，走 placeInZone —— 那个不会把成品扔进出餐口。
     */
    placeAfter(item: T, fromPhase: number, minGapSlots = 1.2): number {
        let best = -1;
        let bestDelta = Number.POSITIVE_INFINITY;
        for (let slot = 0; slot < this.slotCount; slot++) {
            if (this.slots[slot] !== null) continue;
            const phase = this.phaseOf(slot);
            const delta = wrapUnit(phase - fromPhase);
            if (delta * this.slotCount < minGapSlots) continue;
            if (delta < bestDelta) {
                bestDelta = delta;
                best = slot;
            }
        }
        if (best < 0) return -1;
        this.slots[best] = item;
        return best;
    }

    /** 取走指定格的物品。格子为空时返回 null。 */
    remove(slot: number): T | null {
        const item = this.slots[slot] ?? null;
        this.slots[slot] = null;
        return item;
    }

    /** 清空所有格子，返回被移除的物品（复活清场用）。 */
    clear(): T[] {
        const removed: T[] = [];
        for (let i = 0; i < this.slots.length; i++) {
            const item = this.slots[i];
            if (item !== null) removed.push(item);
            this.slots[i] = null;
        }
        return removed;
    }

    private findFreeSlotAt(port: number): number {
        const window = portWindowLaps(this.slotCount);
        let best = -1;
        let bestDistance = Number.POSITIVE_INFINITY;
        for (let slot = 0; slot < this.slotCount; slot++) {
            if (this.slots[slot] !== null) continue;
            const distance = phaseDistance(this.phaseOf(slot), port);
            if (distance <= window && distance < bestDistance) {
                best = slot;
                bestDistance = distance;
            }
        }
        return best;
    }
}

export type DeadlockStatus = 'ok' | 'warning' | 'deadlock';

export class DeadlockTracker {
    private blockedSeconds = 0;

    constructor(private readonly graceSeconds: number) {
        if (!(graceSeconds >= 0)) {
            throw new Error(`DeadlockTracker: 宽限时长不能为负数（收到 ${graceSeconds}）`);
        }
    }

    /**
     * blocked 表示「局面卡住」，例如满带且没有任何一件物品会被工作台接收。
     * 解除阻塞后计时清零。
     */
    tick(deltaSeconds: number, blocked: boolean): DeadlockStatus {
        if (!blocked) {
            this.blockedSeconds = 0;
            return 'ok';
        }
        this.blockedSeconds += deltaSeconds;
        if (this.blockedSeconds >= this.graceSeconds) {
            return 'deadlock';
        }
        return 'warning';
    }
}
