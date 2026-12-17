ALTER TABLE Batch ADD COLUMN countVersion INTEGER NOT NULL DEFAULT 0;
ALTER TABLE StockCount
  ADD COLUMN spoiled INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT StockCount_spoiled CHECK (spoiled >= 0 AND spoiled <= observed AND (spoiled = 0 OR reason IS NOT NULL));
