-- Course codes describe posts, never membership or entitlement.
ALTER TABLE CampusPost
  ADD COLUMN courseCode VARCHAR(13) NULL,
  ADD INDEX CampusPost_course_idx (cooperativeId, state, courseCode, createdAt, id),
  ADD CONSTRAINT CampusPost_course_root CHECK
    (courseCode IS NULL OR (topic='Study' AND parentId IS NULL AND CHAR_LENGTH(courseCode) BETWEEN 3 AND 13));
