import { _decorator, Color, Component, Graphics, Label, Layers, Node, UITransform } from 'cc';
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
    STATION_LAYOUT as PROTO_STATION_LAYOUT,
    STATION_SLOT,
    STATION_STOCK,
    layoutMode,
    clampLabelX,
    stationSlotCenter as protoSlotCenter,
    stationStockCenter as protoStockCenter,
    stationTitlePoint as protoTitlePoint,
    worldScaleValue,
} from './layout';
import {
    stationPlacements,
    stationSlotCenter as isoSlotCenter,
    stationStockCenter as isoStockCenter,
} from './isoScene';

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
    private titleLabels: Label[] = [];
    private coreLabels: Label[] = [];
    private nameLabels: Label[] = [];
    private stockLabels: Label[] = [];

    init(): void {
        this.node.layer = Layers.Enum.UI_2D;

        const graphicsNode = new Node('WorkstationGraphics');
        graphicsNode.layer = Layers.Enum.UI_2D;
        graphicsNode.addComponent(UITransform);
        this.node.addChild(graphicsNode);
        this.graphics = graphicsNode.addComponent(Graphics);
    }

    /** 由 WorldView 每帧传入四个工作台与本关启用的工序。 */
    render(stations: readonly Workstation[], activeRoles: ReadonlySet<string>): void {
        const g = this.graphics;
        if (!g) return;
        g.clear();

        const placements = stationPlacements();
        const iso = layoutMode() === 'iso';

        // 工作区的标签池下标要连续：四个台加起来 6 个槽。
        let slotLabelIndex = 0;
        let stationIndex = 0;

        placements.forEach((placement) => {
            const station = stations.find((s) => s.role === placement.role);
            const active = activeRoles.has(placement.role);
            const { x, y } = placement.center;

            if (!iso) this.drawCard(g, placement.role, x, y, active, station ? station.usedSlots > 0 : false);

            const capacity = STATION_SLOT_CAPACITY[placement.role];
            for (let index = 0; index < capacity; index++) {
                const slot = station ? station.slotAt(index) : null;
                const center = iso
                    ? isoSlotCenter(placement.role, index)
                    : protoSlotCenter(placement.role, index, capacity);
                this.drawSlot(g, center.x, center.y, slot, active, slotLabelIndex++);
            }

            // 底图里没有台名；等距模式不画名牌，避免盖住带子。原型模式保留。
            if (!iso) {
                const titlePoint = protoTitlePoint(placement.role);
                const k = worldScaleValue();
                const titleSize = Math.round(20 * k);
                const title = this.acquire(this.titleLabels, stationIndex, 'StationTitle', titleSize);
                const name = STATION_KEYS[placement.role] ? ui(STATION_KEYS[placement.role]) : placement.role;
                title.string = active ? name : `${name}·${ui('ui.station.idle')}`;
                title.fontSize = titleSize;
                title.lineHeight = titleSize + 6;
                title.color = active ? COLORS.title : COLORS.titleOff;

                const chipW = (title.string.length * 21 + 24) * k;
                const titleX = clampLabelX(titlePoint.x, chipW);
                g.fillColor = new Color(26, 22, 19, 170);
                g.roundRect(titleX - chipW / 2, titlePoint.y - 16 * k, chipW, 32 * k, 10 * k);
                g.fill();

                title.node.setPosition(titleX, titlePoint.y, 0);
                title.node.active = true;
            }

            const stockCenter = iso ? isoStockCenter : protoStockCenter;
            this.drawStock(g, placement.role, station, active, stationIndex, stockCenter);
            stationIndex++;
        });
    }

    /** 旧的面板画法：只在原型模式、或美术图没加载出来时兜底。 */
    private drawCard(g: Graphics, role: StationRole, x: number, y: number, active: boolean, occupied: boolean): void {
        const layout = PROTO_STATION_LAYOUT.find((item) => item.role === role);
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
        centerOf: (role: StationRole, index: number, count: number) => { x: number; y: number },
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
            const c = centerOf(role, i, ids.length);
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
