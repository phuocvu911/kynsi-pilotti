CREATE TABLE workers (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name text NOT NULL,
    kind text NOT NULL CHECK (kind IN ('employee', 'chair_renter'))
);

-- Two workers with one name could not be told apart when entering sales.
CREATE UNIQUE INDEX workers_name ON workers (lower(name));
