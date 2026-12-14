-- Topic plan days get "Reflect" questions (one per line) and an optional "Today's step"
ALTER TABLE topic_plan_days ADD COLUMN reflect TEXT NOT NULL DEFAULT '';
ALTER TABLE topic_plan_days ADD COLUMN step TEXT NOT NULL DEFAULT '';

-- Reflections under a day (topic plans and books): replies, "just for me", and Amen
ALTER TABLE read_comments ADD COLUMN parent_id TEXT;
ALTER TABLE read_comments ADD COLUMN is_private INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS idx_read_comments_parent ON read_comments (parent_id);

CREATE TABLE IF NOT EXISTS read_comment_amens (
  comment_id TEXT NOT NULL REFERENCES read_comments(id) ON DELETE CASCADE,
  user_id    TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (comment_id, user_id)
);
