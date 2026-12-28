-- An employee's percentage of their sales without VAT. It applies from its start date until the
-- employee's next one, so a change leaves earlier days as they were.
CREATE TABLE splits (
    worker_id bigint NOT NULL REFERENCES workers (id),
    start_date date NOT NULL,
    -- Hundredths of a percent: 5000 is 50%.
    basis_points integer NOT NULL CHECK (basis_points BETWEEN 0 AND 10000),
    PRIMARY KEY (worker_id, start_date)
);
