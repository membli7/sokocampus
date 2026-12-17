import { checkCount, lossValue, lossUnits } from "@soko/db";
const pending = {
    id: "count",
    expected: 6,
    observed: 5,
    spoiled: 1,
    reason: "Broken seal",
    createdAt: "2026-12-17T06:00:00Z",
};
const batch = { id: "batch", version: 1, onHand: 6, reserved: 0, blocked: true, pending };
const basis = {
    quantity: 6,
    extraCentUnits: 4,
    totalCost: "10.00",
    removed: 0,
    removedCost: "0.00",
};
test("count all units including reservations and require evidence to resolve a dispute", () => {
    const count = {
        action: "count",
        batchId: "batch",
        version: 1,
        key: "a",
        expected: 6,
        observed: 6,
        spoiled: 0,
        reason: "Rechecked shelf",
    };
    expect(checkCount({ ...batch, reserved: 3 }, count)).toEqual({ blocked: false });
    expect(checkCount(batch, { ...count, reason: " " })).toBe("EVIDENCE_REQUIRED");
    expect(checkCount(batch, { ...count, spoiled: 7 })).toBe("INVALID_QUANTITY");
    expect(checkCount(batch, { ...count, expected: 5 })).toBe("COUNT_CHANGED");
    expect(checkCount(batch, { ...count, observed: 7 })).toEqual({ blocked: true });
});
test("surplus or outstanding reservations prevent approval", () => {
    expect(lossUnits({ ...batch, pending: { ...pending, observed: 7 } })).toBe("SURPLUS");
    expect(lossUnits({ ...batch, reserved: 1 })).toBe("RESERVED");
    expect(lossUnits({ ...batch, activeHold: true })).toBe("RESERVED");
});
test("shortage plus spoilage consumes extra cents only once across successive removals", () => {
    expect(lossValue(batch, basis)).toEqual({ units: 2, cost: "3.34" });
    const remaining = { ...batch, onHand: 4, pending: { ...pending, expected: 4, observed: 1 } };
    expect(lossValue(remaining, { ...basis, removed: 2, removedCost: "3.34" })).toEqual({
        units: 4,
        cost: "6.66",
    });
    expect(lossValue(remaining, basis)).toBe("COST_MISMATCH");
});
