/** 游戏流程状态。流程切换只能沿允许的边进行，非法切换直接抛错。 */
export type FlowState = 'boot' | 'menu' | 'playing' | 'paused' | 'result';

const ALLOWED: Record<FlowState, readonly FlowState[]> = {
    boot: ['menu'],
    menu: ['playing'],
    playing: ['paused', 'result'],
    paused: ['playing', 'menu'],
    result: ['menu', 'playing'],
};

export class GameState {
    private current: FlowState = 'boot';

    get value(): FlowState {
        return this.current;
    }

    transitionTo(next: FlowState): void {
        if (ALLOWED[this.current].indexOf(next) < 0) {
            throw new Error(`GameState: 不允许从 ${this.current} 切换到 ${next}`);
        }
        this.current = next;
    }
}
