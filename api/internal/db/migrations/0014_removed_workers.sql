-- The last day at the salon of a worker who was removed from the app. Removing deletes nothing: what
-- they sold, were paid and were invoiced is kept for at least 6 years, and nothing removes it after
-- that either.
ALTER TABLE workers ADD last_day date;

-- The name of a removed worker is free for someone else.
DROP INDEX workers_name;
CREATE UNIQUE INDEX workers_name ON workers (lower(name)) WHERE last_day IS NULL;
