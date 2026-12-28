-- The months the owner has closed after paying people. Closing one also closes every month before it.
CREATE TABLE closed_months (
    first_day date PRIMARY KEY CHECK (first_day = date_trunc('month', first_day))
);

-- Refuses a change to a day in a closed month. The database does this itself, so that no query can
-- forget it. The argument is the name of the column that holds the day.
CREATE FUNCTION refuse_closed_day() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    old_day date := to_jsonb(OLD) ->> TG_ARGV[0];
    new_day date := to_jsonb(NEW) ->> TG_ARGV[0];
BEGIN
    -- Waits while a month is being closed, and makes closing wait for this change.
    LOCK TABLE closed_months IN ROW SHARE MODE;
    IF EXISTS (SELECT FROM closed_months WHERE LEAST(old_day, new_day) < first_day + interval '1 month') THEN
        RAISE EXCEPTION 'that day is in a closed month' USING ERRCODE = 'KP001';
    END IF;
    RETURN COALESCE(NEW, OLD);
END;
$$;

CREATE TRIGGER refuse_closed_day BEFORE INSERT OR UPDATE OR DELETE ON sales
    FOR EACH ROW EXECUTE FUNCTION refuse_closed_day('day');
CREATE TRIGGER refuse_closed_day BEFORE INSERT OR UPDATE OR DELETE ON splits
    FOR EACH ROW EXECUTE FUNCTION refuse_closed_day('start_date');
CREATE TRIGGER refuse_closed_day BEFORE INSERT OR UPDATE OR DELETE ON vat_rates
    FOR EACH ROW EXECUTE FUNCTION refuse_closed_day('start_date');
