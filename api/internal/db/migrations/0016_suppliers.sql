-- The shops the salon orders from.
CREATE TABLE suppliers (
    -- The app makes the id, so saving again after a lost answer adds nothing twice.
    id uuid PRIMARY KEY,
    name text COLLATE "fi-x-icu" NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    lead_time_days integer NOT NULL CHECK (lead_time_days BETWEEN 0 AND 365),
    -- Including VAT. Empty when the supplier never ships for free.
    free_shipping_cents bigint CHECK (free_shipping_cents BETWEEN 1 AND 10000000),
    shipping_fee_cents bigint NOT NULL CHECK (shipping_fee_cents BETWEEN 0 AND 10000000),
    terms_checked_on date NOT NULL
);

CREATE UNIQUE INDEX suppliers_name ON suppliers (lower(name));

-- The warning limit is one of several limits now.
ALTER TABLE inventory RENAME warn_at TO reorder_point;

ALTER TABLE inventory
    ADD safety_stock integer NOT NULL DEFAULT 0 CHECK (safety_stock BETWEEN 0 AND 100000),
    ADD supplier_id uuid REFERENCES suppliers (id),
    ADD can_order_point integer CHECK (can_order_point BETWEEN 0 AND 100000),
    ADD target_level integer CHECK (target_level BETWEEN 0 AND 100000),
    -- In the item's unit: a 1 l bottle counted in ml is 1000.
    ADD pack_size integer CHECK (pack_size BETWEEN 1 AND 100000),
    -- Including VAT.
    ADD pack_price_cents bigint CHECK (pack_price_cents BETWEEN 0 AND 10000000),
    -- Empty when the item fits every gel system.
    ADD gel_system text CHECK (char_length(gel_system) BETWEEN 1 AND 50),
    ADD flammable boolean NOT NULL DEFAULT false,
    -- An item can be ordered when all of this is known. Until then it only has a reorder point.
    ADD CHECK (num_nonnulls(supplier_id, can_order_point, target_level, pack_size, pack_price_cents) IN (0, 5)),
    ADD CHECK (supplier_id IS NULL OR kind = 'usedUp');

CREATE INDEX inventory_supplier ON inventory (supplier_id);
