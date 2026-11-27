import type { DrinkDef, LevelDef } from '../config/types';
import { Order } from '../order/order';
import { Lives } from '../lives/lives';
import { Wallet } from '../wallet/wallet';
import { OrderSpawner, evaluateLevel, type LevelStatus } from './levelRules';

/** 每错过一张订单扣掉的生命点数。 */
export const MISS_LIFE_PENALTY = 1;

/** 一张超过耐心 + 宽限期仍未交付的订单。表现层据此做飘字与红闪。 */
export interface MissedOrder {
    orderId: number;
    drinkId: string;
    /** 超时前它在订单列表里的位置，用来把飘字放到那张卡片附近。 */
    slotIndex: number;
    /** 实际扣掉的生命点数（生命不足时小于惩罚值）。 */
    livesLost: number;
}

/**
 * 一局游戏的运行状态：按菜单生成订单、订单超时扣生命、上菜结算金额、判定胜负。
 * 不依赖引擎，展示层每帧调用 tick，并在玩家操作时调用 serve。
 */
export class LevelRunner {
    readonly wallet = new Wallet(0);
    readonly lives: Lives;
    private readonly spawner: OrderSpawner;
    private readonly orders: Order[] = [];
    private nextOrderId = 1;
    private missedTotal = 0;
    private pendingMisses: MissedOrder[] = [];

    constructor(
        private readonly level: LevelDef,
        private readonly drinks: Readonly<Record<string, DrinkDef>>,
        maxLives: number,
    ) {
        for (const drinkId of level.menu) {
            if (!drinks[drinkId]) {
                throw new Error(`LevelRunner: 关卡 ${level.number} 引用了不存在的饮品 "${drinkId}"`);
            }
        }
        this.lives = new Lives(maxLives);
        this.spawner = new OrderSpawner(level.menu, {
            firstDelaySeconds: level.firstOrderDelaySeconds,
            initialDelaySeconds: level.initialOrderDelaySeconds,
            spawnGapSeconds: level.orderSpawnGapSeconds,
        });
    }

    /** 当前仍可完成的订单，按生成顺序排列。 */
    get openOrders(): readonly Order[] {
        return this.orders;
    }

    get targetMoney(): number {
        return this.level.targetMoney;
    }

    /** 本关累计错过的订单数。 */
    get missedCount(): number {
        return this.missedTotal;
    }

    get status(): LevelStatus {
        return evaluateLevel({
            targetMoney: this.level.targetMoney,
            earned: this.wallet.amount,
            menuRemaining: this.spawner.remainingCount,
            openOrders: this.orders.length,
            beltDeadlocked: false,
            livesDepleted: this.lives.isDepleted,
        });
    }

    /** 推进一帧：生成到期订单，计时并移除超时订单（每个超时扣生命）。 */
    tick(deltaSeconds: number): void {
        if (this.status !== 'playing') {
            return;
        }
        for (const order of this.orders) {
            order.tick(deltaSeconds);
        }
        for (const drinkId of this.spawner.advance(deltaSeconds)) {
            const def = this.drinks[drinkId];
            this.orders.push(
                new Order(this.nextOrderId++, drinkId, def.patienceSeconds, def.graceSeconds, def.minPrice, def.maxPrice),
            );
        }
        this.expireOrders();
    }

    /** 把一杯饮品交给最早的同种订单。没有匹配订单时返回 null。 */
    serve(drinkId: string): number | null {
        const index = this.orders.findIndex((o) => o.drinkId === drinkId);
        if (index < 0) {
            return null;
        }
        const [order] = this.orders.splice(index, 1);
        const reward = order.complete();
        this.wallet.earn(reward);
        return reward;
    }

    /**
     * 取走自上次调用以来发生的超时事件。
     * 表现层每帧调一次，用返回的列表放飘字和红闪；不取也不会影响玩法。
     */
    drainMissedOrders(): MissedOrder[] {
        if (this.pendingMisses.length === 0) {
            return [];
        }
        const drained = this.pendingMisses;
        this.pendingMisses = [];
        return drained;
    }

    /** 从后往前扫，避免 splice 打乱尚未处理的下标。 */
    private expireOrders(): void {
        for (let i = this.orders.length - 1; i >= 0; i--) {
            const order = this.orders[i];
            if (!order.isExpired) continue;

            const livesLost = Math.min(MISS_LIFE_PENALTY, this.lives.count);
            this.orders.splice(i, 1);
            this.lives.lose(MISS_LIFE_PENALTY);
            this.missedTotal += 1;
            this.pendingMisses.push({
                orderId: order.id,
                drinkId: order.drinkId,
                slotIndex: i,
                livesLost,
            });
        }
    }
}
