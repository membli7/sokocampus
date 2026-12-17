import { cents, decimal, posting, spendable } from "@soko/db";
const zero = { cash: 0n, deposits: 0n, inventory: 0n, advances: 0n };
test("exact decimal range and invalid amounts", () => {
    expect(decimal(cents("9999999999999999.99"))).toBe("9999999999999999.99");
    for (const input of ["0.00", "-1.00", "1.001", "1e9", "10000000000000000.00", " 1.00"])
        expect(() => posting(zero, "capital", input, input)).toThrow("INVALID_AMOUNT");
    expect(() => posting(zero, "capital", "1.00", "1.01")).toThrow("UNBALANCED_ENTRY");
    expect(() => posting({ ...zero, cash: cents("9999999999999999.99") }, "capital", "0.01", "0.01")).toThrow("BALANCE_OVERFLOW");
});
test("A-E accounting only, protecting prepayments until handover", () => {
    let balance = zero;
    function post(type, value) {
        const entry = posting(balance, type, value, value);
        balance = entry.next;
        return [entry.debit, entry.credit];
    }
    expect(post("capital", "15000.00")).toEqual(["cash", "memberCapital"]);
    expect(post("purchase", "10000.00")).toEqual(["advances", "cash"]);
    expect(balance).toEqual({ ...zero, cash: 500000n, advances: 1000000n });
    post("receive", "10000.00");
    post("deposit", "10500.00");
    expect(balance.cash).toBe(1550000n);
    expect(spendable(balance)).toBe(500000n);
    expect(() => post("expense", "5000.01")).toThrow("INSUFFICIENT_FUNDS");
    expect(() => post("purchase", "5001.00")).toThrow("INSUFFICIENT_FUNDS");
    expect(post("sale", "10500.00")).toEqual(["deposits", "sales"]);
    expect(post("cost", "7500.00")).toEqual(["costOfGoodsSold", "inventory"]);
    post("expense", "500.00");
    expect(balance).toEqual({ ...zero, cash: 1500000n, inventory: 250000n });
});
test("refunds and losses cannot exceed outstanding balances", () => {
    const balance = { cash: 100n, advances: 100n, inventory: 100n, deposits: 100n };
    for (const type of ["supplierRefund", "loss", "refund"]) {
        const result = posting(balance, type, "1.00", "1.00");
        expect(() => posting(result.next, type, "0.01", "0.01")).toThrow("INSUFFICIENT_BALANCE");
    }
    expect(decimal(spendable({ ...balance, cash: 0n }))).toBe("-1.00");
});
