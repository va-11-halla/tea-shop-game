/**
 * 厨师任务仲裁。玩家不直接操控厨师，而是由系统按优先级选择当前可执行的任务。
 *
 * 默认优先级为「上菜 > 灭火 > 洗杯 > 取料」，这是本项目的设计默认值，不是原作的已证实规则。
 * 调整手感时修改 DEFAULT_CHEF_PRIORITY 或在关卡数据中覆盖，不要改动选择逻辑本身。
 */

export type ChefTaskKind = 'serve' | 'extinguish' | 'wash' | 'belt';

export type ChefSelection = ChefTaskKind | 'idle';

export const CHEF_TASK_KINDS: readonly ChefTaskKind[] = ['serve', 'extinguish', 'wash', 'belt'];

export const DEFAULT_CHEF_PRIORITY: readonly ChefTaskKind[] = ['serve', 'extinguish', 'wash', 'belt'];

export class TaskLadder {
    private readonly priority: readonly ChefTaskKind[];

    constructor(priority: readonly ChefTaskKind[] = DEFAULT_CHEF_PRIORITY) {
        const seen = new Set<ChefTaskKind>();
        for (const kind of priority) {
            if (seen.has(kind)) {
                throw new Error(`TaskLadder: 优先级中重复出现 "${kind}"`);
            }
            seen.add(kind);
        }
        if (seen.size !== CHEF_TASK_KINDS.length) {
            throw new Error('TaskLadder: 优先级必须包含全部任务类型');
        }
        this.priority = [...priority];
    }

    /** 返回 available 中优先级最高的任务；没有可执行任务时返回 idle。 */
    select(available: ReadonlySet<ChefTaskKind>): ChefSelection {
        for (const kind of this.priority) {
            if (available.has(kind)) {
                return kind;
            }
        }
        return 'idle';
    }
}
