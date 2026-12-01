import { _decorator, Color, Component, Graphics, Label, Layers, Node, UITransform } from 'cc';
import { ui } from '../i18n/ui';

const { ccclass } = _decorator;

/** 结算原因，与 domain 的 LevelStatus 去掉 playing 后一一对应（原作只有两种失败）。 */
export type ResultReason = 'win' | 'lose_target_missed' | 'lose_belt_deadlock';

/** 一次结算要展示的全部信息。 */
export interface ResultInfo {
    earned: number;
    target: number;
    /** 本关错过的订单数。 */
    missed: number;
    levelName: string;
    levelNumber: number;
    /** 是否还有下一关。决定按钮是「下一关」还是「回到第一天」。 */
    hasNext: boolean;
    /** 下次复活的报价；失败时显示。 */
    revivePrice?: number;
    /** 胜利时的转盘结果：基础、倍率、总额。 */
    reward?: { base: number; multiplier: number; total: number };
}

const PANEL = { width: 720, height: 580, radius: 28 };
const BUTTON = { width: 400, height: 96, y: -172 };
/** 失败时额外的「复活」按钮，放在主按钮上方。 */
const REVIVE_BUTTON = { width: 400, height: 84, y: -60 };
/** 结算面板入场动画时长与起始缩放。 */
const ENTER_SECONDS = 0.25;
const ENTER_FROM_SCALE = 0.85;

const TITLE_KEYS: Record<ResultReason, string> = {
    win: 'ui.result.title.win',
    lose_target_missed: 'ui.result.title.lose_target_missed',
    lose_belt_deadlock: 'ui.result.title.lose_belt_deadlock',
};

const SUBTITLE_KEYS: Record<ResultReason, string> = {
    win: 'ui.result.sub.win',
    lose_target_missed: 'ui.result.sub.lose_target_missed',
    lose_belt_deadlock: 'ui.result.sub.lose_belt_deadlock',
};

/**
 * 关卡结算面板。只负责画和判定按钮，显示/隐藏由 WorldView 按关卡状态调度。
 * 所有节点放在一个容器里，显示时把容器提到最上层，避免被懒创建的标签遮挡。
 */
@ccclass('ResultOverlay')
export class ResultOverlay extends Component {
    private layer: Node | null = null;
    private graphics: Graphics | null = null;
    private titleLabel: Label | null = null;
    private subtitleLabel: Label | null = null;
    private detailLabel: Label | null = null;
    private missedLabel: Label | null = null;
    private buttonLabel: Label | null = null;
    private reviveLabel: Label | null = null;
    private wheelLabel: Label | null = null;
    private shown = false;
    /** 当前面板覆盖的结算原因，供命中检测区分主按钮与复活按钮。 */
    private currentReason: ResultReason = 'win';
    /** 入场动画已经过的时间；超过 ENTER_SECONDS 后保持原始大小。 */
    private enterElapsed = ENTER_SECONDS;

    get isVisible(): boolean {
        return this.shown;
    }

    init(): void {
        if (this.layer) return;

        const layer = new Node('ResultLayer');
        layer.layer = Layers.Enum.UI_2D;
        layer.addComponent(UITransform);
        this.node.addChild(layer);
        this.layer = layer;

        const graphicsNode = new Node('ResultGraphics');
        graphicsNode.layer = Layers.Enum.UI_2D;
        graphicsNode.addComponent(UITransform);
        layer.addChild(graphicsNode);
        this.graphics = graphicsNode.addComponent(Graphics);

        this.titleLabel = this.makeLabel(layer, 'ResultTitle', 0, 158, 62, new Color(246, 214, 150, 255));
        this.subtitleLabel = this.makeLabel(layer, 'ResultSubtitle', 0, 86, 28, new Color(178, 166, 152, 255));
        this.detailLabel = this.makeLabel(layer, 'ResultDetail', 0, 18, 36, new Color(236, 226, 212, 255));
        this.missedLabel = this.makeLabel(layer, 'ResultMissed', 0, -56, 26, new Color(224, 128, 120, 255));
        this.wheelLabel = this.makeLabel(layer, 'ResultWheel', 0, 118, 30, new Color(246, 214, 150, 255));
        this.reviveLabel = this.makeLabel(layer, 'ResultRevive', 0, REVIVE_BUTTON.y, 30, new Color(38, 30, 22, 255));
        this.buttonLabel = this.makeLabel(layer, 'ResultButton', 0, BUTTON.y, 38, new Color(38, 30, 22, 255));

        layer.active = false;
        this.shown = false;
    }

    override update(deltaSeconds: number): void {
        if (!this.shown || !this.layer || this.enterElapsed >= ENTER_SECONDS) return;
        this.enterElapsed = Math.min(ENTER_SECONDS, this.enterElapsed + deltaSeconds);
        const t = this.enterElapsed / ENTER_SECONDS;
        const eased = 1 - (1 - t) * (1 - t);
        const scale = ENTER_FROM_SCALE + (1 - ENTER_FROM_SCALE) * eased;
        this.layer.setScale(scale, scale, 1);
    }

    show(reason: ResultReason, info: ResultInfo): void {
        if (!this.layer) return;
        this.layer.active = true;
        this.shown = true;
        this.currentReason = reason;

        const parent = this.layer.parent;
        if (parent) this.layer.setSiblingIndex(parent.children.length - 1);

        this.enterElapsed = 0;
        this.layer.setScale(ENTER_FROM_SCALE, ENTER_FROM_SCALE, 1);

        const won = reason === 'win';
        const finishedAll = won && !info.hasNext;

        if (this.titleLabel) {
            this.titleLabel.string = finishedAll ? ui('ui.result.title.finished') : ui(TITLE_KEYS[reason]);
            this.titleLabel.color = won ? new Color(246, 214, 150, 255) : new Color(214, 186, 172, 255);
        }
        if (this.subtitleLabel) {
            const level = ui('ui.result.level', { number: info.levelNumber, name: info.levelName });
            this.subtitleLabel.string = `${level}　${finishedAll ? ui('ui.result.sub.finished') : ui(SUBTITLE_KEYS[reason])}`;
        }
        if (this.detailLabel) {
            this.detailLabel.string = ui('ui.result.detail', { earned: info.earned, target: info.target });
        }
        if (this.missedLabel) {
            if (info.missed > 0) {
                this.missedLabel.string = ui('ui.result.missed', { count: info.missed });
                this.missedLabel.node.active = true;
            } else {
                this.missedLabel.node.active = false;
            }
        }

        // 胜利时显示倍率转盘结果。
        if (this.wheelLabel) {
            if (won && info.reward) {
                this.wheelLabel.string = ui('ui.result.wheel', { multiplier: info.reward.multiplier, total: info.reward.total });
                this.wheelLabel.node.active = true;
            } else {
                this.wheelLabel.node.active = false;
            }
        }

        // 失败时显示复活按钮与报价。
        if (this.reviveLabel) {
            if (!won && info.revivePrice !== undefined) {
                this.reviveLabel.string = ui('ui.result.revive', { price: info.revivePrice });
                this.reviveLabel.node.active = true;
            } else {
                this.reviveLabel.node.active = false;
            }
        }

        if (this.buttonLabel) {
            this.buttonLabel.string = won
                ? ui(finishedAll ? 'ui.result.button_home' : 'ui.result.button_next')
                : ui('ui.result.button_retry');
        }
        this.redraw(won, !won);
    }

    hide(): void {
        this.shown = false;
        if (this.layer) this.layer.active = false;
    }

    /** 命中主按钮（下一关 / 再试一次）。 */
    isActionButton(x: number, y: number): boolean {
        if (!this.shown) return false;
        return Math.abs(x) <= BUTTON.width / 2 && Math.abs(y - BUTTON.y) <= BUTTON.height / 2;
    }

    /** 命中复活按钮（只有失败时显示）。 */
    isReviveButton(x: number, y: number): boolean {
        if (!this.shown || this.currentReason === 'win') return false;
        return (
            Math.abs(x) <= REVIVE_BUTTON.width / 2 && Math.abs(y - REVIVE_BUTTON.y) <= REVIVE_BUTTON.height / 2
        );
    }

    private redraw(win: boolean, showRevive: boolean): void {
        const g = this.graphics;
        if (!g) return;
        g.clear();

        g.fillColor = new Color(0, 0, 0, 190);
        g.rect(-540, -960, 1080, 1920);
        g.fill();

        g.fillColor = new Color(38, 33, 30, 255);
        g.roundRect(-PANEL.width / 2, -PANEL.height / 2, PANEL.width, PANEL.height, PANEL.radius);
        g.fill();
        g.lineWidth = 3;
        g.strokeColor = win ? new Color(238, 190, 104, 255) : new Color(150, 122, 112, 255);
        g.roundRect(-PANEL.width / 2, -PANEL.height / 2, PANEL.width, PANEL.height, PANEL.radius);
        g.stroke();

        g.fillColor = win ? new Color(226, 168, 84, 255) : new Color(126, 114, 104, 255);
        g.roundRect(-BUTTON.width / 2, BUTTON.y - BUTTON.height / 2, BUTTON.width, BUTTON.height, 20);
        g.fill();

        // 失败时在面板上部画一个复活按钮。
        if (showRevive) {
            g.fillColor = new Color(120, 176, 128, 255);
            g.roundRect(
                -REVIVE_BUTTON.width / 2,
                REVIVE_BUTTON.y - REVIVE_BUTTON.height / 2,
                REVIVE_BUTTON.width,
                REVIVE_BUTTON.height,
                18,
            );
            g.fill();
        }
    }

    private makeLabel(parent: Node, name: string, x: number, y: number, fontSize: number, color: Color): Label {
        const node = new Node(name);
        node.layer = Layers.Enum.UI_2D;
        node.addComponent(UITransform);
        parent.addChild(node);
        node.setPosition(x, y, 0);

        const label = node.addComponent(Label);
        label.fontSize = fontSize;
        label.lineHeight = fontSize + 8;
        label.color = color;
        label.horizontalAlign = Label.HorizontalAlign.CENTER;
        label.verticalAlign = Label.VerticalAlign.CENTER;
        label.overflow = Label.Overflow.NONE;
        return label;
    }
}
