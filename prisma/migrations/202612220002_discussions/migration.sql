-- Existing standalone posts and mentions remain standalone. Never infer a relationship from text.
ALTER TABLE CampusPost
  ADD COLUMN parentId CHAR(36) NULL,
  ADD INDEX CampusPost_parentId_state_createdAt_id_idx(parentId, state, createdAt, id),
  ADD CONSTRAINT CampusPost_parentId_fkey FOREIGN KEY (parentId)
    REFERENCES CampusPost(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
