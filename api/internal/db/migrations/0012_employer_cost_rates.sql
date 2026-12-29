-- What the employer pays on top of pay, such as pension and insurances. A rate applies from its start date until the next one.
CREATE TABLE employer_cost_rates (
    start_date date PRIMARY KEY,
    -- Hundredths of a percent of pay: 2000 is 20%.
    basis_points integer NOT NULL CHECK (basis_points BETWEEN 0 AND 10000)
);

-- The assumption in docs/plan.md. The owner can change it in the app.
INSERT INTO employer_cost_rates (start_date, basis_points) VALUES ('2000-01-01', 2000);
