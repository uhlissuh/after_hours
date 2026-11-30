CREATE TABLE workshops (
  id TEXT PRIMARY KEY,
  seats_available INTEGER NOT NULL CHECK (seats_available BETWEEN 0 AND 4)
);

INSERT INTO workshops (id, seats_available) VALUES ('pajama-pants-2027-01-25', 4);

CREATE TABLE workshop_enrollments (
  id TEXT PRIMARY KEY,
  workshop_id TEXT NOT NULL REFERENCES workshops(id),
  stripe_mode TEXT NOT NULL CHECK (stripe_mode IN ('live', 'sandbox')),
  stripe_session_id TEXT UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'failed', 'expired')),
  parent_name TEXT NOT NULL,
  parent_email TEXT NOT NULL,
  parent_phone TEXT NOT NULL,
  child_name TEXT NOT NULL,
  child_age INTEGER NOT NULL CHECK (child_age BETWEEN 9 AND 12),
  child_pronouns TEXT NOT NULL DEFAULT '',
  sewing_experience TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  paid_at INTEGER
);

-- Claim one live seat in the same transaction as creating the enrollment.
CREATE TRIGGER claim_workshop_seat BEFORE INSERT ON workshop_enrollments
WHEN NEW.stripe_mode = 'live'
BEGIN
  UPDATE workshops SET seats_available = seats_available - 1
    WHERE id = NEW.workshop_id AND seats_available > 0;
  SELECT CASE WHEN changes() != 1 THEN RAISE(ABORT, 'Workshop full') END;
END;

CREATE TRIGGER release_workshop_seat AFTER UPDATE OF status ON workshop_enrollments
WHEN OLD.status = 'pending' AND OLD.stripe_mode = 'live'
  AND NEW.status IN ('failed', 'expired')
BEGIN
  UPDATE workshops SET seats_available = seats_available + 1 WHERE id = OLD.workshop_id;
END;
