-- IDs only. Neither private references nor customer details belong in diagnostics.
SELECT p.id,'purchase lines or approved terms' AS problem
FROM Purchase p JOIN Proposal t ON t.cooperativeId=p.cooperativeId AND t.id=p.proposalId
LEFT JOIN PurchaseLine l ON l.cooperativeId=p.cooperativeId AND l.purchaseId=p.id
WHERE p.cooperativeId=?
GROUP BY p.id,t.quantity,t.totalCost,t.state
HAVING t.state<>'PURCHASED' OR COALESCE(SUM(l.quantity),0)<>t.quantity OR SUM(l.totalCost)<>t.totalCost
UNION ALL
SELECT l.id,'received or refunded quantity or allocated cost'
FROM PurchaseLine l
WHERE l.cooperativeId=? AND (
 l.received<>(SELECT COALESCE(SUM(d.accepted),0) FROM Delivery d WHERE d.cooperativeId=l.cooperativeId AND d.lineId=l.id)
 OR l.refunded<>(SELECT COALESCE(SUM(r.quantity),0) FROM SupplierRefund r WHERE r.cooperativeId=l.cooperativeId AND r.lineId=l.id)
 OR (SELECT COALESCE(SUM(b.totalCost),0)*100 FROM Delivery d JOIN Batch b ON b.cooperativeId=d.cooperativeId AND b.deliveryId=d.id WHERE d.cooperativeId=l.cooperativeId AND d.lineId=l.id)
 <> (l.totalCost*100 DIV l.quantity)*l.received+LEAST(MOD(l.totalCost*100,l.quantity),l.received)
 OR (SELECT COALESCE(SUM(r.amount),0)*100 FROM SupplierRefund r WHERE r.cooperativeId=l.cooperativeId AND r.lineId=l.id)
 <> (l.totalCost*100 DIV l.quantity)*l.refunded+GREATEST(0,MOD(l.totalCost*100,l.quantity)+l.refunded-l.quantity))
UNION ALL
SELECT b.id,'batch receipt, on-hand or reserved units'
FROM Batch b JOIN Delivery d ON d.cooperativeId=b.cooperativeId AND d.id=b.deliveryId
LEFT JOIN StockMovement m ON m.cooperativeId=b.cooperativeId AND m.batchId=b.id
WHERE b.cooperativeId=?
GROUP BY b.id,b.quantity,b.reserved,b.onHand,d.accepted
HAVING b.quantity<>d.accepted OR SUM(IF(m.kind='RECEIVE',1,0))<>1
 OR b.onHand<>b.quantity-SUM(IF(m.kind IN ('LOSS','CONSUME'),m.quantity,0))
 OR b.reserved<>SUM(CASE WHEN m.kind='RESERVE' THEN m.quantity WHEN m.kind IN ('RELEASE','CONSUME') THEN -m.quantity ELSE 0 END)
UNION ALL
SELECT m.id,'movement cost, quantity or source'
FROM StockMovement m JOIN Batch b ON b.cooperativeId=m.cooperativeId AND b.id=m.batchId
LEFT JOIN Allocation a ON a.cooperativeId=m.cooperativeId AND a.id=m.allocationId
LEFT JOIN StockLoss s ON s.cooperativeId=m.cooperativeId AND s.id=m.lossId
WHERE m.cooperativeId=? AND CASE m.kind
 WHEN 'RECEIVE' THEN m.source<>b.deliveryId OR m.quantity<>b.quantity OR m.cost<>b.totalCost
 WHEN 'LOSS' THEN s.id IS NULL OR m.source<>s.id OR m.cost<>s.cost OR m.quantity<>s.quantity
 ELSE a.id IS NULL OR m.batchId<>a.batchId OR m.quantity<>a.quantity OR m.cost<>a.cost END
UNION ALL
SELECT s.id,'missing or misplaced loss movement'
FROM StockLoss s JOIN StockCount c ON c.cooperativeId=s.cooperativeId AND c.id=s.countId
LEFT JOIN StockMovement m ON m.cooperativeId=s.cooperativeId AND m.lossId=s.id AND m.kind='LOSS'
WHERE s.cooperativeId=? AND (m.id IS NULL OR m.batchId<>c.batchId)
UNION ALL
SELECT a.id,'allocation lifecycle'
FROM Allocation a JOIN OrderLine l ON l.cooperativeId=a.cooperativeId AND l.id=a.lineId
JOIN CustomerOrder o ON o.cooperativeId=l.cooperativeId AND o.id=l.orderId
LEFT JOIN StockMovement m ON m.cooperativeId=a.cooperativeId AND m.allocationId=a.id
WHERE a.cooperativeId=? GROUP BY a.id,a.state,o.state
HAVING MAX(a.state)<>CASE WHEN MAX(o.state)='COLLECTED' THEN 'CONSUMED' WHEN MAX(o.state) IN ('CANCELLED','FAILED','EXPIRED') THEN 'RELEASED' ELSE 'RESERVED' END
 OR SUM(IF(m.kind='RESERVE',1,0))<>1 OR SUM(IF(m.kind='CONSUME',1,0))<>(MAX(a.state)='CONSUMED')
 OR SUM(IF(m.kind='RELEASE',1,0))<>(MAX(a.state)='RELEASED')
UNION ALL
SELECT l.id,'allocated units' FROM OrderLine l LEFT JOIN Allocation a ON a.cooperativeId=l.cooperativeId AND a.lineId=l.id
WHERE l.cooperativeId=? GROUP BY l.id,l.quantity HAVING COALESCE(SUM(a.quantity),0)<>l.quantity
UNION ALL
SELECT o.id,'frozen order, deposit, refund or handover'
FROM CustomerOrder o
LEFT JOIN Handover h ON h.cooperativeId=o.cooperativeId AND h.orderId=o.id
LEFT JOIN PaymentEvent p ON p.cooperativeId=o.cooperativeId AND p.orderId=o.id AND p.kind='SUCCESS'
LEFT JOIN PaymentEvent r ON r.cooperativeId=o.cooperativeId AND r.orderId=o.id AND r.kind='REFUND'
WHERE o.cooperativeId=? AND (
 (h.id IS NOT NULL)<>(o.state='COLLECTED') OR p.amount<>o.total OR r.amount<>o.total
 OR (r.id IS NOT NULL)<>(p.id IS NOT NULL AND o.state='CANCELLED')
 OR (p.id IS NOT NULL)<>(o.state IN ('PAID','PACKING','READY','COLLECTED') OR r.id IS NOT NULL)
 OR o.total<>(SELECT COALESCE(SUM(l.quantity*l.unitPrice),0) FROM OrderLine l WHERE l.cooperativeId=o.cooperativeId AND l.orderId=o.id))
