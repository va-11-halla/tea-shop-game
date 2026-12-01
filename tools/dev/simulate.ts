/**
 * 关卡数值模拟：用一个「不缺料、不误操作」的机器人把每一关的菜单打空，打印节奏指标。
 *
 * 用途是数值 sanity check：机器人能过不代表玩家能过，但机器人过不了就一定有问题。
 *
 * 为了让指标有意义，机器人跑的是「把目标抬到无穷大」的同一关，一路打到菜单耗尽，
 * 于是能看出两件事：
 * - 到达目标金额用了多少秒（`reach`），相对本关菜单总时长（`seconds`）就是这个目标的松紧；
 * - 整份菜单能卖出多少钱（`earned`），相对目标金额就是这一关的上限余量。
 *
 * 用法：npm run sim            # 全部关卡
 *       npm run sim -- 3       # 只看第 3 关
 */
import { parseGameConfig } from '../../assets/scripts/domain/config/parse';
import { loadRawTables } from '../shared/loadRawTables';
import { LevelSession } from '../../assets/scripts/domain/level/levelSession';
import type { DishDef } from '../../assets/scripts/domain/config/types';

/** 机器人每 0.25 秒做一次决策：先领成品、清焦的，再补最缺的一味料，最后补容器。 */
const DECIDE_EVERY_SECONDS = 0.25;
const MAX_SECONDS = 900;

interface Outcome {
    level: number;
    status: string;
    /** 打空整份菜单的收入。 */
    earned: number;
    target: number;
    /** 第一次达到目标金额的秒数；一直没达到为 null。 */
    reach: number | null;
    missed: number;
    taps: number;
    seconds: number;
    /** 已出餐单数 / 菜单总单数：反映这关还剩多少余量。 */
    served: number;
    menu: number;
    burnt: number;
}

function simulate(levelNumber: number | null): Outcome[] {
    const { config, errors } = parseGameConfig(loadRawTables(process.cwd()));
    if (errors.length > 0) {
        throw new Error(`配置有 ${errors.length} 项错误，先跑 npm run validate:data`);
    }

    const outcomes: Outcome[] = [];
    for (const level of config.levels) {
        if (levelNumber !== null && level.number !== levelNumber) continue;

        // 目标抬到无穷大：机器人不会「刚达标就收工」，能一直打到菜单耗尽。
        const session = new LevelSession(
            { ...level, targetMoney: Number.MAX_SAFE_INTEGER },
            config.dishes,
            config.ingredients,
        );
        const dishOf = (id: string): DishDef | undefined => config.dishes.find((d) => d.id === id);
        const rawOf = (seqId: string): string =>
            config.ingredients.find((i) => i.preparedResultId === seqId)?.id ?? seqId;
        let elapsed = 0;
        let taps = 0;
        let sinceDecision = 0;
        let reach: number | null = null;

        while (session.status === 'playing' && elapsed < MAX_SECONDS) {
            session.tick(0.05);
            elapsed += 0.05;
            if (reach === null && session.wallet.amount >= level.targetMoney) reach = elapsed;
            sinceDecision += 0.05;
            if (sinceDecision < DECIDE_EVERY_SECONDS) continue;
            sinceDecision = 0;

            // 0) 台面维护：做好的点回传送带，焦掉的清掉（都是「点击」）。
            for (const station of session.stationList) {
                for (const slot of station.slots) {
                    if (!slot) continue;
                    if (slot.state === 'ready') {
                        let result = session.collect(station.role, slot.index);
                        if (result === 'no_room') {
                            // 带子堵了：像真人一样先丢一件腾地方，再试一次。
                            session.discardFromBelt();
                            result = session.collect(station.role, slot.index);
                        }
                        if (result === 'ok') taps += 1;
                    } else if (slot.state === 'burnt') {
                        if (session.discardSlot(station.role, slot.index)) taps += 1;
                    }
                }
            }

            // 带子快满时清一件：真人也会点垃圾桶，不然料全都堵在带上转圈。
            if (session.belt.occupiedCount >= session.belt.slotCount - 2 && session.discardFromBelt()) taps += 1;

            for (const order of session.openOrders) {
                const dish = dishOf(order.dishId);
                if (!dish) continue;
                const station = session.stationOf(dish.station);
                if (!station) continue;

                // 这道甜品在途（带上 + 台上）的容器数。
                const containers =
                    session.beltEntries.filter(
                        (entry) => entry.item.kind === 'container' && entry.item.dishId === dish.id,
                    ).length +
                    session.stationList.reduce(
                        (sum, st) => sum + st.slots.filter((slot) => slot && slot.dishId === dish.id).length,
                        0,
                    );

                // 1) 还没有容器：先放容器。料只有在「有容器正朝那张台来」或「台上已在做这道菜」
                //    时才会被收走，先投料只会让它在带上白转一圈。
                if (containers === 0) {
                    if (session.belt.occupiedCount <= 10 && station.canAcceptContainer) {
                        if (session.dispenseContainer(dish.container).ok) taps += 1;
                    }
                    continue;
                }

                // 2) 有容器在途才补料：这道菜那张台上还没有、带上也没有的那一味。
                const missing = dish.sequence.find((seqId) => {
                    const source = rawOf(seqId);
                    const inSlot = station.slots.some(
                        (slot) =>
                            slot !== null &&
                            slot.dishId === dish.id &&
                            slot.build.placedIngredientIds.indexOf(seqId) >= 0,
                    );
                    const stocked = station.stockIds.indexOf(source) >= 0;
                    const onBelt = session.beltEntries.some(
                        (entry) => entry.item.kind === 'ingredient' && entry.item.ingredientId === source,
                    );
                    return !inSlot && !stocked && !onBelt;
                });
                if (missing && session.launchIngredient(rawOf(missing)).ok) taps += 1;
            }
        }

        outcomes.push({
            level: level.number,
            status: session.status,
            earned: session.wallet.amount,
            target: level.targetMoney,
            reach: reach === null ? null : Math.round(reach),
            missed: session.missedCount,
            taps,
            seconds: Math.round(elapsed),
            served: session.servedCount,
            menu: level.menu.length,
            burnt: session.burntCount,
        });
    }
    return outcomes;
}

const arg = process.argv[2];
const outcomes = simulate(arg ? Number(arg) : null);

for (const o of outcomes) {
    const ratio = o.target > 0 ? o.earned / o.target : 0;
    // 到达目标用掉的时间 / 打空整份菜单的时间：这才是「这关要求打多少」的真实比例。
    const need = o.reach === null || o.seconds <= 0 ? 1 : o.reach / o.seconds;
    const verdict = need > 0.8 ? '偏紧' : need < 0.4 ? '偏松' : '合适';
    const reach = o.reach === null ? '未达标' : `${o.reach}s`;
    console.log(
        `第 ${o.level} 关  达标 ${reach.padStart(4)} / 打空 ${String(o.seconds).padStart(3)}s` +
            `（用掉 ${Math.round(need * 100)}% ${verdict}）` +
            `  全菜单 ${String(o.earned).padStart(4)}/${o.target} (×${ratio.toFixed(2)})` +
            `  出餐 ${o.served}/${o.menu}  错过 ${o.missed}  焦 ${o.burnt}  点击 ${o.taps}`,
    );
}
