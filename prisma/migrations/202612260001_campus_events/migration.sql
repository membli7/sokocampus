-- Existing announcements have no inferred start time.
ALTER TABLE CampusPost
  ADD COLUMN eventAt DATETIME(3) NULL,
  ADD INDEX CampusPost_cooperativeId_state_eventAt_id_idx (cooperativeId, state, eventAt, id),
  ADD CONSTRAINT CampusPost_scheduled_root CHECK
    (eventAt IS NULL OR (parentId IS NULL AND topic IN ('Study', 'Events')));
