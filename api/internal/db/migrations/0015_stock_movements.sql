-- What an item is counted in. Everything so far was counted in pieces.
ALTER TABLE inventory ADD unit text NOT NULL DEFAULT 'pieces' CHECK (unit IN ('ml', 'pieces', 'bottles'));
ALTER TABLE inventory ALTER unit DROP DEFAULT;

-- Recipes are estimates, so what is on hand can go below zero until the owner recounts.
ALTER TABLE inventory DROP CONSTRAINT inventory_count_check;
ALTER TABLE inventory ADD CONSTRAINT inventory_count_check CHECK (count BETWEEN -1000000 AND 1000000);

-- A removed item is hidden. Its movements are kept, and its name is free for another item.
ALTER TABLE inventory ADD removed_at timestamptz;
DROP INDEX inventory_name;
CREATE UNIQUE INDEX inventory_name ON inventory (lower(name)) WHERE removed_at IS NULL;

-- Every change to what is on hand. Rows are only added, never changed or deleted.
CREATE TABLE stock_movements (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- The same key is applied once, so sending a change again does nothing.
    key text NOT NULL UNIQUE CHECK (char_length(key) BETWEEN 1 AND 200),
    item_id uuid NOT NULL REFERENCES inventory (id),
    reason text NOT NULL CHECK (reason IN ('service', 'receipt', 'waste', 'stocktake')),
    -- What was added, or taken when below zero.
    change integer NOT NULL,
    -- Only for a stocktake: the number the owner counted.
    counted integer CHECK (counted BETWEEN 0 AND 100000),
    at timestamptz NOT NULL,
    CHECK ((reason = 'stocktake') = (counted IS NOT NULL)),
    CHECK (CASE reason
        WHEN 'receipt' THEN change > 0
        WHEN 'waste' THEN change < 0
        WHEN 'service' THEN change <> 0
        -- A count can confirm what was there.
        ELSE true
    END)
);

CREATE INDEX stock_movements_item ON stock_movements (item_id, at);

-- What is there today becomes each item's first count, so its movements add up to what is on hand.
INSERT INTO stock_movements (key, item_id, reason, change, counted, at)
SELECT 'opening:' || id, id, 'stocktake', count, count, now() FROM inventory;
