-- Keep existing changes discoverable for bookmarks made before this migration.
ALTER TABLE CampusBookmark ADD COLUMN seenEventRevision INT NOT NULL DEFAULT 0;
