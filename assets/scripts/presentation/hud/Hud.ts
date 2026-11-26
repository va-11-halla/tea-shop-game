import { _decorator, Component, Label } from 'cc';
import { formatSeconds } from '../../core/utils/format';

const { ccclass, property } = _decorator;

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

    setMoney(amount: number): void {
        if (this.moneyLabel) this.moneyLabel.string = `${amount}`;
    }

    setTarget(amount: number): void {
        if (this.targetLabel) this.targetLabel.string = `目标 ${amount}`;
    }

    setLives(count: number): void {
        if (this.livesLabel) this.livesLabel.string = `生命 ${count}`;
    }

    setRemainingSeconds(seconds: number): void {
        if (this.timeLabel) this.timeLabel.string = formatSeconds(seconds);
    }
}
