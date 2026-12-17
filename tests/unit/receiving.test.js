import { allocateGoods } from "@soko/db";
const base = { lineId: "line", reference: "ref", key: "request" };
const receive = (accepted, rejected = 0) => ({
    ...base,
    operation: "receive",
    accepted,
    rejected,
});
const refund = (quantity) => ({ ...base, operation: "refund", quantity });
const line = { ordered: 6, totalCost: "10.00", received: 0, refunded: 0 };
test("allocate four extra cents from the front and refund from the end", () => {
    expect(allocateGoods(line, receive(2, 1))).toEqual({
        amount: "3.34",
        extraCentUnits: 2,
        outstanding: 4,
        advance: "6.66",
    });
    expect(allocateGoods({ ...line, received: 2 }, refund(3))).toEqual({
        amount: "4.99",
        extraCentUnits: 1,
        outstanding: 1,
        advance: "1.67",
    });
    expect(allocateGoods({ ...line, received: 2, refunded: 3 }, receive(1))).toEqual({
        amount: "1.67",
        extraCentUnits: 1,
        outstanding: 0,
        advance: "0.00",
    });
    expect(allocateGoods({ ...line, totalCost: "9999999999999999.99" }, receive(6))).toMatchObject({
        amount: "9999999999999999.99",
    });
});
test("no zero, negative, fractional or excessive receipts and refunds", () => {
    for (const cmd of [
        receive(0),
        receive(-1, 2),
        receive(2, -1),
        receive(1.5),
        refund(0),
        refund(-1),
    ])
        expect(allocateGoods(line, cmd)).toBe("INVALID_QUANTITY");
    for (const cmd of [receive(2, 5), refund(7)])
        expect(allocateGoods(line, cmd)).toBe("EXCEEDS_OUTSTANDING");
});
