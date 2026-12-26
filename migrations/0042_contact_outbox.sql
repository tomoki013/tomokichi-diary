-- Contacts on their way to the inquiry platform. A row is written before the
-- message is handed over and deleted once the platform has it, so a platform
-- outage loses nothing. `sealed` is the whole message, encrypted by the API
-- (CONTACT_OUTBOX_KEY): the database never holds a name, address or body in the
-- clear.
CREATE TABLE contact_outbox (
  -- The submission's idempotency key: the platform opens one ticket per key.
  id          TEXT PRIMARY KEY,
  sealed      TEXT NOT NULL,
  created_at  TEXT NOT NULL
);
CREATE INDEX contact_outbox_created ON contact_outbox (created_at);
