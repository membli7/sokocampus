-- Private, explicit marks. Existing replies start unread. No message or timestamp is copied.
CREATE TABLE CampusReplyRead (
  accountId CHAR(36) NOT NULL,
  cooperativeId VARCHAR(40) NOT NULL,
  postId CHAR(36) NOT NULL,
  PRIMARY KEY (accountId, cooperativeId, postId),
  INDEX CampusReplyRead_postId_cooperativeId_idx (postId, cooperativeId),
  CONSTRAINT CampusReplyRead_accountId_cooperativeId_fkey
    FOREIGN KEY (accountId, cooperativeId) REFERENCES Membership(accountId, cooperativeId)
    ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT CampusReplyRead_postId_cooperativeId_fkey
    FOREIGN KEY (postId, cooperativeId) REFERENCES CampusPost(id, cooperativeId)
    ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
