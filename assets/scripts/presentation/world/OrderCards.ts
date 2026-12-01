import { Color, Graphics, Label, Node } from 'cc';
import type { Order } from '../../domain/order/order';
import type { ContainerKind } from '../../domain/config/types';
import { CARD, CARD_CHIP, cardCenter } from './layout';
import { createUiNode, labelAt } from './widgets';
import { ui } from '../i18n/ui';

/** 配方里的一味：显示名 + 现在有没有被工作台备好。 */
export interface DishCardStep {
    /** 配方里的原料 id（可能是切配产物）。 */
    id: string;
    /** 已本地化的显示名。 */
    name: string;
    /** 料槽里已经有能填上这一味的料。 */
    ready: boolean;
}

/** 一张出餐卡要显示的内容：菜名 + 容器 + 按顺序的几味小料。 */
export interface DishCardInfo {
    name: string;
    container: ContainerKind;
    /** 容器显示名（碗 / 碟）。 */
    containerName: string;
    steps: readonly DishCardStep[];
}

/** 每张卡占用的标签数：菜名 / 秒数 / 容器 / 最多三味小料。 */
const LABELS_PER_CARD = 6;
/** 配方最多几味，超出部分用省略号表示（当前数据最多 3 味）。 */
const MAX_STEPS = 3;

const COLORS = {
    cardFill: new Color(46, 40, 36, 255),
    cardStroke: new Color(92, 82, 74, 255),
    name: new Color(252, 244, 232, 255),
    barBg: new Color(28, 24, 22, 255),
    chipFill: new Color(60, 53, 46, 255),
    chipStroke: new Color(110, 98, 86, 255),
    chipText: new Color(226, 214, 196, 255),
    chipReadyFill: new Color(48, 76, 58, 255),
    chipReadyStroke: new Color(120, 196, 144, 255),
    chipReadyText: new Color(176, 232, 190, 255),
    containerFill: new Color(66, 66, 74, 255),
    containerStroke: new Color(158, 176, 192, 255),
    containerText: new Color(226, 236, 244, 255),
    waitHint: new Color(180, 170, 160, 255),
};

/**
 * 订单卡区域：顾客表情、菜名、**所需容器与按顺序的几味小料**、耐心条与剩余秒数。
 * 只画，不改订单状态。
 *
 * 组合行是这次的重点：玩家看一眼卡就知道「该拿碗还是碟、要往传送带上投哪几味料」，
 * 已经备进料槽的那一味会亮成绿色，方便判断还差什么。
 */
export class OrderCards {
    private readonly graphics: Graphics;
    private readonly labels: Label[] = [];

    constructor(private readonly host: Node) {
        this.graphics = createUiNode(host, 'CardGraphics').addComponent(Graphics);
    }

    render(orders: readonly Order[], info: (dishId: string) => DishCardInfo | null, patienceOf: (dishId: string) => number): void {
        const g = this.graphics;
        g.clear();

        const visible = orders.slice(0, CARD.maxCount);
        if (visible.length === 0) {
            const hint = labelAt(this.host, this.labels, 0, 'CardLabel', 38);
            hint.string = ui('ui.world.waiting');
            hint.fontSize = 38;
            hint.lineHeight = 44;
            hint.color = COLORS.waitHint;
            hint.node.setPosition(0, CARD.y, 0);
            hint.node.active = true;
            for (let i = 1; i < this.labels.length; i++) this.labels[i].node.active = false;
            return;
        }

        visible.forEach((order, i) => {
            const center = cardCenter(i, visible.length);
            const left = center.x - CARD.width / 2;
            const bottom = center.y - CARD.height / 2;
            const dish = info(order.dishId);

            g.fillColor = COLORS.cardFill;
            g.roundRect(left, bottom, CARD.width, CARD.height, 22);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = COLORS.cardStroke;
            g.roundRect(left, bottom, CARD.width, CARD.height, 22);
            g.stroke();

            this.drawMoodFace(g, left + 34, center.y + 58, order.mood);

            const base = i * LABELS_PER_CARD;
            const nameLabel = this.label(base, 32, COLORS.name);
            nameLabel.string = dish ? dish.name : order.dishId;
            nameLabel.node.setPosition(center.x + 16, center.y + 66, 0);

            this.drawCombo(g, center.x, center.y, dish, i * LABELS_PER_CARD);

            const total = patienceOf(order.dishId);
            const ratio = total > 0 ? Math.min(1, order.patienceRemaining / total) : 0;
            const barWidth = CARD.width - 40;
            g.fillColor = COLORS.barBg;
            g.roundRect(center.x - barWidth / 2, center.y - 51, barWidth, 14, 7);
            g.fill();
            if (ratio > 0) {
                g.fillColor = patienceColor(ratio);
                g.roundRect(center.x - barWidth / 2, center.y - 51, Math.max(14, barWidth * ratio), 14, 7);
                g.fill();
            }

            const timeLabel = this.label(i * LABELS_PER_CARD + 1, 26, patienceColor(ratio));
            timeLabel.string = `${Math.ceil(order.patienceRemaining)}s`;
            timeLabel.node.setPosition(center.x, center.y - 78, 0);
        });

        for (let i = visible.length * LABELS_PER_CARD; i < this.labels.length; i++) this.labels[i].node.active = false;
    }

    /**
     * 组合行：容器块 + 每一味小料块，按配方顺序从左到右排。
     * 容器块用瓷白配色并在下方标出「碗 / 碟」，小料块备好了就变绿。
     */
    private drawCombo(g: Graphics, cx: number, cy: number, dish: DishCardInfo | null, labelBase: number): void {
        const rowY = cy + 8;
        const chipHalfH = CARD_CHIP.height / 2;
        const containerX = cx - CARD.width / 2 + CARD_CHIP.left + CARD_CHIP.containerWidth / 2;

        // 容器块。
        g.fillColor = COLORS.containerFill;
        g.roundRect(
            containerX - CARD_CHIP.containerWidth / 2,
            rowY - chipHalfH,
            CARD_CHIP.containerWidth,
            CARD_CHIP.height,
            10,
        );
        g.fill();
        g.lineWidth = 2;
        g.strokeColor = COLORS.containerStroke;
        g.roundRect(
            containerX - CARD_CHIP.containerWidth / 2,
            rowY - chipHalfH,
            CARD_CHIP.containerWidth,
            CARD_CHIP.height,
            10,
        );
        g.stroke();

        const containerLabel = this.label(labelBase + 2, 17, COLORS.containerText);
        containerLabel.string = dish ? dish.containerName : '';
        containerLabel.node.setPosition(containerX, rowY, 0);
        containerLabel.node.active = dish !== null;

        if (!dish) {
            for (let i = 3; i < LABELS_PER_CARD; i++) this.labels[labelBase + i].node.active = false;
            return;
        }

        const startX = containerX + CARD_CHIP.containerWidth / 2 + CARD_CHIP.gap + CARD_CHIP.width / 2;
        for (let s = 0; s < MAX_STEPS; s++) {
            const label = this.label(labelBase + 3 + s, 17, COLORS.chipText);
            const step = dish.steps[s];
            if (!step) {
                label.node.active = false;
                continue;
            }
            const x = startX + s * (CARD_CHIP.width + CARD_CHIP.gap);
            const ready = step.ready;
            g.fillColor = ready ? COLORS.chipReadyFill : COLORS.chipFill;
            g.roundRect(x - CARD_CHIP.width / 2, rowY - chipHalfH, CARD_CHIP.width, CARD_CHIP.height, 10);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = ready ? COLORS.chipReadyStroke : COLORS.chipStroke;
            g.roundRect(x - CARD_CHIP.width / 2, rowY - chipHalfH, CARD_CHIP.width, CARD_CHIP.height, 10);
            g.stroke();

            label.string = step.name;
            label.color = ready ? COLORS.chipReadyText : COLORS.chipText;
            label.node.setPosition(x, rowY, 0);
            label.node.active = true;
        }
    }

    /** 从标签池取一个：统一设置字号、行高与可见性。 */
    private label(index: number, fontSize: number, color: Color): Label {
        const label = labelAt(this.host, this.labels, index, 'CardLabel', fontSize);
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 6;
        label.color = color;
        label.node.active = true;
        return label;
    }

    /** 顾客表情：圆形底 + 情绪色，对应 CustomerMood。 */
    private drawMoodFace(g: Graphics, x: number, y: number, mood: 'normal' | 'happy' | 'angry' | 'rage'): void {
        const faceColor =
            mood === 'happy'
                ? new Color(150, 216, 160, 255)
                : mood === 'angry'
                  ? new Color(232, 150, 96, 255)
                  : mood === 'rage'
                    ? new Color(226, 96, 96, 255)
                    : new Color(200, 186, 168, 255);
        g.fillColor = faceColor;
        g.circle(x, y, 22);
        g.fill();
        g.fillColor = new Color(40, 34, 30, 255);
        g.circle(x - 8, y + 4, 4);
        g.fill();
        g.circle(x + 8, y + 4, 4);
        g.fill();
        g.lineWidth = 3;
        g.strokeColor = new Color(40, 34, 30, 255);
        if (mood === 'happy') {
            g.arc(x, y - 4, 11, Math.PI * 1.15, Math.PI * 1.85, false);
        } else if (mood === 'angry' || mood === 'rage') {
            g.arc(x, y - 16, 11, Math.PI * 0.15, Math.PI * 0.85, false);
        } else {
            g.moveTo(x - 9, y - 9);
            g.lineTo(x + 9, y - 9);
        }
        g.stroke();
    }
}

function patienceColor(ratio: number): Color {
    if (ratio > 0.5) return new Color(120, 200, 140, 255);
    if (ratio > 0.25) return new Color(230, 180, 90, 255);
    return new Color(226, 96, 96, 255);
}
