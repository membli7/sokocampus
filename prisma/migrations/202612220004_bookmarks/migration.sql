-- Bookmarks contain references only. Never copy the post body into personal storage.
CREATE TABLE CampusBookmark (
  accountId CHAR(36) NOT NULL,
  cooperativeId VARCHAR(40) NOT NULL,
  postId CHAR(36) NOT NULL,
  PRIMARY KEY (accountId, cooperativeId, postId),
  INDEX CampusBookmark_postId_cooperativeId_idx (postId, cooperativeId),
  CONSTRAINT CampusBookmark_accountId_cooperativeId_fkey
    FOREIGN KEY (accountId, cooperativeId) REFERENCES Membership(accountId, cooperativeId)
    ON DELETE CASCADE ON UPDATE RESTRICT,
  CONSTRAINT CampusBookmark_postId_cooperativeId_fkey
    FOREIGN KEY (postId, cooperativeId) REFERENCES CampusPost(id, cooperativeId)
    ON DELETE CASCADE ON UPDATE RESTRICT
) ENGINE=InnoDB DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
