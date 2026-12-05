-- up
CREATE TABLE orders (id text primary key, total integer not null, status text not null);
CREATE TABLE sessions (token text primary key, account_id text not null, expires_at timestamptz not null);

-- down
DROP TABLE sessions;
DROP TABLE orders;
