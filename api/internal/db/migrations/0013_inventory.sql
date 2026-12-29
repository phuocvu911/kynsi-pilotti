-- What the salon has in stock, both what runs out and what lasts.
CREATE TABLE inventory (
    -- The app makes the id, so saving again after a lost answer adds nothing twice.
    id uuid PRIMARY KEY,
    name text COLLATE "fi-x-icu" NOT NULL,
    kind text NOT NULL,
    count integer NOT NULL,
    -- Only for what is used up: at this count or below, it is low.
    warn_at integer
);

-- Two items with one name could not be told apart when counting.
CREATE UNIQUE INDEX inventory_name ON inventory (lower(name));
