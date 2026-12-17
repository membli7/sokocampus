-- Project the original business documents into events, including both handover legs.
SELECT id,journalId,'capital' AS kind,reference,CAST(amount AS CHAR) AS amount,NULL AS original,recordedById
FROM Contribution WHERE cooperativeId=?
UNION ALL
SELECT p.id,p.journalId,'purchase',q.series,CAST(t.totalCost AS CHAR),NULL,p.paidById
FROM Purchase p JOIN Proposal t ON t.cooperativeId=p.cooperativeId AND t.id=p.proposalId
JOIN FarmerQuote q ON q.cooperativeId=t.cooperativeId AND q.id=t.quoteId
WHERE p.cooperativeId=?
UNION ALL
SELECT d.id,d.journalId,'receive',d.id,CAST(COALESCE(b.totalCost,0.00) AS CHAR),NULL,d.staffId
FROM Delivery d LEFT JOIN Batch b ON b.cooperativeId=d.cooperativeId AND b.deliveryId=d.id
WHERE d.cooperativeId=? AND d.accepted>0
UNION ALL
SELECT id,journalId,'supplierRefund',id,CAST(amount AS CHAR),NULL,treasurerId
FROM SupplierRefund WHERE cooperativeId=?
UNION ALL
SELECT p.id,p.journalId,IF(p.kind='SUCCESS','deposit','refund'),p.orderId,CAST(p.amount AS CHAR),
 s.journalId,IF(p.kind='SUCCESS',o.buyerId,NULL)
FROM PaymentEvent p JOIN CustomerOrder o ON o.cooperativeId=p.cooperativeId AND o.id=p.orderId
LEFT JOIN PaymentEvent s ON p.kind='REFUND' AND s.cooperativeId=p.cooperativeId AND s.orderId=p.orderId AND s.kind='SUCCESS'
WHERE p.cooperativeId=? AND p.kind<>'FAILURE'
UNION ALL
SELECT h.id,h.saleId,'sale',h.orderId,CAST(COALESCE(SUM(l.quantity*l.unitPrice),0.00) AS CHAR),NULL,h.staffId
FROM Handover h LEFT JOIN OrderLine l ON l.cooperativeId=h.cooperativeId AND l.orderId=h.orderId
WHERE h.cooperativeId=? GROUP BY h.id,h.saleId,h.orderId,h.staffId
UNION ALL
SELECT h.id,h.costId,'cost',h.orderId,CAST(COALESCE(SUM(a.cost),0.00) AS CHAR),NULL,h.staffId
FROM Handover h LEFT JOIN OrderLine l ON l.cooperativeId=h.cooperativeId AND l.orderId=h.orderId
LEFT JOIN Allocation a ON a.cooperativeId=l.cooperativeId AND a.lineId=l.id AND a.state='CONSUMED'
WHERE h.cooperativeId=? GROUP BY h.id,h.costId,h.orderId,h.staffId
UNION ALL
SELECT id,journalId,'loss',id,CAST(cost AS CHAR),NULL,treasurerId FROM StockLoss WHERE cooperativeId=?
UNION ALL
-- The expense schema records the correction link on the journal. Require a real,
-- equal original expense of the same category and verify its own entry separately.
SELECT e.id,e.journalId,IF(j.reversalOf IS NULL,'expense','expenseReversal'),
 COALESCE(o.id,e.id),CAST(e.amount AS CHAR),o.journalId,e.treasurerId
FROM Expense e JOIN Journal j ON j.cooperativeId=e.cooperativeId AND j.id=e.journalId
LEFT JOIN Expense o ON o.cooperativeId=e.cooperativeId AND o.journalId=j.reversalOf AND o.amount=e.amount AND o.category=e.category
WHERE e.cooperativeId=?
