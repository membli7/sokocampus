-- Preserve the terms on historical purchase documents and existing listings.
ALTER TABLE Product
    ADD COLUMN marketName VARCHAR(120) NULL,
    ADD COLUMN marketGrade VARCHAR(120) NULL,
    ADD COLUMN marketUnit VARCHAR(120) NULL,
    ADD COLUMN farmLabel VARCHAR(120) NULL,
    ADD COLUMN catalogueVersion INTEGER NOT NULL DEFAULT 0;
