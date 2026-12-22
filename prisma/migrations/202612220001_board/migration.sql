CREATE TABLE CampusPost (
  id CHAR(36) NOT NULL PRIMARY KEY,
  cooperativeId VARCHAR(40) NOT NULL,
  authorId CHAR(36) NOT NULL,
  topic VARCHAR(24) NOT NULL,
  message VARCHAR(600) NOT NULL,
  state VARCHAR(12) NOT NULL DEFAULT 'VISIBLE',
  createdAt DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  INDEX CampusPost_cooperativeId_state_createdAt_id_idx(cooperativeId,state,createdAt,id),
  INDEX CampusPost_authorId_cooperativeId_createdAt_idx(authorId,cooperativeId,createdAt),
  CONSTRAINT CampusPost_authorId_cooperativeId_fkey FOREIGN KEY(authorId,cooperativeId)
    REFERENCES Membership(accountId,cooperativeId) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
