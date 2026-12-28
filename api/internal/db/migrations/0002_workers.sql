CREATE TABLE workers (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    -- Finnish order and capital letters, whatever locale the database was created with.
    name text COLLATE "fi-x-icu" NOT NULL,
    kind text NOT NULL CHECK (kind IN ('employee', 'chair_renter'))
);

-- Two workers with one name could not be told apart when entering sales.
CREATE UNIQUE INDEX workers_name ON workers (lower(name));
