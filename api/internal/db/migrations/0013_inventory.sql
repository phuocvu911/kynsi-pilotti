-- What the salon has in stock, both what runs out and what lasts.
CREATE TABLE inventory (
    -- The app makes the id, so saving again after a lost answer adds nothing twice.
    id uuid PRIMARY KEY,
    name text COLLATE "fi-x-icu" NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    kind text NOT NULL CHECK (kind IN ('usedUp', 'lasts')),
    count integer NOT NULL CHECK (count BETWEEN 0 AND 100000),
    -- Only for what is used up: at this count or below, it is low.
    warn_at integer CHECK (warn_at BETWEEN 0 AND 100000),
    CHECK ((kind = 'usedUp') = (warn_at IS NOT NULL))
);

-- Two items with one name could not be told apart when counting.
CREATE UNIQUE INDEX inventory_name ON inventory (lower(name));
