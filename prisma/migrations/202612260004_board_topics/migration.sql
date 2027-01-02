-- Historical listings remain available until the author closes or withdraws them.
ALTER TABLE CampusPost
  ADD COLUMN listingClosedAt DATETIME(3) NULL,
  ADD INDEX CampusPost_topic_feed_idx (cooperativeId, state, topic, parentId, listingClosedAt, createdAt, id),
  ADD CONSTRAINT CampusPost_listing_root CHECK
    (listingClosedAt IS NULL OR (parentId IS NULL AND topic IN ('Gigs', 'Exchange', 'Lost & found')));
