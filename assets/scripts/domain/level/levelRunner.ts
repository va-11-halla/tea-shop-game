import type { DrinkDef, LevelDef } from '../config/types';
import { Order } from '../order/order';
import { Lives } from '../lives/lives';
import { Wallet } from '../wallet/wallet';
import { OrderSpawner, evaluateLevel, type LevelStatus } from './levelRules';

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

    /** 推进一帧：生成到期订单，计时并移除超时订单（每个超时扣 1 点生命）。 */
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
        for (let i = this.orders.length - 1; i >= 0; i--) {
            if (this.orders[i].isExpired) {
                this.orders.splice(i, 1);
                this.lives.lose(1);
            }
        }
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
}
