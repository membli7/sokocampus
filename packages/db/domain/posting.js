const accounts = {
    capital: ["cash", "memberCapital"],
    purchase: ["advances", "cash"],
    receive: ["inventory", "advances"],
    deposit: ["cash", "deposits"],
    refund: ["deposits", "cash"],
    sale: ["deposits", "sales"],
    cost: ["costOfGoodsSold", "inventory"],
    expense: ["operatingExpense", "cash"],
    supplierRefund: ["cash", "advances"],
    loss: ["inventoryLoss", "inventory"],
};
const max = 999999999999999999n;
export function cents(value) {
    if (typeof value !== "string" || !/^(0|[1-9]\d{0,15})\.\d{2}$/.test(value))
        throw Error("INVALID_AMOUNT");
    return BigInt(value.replace(".", ""));
}
export function decimal(value) {
    if (value < 0n)
        return "-" + decimal(-value);
    if (value > max)
        throw Error("BALANCE_OVERFLOW");
    return (value / 100n).toString() + "." + (value % 100n).toString().padStart(2, "0");
}
export function spendable(balance) {
    return balance.cash - balance.deposits;
}
// Derive both accounts on the server. Only the transaction holding the balance lock
// may persist the resulting posting and new balances.
export function posting(balance, type, debit, credit) {
    const amount = cents(debit);
    if (!amount)
        throw Error("INVALID_AMOUNT");
    if (amount !== cents(credit))
        throw Error("UNBALANCED_ENTRY");
    if (!Object.hasOwn(accounts, type))
        throw Error("UNKNOWN_ENTRY");
    if ((type === "expense" || type === "purchase") && amount > spendable(balance))
        throw Error("INSUFFICIENT_FUNDS");
    const [dr, cr] = accounts[type];
    const next = { ...balance };
    function apply(account, change) {
        if (account === "deposits")
            next.deposits -= change;
        if (account === "inventory" || account === "cash" || account === "advances")
            next[account] += change;
    }
    apply(dr, amount);
    apply(cr, -amount);
    for (const value of Object.values(next)) {
        if (value < 0n)
            throw Error("INSUFFICIENT_BALANCE");
        if (value > max)
            throw Error("BALANCE_OVERFLOW");
    }
    return { debit: dr, credit: cr, amount: debit, next };
}
