-- Existing bookmarks stay saved. Only the owner can opt a card into review.
ALTER TABLE CampusBookmark ADD COLUMN needsReview BOOLEAN NOT NULL DEFAULT FALSE;
