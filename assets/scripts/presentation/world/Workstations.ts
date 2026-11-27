import { _decorator, Color, Component, Graphics, Label, Layers, Node, UITransform } from 'cc';
import { Bootstrap } from '../../app/bootstrap/Bootstrap';
import type { IngredientDef } from '../../domain/config/types';
import type { RecipeBuild } from '../../domain/recipe/recipe';
import { CookingStation } from '../../domain/station/station';

const { ccclass } = _decorator;

/**
 * 工位分类。`prep` 覆盖配置里 station 为 none 的食材（加冰、加奶等免煮步骤），
 * 其余两种直接用配置中的 station 值。
 */
export type StationSlotKind = 'brew' | 'boil' | 'prep';

const SLOT_WIDTH = 156;
const SLOT_HEIGHT = 176;
/** 点击判定在板子外再放宽一点，手指点边缘也算。 */
const SLOT_TOUCH_PADDING = 14;

/** 每个工位能同时加工几份。2 表示同一口锅可以下两份料。 */
const STATION_CAPACITY = 2;

/**
 * 三个工位排在传送带环内侧。坐标是 Canvas 本地坐标（中心为原点）。
 * 尺寸与位置要让四个角都落在椭圆内边界（rx-60 / ry-60）以内，否则会压到轨道上。
 */
const SLOT_LAYOUT: Record<StationSlotKind, { x: number; y: number; title: string }> = {
    brew: { x: -200, y: -215, title: '煮茶台' },
    boil: { x: 0, y: -215, title: '煮料台' },
    prep: { x: 200, y: -215, title: '加料台' },
};

const SLOT_ORDER: StationSlotKind[] = ['brew', 'boil', 'prep'];

/** 各加工行在工位板内的纵向位置（相对板中心）。 */
const JOB_ROW_Y = [16, -22];
/** 进度条相对它那一行文字的纵向偏移。 */
const JOB_BAR_OFFSET = -16;
const JOB_BAR_HEIGHT = 8;

interface SlotState {
    readonly kind: StationSlotKind;
    station: CookingStation;
    /** 加工位上的任务 tag -> 归哪一杯。杯子中途被切走也不会加错。 */
    readonly owners: Map<string, RecipeBuild>;
}

/** 工位系统与宿主的约定。用接口断开 Workstations 与 WorldView 的双向 import。 */
export interface WorkstationHost {
    /** 当前选中杯子的配方进度；没有选中时返回 null。 */
    currentBuild(): RecipeBuild | null;
    /** 加工完成，把食材交给宿主加入杯中。返回 false 表示该杯已不存在。 */
    onIngredientReady(ingredientId: string, build: RecipeBuild): boolean;
    /** 显示一条短提示。 */
    toast(message: string): void;
}

/**
 * 三个工位的表现与状态：煮茶 / 煮料 / 加料。
 *
 * 每个工位有 STATION_CAPACITY 个加工位，互不阻塞：玩家可以先给 A 杯下茶底，
 * 不切杯再点一次给 B 杯下茶底，两份同时煮。工位之间也天然并行。
 *
 * 加工时长全部来自食材配置的 cookSeconds，本组件不自造数值；
 * 顺序校验交给 RecipeBuild，工位只负责「这个食材归不归我」和计时。
 */
@ccclass('Workstations')
export class Workstations extends Component {
    private host: WorkstationHost | null = null;
    private graphics: Graphics | null = null;
    private titleLabels: Label[] = [];
    private idleLabels: Label[] = [];
    private jobLabels: Label[][] = [];
    private slots: SlotState[] = SLOT_ORDER.map((kind) => ({
        kind,
        station: new CookingStation(kind === 'boil' ? 'boil' : 'brew', STATION_CAPACITY),
        owners: new Map<string, RecipeBuild>(),
    }));
    private tagSeq = 0;

    init(host: WorkstationHost): void {
        this.host = host;
        this.node.layer = Layers.Enum.UI_2D;

        const graphicsNode = new Node('WorkstationGraphics');
        graphicsNode.layer = Layers.Enum.UI_2D;
        graphicsNode.addComponent(UITransform);
        this.node.addChild(graphicsNode);
        this.graphics = graphicsNode.addComponent(Graphics);

        for (const kind of SLOT_ORDER) {
            const layout = SLOT_LAYOUT[kind];
            this.titleLabels.push(
                this.makeLabel(`SlotTitle_${kind}`, layout.x, layout.y + 52, 26, new Color(236, 224, 208, 255)),
            );
            this.idleLabels.push(
                this.makeLabel(`SlotIdle_${kind}`, layout.x, layout.y - 58, 20, new Color(140, 130, 120, 255)),
            );

            const rows: Label[] = [];
            for (let i = 0; i < STATION_CAPACITY; i++) {
                const row = this.makeLabel(
                    `SlotJob_${kind}_${i}`,
                    layout.x,
                    layout.y + JOB_ROW_Y[i],
                    20,
                    new Color(232, 196, 120, 255),
                );
                row.node.active = false;
                rows.push(row);
            }
            this.jobLabels.push(rows);
        }
        this.redraw();
    }

    override update(deltaSeconds: number): void {
        // 卡帧时别让一次 tick 跳完整段加工，按 50ms 上限切碎。
        const dt = Math.min(deltaSeconds, 0.05);
        for (const slot of this.slots) {
            if (!slot.station.isBusy) continue;
            slot.station.tick(dt);

            let job = slot.station.takeJob();
            while (job) {
                const build = slot.owners.get(job.tag) ?? null;
                slot.owners.delete(job.tag);
                if (build) this.host?.onIngredientReady(job.ingredientId, build);
                job = slot.station.takeJob();
            }
        }
        this.redraw();
    }

    /** 命中检测。返回 true 表示这一下点在某个工位上（已消费）。 */
    handleClick(x: number, y: number): boolean {
        for (const slot of this.slots) {
            const layout = SLOT_LAYOUT[slot.kind];
            const halfWidth = SLOT_WIDTH / 2 + SLOT_TOUCH_PADDING;
            const halfHeight = SLOT_HEIGHT / 2 + SLOT_TOUCH_PADDING;
            if (Math.abs(x - layout.x) > halfWidth || Math.abs(y - layout.y) > halfHeight) continue;
            this.engage(slot);
            return true;
        }
        return false;
    }

    /** 新开一局或换关时清空所有工位的在制食材。 */
    reset(): void {
        for (const slot of this.slots) {
            slot.station.clear();
            slot.owners.clear();
        }
        this.tagSeq = 0;
        this.redraw();
    }

    /** 当前在制的总份数，供宿主播报或调试。 */
    get activeJobCount(): number {
        return this.slots.reduce((sum, slot) => sum + slot.station.activeCount, 0);
    }

    // ---------------------------------------------------------------- 交互

    private engage(slot: SlotState): void {
        const host = this.host;
        if (!host) return;

        const build = host.currentBuild();
        if (!build) {
            host.toast('先点一下传送带上的杯子');
            return;
        }
        if (build.isComplete) {
            host.toast('这杯已经做好了');
            return;
        }
        if (this.isBuildingHere(slot, build)) {
            host.toast('这杯已经在这儿加工了');
            return;
        }
        if (slot.station.isFull) {
            host.toast(`${SLOT_LAYOUT[slot.kind].title}的 ${STATION_CAPACITY} 个位子都占着`);
            return;
        }

        const expectedId = build.expectedIngredientId;
        if (!expectedId) return;

        const def = this.ingredientDef(expectedId);
        if (!def) {
            host.toast('配置里查不到这个食材');
            return;
        }
        if (this.slotKindOf(def) !== slot.kind) {
            host.toast(`顺序不对，下一步是「${this.ingredientName(expectedId)}」`);
            return;
        }

        const seconds = def.requiresCooking ? def.cookSeconds : def.prepSeconds;
        if (seconds <= 0) {
            // 免煮食材（加冰、加奶）不过秤，直接入杯。
            host.onIngredientReady(expectedId, build);
            return;
        }

        const tag = `${slot.kind}#${this.tagSeq++}`;
        if (!slot.station.start(expectedId, seconds, tag)) {
            host.toast(`${SLOT_LAYOUT[slot.kind].title}满了`);
            return;
        }
        slot.owners.set(tag, build);
    }

    /** 这一杯是否已经占着本工位的某个加工位。 */
    private isBuildingHere(slot: SlotState, build: RecipeBuild): boolean {
        for (const owner of slot.owners.values()) {
            if (owner === build) return true;
        }
        return false;
    }

    // ---------------------------------------------------------------- 绘制

    private redraw(): void {
        const g = this.graphics;
        if (!g) return;
        g.clear();

        const build = this.host?.currentBuild() ?? null;
        const nextId = build && !build.isComplete ? build.expectedIngredientId : null;
        const nextKind = this.slotKindOfId(nextId);

        this.slots.forEach((slot, index) => {
            const layout = SLOT_LAYOUT[slot.kind];
            const left = layout.x - SLOT_WIDTH / 2;
            const bottom = layout.y - SLOT_HEIGHT / 2;
            const highlighted = slot.kind === nextKind;

            g.fillColor = highlighted ? new Color(62, 54, 44, 255) : new Color(40, 35, 31, 255);
            g.roundRect(left, bottom, SLOT_WIDTH, SLOT_HEIGHT, 18);
            g.fill();

            g.lineWidth = highlighted ? 4 : 2;
            g.strokeColor = highlighted ? new Color(238, 190, 104, 255) : new Color(78, 70, 62, 255);
            g.roundRect(left, bottom, SLOT_WIDTH, SLOT_HEIGHT, 18);
            g.stroke();

            const jobs = slot.station.jobsView;
            const rows = this.jobLabels[index];
            for (let row = 0; row < rows.length; row++) {
                const label = rows[row];
                const job = jobs[row];
                if (!job) {
                    label.node.active = false;
                    continue;
                }

                const remain = job.remainingSeconds;
                label.string = `${this.ingredientName(job.ingredientId)} ${remain.toFixed(1)}s`;
                // 快好了变绿，催玩家准备收。
                label.color = remain <= 0 ? new Color(150, 216, 160, 255) : new Color(232, 196, 120, 255);
                label.node.active = true;

                const ratio = job.totalSeconds > 0 ? Math.min(1, 1 - remain / job.totalSeconds) : 1;
                const barLeft = left + 14;
                const barWidth = SLOT_WIDTH - 28;
                const barY = layout.y + JOB_ROW_Y[row] + JOB_BAR_OFFSET;

                g.fillColor = new Color(26, 22, 20, 255);
                g.roundRect(barLeft, barY, barWidth, JOB_BAR_HEIGHT, JOB_BAR_HEIGHT / 2);
                g.fill();
                g.fillColor = remain <= 0 ? new Color(146, 208, 156, 255) : new Color(226, 168, 84, 255);
                g.roundRect(barLeft, barY, Math.max(6, barWidth * ratio), JOB_BAR_HEIGHT, JOB_BAR_HEIGHT / 2);
                g.fill();
            }

            const title = this.titleLabels[index];
            title.string = jobs.length > 0 ? `${layout.title} ${jobs.length}/${STATION_CAPACITY}` : layout.title;

            const idle = this.idleLabels[index];
            if (jobs.length === 0 && highlighted && nextId) {
                idle.string = this.ingredientName(nextId);
                idle.color = new Color(238, 200, 120, 255);
                idle.node.active = true;
            } else if (jobs.length === 0) {
                idle.node.active = false;
            } else {
                // 有活干的时候把空闲提示收起来，避免和进度条抢位置。
                idle.node.active = false;
            }
        });
    }

    // ---------------------------------------------------------------- 工具

    private slotKindOf(def: IngredientDef): StationSlotKind {
        if (def.station === 'brew') return 'brew';
        if (def.station === 'boil') return 'boil';
        return 'prep';
    }

    private slotKindOfId(ingredientId: string | null): StationSlotKind | null {
        if (!ingredientId) return null;
        const def = this.ingredientDef(ingredientId);
        return def ? this.slotKindOf(def) : null;
    }

    private ingredientDef(ingredientId: string): IngredientDef | null {
        const ingredients = Bootstrap.services?.config.ingredients ?? [];
        return ingredients.find((item) => item.id === ingredientId) ?? null;
    }

    private ingredientName(ingredientId: string): string {
        const def = this.ingredientDef(ingredientId);
        const services = Bootstrap.services;
        if (!def || !services) return ingredientId;
        return services.i18n.t(def.nameKey);
    }

    private makeLabel(name: string, x: number, y: number, fontSize: number, color: Color): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform);
        this.node.addChild(node);
        node.setPosition(x, y, 0);

        const label = node.addComponent(Label);
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 6;
        label.color = color;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.NONE;
        return label;
    }
}
