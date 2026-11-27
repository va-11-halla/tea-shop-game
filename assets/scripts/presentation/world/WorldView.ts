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
import { RecipeBuild } from '../../domain/recipe/recipe';
import { ResultOverlay } from '../hud/ResultOverlay';
import { Workstations, type WorkstationHost } from './Workstations';

const { ccclass, property } = _decorator;

/** 传送带几何。以 Canvas 本地坐标（中心为原点）描述，单位与设计分辨率一致。 */
const BELT = { cx: 0, cy: -220, rx: 380, ry: 300, trackWidth: 120 };

/** 订单卡的排布。 */
const CARD = { width: 300, height: 170, gap: 16, y: 500, maxCount: 3 };

/** 传送带上最多同时存在的杯子数，以及补杯间隔。 */
const MAX_CUPS = 5;
const SPAWN_INTERVAL_SECONDS = 1.2;

/** 杯子飞向订单卡：时长、弧线抬高量。 */
const FLY_SECONDS = 0.5;
const FLY_ARC = 160;

/** 短提示停留时间与飘字时长。 */
const TOAST_SECONDS = 1.6;
const FLOAT_SECONDS = 0.9;

/** 错过订单时屏幕边缘红闪的时长。 */
const DANGER_FLASH_SECONDS = 0.5;

/** 同时在飘的提示条数上限，超过就复用最早的一条。 */
const MAX_FLOATS = 6;

/** 点击判定：离轨道中心线的归一化椭圆距离容差。 */
const RING_TOLERANCE = 0.3;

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
    /** 配方进度。顺序校验全部交给它，表现层不自己判断。 */
    build: RecipeBuild;
}

interface FlyingCup {
    drinkId: string;
    node: Node;
    from: Vec3;
    control: Vec3;
    to: Vec3;
    elapsed: number;
}

/**
 * 局内玩法世界的表现层。
 *
 * 只负责「画出来 + 接点击」，规则全部来自 domain：
 * 槽位相位算自 conveyor.slotPhase，点选吸附用 conveyor.findPickupSlot，
 * 配方顺序由 recipe.RecipeBuild 裁决，加工计时用 station.CookingStation，
 * 上菜结算交给 MainScene → LevelRunner。
 *
 * 色块是临时占位，等 design/art-spec 的素材到位后替换成 Sprite 即可。
 */
@ccclass('WorldView')
export class WorldView extends Component implements WorkstationHost {
    @property(MainScene)
    mainScene: MainScene | null = null;

    private beltGraphics: Graphics | null = null;
    private cardGraphics: Graphics | null = null;
    private flashGraphics: Graphics | null = null;

    private workstations: Workstations | null = null;
    private resultOverlay: ResultOverlay | null = null;

    private cardLabels: Label[] = [];
    private cupLabels: Label[] = [];
    private floatLabels: Label[] = [];
    private floatTimers: number[] = [];
    private floatOrigins: Vec3[] = [];
    private hintLabel: Label | null = null;
    private toastLabel: Label | null = null;

    private cups: BeltCup[] = [];
    private flying: FlyingCup[] = [];
    private selected: BeltCup | null = null;

    private elapsed = 0;
    private spawnTimer = 0;
    private toastTimer = 0;
    private flashTimer = 0;
    private lastStatus = 'playing';

    override onLoad(): void {
        this.ensureSelfLayout();
        if (!this.mainScene) {
            // 允许不手动拖引用：直接到场景里找装配器。
            const scene = this.node.scene;
            this.mainScene = scene ? scene.getComponentInChildren(MainScene) : null;
        }

        this.beltGraphics = this.createGraphicsNode('BeltGraphics');
        this.cardGraphics = this.createGraphicsNode('CardGraphics');
        // 红闪画在最上层，但只在屏幕边缘，不会盖住中间的文字。
        this.flashGraphics = this.createGraphicsNode('DangerFlash');

        this.workstations = this.node.getComponent(Workstations) ?? this.node.addComponent(Workstations);
        this.workstations.init(this);

        this.resultOverlay = this.node.getComponent(ResultOverlay) ?? this.node.addComponent(ResultOverlay);
        this.resultOverlay.init();

        this.hintLabel = this.makeLabel('RecipeHint', 0, -58, 32);
        this.toastLabel = this.makeLabel('Toast', 0, 200, 34);
        this.toastLabel.color = new Color(246, 206, 120, 255);
        this.toastLabel.node.active = false;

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

    override onDestroy(): void {
        input.off(Input.EventType.TOUCH_END, this.onTouchEnd, this);
    }

    override update(deltaSeconds: number): void {
        const dt = Math.min(deltaSeconds, 0.05);
        const playing = !this.mainScene || this.mainScene.status === 'playing';

        this.elapsed += dt;
        if (playing) {
            this.spawnTimer += dt;
            if (this.spawnTimer >= SPAWN_INTERVAL_SECONDS) {
                this.spawnTimer = 0;
                this.trySpawnCup();
            }
        }

        this.updateFlying(dt);
        this.updateFloats(dt);
        this.updateToast(dt);
        this.consumeMissedOrders();
        this.drawDangerFlash(dt);

        this.drawBelt();
        this.drawOrders();
        this.drawHint();
        this.syncResult();
    }

    // ---------------------------------------------------------------- WorkstationHost

    currentBuild(): RecipeBuild | null {
        return this.selected ? this.selected.build : null;
    }

    onIngredientReady(ingredientId: string, build: RecipeBuild): boolean {
        const cup = this.cups.find((item) => item.build === build);
        if (!cup) return false;
        if (!cup.build.tryPlace(ingredientId)) {
            this.toast('顺序不对，这一步加不进去');
            return false;
        }
        if (cup.build.isComplete) this.launchCup(cup);
        return true;
    }

    toast(message: string): void {
        if (this.toastLabel) {
            this.toastLabel.string = message;
            this.toastLabel.node.active = true;
        }
        this.toastTimer = TOAST_SECONDS;
    }

    // ---------------------------------------------------------------- 生成

    /** 只补玩家当前需要的杯子：按订单数量补，没有对应订单就不生成，避免出现永远送不掉的杯子。 */
    private trySpawnCup(): void {
        if (this.cups.length + this.flying.length >= MAX_CUPS) return;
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

        const def = this.drinkDef(drinkId);
        if (!def) return;

        const slot = this.findFreeSlot();
        if (slot === null) return;
        this.cups.push({ slot, drinkId, build: new RecipeBuild(def.sequence) });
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

    // ---------------------------------------------------------------- 上菜飞行

    /** 配方完成后把杯子放飞，落到对应订单卡上结算。 */
    private launchCup(cup: BeltCup): void {
        const scene = this.mainScene;
        if (!scene) return;

        const orders = scene.openOrders;
        const index = orders.findIndex((order) => order.drinkId === cup.drinkId);
        if (index < 0) {
            this.toast('订单已经超时了，这杯作废');
            this.removeCup(cup);
            return;
        }

        const start = this.slotPosition(cup.slot);
        const from = new Vec3(start.x, start.y, 0);
        const to = this.cardCenter(index, orders.length);
        const control = new Vec3((from.x + to.x) / 2, Math.max(from.y, to.y) + FLY_ARC, 0);

        const node = new Node('FlyingCup');
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform);
        this.node.addChild(node);
        this.drawCup(node.addComponent(Graphics), 0, 0, cup.drinkId);
        node.setPosition(from.x, from.y, 0);

        this.flying.push({ drinkId: cup.drinkId, node, from, control, to, elapsed: 0 });
        this.removeCup(cup);
    }

    private updateFlying(dt: number): void {
        for (let i = this.flying.length - 1; i >= 0; i--) {
            const fly = this.flying[i];
            fly.elapsed += dt;
            const t = Math.min(1, fly.elapsed / FLY_SECONDS);
            const point = quadratic(fly.from, fly.control, fly.to, t);
            fly.node.setPosition(point.x, point.y, 0);
            const scale = 1 - 0.3 * t;
            fly.node.setScale(scale, scale, 1);

            if (t < 1) continue;

            const reward = this.mainScene?.serveDrink(fly.drinkId) ?? null;
            if (reward !== null) {
                this.spawnFloat(fly.to.x, fly.to.y + 40, `+${reward}`, new Color(246, 210, 128, 255));
            }
            fly.node.destroy();
            this.flying.splice(i, 1);
        }
    }

    private removeCup(cup: BeltCup): void {
        this.cups = this.cups.filter((item) => item !== cup);
        if (this.selected === cup) this.selected = null;
    }

    // ---------------------------------------------------------------- 点击

    private onTouchEnd(event: EventTouch): void {
        const transform = this.node.getComponent(UITransform);
        if (!transform) return;

        const ui = event.getUILocation();
        const local = transform.convertToNodeSpaceAR(new Vec3(ui.x, ui.y, 0));

        if (this.resultOverlay?.isVisible) {
            if (this.resultOverlay.isActionButton(local.x, local.y)) this.onResultAction();
            return;
        }

        // 关卡已经结束（结算面板可能还没弹出来）时，不再响应场上的操作。
        if (this.mainScene && this.mainScene.status !== 'playing') return;

        // 工位优先：它们叠在环内侧，和杯子不会重叠，但判定顺序先给工位更稳。
        if (this.workstations?.handleClick(local.x, local.y)) return;

        const nx = (local.x - BELT.cx) / BELT.rx;
        const ny = (local.y - BELT.cy) / BELT.ry;
        const norm = Math.sqrt(nx * nx + ny * ny);
        if (Math.abs(norm - 1) > RING_TOLERANCE) return;

        // 屏幕坐标回到环上的相位：正好是 slotPhase 的逆运算。
        let phase = Math.atan2(ny, nx) / (Math.PI * 2);
        if (phase < 0) phase += 1;

        const occupied = new Set(this.cups.map((cup) => cup.slot));
        const slot = findPickupSlot(phase, this.elapsed, (index) => occupied.has(index));
        if (slot === null) return;

        const cup = this.cups.find((item) => item.slot === slot);
        if (!cup) return;
        this.selected = this.selected === cup ? null : cup;
    }

    // ---------------------------------------------------------------- 关卡状态

    private syncResult(): void {
        const scene = this.mainScene;
        if (!scene) return;
        const status = scene.status;
        if (status === this.lastStatus) return;
        this.lastStatus = status;

        if (status === 'playing') {
            this.resultOverlay?.hide();
            return;
        }
        this.resultOverlay?.show(status, {
            earned: scene.earned,
            target: scene.targetMoney,
            missed: scene.missedCount,
            levelName: scene.levelName,
            levelNumber: scene.levelNumber,
            hasNext: scene.hasNextLevel,
        });
    }

    /** 结算面板上唯一的按钮：赢了去下一关，输了重来，最后一关通关后回第一天。 */
    private onResultAction(): void {
        const scene = this.mainScene;
        if (!scene) return;

        if (scene.status === 'win') {
            this.clearLevelVisuals();
            if (scene.hasNextLevel) {
                scene.nextLevel();
            } else {
                scene.restartCampaign();
            }
            return;
        }
        this.restartLevel();
    }

    private restartLevel(): void {
        this.clearLevelVisuals();
        this.mainScene?.restartLevel();
    }

    /** 清掉上一关留在场上的东西。换关和重开都要走一遍。 */
    private clearLevelVisuals(): void {
        for (const fly of this.flying) fly.node.destroy();
        this.flying = [];
        this.cups = [];
        this.selected = null;
        this.spawnTimer = 0;
        this.toastTimer = 0;
        this.flashTimer = 0;
        if (this.toastLabel) this.toastLabel.node.active = false;

        this.workstations?.reset();
        this.resultOverlay?.hide();
        this.lastStatus = 'playing';
    }

    // ---------------------------------------------------------------- 绘制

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

        // 选中高亮 + 杯身
        let labelIndex = 0;
        for (const cup of this.cups) {
            const point = this.slotPosition(cup.slot);
            if (cup === this.selected) {
                g.lineWidth = 6;
                g.strokeColor = new Color(246, 206, 120, 255);
                g.circle(point.x, point.y, 66);
                g.stroke();
            }
            this.drawCup(g, point.x, point.y, cup.drinkId);

            const label = this.acquireFrom(this.cupLabels, labelIndex++, 'CupLabel');
            label.string = this.drinkShortName(cup.drinkId);
            label.fontSize = 30;
            label.lineHeight = 36;
            label.color = new Color(255, 248, 240, 255);
            label.node.setPosition(point.x, point.y, 0);
            label.node.active = true;
        }
        for (let i = labelIndex; i < this.cupLabels.length; i++) {
            this.cupLabels[i].node.active = false;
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
            const hint = this.acquireFrom(this.cardLabels, 0, 'CardLabel');
            hint.string = '等待订单…';
            hint.fontSize = 38;
            hint.lineHeight = 44;
            hint.color = new Color(180, 170, 160, 255);
            hint.node.setPosition(0, CARD.y, 0);
            hint.node.active = true;
            for (let i = 1; i < this.cardLabels.length; i++) this.cardLabels[i].node.active = false;
            return;
        }

        for (let i = 0; i < orders.length; i++) {
            const order = orders[i];
            const center = this.cardCenter(i, orders.length);
            const x = center.x;
            const y = center.y;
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
            const nameLabel = this.acquireFrom(this.cardLabels, i * 2, 'CardLabel');
            nameLabel.string = this.drinkName(order.drinkId);
            nameLabel.fontSize = 40;
            nameLabel.lineHeight = 46;
            nameLabel.color = new Color(252, 244, 232, 255);
            nameLabel.node.setPosition(x, y + 36, 0);
            nameLabel.node.active = true;

            // 耐心条
            const total = this.drinkPatience(order.drinkId);
            const ratio = total > 0 ? Math.min(1, order.patienceRemaining / total) : 0;
            const barWidth = CARD.width - 48;
            g.fillColor = new Color(28, 24, 22, 255);
            g.roundRect(x - barWidth / 2, y - 42, barWidth, 16, 8);
            g.fill();
            if (ratio > 0) {
                g.fillColor = this.patienceColor(ratio);
                g.roundRect(x - barWidth / 2, y - 42, Math.max(16, barWidth * ratio), 16, 8);
                g.fill();
            }

            // 剩余秒数
            const timeLabel = this.acquireFrom(this.cardLabels, i * 2 + 1, 'CardLabel');
            timeLabel.string = `${Math.ceil(order.patienceRemaining)}s`;
            timeLabel.fontSize = 28;
            timeLabel.lineHeight = 34;
            timeLabel.color = this.patienceColor(ratio);
            timeLabel.node.setPosition(x, y - 84, 0);
            timeLabel.node.active = true;
        }

        for (let i = orders.length * 2; i < this.cardLabels.length; i++) {
            this.cardLabels[i].node.active = false;
        }
    }

    /** 选中杯子的配方进度条文字。 */
    private drawHint(): void {
        const label = this.hintLabel;
        if (!label) return;

        const cup = this.selected;
        if (!cup) {
            label.string = this.cups.length > 0 ? '点传送带上的杯子开始调配' : '';
            label.color = new Color(168, 156, 144, 255);
            return;
        }

        const placed = cup.build.placedIngredientIds.map((id) => this.ingredientName(id)).join(' → ');
        const next = cup.build.expectedIngredientId;
        const head = this.drinkName(cup.drinkId);
        if (!next) {
            label.string = `${head}  ${placed}  ✓`;
            label.color = new Color(150, 216, 160, 255);
            return;
        }
        label.string = `${head}  ${placed ? `${placed} → ` : ''}下一步：${this.ingredientName(next)}`;
        label.color = new Color(240, 206, 140, 255);
    }

    // ---------------------------------------------------------------- 飘字与提示

    /**
     * 错过订单的惩罚反馈：卡片位置飘红字、屏幕边缘红闪、血条闪一下。
     * 事件由 LevelRunner 记录，这里只负责表现。
     */
    private consumeMissedOrders(): void {
        const scene = this.mainScene;
        if (!scene) return;

        const missed = scene.drainMissedOrders();
        if (missed.length === 0) return;

        for (const miss of missed) {
            const column = Math.min(miss.slotIndex, CARD.maxCount - 1);
            const x = (column - (CARD.maxCount - 1) / 2) * (CARD.width + CARD.gap);
            // 就飘在那张卡片原来的位置，玩家的视线本来就在那儿。
            this.spawnFloat(x, CARD.y, `-${miss.livesLost} 生命`, new Color(238, 96, 96, 255));
        }
        this.flashTimer = DANGER_FLASH_SECONDS;
        scene.flashLives();
    }

    private drawDangerFlash(dt: number): void {
        const g = this.flashGraphics;
        if (!g) return;
        g.clear();
        if (this.flashTimer <= 0) return;

        this.flashTimer = Math.max(0, this.flashTimer - dt);
        // 结算面板自带全屏遮罩，红闪压不过它，这时候让面板来表达失败。
        if (this.resultOverlay?.isVisible) return;

        const strength = this.flashTimer / DANGER_FLASH_SECONDS;
        g.lineWidth = 8 + 16 * strength;
        g.strokeColor = new Color(226, 72, 72, Math.round(210 * strength));
        g.rect(-530, -950, 1060, 1900);
        g.stroke();
    }

    private spawnFloat(x: number, y: number, text: string, color: Color): void {
        // 优先用已经淡出的槽位；同时冒出的多条飘字各占一格，而不是互相覆盖。
        let index = this.floatTimers.findIndex((timer) => timer <= 0);
        if (index < 0) index = this.floatTimers.length < MAX_FLOATS ? this.floatTimers.length : 0;

        const label = this.acquireFrom(this.floatLabels, index, 'FloatLabel');
        label.string = text;
        label.fontSize = 42;
        label.lineHeight = 48;
        label.color = color;
        label.node.setPosition(x, y, 0);
        label.node.active = true;

        this.floatOrigins[index] = new Vec3(x, y, 0);
        this.floatTimers[index] = FLOAT_SECONDS;
    }

    private updateFloats(dt: number): void {
        for (let i = 0; i < this.floatTimers.length; i++) {
            if (this.floatTimers[i] <= 0) continue;
            this.floatTimers[i] -= dt;
            const remaining = Math.max(0, this.floatTimers[i]);
            const progress = 1 - remaining / FLOAT_SECONDS;
            const origin = this.floatOrigins[i];
            const label = this.floatLabels[i];
            label.node.setPosition(origin.x, origin.y + progress * 96, 0);
            label.node.active = remaining > 0;
        }
    }

    private updateToast(dt: number): void {
        if (this.toastTimer <= 0) return;
        this.toastTimer -= dt;
        if (this.toastTimer <= 0 && this.toastLabel) this.toastLabel.node.active = false;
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

    /** 订单卡的本地坐标，与 drawOrders 的排布保持同一套算法。 */
    private cardCenter(index: number, count: number): Vec3 {
        return new Vec3((index - (count - 1) / 2) * (CARD.width + CARD.gap), CARD.y, 0);
    }

    private createGraphicsNode(name: string): Graphics {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform);
        this.node.addChild(node);
        return node.addComponent(Graphics);
    }

    private makeLabel(name: string, x: number, y: number, fontSize: number): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform);
        this.node.addChild(node);
        node.setPosition(x, y, 0);

        const label = node.addComponent(Label);
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 6;
        label.color = new Color(255, 255, 255, 255);
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.NONE;
        return label;
    }

    /** 复用标签节点，避免每帧 new Node 造成 GC 抖动。 */
    private acquireFrom(pool: Label[], index: number, prefix: string): Label {
        while (pool.length <= index) {
            pool.push(this.makeLabel(`${prefix}_${pool.length}`, 0, 0, 30));
        }
        return pool[index];
    }

    private drinkDef(drinkId: string) {
        return Bootstrap.services?.config.drinks.find((drink) => drink.id === drinkId) ?? null;
    }

    private ingredientName(ingredientId: string): string {
        const services = Bootstrap.services;
        const def = services?.config.ingredients.find((item) => item.id === ingredientId);
        if (!def || !services) return ingredientId;
        return services.i18n.t(def.nameKey);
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

/** 二次贝塞尔取点，飞行轨迹走一条上抛弧线。 */
function quadratic(from: Vec3, control: Vec3, to: Vec3, t: number): Vec3 {
    const mt = 1 - t;
    return new Vec3(
        mt * mt * from.x + 2 * mt * t * control.x + t * t * to.x,
        mt * mt * from.y + 2 * mt * t * control.y + t * t * to.y,
        0,
    );
}
