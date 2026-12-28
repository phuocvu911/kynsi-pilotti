-- Rent invoices and the credit notes that cancel them. Everything printed on one is copied here,
-- so it stays as it was sent when the details of the salon or the renter change.
CREATE TABLE invoices (
    -- Counts up by one, without gaps.
    number bigint PRIMARY KEY CHECK (number > 1000),
    worker_id bigint NOT NULL REFERENCES workers (id),
    -- The first day of the month that the rent is for.
    month date NOT NULL CHECK (month = date_trunc('month', month)),
    -- The invoice that this credit note cancels. Each one can be cancelled once.
    credits bigint UNIQUE REFERENCES invoices (number),
    issued_on date NOT NULL,
    -- A credit note is not paid.
    due_on date CHECK ((due_on IS NULL) = (credits IS NOT NULL)),
    -- Without VAT. Negative on a credit note.
    rent_cents bigint NOT NULL CHECK ((rent_cents < 0) = (credits IS NOT NULL)),
    -- NULL when no VAT is added.
    vat_basis_points bigint,
    vat_cents bigint NOT NULL CHECK (vat_basis_points IS NOT NULL OR vat_cents = 0),
    seller_name text NOT NULL,
    seller_business_id text NOT NULL,
    seller_street text NOT NULL,
    seller_postal_code text NOT NULL,
    seller_city text NOT NULL,
    seller_iban text NOT NULL,
    buyer_name text NOT NULL,
    buyer_business_id text NOT NULL,
    buyer_street text NOT NULL,
    buyer_postal_code text NOT NULL,
    buyer_city text NOT NULL
);

CREATE FUNCTION refuse_invoice_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'an invoice can''t be changed or deleted, only credited';
END;
$$;

CREATE TRIGGER refuse_invoice_change BEFORE UPDATE OR DELETE ON invoices
    FOR EACH ROW EXECUTE FUNCTION refuse_invoice_change();
