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

const SLOT_WIDTH = 160;
const SLOT_HEIGHT = 150;
/** 点击判定在板子外再放宽一点，手指点边缘也算。 */
const SLOT_TOUCH_PADDING = 16;

/** 三个工位排在传送带环内侧。坐标是 Canvas 本地坐标（中心为原点）。 */
const SLOT_LAYOUT: Record<StationSlotKind, { x: number; y: number; title: string }> = {
    brew: { x: -205, y: -220, title: '煮茶台' },
    boil: { x: 0, y: -220, title: '煮料台' },
    prep: { x: 205, y: -220, title: '加料台' },
};

const SLOT_ORDER: StationSlotKind[] = ['brew', 'boil', 'prep'];

interface SlotState {
    readonly kind: StationSlotKind;
    station: CookingStation;
    /** 该工位正在加工的食材；空闲时为 null。 */
    busyIngredientId: string | null;
    /** 正在加工的那杯饮品，完成后按它回填配方（玩家中途切走也不会加错杯）。 */
    ownerBuild: RecipeBuild | null;
    totalSeconds: number;
    elapsedSeconds: number;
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
 * 加工时长全部来自食材配置的 cookSeconds，本组件不自造数值；
 * 顺序校验交给 RecipeBuild，工位只负责「这个食材归不归我」和计时。
 */
@ccclass('Workstations')
export class Workstations extends Component {
    private host: WorkstationHost | null = null;
    private graphics: Graphics | null = null;
    private titleLabels: Label[] = [];
    private statusLabels: Label[] = [];
    private slots: SlotState[] = SLOT_ORDER.map((kind) => ({
        kind,
        station: new CookingStation(kind === 'boil' ? 'boil' : 'brew'),
        busyIngredientId: null,
        ownerBuild: null,
        totalSeconds: 0,
        elapsedSeconds: 0,
    }));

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
                this.makeLabel(`SlotTitle_${kind}`, layout.x, layout.y + 40, 30, new Color(236, 224, 208, 255)),
            );
            this.statusLabels.push(
                this.makeLabel(`SlotStatus_${kind}`, layout.x, layout.y - 36, 26, new Color(140, 130, 120, 255)),
            );
        }
        this.redraw();
    }

    update(deltaSeconds: number): void {
        const dt = Math.min(deltaSeconds, 0.05);
        for (const slot of this.slots) {
            if (slot.busyIngredientId === null) continue;
            slot.elapsedSeconds = Math.min(slot.totalSeconds, slot.elapsedSeconds + dt);
            slot.station.tick(dt);
            const finished = slot.station.take();
            if (finished === null) continue;

            const build = slot.ownerBuild;
            slot.busyIngredientId = null;
            slot.ownerBuild = null;
            slot.totalSeconds = 0;
            slot.elapsedSeconds = 0;
            if (build) this.host?.onIngredientReady(finished, build);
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

    /** 新开一局时清空所有工位的在制食材。 */
    reset(): void {
        for (const slot of this.slots) {
            slot.station = new CookingStation(slot.kind === 'boil' ? 'boil' : 'brew');
            slot.busyIngredientId = null;
            slot.ownerBuild = null;
            slot.totalSeconds = 0;
            slot.elapsedSeconds = 0;
        }
        this.redraw();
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
        if (slot.busyIngredientId !== null) {
            host.toast(`${SLOT_LAYOUT[slot.kind].title}还占着`);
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

        slot.ownerBuild = build;
        slot.busyIngredientId = expectedId;
        slot.totalSeconds = seconds;
        slot.elapsedSeconds = 0;
        slot.station.start(expectedId, seconds);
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

            // 进度槽只在加工时出现，空闲时保持干净。
            const busy = slot.busyIngredientId !== null;
            if (busy && slot.totalSeconds > 0) {
                const ratio = Math.min(1, slot.elapsedSeconds / slot.totalSeconds);
                const barLeft = left + 18;
                const barWidth = SLOT_WIDTH - 36;
                const barY = bottom + 20;
                g.fillColor = new Color(26, 22, 20, 255);
                g.roundRect(barLeft, barY, barWidth, 10, 5);
                g.fill();
                g.fillColor = new Color(226, 168, 84, 255);
                g.roundRect(barLeft, barY, Math.max(6, barWidth * ratio), 10, 5);
                g.fill();
            }

            const title = this.titleLabels[index];
            title.string = layout.title;

            const status = this.statusLabels[index];
            if (busy && slot.busyIngredientId !== null) {
                const remain = Math.max(0, slot.totalSeconds - slot.elapsedSeconds);
                status.string = `${this.ingredientName(slot.busyIngredientId)} ${remain.toFixed(1)}s`;
                status.color = new Color(232, 196, 120, 255);
            } else if (highlighted && nextId) {
                status.string = this.ingredientName(nextId);
                status.color = new Color(238, 200, 120, 255);
            } else {
                status.string = '';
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
