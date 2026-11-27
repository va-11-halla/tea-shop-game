import { _decorator, Color, Component, Label } from 'cc';
import { formatSeconds } from '../../core/utils/format';

const { ccclass, property } = _decorator;

/** 扣生命时血条闪一下的时长。 */
const LIVES_FLASH_SECONDS = 0.6;

/** HUD：显示金额、目标、生命与剩余时间。数值由外部每帧推送，本组件不做玩法计算。 */
@ccclass('Hud')
export class Hud extends Component {
    @property(Label)
    moneyLabel: Label | null = null;

    @property(Label)
    targetLabel: Label | null = null;

    @property(Label)
    livesLabel: Label | null = null;

    @property(Label)
    timeLabel: Label | null = null;

    /** 生命标签的原始颜色，闪烁结束后要还原。Label.color 返回内部引用，必须拷贝。 */
    private livesBaseColor: Color | null = null;
    private livesFlashTimer = 0;

    override start(): void {
        this.livesBaseColor = this.livesLabel ? this.livesLabel.color.clone() : null;
    }

    override update(deltaSeconds: number): void {
        if (this.livesFlashTimer <= 0) return;

        this.livesFlashTimer -= deltaSeconds;
        const label = this.livesLabel;
        if (!label) return;

        if (this.livesFlashTimer <= 0) {
            this.livesFlashTimer = 0;
            if (this.livesBaseColor) label.color = this.livesBaseColor;
            label.node.setScale(1, 1, 1);
            return;
        }

        const progress = this.livesFlashTimer / LIVES_FLASH_SECONDS;
        // 0.6 秒内闪三下，幅度随时间衰减。
        const on = Math.floor(progress * 10) % 2 === 0;
        label.color = on ? new Color(244, 92, 92, 255) : new Color(255, 214, 214, 255);
        const scale = 1 + 0.14 * progress;
        label.node.setScale(scale, scale, 1);
    }

    setMoney(amount: number): void {
        if (this.moneyLabel) this.moneyLabel.string = `${amount}`;
    }

    /** 目标金额。传入关卡名时一起显示，玩家能看出自己在第几天。 */
    setTarget(amount: number, levelName?: string): void {
        if (!this.targetLabel) return;
        this.targetLabel.string = levelName ? `${levelName}｜目标 ${amount}` : `目标 ${amount}`;
    }

    setLives(count: number): void {
        if (this.livesLabel) this.livesLabel.string = `生命 ${count}`;
    }

    setRemainingSeconds(seconds: number): void {
        if (this.timeLabel) this.timeLabel.string = formatSeconds(seconds);
    }

    /** 错过订单、扣生命时调用，让血条闪一下作为惩罚反馈。 */
    flashLives(): void {
        this.livesFlashTimer = LIVES_FLASH_SECONDS;
    }
}
