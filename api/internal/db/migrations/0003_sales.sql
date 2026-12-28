-- One total per employee per day. The amount includes VAT.
CREATE TABLE sales (
    day date NOT NULL,
    worker_id bigint NOT NULL REFERENCES workers (id),
    amount_cents bigint NOT NULL CHECK (amount_cents >= 0),
    PRIMARY KEY (day, worker_id)
);
