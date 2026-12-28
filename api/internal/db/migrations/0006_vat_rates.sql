-- A VAT rate applies from its start date until the next one.
CREATE TABLE vat_rates (
    start_date date PRIMARY KEY,
    -- Hundredths of a percent: 2550 is 25.5%.
    basis_points integer NOT NULL CHECK (basis_points BETWEEN 0 AND 10000)
);

-- Finland's standard rate. The owner can change it in the app.
INSERT INTO vat_rates (start_date, basis_points) VALUES ('2024-09-01', 2550);
