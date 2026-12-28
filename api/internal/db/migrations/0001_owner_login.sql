-- The salon has one owner login, so the table holds at most one row.
CREATE TABLE owner (
    only_row boolean PRIMARY KEY DEFAULT true CHECK (only_row),
    email text NOT NULL,
    password_hash text NOT NULL
);

-- Holds a hash of each token, so a leaked table cannot be used to log in.
CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    expires_at timestamptz NOT NULL
);
