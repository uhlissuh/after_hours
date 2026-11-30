import sqlite3
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


class WorkshopSeats(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.executescript((ROOT / "schema.sql").read_text())
        for migration in sorted((ROOT / "migrations").glob("*.sql")):
            self.db.executescript(migration.read_text())

    def tearDown(self):
        self.db.close()

    def seats(self):
        return self.db.execute(
            "SELECT seats_available FROM workshops WHERE id = 'pajama-pants-2027-01-25'"
        ).fetchone()[0]

    def enroll(self, id, mode="live"):
        self.db.execute(
            """INSERT INTO workshop_enrollments
              (id, workshop_id, stripe_mode, parent_name, parent_email, parent_phone,
               child_name, child_age, sewing_experience, created_at, expires_at)
               VALUES (?, 'pajama-pants-2027-01-25', ?, 'Parent', 'p@example.com',
               '555-1234', 'Child', 10, 'Beginner', 1, 2)""",
            (id, mode),
        )
        self.db.commit()

    def close(self, id, status):
        self.db.execute(
            "UPDATE workshop_enrollments SET status = ? WHERE id = ? AND status = 'pending'",
            (status, id),
        )
        self.db.commit()

    def test_four_paid_seats_prevent_fifth_checkout(self):
        for n in range(4):
            self.enroll(str(n))
            self.close(str(n), "paid")
        self.assertEqual(self.seats(), 0)
        with self.assertRaisesRegex(sqlite3.IntegrityError, "Workshop full"):
            self.enroll("fifth")
        self.assertEqual(self.seats(), 0)

    def test_failed_or_expired_releases_one_seat_only(self):
        for status in ("failed", "expired"):
            with self.subTest(status=status):
                self.enroll(status)
                self.assertEqual(self.seats(), 3)
                self.close(status, status)
                self.close(status, status)
                self.assertEqual(self.seats(), 4)

    def test_sandbox_does_not_take_a_live_seat(self):
        self.enroll("test", "sandbox")
        self.close("test", "paid")
        self.assertEqual(self.seats(), 4)
