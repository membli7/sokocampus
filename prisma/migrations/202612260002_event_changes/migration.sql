-- Existing scheduled posts start at revision zero. Preserve the scheduled time on cancellation.
ALTER TABLE CampusPost
  ADD COLUMN eventRevision INT NOT NULL DEFAULT 0,
  ADD COLUMN cancelledAt DATETIME(3) NULL;
