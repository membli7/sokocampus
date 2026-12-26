-- A shared revision card is one moderated Study root. Its message is the question.
ALTER TABLE CampusPost
  ADD COLUMN cardAnswer VARCHAR(400) NULL,
  ADD CONSTRAINT CampusPost_study_card CHECK (
    cardAnswer IS NULL OR (
      topic='Study' AND parentId IS NULL AND eventAt IS NULL
      AND CHAR_LENGTH(TRIM(cardAnswer))>0 AND CHAR_LENGTH(message) BETWEEN 1 AND 180
    )
  );
