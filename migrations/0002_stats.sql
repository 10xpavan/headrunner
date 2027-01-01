-- Anonymous player stats: one row per run (or per visit with no run). No names, IDs, IP addresses, video or
-- exact times: only the UTC day. Rows older than 180 days are removed automatically.
CREATE TABLE IF NOT EXISTS stats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,       -- UTC day, e.g. 2027-01-05
  cam TEXT NOT NULL,       -- unused | allowed | denied | failed
  cal TEXT NOT NULL,       -- none | done | abandoned | skipped
  ctl TEXT NOT NULL,       -- head | keys | touch
  dev TEXT NOT NULL,       -- desktop | phone | tablet
  fps INTEGER NOT NULL,    -- average frame rate during the run
  secs INTEGER NOT NULL,   -- run length
  score INTEGER NOT NULL,
  fend TEXT NOT NULL,      -- what ended the run: lane | jump | slide | quit | norun
  again INTEGER NOT NULL,  -- 1 if they played again
  tut INTEGER NOT NULL     -- 1 for the tutorial run
);
CREATE INDEX IF NOT EXISTS stats_day ON stats (day);
-- A counter per day, so the daily cap needs no big count.
CREATE TABLE IF NOT EXISTS stats_daily (
  day TEXT PRIMARY KEY,
  n INTEGER NOT NULL
);
