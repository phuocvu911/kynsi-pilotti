-- Replaces the sessions table. Everyone has to log in again.
DROP TABLE sessions;

-- One row each time the owner logs in, until that login ends.
CREATE TABLE logins (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY
);

-- The refresh tokens a login has had. Only the newest is unused. Used ones are kept until they
-- expire, to notice when somebody sends one again. Holds a hash, so a leaked table cannot be used
-- to log in.
CREATE TABLE refresh_tokens (
    token_hash bytea PRIMARY KEY,
    login_id bigint NOT NULL REFERENCES logins (id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz
);
CREATE INDEX refresh_tokens_login_id ON refresh_tokens (login_id);
