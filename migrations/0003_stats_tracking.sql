-- Head-tracking numbers for the anonymous stats (2027-01-01). -1 = not recorded (keys/touch runs, older records).
ALTER TABLE stats ADD COLUMN gq TEXT;            -- graphics level: high | medium | low
ALTER TABLE stats ADD COLUMN lost INTEGER NOT NULL DEFAULT -1;   -- times the face was lost in the run
ALTER TABLE stats ADD COLUMN tfps INTEGER NOT NULL DEFAULT -1;   -- face-tracker checks per second
ALTER TABLE stats ADD COLUMN tms INTEGER NOT NULL DEFAULT -1;    -- ms per face-tracker check
ALTER TABLE stats ADD COLUMN light INTEGER NOT NULL DEFAULT -1;  -- camera picture brightness 0-255 (one number)
