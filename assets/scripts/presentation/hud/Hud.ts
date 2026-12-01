import { _decorator, Color, Component, Label } from 'cc';
import { formatSeconds } from '../../core/utils/format';
import { ui } from '../i18n/ui';

const { ccclass, property } = _decorator;

/** 扣分时数字闪一下的时长。 */
const FLASH_SECONDS = 0.6;

/**
 * HUD：显示收入、目标、容器提示与剩余时间。
 * 数值由 MainScene 每帧推送，本组件不做玩法计算。
 *
 * 容器改为不限量后，第三个标签不再显示数量，只显示「容器 不限」，
 * 保留这个属性名是为了兼容场景里已经绑好的引用。
 */
@ccclass('Hud')
export class Hud extends Component {
    @property(Label)
    moneyLabel: Label | null = null;

    @property(Label)
    targetLabel: Label | null = null;

    @property(Label)
    cupLabel: Label | null = null;

    @property(Label)
    timeLabel: Label | null = null;

    /** 错过订单时闪一下的计时。 */
    private flashTimer = 0;
    private baseColor: Color | null = null;

    override start(): void {
        this.baseColor = this.moneyLabel ? this.moneyLabel.color.clone() : null;
    }

    override update(deltaSeconds: number): void {
        if (this.flashTimer <= 0) return;
        this.flashTimer -= deltaSeconds;
        const label = this.moneyLabel;
        if (!label) return;
        if (this.flashTimer <= 0) {
            if (this.baseColor) label.color = this.baseColor;
            return;
        }
        label.color = new Color(238, 96, 96, 255);
    }

    setMoney(amount: number): void {
        if (this.moneyLabel) this.moneyLabel.string = `${amount}`;
    }

    setTarget(amount: number, levelName?: string): void {
        if (!this.targetLabel) return;
        this.targetLabel.string = levelName ? ui('ui.hud.target', { name: levelName, amount }) : ui('ui.hud.target_only', { amount });
    }

    /** 容器不限量，这里只做一句说明。 */
    setContainerHint(): void {
        if (this.cupLabel) this.cupLabel.string = ui('ui.hud.containers');
    }

    setRemainingSeconds(seconds: number): void {
        if (this.timeLabel) this.timeLabel.string = formatSeconds(seconds);
    }

    flashMoney(): void {
        this.flashTimer = FLASH_SECONDS;
    }
}
