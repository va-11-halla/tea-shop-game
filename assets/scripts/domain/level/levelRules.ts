/**
 * 关卡规则：订单生成节奏。纯逻辑，不依赖引擎。
 */

export interface SpawnTiming {
    /** 第 1 张订单出现前的等待时间。 */
    firstDelaySeconds: number;
    /** 第 2 张订单出现前的等待时间（设计假设，见 docs/00）。 */
    initialDelaySeconds: number;
    /** 第 3 张及之后订单之间的间隔。 */
    spawnGapSeconds: number;
}

const SPAWN_EPSILON_SECONDS = 1e-9;

/**
 * 按关卡菜单的顺序生成订单。第 k 张订单前的等待时间：
 * k=0 用 firstDelay，k=1 用 initialDelay，k>=2 用 spawnGap。
 * 槽位已满时暂停生成：计时停在 0，等有空位再出单，菜单不会被消耗。
 */
export class OrderSpawner {
    private nextIndex = 0;
    private cooldown: number;

    constructor(
        private readonly menu: readonly string[],
        private readonly timing: SpawnTiming,
    ) {
        if (menu.length === 0) {
            throw new Error('OrderSpawner: 菜单不能为空');
        }
        this.cooldown = timing.firstDelaySeconds;
    }

    get remainingCount(): number {
        return this.menu.length - this.nextIndex;
    }

    /**
     * 推进计时，返回这段时间内生成的饮品 id（按顺序）。
     * freeSlots 为当前可用的订单槽位数，超过时不再生成。
     */
    advance(deltaSeconds: number, freeSlots = Number.POSITIVE_INFINITY): string[] {
        if (deltaSeconds < 0) {
            throw new Error('OrderSpawner.advance: deltaSeconds 不能为负数');
        }
        const spawned: string[] = [];
        let remaining = deltaSeconds;

        while (this.nextIndex < this.menu.length) {
            // 浮点累加会产生约 1e-16 的误差，容差避免同一时刻的订单被推迟到下一帧。
            if (this.cooldown > remaining + SPAWN_EPSILON_SECONDS) {
                this.cooldown -= remaining;
                break;
            }
            if (spawned.length >= freeSlots) {
                this.cooldown = 0;
                break;
            }
            remaining = Math.max(0, remaining - this.cooldown);
            spawned.push(this.menu[this.nextIndex]);
            this.nextIndex += 1;
            this.cooldown = this.nextIndex === 1 ? this.timing.initialDelaySeconds : this.timing.spawnGapSeconds;
        }
        return spawned;
    }
}

export type LevelStatus = 'playing' | 'win' | 'lose_target_missed' | 'lose_belt_deadlock';
