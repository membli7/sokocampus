import {jest} from "@jest/globals";
import "./environment.js";
import { cents, database, post, token, publishedStock } from "@soko/db";
jest.setTimeout(60000);
afterAll(async () => {
    await database.$disconnect();
});
async function fixture() {
    const cooperativeId = token().slice(0, 32);
    const scope = { cooperativeId };
    await database.cooperative.create({ data: { id: cooperativeId } });
    async function person(role) {
        const row = await database.account.create({
            data: {
                username: token().slice(0, 30),
                passwordHash: "disabled",
                memberships: { create: { cooperativeId, grants: { create: { role } } } },
            },
        });
        return row.id;
    }
    const staffId = await person("STAFF");
    const slot = await database.pickupSlot.create({
        data: {
            ...scope,
            staffId,
            startsAt: new Date(Date.now() + 3600000),
            endsAt: new Date(Date.now() + 7200000),
            capacity: 1,
        },
    });
    return { scope, person, staffId, slotId: slot.id };
}
test("one purchase traces through a delivery, buyer receipt, collection and both journal postings", async () => {
    const { scope, person, staffId, slotId } = await fixture();
    const treasurerId = await person("TREASURER"), memberId = await person("MEMBER"), farmerId = await person("FARMER"), buyerId = await person("BUYER");
    const batchId = await database.$transaction(async (tx) => {
        async function entry(kind, amount, actorId = treasurerId, source = kind) {
            const row = await post(tx, {
                ...scope,
                actorId,
                kind,
                amount,
                source,
                key: kind,
                command: kind,
            });
            return row.id;
        }
        await tx.contribution.create({
            data: {
                ...scope,
                memberId,
                recordedById: treasurerId,
                amount: "15000.00",
                reference: "capital",
                journalId: await entry("capital", "15000.00"),
            },
        });
        const product = await tx.product.create({
            data: { ...scope, name: "Tomatoes", grade: "A", unit: "box" },
        });
        const productId = product.id;
        const quote = await tx.farmerQuote.create({
            data: {
                ...scope,
                productId,
                farmerId,
                series: "tomatoes",
                revision: 1,
                maximum: 40,
                unitPrice: "240.00",
                delivery: "400.00",
            },
        });
        const proposal = await tx.proposal.create({
            data: {
                ...scope,
                quoteId: quote.id,
                treasurerId,
                quantity: 40,
                totalCost: "10000.00",
                sellingPrice: "350.00",
                threshold: 1,
                eligibleCount: 1,
                deadline: new Date(Date.now() + 3600000),
                publishedAt: new Date(),
                state: "OPEN",
            },
        });
        const proposalId = proposal.id;
        const voter = await tx.eligibleVoter.create({ data: { ...scope, proposalId, memberId } });
        const vote = { ...scope, eligibilityId: voter.id, approve: true };
        await tx.vote.create({ data: vote });
        await expect(tx.vote.create({ data: vote })).rejects.toMatchObject({ code: "P2002" });
        await tx.proposal.update({
            where: { cooperativeId_id: { ...scope, id: proposalId } },
            data: { state: "APPROVED" },
        });
        const purchase = await tx.purchase.create({
            data: {
                ...scope,
                proposalId,
                paidById: treasurerId,
                journalId: await entry("purchase", "10000.00"),
            },
        });
        await tx.proposal.update({
            where: { cooperativeId_id: { ...scope, id: proposalId } },
            data: { state: "PURCHASED" },
        });
        const supply = await tx.purchaseLine.create({
            data: {
                ...scope,
                purchaseId: purchase.id,
                quantity: 40,
                totalCost: "10000.00",
                received: 40,
            },
        });
        const market = () => publishedStock(scope.cooperativeId, tx);
        expect(await market()).toEqual([]);
        const delivery = await tx.delivery.create({
            data: {
                ...scope,
                lineId: supply.id,
                staffId,
                reference: "delivery",
                accepted: 40,
                journalId: await entry("receive", "10000.00", staffId),
            },
        });
        const batch = await tx.batch.create({
            data: {
                ...scope,
                deliveryId: delivery.id,
                quantity: 40,
                onHand: 40,
                totalCost: "10000.00",
            },
        });
        const batchId = batch.id;
        await tx.stockMovement.create({
            data: {
                ...scope,
                batchId,
                actorId: staffId,
                kind: "RECEIVE",
                quantity: 40,
                cost: "10000.00",
                source: delivery.id,
            },
        });
        expect(await market()).toEqual([]);
        const listing = await tx.listing.create({
            data: { ...scope, productId, pricedById: treasurerId, price: "350.00", published: false },
        });
        expect(await market()).toEqual([]);
        const listingKey = { cooperativeId_id: { ...scope, id: listing.id } };
        await tx.listing.update({ where: listingKey, data: { published: true } });
        const item = {
            id: listing.id,
            name: "Tomatoes",
            grade: "A",
            unit: "box",
            price: "350.00",
            available: 40,
        };
        const live = await market();
        expect(live).toEqual([item]);
        // Case C, before any reservations, payments or handovers.
        const atListing = await tx.fund.findUniqueOrThrow({ where: scope });
        expect(atListing.advances.toFixed(2)).toBe("0.00");
        expect(atListing.inventory.toFixed(2)).toBe("10000.00");
        expect(await tx.journal.count({ where: { ...scope, kind: "sale" } })).toBe(0);
        const listed = live[0];
        if (!listed)
            throw Error("Expected priced tomatoes");
        const projected = cents(listed.price) * BigInt(listed.available) - cents(batch.totalCost.toFixed(2));
        expect(projected).toBe(400000n);
        expect(await publishedStock("campus", tx)).toEqual([]);
        const stockKey = { cooperativeId_id: { ...scope, id: batchId } };
        await tx.batch.update({ where: stockKey, data: { blocked: true } });
        expect(await market()).toEqual([]);
        await tx.batch.update({ where: stockKey, data: { blocked: false, reserved: 40 } });
        await tx.listing.update({ where: listingKey, data: { price: "360.50" } });
        expect(await market()).toEqual([{ ...item, price: "360.50", available: 0 }]);
        await tx.batch.update({ where: stockKey, data: { reserved: 0 } });
        await tx.listing.update({ where: listingKey, data: { price: "350.00" } });
        const order = await tx.customerOrder.create({
            data: {
                ...scope,
                buyerId,
                slotId,
                state: "HELD",
                total: "10500.00",
                expiresAt: new Date(Date.now() + 600000),
            },
        });
        const orderId = order.id;
        const line = await tx.orderLine.create({
            data: { ...scope, orderId, listingId: listing.id, quantity: 30, unitPrice: "350.00" },
        });
        const allocation = await tx.allocation.create({
            data: {
                ...scope,
                lineId: line.id,
                batchId,
                quantity: 30,
                cost: "7500.00",
                state: "RESERVED",
            },
        });
        const movement = {
            ...scope,
            batchId,
            allocationId: allocation.id,
            quantity: 30,
            cost: "7500.00",
            source: orderId,
        };
        await tx.stockMovement.create({ data: { ...movement, actorId: buyerId, kind: "RESERVE" } });
        const where = { cooperativeId_id: { ...scope, id: orderId } };
        const batchWhere = { cooperativeId_id: { ...scope, id: batchId } };
        await tx.batch.update({ where: batchWhere, data: { reserved: 30 } });
        expect(await market()).toEqual([{ ...item, available: 10 }]);
        await tx.pickupSlot.update({
            where: { cooperativeId_id: { ...scope, id: slotId } },
            data: { committed: 1 },
        });
        const payment = await tx.paymentEvent.create({
            data: {
                ...scope,
                orderId,
                kind: "SUCCESS",
                amount: "10500.00",
                reference: "simulation",
                journalId: await entry("deposit", "10500.00", buyerId, orderId),
            },
        });
        await tx.customerOrder.update({ where, data: { state: "PAID" } });
        const receipt = await tx.receipt.create({
            data: {
                ...scope,
                orderId,
                paymentId: payment.id,
                codeHash: token(),
                encryptedCode: "unusable-fixture",
            },
        });
        const balance = await tx.fund.findUniqueOrThrow({ where: scope });
        expect(balance.deposits.toFixed(2)).toBe("10500.00");
        for (const state of ["PACKING", "READY"])
            await tx.customerOrder.update({ where, data: { state } });
        const now = new Date();
        await tx.customerOrder.update({ where, data: { arrivalStaffId: staffId, arrivedAt: now } });
        await tx.handover.create({
            data: {
                ...scope,
                orderId,
                staffId,
                saleId: await entry("sale", "10500.00", staffId, orderId),
                costId: await entry("cost", "7500.00", staffId, orderId),
            },
        });
        await tx.receipt.update({
            where: { cooperativeId_id: { ...scope, id: receipt.id } },
            data: { invalidatedAt: now },
        });
        await tx.allocation.update({
            where: { cooperativeId_id: { ...scope, id: allocation.id } },
            data: { state: "CONSUMED" },
        });
        await tx.stockMovement.create({ data: { ...movement, actorId: staffId, kind: "CONSUME" } });
        await tx.batch.update({ where: batchWhere, data: { onHand: 10, reserved: 0 } });
        await tx.customerOrder.update({ where, data: { state: "COLLECTED", closedAt: now } });
        await tx.expense.create({
            data: {
                ...scope,
                treasurerId,
                amount: "500.00",
                reason: "Test fixture",
                category: "Transport",
                reference: "transport",
                journalId: await entry("expense", "500.00"),
            },
        });
        const trace = await tx.allocation.findFirstOrThrow({
            where: { ...scope, line: { order: { buyerId } }, state: "CONSUMED" },
            include: {
                batch: {
                    include: {
                        delivery: {
                            include: {
                                line: {
                                    include: { purchase: { include: { proposal: { include: { quote: true } } } } },
                                },
                            },
                        },
                    },
                },
                line: { include: { order: true } },
            },
        });
        expect(trace.batch.delivery.line.purchase.proposal.quote.farmerId).toBe(farmerId);
        expect(trace.batch.onHand).toBe(10);
        expect(trace.line.order.state).toBe("COLLECTED");
        const fund = await tx.fund.findUniqueOrThrow({ where: scope });
        expect([fund.cash, fund.inventory, fund.deposits, fund.advances].map((x) => x.toFixed(2))).toEqual(["15000.00", "2500.00", "0.00", "0.00"]);
        return batch.id;
    }, { isolationLevel: "ReadCommitted", timeout: 45000 });
    // Exercise the storage limit independently of the future checkout command.
    const where = { cooperativeId_id: { ...scope, id: batchId } };
    await database.batch.update({ where, data: { reserved: 9 } });
    const claim = () => database.$transaction(async (tx) => tx.batch.update({ where, data: { reserved: { increment: 1 } } }));
    const results = await Promise.allSettled([claim(), claim()]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect((await database.batch.findUniqueOrThrow({ where })).reserved).toBe(10);
    await database.batch.update({ where, data: { reserved: 0 } });
});
test("a slot cannot cross cooperatives or be overbooked by concurrent transactions", async () => {
    const { scope, person, slotId } = await fixture();
    const other = await fixture();
    const buyerId = await person("BUYER");
    const hold = {
        ...scope,
        buyerId,
        slotId,
        state: "HELD",
        total: "1.00",
        expiresAt: new Date(Date.now() + 600000),
    };
    await expect(database.customerOrder.create({ data: { ...hold, slotId: other.slotId } })).rejects.toMatchObject({ code: "P2003" });
    const claim = (buyerId) => database.$transaction(async (tx) => {
        await tx.customerOrder.create({ data: { ...hold, buyerId } });
        await tx.pickupSlot.update({
            where: { cooperativeId_id: { ...scope, id: slotId } },
            data: { committed: { increment: 1 } },
        });
    });
    const secondBuyer = await person("BUYER");
    const outcomes = await Promise.allSettled([claim(buyerId), claim(secondBuyer)]);
    expect(outcomes.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(await database.customerOrder.count({ where: scope })).toBe(1);
});
