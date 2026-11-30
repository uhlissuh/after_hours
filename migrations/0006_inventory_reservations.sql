ALTER TABLE orders ADD COLUMN stock_reserved INTEGER NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN reservation_expires_at INTEGER;

-- D1 batch executes the order and item inserts in one transaction. A failed
-- claim aborts the insert (and the whole batch), so two checkouts cannot
-- reserve the same final unit.
CREATE TRIGGER reserve_live_order_item BEFORE INSERT ON order_items
WHEN (SELECT stock_reserved FROM orders WHERE id = NEW.order_id) = 1
BEGIN
  UPDATE products SET stock = stock - NEW.quantity
    WHERE id = NEW.product_id AND stock >= NEW.quantity;
  SELECT CASE WHEN changes() != 1 THEN RAISE(ABORT, 'Insufficient stock') END;
END;

-- The pending transition is the single authority for returning claimed stock.
-- Repeated failed/expired events cannot restore it twice.
CREATE TRIGGER release_live_reservation AFTER UPDATE OF status ON orders
WHEN OLD.status = 'pending' AND OLD.stock_reserved = 1
  AND NEW.status IN ('failed', 'expired')
BEGIN
  UPDATE products SET stock = stock + (
    SELECT quantity FROM order_items WHERE order_id = OLD.id AND product_id = products.id
  ) WHERE id IN (SELECT product_id FROM order_items WHERE order_id = OLD.id);
END;
