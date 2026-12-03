import { _decorator, Color, Component, Graphics, Label, Layers, Node, Sprite, SpriteFrame, UITransform } from 'cc';
import { Bootstrap } from '../../app/bootstrap/Bootstrap';
import { ui } from '../i18n/ui';
import {
    COOK_BURN,
    COOK_READY,
    STATION_SLOT_CAPACITY,
    type StationRole,
    type StationSlot,
    type Workstation,
} from '../../domain/station/workstation';
import {
    STATION_BELT_LAYER,
    STATION_LAYOUT,
    STATION_SLOT,
    STATION_STOCK,
    layoutMode,
    stationPlacements,
    stationSlotCenter,
    stationSpritePos,
    stationSpriteSize,
    stationStockCenter,
    clampLabelX,
    stationTitlePoint,
    worldScaleValue,
} from './layout';

const { ccclass } = _decorator;

/** 台面配色：深色木台 + 朱红点缀，闲置台整体压暗。 */
const COLORS = {
    activeFill: new Color(60, 50, 42, 255),
    idleFill: new Color(46, 41, 37, 255),
    offFill: new Color(30, 28, 26, 255),
    activeStroke: new Color(178, 142, 96, 255),
    idleStroke: new Color(96, 86, 76, 255),
    offStroke: new Color(60, 56, 52, 255),
    title: new Color(246, 232, 208, 255),
    titleOff: new Color(108, 102, 94, 255),
    track: new Color(44, 38, 33, 255),
    trackOff: new Color(34, 31, 29, 255),
    emptyRing: new Color(88, 78, 68, 255),
    core: new Color(238, 233, 224, 255),
    coreBurnt: new Color(52, 38, 32, 255),
    coreText: new Color(48, 38, 30, 255),
    readyText: new Color(60, 46, 26, 255),
    burntText: new Color(226, 150, 132, 255),
    readyRing: new Color(250, 208, 116, 255),
    burntRing: new Color(214, 86, 72, 255),
    name: new Color(226, 214, 194, 255),
    nameOff: new Color(112, 104, 96, 255),
    nameReady: new Color(250, 214, 130, 255),
    nameBurnt: new Color(226, 132, 116, 255),
    contact: new Color(206, 158, 92, 255),
    contactOff: new Color(74, 68, 62, 255),
    stockFill: new Color(76, 67, 56, 255),
    stockStroke: new Color(146, 124, 96, 255),
    stockText: new Color(230, 216, 190, 255),
    stockOff: new Color(88, 82, 74, 255),
};

/** 火候条第一圈：绿 → 橙。 */
const LAP1_FROM = new Color(122, 196, 132, 255);
const LAP1_TO = new Color(232, 162, 74, 255);
/** 火候条第二圈：橙 → 红。 */
const LAP2_FROM = new Color(232, 162, 74, 255);
const LAP2_TO = new Color(214, 70, 60, 255);

const STATION_KEYS: Record<string, string> = {
    prepare: 'ui.station.prepare',
    stove: 'ui.station.stove',
    fryer: 'ui.station.fryer',
    boiler: 'ui.station.boiler',
};

function mix(from: Color, to: Color, t: number): Color {
    const k = Math.max(0, Math.min(1, t));
    return new Color(
        Math.round(from.r + (to.r - from.r) * k),
        Math.round(from.g + (to.g - from.g) * k),
        Math.round(from.b + (to.b - from.b) * k),
        255,
    );
}

/**
 * 四个工作台的纯展示层。
 *
 * 每个台画 1~2 个工作区，每个工作区是一圈「两段」火候环：
 * 内圈 0→50（绿转橙）走完且料齐了就是做好了，中心显示 √；
 * 外圈 50→100（橙转红）是「做好了没人领」的倒计时，走满变焦炭。
 *
 * 本组件不持有玩法状态，只按帧把四个角画出来。
 */
@ccclass('Workstations')
export class Workstations extends Component {
    private graphics: Graphics | null = null;
    /** 压在整条带子后面的台子（环外的灶台 / 蒸笼）。 */
    private farHost: Node | null = null;
    /** 夹在传送带前后两片之间的台子（环内的备料台 / 炸炉）。 */
    private nearHost: Node | null = null;
    private titleLabels: Label[] = [];
    private coreLabels: Label[] = [];
    private nameLabels: Label[] = [];
    private stockLabels: Label[] = [];
    /** 立方体精灵池：一台一个，按 `stationPlacements()` 的顺序复用。 */
    private sprites: Sprite[] = [];
    private frames: Partial<Record<StationRole, SpriteFrame | null>> = {};

    init(): void {
        this.node.layer = Layers.Enum.UI_2D;

        // 三层容器：后片带子之前的远台、前后片之间的近台。
        // 由 WorldView 把两个容器分别插到「传送带后片之前」和「传送带前片之前」。
        this.farHost = this.makeHost('StationArtFar');
        this.nearHost = this.makeHost('StationArtNear');

        const graphicsNode = new Node('WorkstationGraphics');
        graphicsNode.layer = Layers.Enum.UI_2D;
        graphicsNode.addComponent(UITransform);
        this.node.addChild(graphicsNode);
        this.graphics = graphicsNode.addComponent(Graphics);
    }

    /**
     * 把两个台子容器挂进场景底图那一层：
     * - 远台插在传送带**后片**之前，被后片挡住台脚；
     * - 近台插在传送带**前片**之前，台面压住后片、台脚被前片挡住。
     */
    mountHosts(parent: Node, beforeBack: Node | null, beforeFront: Node | null): void {
        const insertBefore = (host: Node | null, before: Node | null) => {
            if (!host || !before || before.parent !== parent) return;
            host.removeFromParent();
            parent.insertChild(host, before.getSiblingIndex());
        };
        insertBefore(this.farHost, beforeBack);
        insertBefore(this.nearHost, beforeFront);
    }

    private makeHost(name: string): Node {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform);
        this.node.addChild(node);
        return node;
    }

    /** 由 WorldView 在贴图加载完后调用；缺图时自动退回旧的面板画法。 */
    setStationArt(frames: Partial<Record<StationRole, SpriteFrame | null>>): void {
        this.frames = frames;
    }

    /**
     * 一个台位的一块立方体。
     *
     * 位置不是「台子中心」，而是由 `stationSpritePos` 从「底面菱形中心」反算出来的
     * 图片中心 —— 立方体只有前脚那一小块真的落地，直接按图片中心摆会整台下沉半截。
     */
    private placeArt(
        placement: { role: StationRole; center: { x: number; y: number } },
        index: number,
        active: boolean,
    ): boolean {
        const frame = this.frames[placement.role] ?? null;
        if (!frame) return false;

        while (this.sprites.length <= index) {
            const node = new Node(`StationArt_${this.sprites.length}`);
            node.layer = Layers.Enum.UI_2D;
            node.addComponent(UITransform);
            const sprite = node.addComponent(Sprite);
            sprite.sizeMode = Sprite.SizeMode.CUSTOM;
            this.sprites.push(sprite);
        }
        const sprite = this.sprites[index];
        // 环内台夹在带子前后两片之间；环外台压在整条带子后面。
        const host = STATION_BELT_LAYER[placement.role] === 'near' ? this.nearHost : this.farHost;
        if (host && sprite.node.parent !== host) {
            sprite.node.removeFromParent();
            host.addChild(sprite.node);
        }

        const size = stationSpriteSize(placement.role);
        const pos = stationSpritePos(placement.role, placement.center);
        sprite.node.active = true;
        sprite.node.setPosition(pos.x, pos.y, 0);
        const transform = sprite.node.getComponent(UITransform);
        if (transform) transform.setContentSize(size.width, size.height);
        sprite.spriteFrame = frame;
        // 本关不用的工序整体压暗（乘色）。压到 150 还能看出是哪个台子，
        // 再暗就成了一坨黑块，玩家分不清「不开」和「没加载出来」。
        sprite.color = active ? Color.WHITE : new Color(150, 146, 140, 255);
        return true;
    }

    private hideArtFrom(index: number): void {
        for (let i = index; i < this.sprites.length; i++) this.sprites[i].node.active = false;
    }

    /** 由 WorldView 每帧传入四个工作台与本关启用的工序。 */
    render(stations: readonly Workstation[], activeRoles: ReadonlySet<string>): void {
        const g = this.graphics;
        if (!g) return;
        g.clear();

        const placements = stationPlacements();
        const useArt = layoutMode() === 'iso';

        // 工作区的标签池下标要连续：四个台加起来 6 个槽，用 stationIndex*2+index 会在
        // 只有 1 个槽的台后面留出空号（5），那个标签被建出来后再没人写过，就带着
        // Label 的默认文字 "label" 停在带子正中。
        let slotLabelIndex = 0;
        let slotLabelOwner = 0;

        let artCount = 0;
        placements.forEach((placement) => {
            const station = stations.find((s) => s.role === placement.role);
            const active = activeRoles.has(placement.role);
            const { x, y } = placement.center;

            if (useArt && this.placeArt(placement, artCount, active)) {
                artCount++;
            } else {
                this.drawCard(g, placement.role, x, y, active, station ? station.usedSlots > 0 : false);
            }

            // 2 槽 + 2 台的工序（灶台 / 备料台）：一个火候环画在每一台上；
            // 其余情况把该台的槽都画在主台上。
            const capacity = STATION_SLOT_CAPACITY[placement.role];
            const paired = placement.count > 1 && capacity > 1 && placement.count === capacity;
            if (paired) {
                if (placement.index < capacity) {
                    const slot = station ? station.slotAt(placement.index) : null;
                    const center = stationSlotCenter(placement.role, placement.index, capacity);
                    this.drawSlot(g, center.x, center.y, slot, active, slotLabelIndex++);
                }
            } else if (placement.index === 0) {
                for (let index = 0; index < capacity; index++) {
                    const slot = station ? station.slotAt(index) : null;
                    const center = stationSlotCenter(placement.role, index, capacity);
                    this.drawSlot(g, center.x, center.y, slot, active, slotLabelIndex++);
                }
            }

            // 台名与料槽只在主台上画一次。
            if (placement.index !== 0) return;

            const titlePoint = stationTitlePoint(placement.role);
            // 字号也跟着缩放：底板缩了、字没缩，字会从底板两侧溢出去。
            // 台名是场景里的标注（不是 HUD），跟着整块世界变小才不会和台子的比例脱节。
            const k = worldScaleValue();
            const titleSize = Math.round(20 * k);
            const title = this.acquire(this.titleLabels, slotLabelOwner, 'StationTitle', titleSize);
            const name = STATION_KEYS[placement.role] ? ui(STATION_KEYS[placement.role]) : placement.role;
            title.string = active ? name : `${name}·${ui('ui.station.idle')}`;
            title.fontSize = titleSize;
            title.lineHeight = titleSize + 6;
            title.color = active ? COLORS.title : COLORS.titleOff;

            // 台名下面垫一块半透明底：台名飘在带子/地板上方，浅色字直接压上去看不清。
            // 宽度按字数估（中文字宽 ≈ 字号），差几个像素无所谓，只要不切字。
            const chipW = (title.string.length * 21 + 24) * k;
            // 台名可能比台子还宽（「灶台·本关不用」7 个字 = 171px），窄屏上最边上的那个
            // 会顶出屏幕被切掉。这里把标注往内挪到安全区内：只动标注，不动台子 ——
            // 台子必须贴着带子站，那是存取区和槽位判定的前提。
            const titleX = clampLabelX(titlePoint.x, chipW);
            g.fillColor = new Color(26, 22, 19, 170);
            g.roundRect(titleX - chipW / 2, titlePoint.y - 16 * k, chipW, 32 * k, 10 * k);
            g.fill();

            title.node.setPosition(titleX, titlePoint.y, 0);
            title.node.active = true;
            slotLabelOwner++;

            this.drawStock(g, placement.role, station, active, slotLabelOwner - 1);
        });
        this.hideArtFrom(artCount);
    }

    /** 旧的面板画法：只在原型模式、或美术图没加载出来时兜底。 */
    private drawCard(g: Graphics, role: StationRole, x: number, y: number, active: boolean, occupied: boolean): void {
        const layout = STATION_LAYOUT.find((item) => item.role === role);
        if (!layout) return;
        const k = worldScaleValue();
        const size = (layoutMode() === 'iso' ? 170 : 208) * k;
        const radius = (layoutMode() === 'iso' ? 18 : 22) * k;
        const half = size / 2;

        g.fillColor = !active ? COLORS.offFill : occupied ? COLORS.activeFill : COLORS.idleFill;
        g.roundRect(x - half, y - half, size, size, radius);
        g.fill();
        g.lineWidth = (occupied ? 4 : 2) * worldScaleValue();
        g.strokeColor = !active ? COLORS.offStroke : occupied ? COLORS.activeStroke : COLORS.idleStroke;
        g.roundRect(x - half, y - half, size, size, radius);
        g.stroke();
    }

    /**
     * 料槽：备好、还没下锅的小料，排在台面下方。
     *
     * 这一段以前完全没画，料被台子「收走」之后就从画面上消失了 ——
     * 玩家看到的是「小料转着转着不见了，进度条也不动」。
     */
    private drawStock(
        g: Graphics,
        role: StationRole,
        station: Workstation | undefined,
        active: boolean,
        stationIndex: number,
    ): void {
        const ids = station ? station.stockIds.slice(0, STATION_STOCK.max) : [];
        const k = worldScaleValue();
        const chipWidth = STATION_STOCK.chipWidth * k;
        const chipHeight = STATION_STOCK.chipHeight * k;

        for (let i = 0; i < STATION_STOCK.max; i++) {
            const labelIndex = stationIndex * STATION_STOCK.max + i;
            const id = ids[i];
            if (!id) {
                const label = this.acquire(this.stockLabels, labelIndex, 'StationStock', 15);
                label.node.active = false;
                continue;
            }
            const c = stationStockCenter(role, i, ids.length);
            g.fillColor = active ? COLORS.stockFill : COLORS.stockOff;
            g.roundRect(c.x - chipWidth / 2, c.y - chipHeight / 2, chipWidth, chipHeight, 7 * k);
            g.fill();
            g.lineWidth = 2 * k;
            g.strokeColor = active ? COLORS.stockStroke : COLORS.contactOff;
            g.roundRect(c.x - chipWidth / 2, c.y - chipHeight / 2, chipWidth, chipHeight, 7 * k);
            g.stroke();
            this.setText(this.stockLabels, labelIndex, this.ingredientShortName(id), Math.round(15 * k), COLORS.stockText, c.x, c.y);
        }
    }

    /** 原料名取前两字，料槽格子放得下。 */
    private ingredientShortName(ingredientId: string): string {
        const services = Bootstrap.services;
        const def = services?.config.ingredients.find((item) => item.id === ingredientId);
        if (!def || !services) return '';
        return services.i18n.t(def.nameKey).slice(0, 2);
    }

    /** 一个工作区：两圈火候 + 中心状态 + 甜品名。 */
    private drawSlot(
        g: Graphics,
        x: number,
        y: number,
        slot: StationSlot | null,
        active: boolean,
        labelIndex: number,
    ): void {
        // 火候环画在立方体顶面上，必须跟着世界缩放一起缩，否则窄屏上环会溢出顶面。
        const k = worldScaleValue();
        const lap1 = { inner: STATION_SLOT.lap1.inner * k, outer: STATION_SLOT.lap1.outer * k };
        const lap2 = { inner: STATION_SLOT.lap2.inner * k, outer: STATION_SLOT.lap2.outer * k };
        const nameY = STATION_SLOT.nameY * k;
        const trackColor = active ? COLORS.track : COLORS.trackOff;

        // 两圈的底槽。
        this.fillRing(g, x, y, lap1.inner, lap1.outer, 0, 1, trackColor);
        this.fillRing(g, x, y, lap2.inner, lap2.outer, 0, 1, trackColor);

        if (!slot) {
            // 空格：只留一圈虚线感的提示环，让玩家知道这里能放容器。
            this.fillRing(g, x, y, lap1.inner, lap1.outer, 0, 1, COLORS.emptyRing);
            this.setText(this.coreLabels, labelIndex, '', Math.round(18 * k), COLORS.nameOff, x, y);
            // 等距下台面是菱形，槽位下方就是台沿，「空槽」两个字会压在棱上被切掉，
            // 索性不写：一圈空环已经足够表达「这里可以放容器」。
            const emptyText = active && layoutMode() !== 'iso' ? ui('ui.station.empty_slot') : '';
            this.setText(this.nameLabels, labelIndex, emptyText, Math.round(18 * k), COLORS.nameOff, x, y + nameY);
            return;
        }

        const ratio1 = Math.min(1, slot.heat / COOK_READY);
        const ratio2 = Math.max(0, Math.min(1, (slot.heat - COOK_READY) / (COOK_BURN - COOK_READY)));

        if (slot.state === 'burnt') {
            // 焦了：两圈都填成暗红，中心一个「焦」，等玩家点掉。
            this.fillRing(g, x, y, lap1.inner, lap1.outer, 0, 1, COLORS.burntRing);
            this.fillRing(g, x, y, lap2.inner, lap2.outer, 0, 1, COLORS.burntRing);
        } else {
            if (slot.heat > 0) {
                this.fillRing(g, x, y, lap1.inner, lap1.outer, 0, ratio1, mix(LAP1_FROM, LAP1_TO, ratio1));
            }
            if (ratio2 > 0) {
                this.fillRing(g, x, y, lap2.inner, lap2.outer, 0, ratio2, mix(LAP2_FROM, LAP2_TO, ratio2));
            }
        }

        // 中心底盘 + 状态文字。
        const ready = slot.state === 'ready';
        const burnt = slot.state === 'burnt';
        g.fillColor = burnt ? COLORS.coreBurnt : COLORS.core;
        g.circle(x, y, lap1.inner - 2 * k);
        g.fill();
        if (ready) {
            g.lineWidth = 3 * k;
            g.strokeColor = COLORS.readyRing;
            g.circle(x, y, lap2.outer + 3 * k);
            g.stroke();
        }

        const total = slot.build.sequenceLength;
        const placed = slot.build.placedIngredientIds.length;
        // 火候已经进第二圈、料却没齐：再不补就要焦了。环里直接写「缺料」，比数字更早提醒玩家。
        const overheat = !ready && !burnt && !slot.build.isComplete && slot.heat >= COOK_READY;
        const core = ready ? '√' : burnt ? '焦' : overheat ? ui('ui.station.missing') : `${placed}/${total}`;
        const coreColor = ready
            ? COLORS.readyText
            : burnt
              ? COLORS.burntText
              : overheat
                ? COLORS.nameBurnt
                : COLORS.coreText;
        // 中心文字必须按环的内径缩放：等距模式下环画在立方体顶面上，比原型小一圈，
        // 还按原型的 30/19 写就会溢出圆盘。
        const coreSize = Math.round(lap1.inner * 0.95);
        const bigSize = Math.round(lap1.inner * 1.5);
        const smallSize = Math.round(lap1.inner * 0.72);
        this.setText(this.coreLabels, labelIndex, core, ready || burnt ? bigSize : overheat ? smallSize : coreSize, coreColor, x, y);

        const nameText = this.dishShortName(slot.dishId);
        const nameColor = ready ? COLORS.nameReady : burnt ? COLORS.nameBurnt : COLORS.name;
        this.setText(this.nameLabels, labelIndex, nameText, Math.round(17 * k), nameColor, x, y + nameY);
    }

    /**
     * 画一段圆环。
     *
     * 不用 `Graphics.arc`：它会接着上一条子路径继续画，几个环之间会连出多余的直线。
     * 这里用「外弧正着走一圈、内弧倒着走回来」的多边形填色，路径每次都是新的，稳定可控。
     */
    private fillRing(
        g: Graphics,
        x: number,
        y: number,
        inner: number,
        outer: number,
        fromRatio: number,
        toRatio: number,
        color: Color,
    ): void {
        const sweep = (toRatio - fromRatio) * Math.PI * 2;
        if (sweep <= 0.0001) return;
        const start = Math.PI * -0.5 + fromRatio * Math.PI * 2;
        const full = sweep >= Math.PI * 2 - 0.001;
        const segments = Math.max(2, Math.ceil(sweep / (Math.PI / 24)));
        // 整圈时首尾点是同一个，跳过重复点，免得三角化出退化边。
        const last = full ? segments - 1 : segments;

        const at = (radius: number, t: number) => ({
            x: x + Math.cos(start + sweep * t) * radius,
            y: y + Math.sin(start + sweep * t) * radius,
        });

        g.fillColor = color;
        const first = at(outer, 0);
        g.moveTo(first.x, first.y);
        for (let i = 1; i <= last; i++) {
            const p = at(outer, i / segments);
            g.lineTo(p.x, p.y);
        }
        for (let i = last; i >= 0; i--) {
            const p = at(inner, i / segments);
            g.lineTo(p.x, p.y);
        }
        g.close();
        g.fill();
    }

    private setText(pool: Label[], index: number, text: string, fontSize: number, color: Color, x: number, y: number): void {
        const label = this.acquire(pool, index, 'StationLabel', fontSize);
        label.string = text;
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 4;
        label.color = color;
        label.node.setPosition(x, y, 0);
        label.node.active = text.length > 0;
    }

    private dishShortName(dishId: string): string {
        const services = Bootstrap.services;
        const def = services?.config.dishes.find((item) => item.id === dishId);
        if (!def || !services) return '';
        return services.i18n.t(def.nameKey).slice(0, 2);
    }

    private acquire(pool: Label[], index: number, name: string, fontSize: number): Label {
        while (pool.length <= index) {
            const node = new Node(`${name}_${pool.length}`);
            node.layer = Layers.Enum.UI_2D;
            node.addComponent(UITransform);
            this.node.addChild(node);
            const label = node.addComponent(Label);
            label.fontSize = fontSize;
            label.lineHeight = fontSize + 6;
            label.horizontalAlign = Label.HorizontalAlign.CENTER;
            label.verticalAlign = Label.VerticalAlign.CENTER;
            label.overflow = Label.Overflow.NONE;
            pool.push(label);
        }
        return pool[index];
    }
}
