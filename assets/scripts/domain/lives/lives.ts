/** 生命值。订单超时会消耗生命，归零后本关失败。 */
export class Lives {
    private remaining: number;

    constructor(readonly max: number) {
        if (!Number.isInteger(max) || max < 1) {
            throw new Error(`Lives: 上限必须为正整数（收到 ${max}）`);
        }
        this.remaining = max;
    }

    get count(): number {
        return this.remaining;
    }

    get isDepleted(): boolean {
        return this.remaining === 0;
    }

    lose(amount = 1): void {
        if (!Number.isInteger(amount) || amount < 0) {
            throw new Error(`Lives.lose: 数量必须为非负整数（收到 ${amount}）`);
        }
        this.remaining = Math.max(0, this.remaining - amount);
    }
}
