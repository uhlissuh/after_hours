-- A product can ask the shopper for a note (e.g. "Name to embroider").
-- An empty prompt means no note field is shown.
ALTER TABLE products ADD COLUMN note_prompt TEXT NOT NULL DEFAULT '';
ALTER TABLE products ADD COLUMN note_required INTEGER NOT NULL DEFAULT 0;

-- Customer notes for an order line, e.g. "“Maya” × 1; “Theo” × 2".
ALTER TABLE order_items ADD COLUMN notes TEXT NOT NULL DEFAULT '';
