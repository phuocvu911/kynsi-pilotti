-- Changes to the sales of a closed month. They are paid in a later month that is still open.
CREATE TABLE corrections (
    -- The app makes the id, so sending a correction again after a lost answer doesn't pay it twice.
    id uuid PRIMARY KEY,
    worker_id bigint NOT NULL REFERENCES workers (id),
    -- The day of the sales it corrects. That day's VAT rate and percentage apply.
    sales_day date NOT NULL,
    -- What to add to that day's sales, including VAT. Negative takes sales back.
    amount_cents bigint NOT NULL CHECK (amount_cents <> 0),
    -- The first day of the month it is paid in.
    paid_month date NOT NULL CHECK (paid_month = date_trunc('month', paid_month) AND paid_month > sales_day)
);

CREATE TRIGGER refuse_closed_day BEFORE INSERT OR UPDATE OR DELETE ON corrections
    FOR EACH ROW EXECUTE FUNCTION refuse_closed_day('paid_month');
