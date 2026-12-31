-- Leaderboard: nickname, score and distance only. No emails, no IP addresses, nothing else personal.
CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  score INTEGER NOT NULL,
  distance INTEGER NOT NULL,
  week TEXT NOT NULL,      -- Monday of the week (UTC), e.g. 2027-01-04
  day TEXT,                -- set only for daily-challenge runs, e.g. 2027-01-05
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS scores_all ON scores (score DESC);
CREATE INDEX IF NOT EXISTS scores_week ON scores (week, score DESC);
CREATE INDEX IF NOT EXISTS scores_day ON scores (day, score DESC);
