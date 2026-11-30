import sqlite3
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parent.parent


class InventoryReservations(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.db.executescript((ROOT / "schema.sql").read_text())
        for migration in sorted((ROOT / "migrations").glob("*.sql")):
            self.db.executescript(migration.read_text())
        for product in ("a", "b"):
            self.db.execute(
                """INSERT INTO products
                   (id, name, category, price, stock, color, tilt, item_weight_oz)
                   VALUES (?, ?, 'accessories', 29, 1, 'pink', '0deg', 1.6)""",
                (product, product),
            )
        self.db.commit()

    def tearDown(self):
        self.db.close()

    def stock(self, product):
        return self.db.execute("SELECT stock FROM products WHERE id = ?", (product,)).fetchone()[0]

    def order(self, order_id, items, mode="live"):
        with self.db:
            self.db.execute(
                """INSERT INTO orders
                   (id, status, subtotal_cents, created_at, stripe_mode, stock_reserved)
                   VALUES (?, 'pending', 2900, 1, ?, ?)""",
                (order_id, mode, int(mode == "live")),
            )
            for product, quantity in items:
                self.db.execute(
                    """INSERT INTO order_items
                       (order_id, product_id, product_name, unit_price_cents, quantity)
                       VALUES (?, ?, ?, 2900, ?)""",
                    (order_id, product, product, quantity),
                )

    def close(self, order_id, status):
        with self.db:
            self.db.execute(
                """UPDATE orders SET status = ?, stock_reserved = 0
                   WHERE id = ? AND status = 'pending'""",
                (status, order_id),
            )

    def test_last_item_can_only_be_reserved_once(self):
        self.order("first", [("a", 1)])
        with self.assertRaisesRegex(sqlite3.IntegrityError, "Insufficient stock"):
            self.order("second", [("a", 1)])
        self.assertEqual(self.stock("a"), 0)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM orders").fetchone()[0], 1)

    def test_failed_multi_item_claim_rolls_back_all_stock_and_order_rows(self):
        self.order("first", [("b", 1)])
        with self.assertRaisesRegex(sqlite3.IntegrityError, "Insufficient stock"):
            self.order("second", [("a", 1), ("b", 1)])
        self.assertEqual((self.stock("a"), self.stock("b")), (1, 0))
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM order_items").fetchone()[0], 1)

    def test_expiration_and_failure_release_once(self):
        for status in ("expired", "failed"):
            with self.subTest(status=status):
                order_id = status
                product = "a" if status == "expired" else "b"
                self.order(order_id, [(product, 1)])
                self.assertEqual(self.stock(product), 0)
                self.close(order_id, status)
                self.close(order_id, status)
                self.assertEqual(self.stock(product), 1)

    def test_payment_keeps_stock_claimed_and_sandbox_never_claims(self):
        self.order("live", [("a", 1)])
        self.close("live", "paid")
        self.close("live", "expired")
        self.assertEqual(self.stock("a"), 0)
        self.order("sandbox", [("b", 1)], mode="sandbox")
        self.close("sandbox", "expired")
        self.assertEqual(self.stock("b"), 1)

    def test_product_dimensions_default_empty_for_existing_products(self):
        dimensions = self.db.execute("SELECT dimensions FROM products WHERE id = 'a'").fetchone()[0]
        self.assertEqual(dimensions, "")


if __name__ == "__main__":
    unittest.main()
