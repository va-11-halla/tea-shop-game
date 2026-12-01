import { Color, Graphics, Label, Node } from 'cc';
import { labelAt, createLabel, createUiNode } from '../world/widgets';
import { MODAL, modalButtonCenters, modalButtonWidth, modalButtonAt } from '../world/layout';

export interface ModalButton {
    id: string;
    label: string;
}

export interface ModalContent {
    title: string;
    lines: string[];
    buttons: ModalButton[];
}

/**
 * 通用居中弹窗基座（对应原作的 Undercooked_PopupView 基座）。
 * 画遮罩、面板与底部按钮；按钮命中与绘制共用 layout.ts 的几何。
 * 第一个按钮为主按钮（金色），其余为次按钮。
 */
export class ModalPanel {
    private readonly layer: Node;
    private readonly graphics: Graphics;
    private readonly titleLabel: Label;
    private readonly lineLabels: Label[] = [];
    private readonly buttonLabels: Label[] = [];
    private buttons: ModalButton[] = [];
    private shown = false;

    constructor(parent: Node, name: string) {
        this.layer = createUiNode(parent, name);
        this.graphics = createUiNode(this.layer, `${name}Graphics`).addComponent(Graphics);
        this.titleLabel = createLabel(this.layer, `${name}Title`, 0, MODAL.height / 2 - 90, 52);
        this.titleLabel.color = new Color(246, 214, 150, 255);
        this.layer.active = false;
    }

    get isVisible(): boolean {
        return this.shown;
    }

    show(content: ModalContent): void {
        this.shown = true;
        this.buttons = content.buttons;
        this.layer.active = true;
        const parent = this.layer.parent;
        if (parent) this.layer.setSiblingIndex(parent.children.length - 1);

        this.titleLabel.string = content.title;
        content.lines.forEach((line, i) => {
            const label = labelAt(this.layer, this.lineLabels, i, 'ModalLine', 30);
            label.string = line;
            label.fontSize = 30;
            label.lineHeight = 38;
            label.color = new Color(236, 226, 212, 255);
            label.node.setPosition(0, MODAL.height / 2 - 190 - i * 56, 0);
            label.node.active = true;
        });
        for (let i = content.lines.length; i < this.lineLabels.length; i++) this.lineLabels[i].node.active = false;

        const centers = modalButtonCenters(content.buttons.length);
        content.buttons.forEach((button, i) => {
            const label = labelAt(this.layer, this.buttonLabels, i, 'ModalButton', 36);
            label.string = button.label;
            label.fontSize = 36;
            label.lineHeight = 42;
            label.color = new Color(38, 30, 22, 255);
            label.node.setPosition(centers[i].x, centers[i].y, 0);
            label.node.active = true;
        });
        for (let i = content.buttons.length; i < this.buttonLabels.length; i++) this.buttonLabels[i].node.active = false;

        this.redraw(content.buttons.length);
    }

    hide(): void {
        this.shown = false;
        this.layer.active = false;
    }

    /** 命中的按钮 id；没有命中或弹窗未显示时返回 null。 */
    hitButton(x: number, y: number): string | null {
        if (!this.shown) return null;
        const index = modalButtonAt(x, y, this.buttons.length);
        return index < 0 ? null : this.buttons[index].id;
    }

    private redraw(buttonCount: number): void {
        const g = this.graphics;
        g.clear();

        g.fillColor = new Color(0, 0, 0, 190);
        g.rect(-540, -960, 1080, 1920);
        g.fill();

        g.fillColor = new Color(38, 33, 30, 255);
        g.roundRect(-MODAL.width / 2, -MODAL.height / 2, MODAL.width, MODAL.height, MODAL.radius);
        g.fill();
        g.lineWidth = 3;
        g.strokeColor = new Color(238, 190, 104, 255);
        g.roundRect(-MODAL.width / 2, -MODAL.height / 2, MODAL.width, MODAL.height, MODAL.radius);
        g.stroke();

        const width = modalButtonWidth(buttonCount);
        modalButtonCenters(buttonCount).forEach((center, i) => {
            g.fillColor = i === 0 ? new Color(226, 168, 84, 255) : new Color(126, 114, 104, 255);
            g.roundRect(center.x - width / 2, center.y - MODAL.buttonHeight / 2, width, MODAL.buttonHeight, 20);
            g.fill();
        });
    }
}
