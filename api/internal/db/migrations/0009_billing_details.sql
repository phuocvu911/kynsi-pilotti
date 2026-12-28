-- What a rent invoice says about the salon. The key allows only one row.
CREATE TABLE business (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    name text NOT NULL,
    business_id text NOT NULL,
    street text NOT NULL,
    postal_code text NOT NULL,
    city text NOT NULL,
    iban text NOT NULL
);

-- What a rent invoice says about a chair renter, and what they pay.
CREATE TABLE renters (
    worker_id bigint PRIMARY KEY REFERENCES workers (id),
    -- The name to bill, such as the renter's business.
    name text NOT NULL,
    -- Empty when it isn't known. An invoice doesn't need it.
    business_id text NOT NULL,
    street text NOT NULL,
    postal_code text NOT NULL,
    city text NOT NULL,
    -- For one month, without VAT.
    rent_cents bigint NOT NULL CHECK (rent_cents > 0),
    -- Whether VAT is added to the rent.
    charges_vat boolean NOT NULL
);
