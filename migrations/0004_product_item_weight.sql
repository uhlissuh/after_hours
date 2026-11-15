-- 0.1 lb = 1.6 oz. Existing products get this estimate until edited.
ALTER TABLE products ADD COLUMN item_weight_oz REAL NOT NULL DEFAULT 1.6;
