-- A product can require the shopper to pick one option (stored as a JSON
-- array of labels). An empty array means no choice is needed.
ALTER TABLE products ADD COLUMN choice_options TEXT NOT NULL DEFAULT '[]';
UPDATE products SET choice_options = '["Keychain loop","Ornament hanger"]'
  WHERE name LIKE 'Mini Backpack%';

-- One order_items row per product (the reservation triggers depend on that),
-- with the chosen options summarized, e.g. "Keychain loop × 1, Ornament hanger × 2".
ALTER TABLE order_items ADD COLUMN choices TEXT NOT NULL DEFAULT '';

-- 'shipping' or 'pickup' (local pickup in NE Portland, no shipping charge).
ALTER TABLE orders ADD COLUMN fulfillment TEXT NOT NULL DEFAULT 'shipping';
ALTER TABLE orders ADD COLUMN customer_phone TEXT NOT NULL DEFAULT '';
