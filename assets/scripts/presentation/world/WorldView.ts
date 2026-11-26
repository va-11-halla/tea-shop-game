import {
    _decorator,
    Color,
    Component,
    EventTouch,
    Graphics,
    Input,
    Label,
    Layers,
    Node,
    UITransform,
    Vec3,
    input,
} from 'cc';
import { Bootstrap } from '../../app/bootstrap/Bootstrap';
import { MainScene } from '../../app/scenes/MainScene';
import { CONVEYOR_SLOT_COUNT, findPickupSlot, slotPhase } from '../../domain/conveyor/conveyor';

const { ccclass, property } = _decorator;

/** 传送带几何。以 Canvas 本地坐标（中心为原点）描述，单位与设计分辨率一致。 */
const BELT = { cx: 0, cy: -220, rx: 380, ry: 300, trackWidth: 120 };

/** 订单卡的排布。 */
const CARD = { width: 300, height: 170, gap: 16, y: 500, maxCount: 3 };

/** 传送带上最多同时存在的杯子数，以及补杯间隔。 */
const MAX_CUPS = 5;
const SPAWN_INTERVAL_SECONDS = 1.2;

/** 兜底的杯身配色，按配置中 drinks 的顺序取用。 */
const CUP_COLORS = [
    new Color(176, 116, 72, 255),
    new Color(240, 186, 92, 255),
    new Color(122, 190, 148, 255),
    new Color(206, 130, 150, 255),
];

interface BeltCup {
    slot: number;
    drinkId: string;
}

/**
 * 局内玩法世界的占位表现层。
 *
 * 只负责「画出来 + 接点击」，所有规则都来自 domain：
 * 槽位相位算自 conveyor.slotPhase，点选吸附用 conveyor.findPickupSlot，
 * 上菜结算交给 MainScene → LevelRunner。
 * 色块是临时占位，等 design/art-spec 的素材到位后替换成 Sprite 即可。
 */
@ccclass('WorldView')
export class WorldView extends Component {
    @property(MainScene)
    mainScene: MainScene | null = null;

    private beltGraphics: Graphics | null = null;
    private cardGraphics: Graphics | null = null;
    private labelPool: Label[] = [];
    private cups: BeltCup[] = [];
    private elapsed = 0;
    private spawnTimer = 0;

    onLoad(): void {
        this.ensureSelfLayout();
        if (!this.mainScene) {
            // 允许不手动拖引用：直接到场景里找装配器。
            const scene = this.node.scene;
            this.mainScene = scene ? scene.getComponentInChildren(MainScene) : null;
        }
        this.beltGraphics = this.createGraphicsNode('BeltGraphics');
        this.cardGraphics = this.createGraphicsNode('CardGraphics');
        input.on(Input.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    /** 点击坐标换算依赖 UITransform，节点是手动创建时可能没有，这里补一个。 */
    private ensureSelfLayout(): void {
        let transform = this.node.getComponent(UITransform);
        if (!transform) transform = this.node.addComponent(UITransform);
        const size = transform.contentSize;
        if (size.width <= 0 || size.height <= 0) {
            transform.setContentSize(1080, 1920);
        }
        this.node.layer = Layers.Enum.UI_2D;
    }

    onDestroy(): void {
        input.off(Input.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    update(deltaSeconds: number): void {
        const dt = Math.min(deltaSeconds, 0.05);
        this.elapsed += dt;
        this.spawnTimer += dt;
        if (this.spawnTimer >= SPAWN_INTERVAL_SECONDS) {
            this.spawnTimer = 0;
            this.trySpawnCup();
        }
        this.redraw();
    }

    // ---------------------------------------------------------------- 生成与点击

    /** 只补玩家当前需要的杯子：按订单数量补，没有对应订单就不生成，避免出现永远送不掉的杯子。 */
    private trySpawnCup(): void {
        if (this.cups.length >= MAX_CUPS) return;
        if (!Bootstrap.services || !this.mainScene) return;

        const need = new Map<string, number>();
        for (const order of this.mainScene.openOrders) {
            need.set(order.drinkId, (need.get(order.drinkId) ?? 0) + 1);
        }
        // 已经在传送带上的杯子先抵掉一部分需求
        for (const cup of this.cups) {
            const remaining = need.get(cup.drinkId) ?? 0;
            if (remaining > 0) need.set(cup.drinkId, remaining - 1);
        }

        const drinkId = [...need.entries()].find(([, count]) => count > 0)?.[0];
        if (!drinkId) return;

        const slot = this.findFreeSlot();
        if (slot === null) return;
        this.cups.push({ slot, drinkId });
    }

    private findFreeSlot(): number | null {
        const used = new Set(this.cups.map((cup) => cup.slot));
        // 从随机位置起步，避免杯子总堆在同一侧。
        const start = Math.floor(Math.random() * CONVEYOR_SLOT_COUNT);
        for (let i = 0; i < CONVEYOR_SLOT_COUNT; i++) {
            const slot = (start + i) % CONVEYOR_SLOT_COUNT;
            if (!used.has(slot)) return slot;
        }
        return null;
    }

    private onTouchEnd(event: EventTouch): void {
        if (!this.mainScene) return;
        const transform = this.node.getComponent(UITransform);
        if (!transform) return;

        const ui = event.getUILocation();
        const local = transform.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0));
        const nx = (local.x - BELT.cx) / BELT.rx;
        const ny = (local.y - BELT.cy) / BELT.ry;
        // 屏幕坐标回到环上的相位：正好是 slotPhase 的逆运算。
        let phase = Math.atan2(ny, nx) / (Math.PI * 2);
        if (phase < 0) phase += 1;

        const occupied = new Set(this.cups.map((cup) => cup.slot));
        const slot = findPickupSlot(phase, this.elapsed, (index) => occupied.has(index));
        if (slot === null) return;

        const cup = this.cups.find((item) => item.slot === slot);
        if (!cup) return;

        const reward = this.mainScene.serveDrink(cup.drinkId);
        if (reward !== null) {
            this.cups = this.cups.filter((item) => item !== cup);
        }
    }

    // ---------------------------------------------------------------- 绘制

    private redraw(): void {
        this.drawBelt();
        this.drawOrders();
    }

    private drawBelt(): void {
        const g = this.beltGraphics;
        if (!g) return;
        g.clear();

        // 轨道本体
        g.lineWidth = BELT.trackWidth;
        g.strokeColor = new Color(58, 52, 48, 255);
        g.ellipse(BELT.cx, BELT.cy, BELT.rx, BELT.ry);
        g.stroke();

        // 轨道内侧细线，给一点层次
        g.lineWidth = 3;
        g.strokeColor = new Color(94, 86, 78, 255);
        g.ellipse(BELT.cx, BELT.cy, BELT.rx - BELT.trackWidth / 2 + 10, BELT.ry - BELT.trackWidth / 2 + 10);
        g.stroke();

        // 14 个槽位标记
        for (let slot = 0; slot < CONVEYOR_SLOT_COUNT; slot++) {
            const point = this.slotPosition(slot);
            g.fillColor = new Color(74, 66, 60, 255);
            g.circle(point.x, point.y, 46);
            g.fill();
        }

        // 杯子
        let labelIndex = CARD.maxCount * 2;
        for (const cup of this.cups) {
            const point = this.slotPosition(cup.slot);
            this.drawCup(g, point.x, point.y, cup.drinkId);

            const label = this.acquireLabel(labelIndex++);
            label.string = this.drinkShortName(cup.drinkId);
            label.fontSize = 30;
            label.color = new Color(255, 248, 240, 255);
            label.node.setPosition(point.x, point.y);
            label.node.active = true;
        }
        // 多余的杯子标签收起来
        for (let i = labelIndex; i < this.labelPool.length; i++) {
            this.labelPool[i].node.active = false;
        }
    }

    private drawCup(g: Graphics, x: number, y: number, drinkId: string): void {
        const color = this.drinkColor(drinkId);
        const w = 84;
        const h = 104;

        // 杯身
        g.fillColor = color;
        g.roundRect(x - w / 2, y - h / 2, w, h, 14);
        g.fill();

        // 杯盖
        g.fillColor = new Color(240, 236, 230, 235);
        g.roundRect(x - w / 2 - 6, y + h / 2 - 18, w + 12, 24, 10);
        g.fill();

        // 吸管
        g.fillColor = new Color(220, 96, 96, 255);
        g.roundRect(x + 8, y + h / 2 + 2, 10, 34, 5);
        g.fill();
    }

    private drawOrders(): void {
        const g = this.cardGraphics;
        if (!g) return;
        g.clear();

        const orders = this.mainScene ? this.mainScene.openOrders.slice(0, CARD.maxCount) : [];
        if (orders.length === 0) {
            const hint = this.acquireLabel(0);
            hint.string = '等待订单…';
            hint.fontSize = 38;
            hint.color = new Color(180, 170, 160, 255);
            hint.node.setPosition(0, CARD.y);
            hint.node.active = true;
            for (let i = 1; i < Math.min(this.labelPool.length, CARD.maxCount * 2); i++) {
                this.labelPool[i].node.active = false;
            }
            return;
        }

        for (let i = 0; i < orders.length; i++) {
            const order = orders[i];
            const x = (i - (orders.length - 1) / 2) * (CARD.width + CARD.gap);
            const y = CARD.y;
            const left = x - CARD.width / 2;
            const bottom = y - CARD.height / 2;

            // 卡片底
            g.fillColor = new Color(46, 40, 36, 255);
            g.roundRect(left, bottom, CARD.width, CARD.height, 22);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = new Color(92, 82, 74, 255);
            g.roundRect(left, bottom, CARD.width, CARD.height, 22);
            g.stroke();

            // 饮品名
            const nameLabel = this.acquireLabel(i * 2);
            nameLabel.string = this.drinkName(order.drinkId);
            nameLabel.fontSize = 40;
            nameLabel.color = new Color(252, 244, 232, 255);
            nameLabel.node.setPosition(x, y + 36);
            nameLabel.node.active = true;

            // 耐心条
            const total = this.drinkPatience(order.drinkId);
            const ratio = total > 0 ? Math.min(1, order.patienceRemaining / total) : 0;
            const barWidth = CARD.width - 48;
            g.fillColor = new Color(28, 24, 22, 255);
            g.roundRect(x - barWidth / 2, y - 42, barWidth, 16, 8);
            g.fill();
            g.fillColor = this.patienceColor(ratio);
            if (ratio > 0) {
                g.roundRect(x - barWidth / 2, y - 42, Math.max(16, barWidth * ratio), 16, 8);
                g.fill();
            }

            // 剩余秒数
            const timeLabel = this.acquireLabel(i * 2 + 1);
            timeLabel.string = `${Math.ceil(order.patienceRemaining)}s`;
            timeLabel.fontSize = 28;
            timeLabel.color = this.patienceColor(ratio);
            timeLabel.node.setPosition(x, y - 84);
            timeLabel.node.active = true;
        }

        // 多余的订单标签收起来
        for (let i = orders.length * 2; i < Math.min(this.labelPool.length, CARD.maxCount * 2); i++) {
            this.labelPool[i].node.active = false;
        }
    }

    // ---------------------------------------------------------------- 工具

    private slotPosition(slot: number): { x: number; y: number } {
        const phase = slotPhase(slot, this.elapsed);
        const angle = phase * Math.PI * 2;
        return {
            x: BELT.cx + Math.cos(angle) * BELT.rx,
            y: BELT.cy + Math.sin(angle) * BELT.ry,
        };
    }

    private createGraphicsNode(name: string): Graphics {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform);
        this.node.addChild(node);
        return node.addComponent(Graphics);
    }

    /** 复用标签节点，避免每帧 new Node 造成 GC 抖动。 */
    private acquireLabel(index: number): Label {
        while (this.labelPool.length <= index) {
            const node = new Node(`WorldLabel_${this.labelPool.length}`);
            node.layer = Layers.Enum.UI_2D;
            this.node.addChild(node);
            const label = node.addComponent(Label);
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.overflow = Label.Overflow.NONE;
            this.labelPool.push(label);
        }
        return this.labelPool[index];
    }

    private drinkDef(drinkId: string) {
        return Bootstrap.services?.config.drinks.find((drink) => drink.id === drinkId) ?? null;
    }

    private drinkName(drinkId: string): string {
        const def = this.drinkDef(drinkId);
        const services = Bootstrap.services;
        if (!def || !services) return drinkId;
        return services.i18n.t(def.nameKey);
    }

    /** 杯身上只用一两个字，放得下。 */
    private drinkShortName(drinkId: string): string {
        return this.drinkName(drinkId).slice(0, 2);
    }

    private drinkColor(drinkId: string): Color {
        const drinks = Bootstrap.services?.config.drinks ?? [];
        const index = drinks.findIndex((drink) => drink.id === drinkId);
        return CUP_COLORS[(index < 0 ? 0 : index) % CUP_COLORS.length];
    }

    private drinkPatience(drinkId: string): number {
        return this.drinkDef(drinkId)?.patienceSeconds ?? 0;
    }

    private patienceColor(ratio: number): Color {
        if (ratio > 0.5) return new Color(120, 200, 140, 255);
        if (ratio > 0.25) return new Color(230, 180, 90, 255);
        return new Color(226, 96, 96, 255);
    }
}
