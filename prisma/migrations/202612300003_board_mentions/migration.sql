-- Resolve new mentions only. Historical usernames may have changed owners.
CREATE TABLE CampusMention (
  accountId CHAR(36) NOT NULL,
  cooperativeId VARCHAR(40) NOT NULL,
  postId CHAR(36) NOT NULL,
  isRead BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (accountId, cooperativeId, postId),
  INDEX CampusMention_accountId_cooperativeId_isRead_idx (accountId, cooperativeId, isRead),
  INDEX CampusMention_postId_cooperativeId_idx (postId, cooperativeId),
  CONSTRAINT CampusMention_accountId_cooperativeId_fkey
    FOREIGN KEY (accountId, cooperativeId) REFERENCES Membership(accountId, cooperativeId)
    ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT CampusMention_postId_cooperativeId_fkey
    FOREIGN KEY (postId, cooperativeId) REFERENCES CampusPost(id, cooperativeId)
    ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
