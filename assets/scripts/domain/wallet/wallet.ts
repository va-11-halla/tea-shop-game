/** 本关金币账户。只允许增加，或在余额足够时扣除。 */
export class Wallet {
    private balance: number;

    constructor(initial = 0) {
        assertNonNegativeInteger(initial, 'constructor');
        this.balance = initial;
    }

    get amount(): number {
        return this.balance;
    }

    earn(amount: number): void {
        assertNonNegativeInteger(amount, 'earn');
        this.balance += amount;
    }

    /** 余额不足时返回 false，且不扣款。 */
    trySpend(amount: number): boolean {
        assertNonNegativeInteger(amount, 'trySpend');
        if (amount > this.balance) {
            return false;
        }
        this.balance -= amount;
        return true;
    }
}

function assertNonNegativeInteger(value: number, where: string): void {
    if (!Number.isInteger(value) || value < 0) {
        throw new Error(`Wallet.${where}: 金额必须为非负整数（收到 ${value}）`);
    }
}
