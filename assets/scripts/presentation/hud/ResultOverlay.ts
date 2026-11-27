import { _decorator, Color, Component, Graphics, Label, Layers, Node, UITransform } from 'cc';

const { ccclass } = _decorator;

/** 结算原因，与 domain 的 LevelStatus 去掉 playing 后一一对应。 */
export type ResultReason = 'win' | 'lose_target_missed' | 'lose_belt_deadlock' | 'lose_lives';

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
}

const PANEL = { width: 720, height: 580, radius: 28 };
const BUTTON = { width: 400, height: 96, y: -172 };

const TITLES: Record<ResultReason, string> = {
    win: '关卡完成',
    lose_target_missed: '目标未达成',
    lose_belt_deadlock: '传送带堵死',
    lose_lives: '客人全跑了',
};

const SUBTITLES: Record<ResultReason, string> = {
    win: '客人都喝到了想喝的那杯',
    lose_target_missed: '菜单卖完了，但没赚够目标金额',
    lose_belt_deadlock: '传送带被堵死，出不了货',
    lose_lives: '客人等太久，一个接一个走了',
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
    private shown = false;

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
        this.buttonLabel = this.makeLabel(layer, 'ResultButton', 0, BUTTON.y, 38, new Color(38, 30, 22, 255));

        layer.active = false;
        this.shown = false;
    }

    show(reason: ResultReason, info: ResultInfo): void {
        if (!this.layer) return;
        this.layer.active = true;
        this.shown = true;

        const parent = this.layer.parent;
        if (parent) this.layer.setSiblingIndex(parent.children.length - 1);

        const won = reason === 'win';
        const finishedAll = won && !info.hasNext;

        if (this.titleLabel) {
            this.titleLabel.string = finishedAll ? '全部通关！' : TITLES[reason];
            this.titleLabel.color = won ? new Color(246, 214, 150, 255) : new Color(214, 186, 172, 255);
        }
        if (this.subtitleLabel) {
            this.subtitleLabel.string = `第 ${info.levelNumber} 关 · ${info.levelName}　${
                finishedAll ? '三天的生意都做完了' : SUBTITLES[reason]
            }`;
        }
        if (this.detailLabel) {
            this.detailLabel.string = `收入 ${info.earned} / 目标 ${info.target}`;
        }
        if (this.missedLabel) {
            if (info.missed > 0) {
                this.missedLabel.string = `错过 ${info.missed} 张订单`;
                this.missedLabel.node.active = true;
            } else {
                this.missedLabel.node.active = false;
            }
        }
        if (this.buttonLabel) {
            this.buttonLabel.string = won ? (finishedAll ? '回到第一天' : '下一关') : '再试一次';
        }
        this.redraw(won);
    }

    hide(): void {
        this.shown = false;
        if (this.layer) this.layer.active = false;
    }

    /** 命中结算面板上的按钮。 */
    isActionButton(x: number, y: number): boolean {
        if (!this.shown) return false;
        return Math.abs(x) <= BUTTON.width / 2 && Math.abs(y - BUTTON.y) <= BUTTON.height / 2;
    }

    private redraw(win: boolean): void {
        const g = this.graphics;
        if (!g) return;
        g.clear();

        // 全屏遮罩
        g.fillColor = new Color(0, 0, 0, 190);
        g.rect(-540, -960, 1080, 1920);
        g.fill();

        // 面板
        g.fillColor = new Color(38, 33, 30, 255);
        g.roundRect(-PANEL.width / 2, -PANEL.height / 2, PANEL.width, PANEL.height, PANEL.radius);
        g.fill();
        g.lineWidth = 3;
        g.strokeColor = win ? new Color(238, 190, 104, 255) : new Color(150, 122, 112, 255);
        g.roundRect(-PANEL.width / 2, -PANEL.height / 2, PANEL.width, PANEL.height, PANEL.radius);
        g.stroke();

        // 按钮
        g.fillColor = win ? new Color(226, 168, 84, 255) : new Color(126, 114, 104, 255);
        g.roundRect(-BUTTON.width / 2, BUTTON.y - BUTTON.height / 2, BUTTON.width, BUTTON.height, 20);
        g.fill();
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
