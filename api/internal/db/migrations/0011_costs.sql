-- What the salon spends, such as gel, rent or a phone bill.
CREATE TABLE costs (
    -- The app makes the id, so saving again after a lost answer adds nothing twice.
    id uuid PRIMARY KEY,
    -- The day on the receipt.
    day date NOT NULL,
    name text COLLATE "fi-x-icu" NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    -- Including VAT, as on the receipt.
    amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 10000000),
    -- Hundredths of a percent: 2550 is 25.5%.
    vat_basis_points integer NOT NULL CHECK (vat_basis_points BETWEEN 0 AND 10000)
);

CREATE INDEX costs_day ON costs (day);
