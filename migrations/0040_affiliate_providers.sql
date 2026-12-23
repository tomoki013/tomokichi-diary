-- Expand only. The affiliate provider registry (docs/features/affiliate-providers.md):
-- the one place a provider is registered. Offers keep their ids and the
-- `provider` value clicks have always been counted under.
CREATE TABLE affiliate_providers (
  id TEXT PRIMARY KEY CHECK (id GLOB '[a-z]*' AND id NOT GLOB '*[^a-z0-9]*'),
  status TEXT NOT NULL CHECK (status IN ('draft','active','suspended','ended')),
  revision INTEGER NOT NULL CHECK (revision > 0),
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  updated_at TEXT NOT NULL
);
-- Every saved version. The primary key also settles two saves racing for the
-- same revision: the second one fails as a whole.
CREATE TABLE affiliate_provider_revisions (
  provider_id TEXT NOT NULL REFERENCES affiliate_providers(id) ON DELETE RESTRICT,
  revision INTEGER NOT NULL,
  payload TEXT NOT NULL CHECK (json_valid(payload)),
  saved_at TEXT NOT NULL,
  PRIMARY KEY (provider_id, revision)
);
ALTER TABLE affiliate_offers ADD COLUMN provider_id TEXT REFERENCES affiliate_providers(id) ON DELETE RESTRICT;

-- The three providers that were written into the code, with the same link
-- shapes, and Klook. Klook is not listed in the policy until the owner has
-- checked the terms and says so.
INSERT INTO affiliate_providers (id, status, revision, payload, updated_at) VALUES
('tripcom', 'active', 1, '{"id":"tripcom","name":"Trip.com","eventName":"Trip.com","officialUrl":"https://jp.trip.com/","status":"active","policyVisible":true,"policyNote":"","links":["www.trip.com/t/{id}","jp.trip.com/* Allianceid={n} SID={n}"],"collectionMode":"file","adapter":"tripcom-report","attributionStatus":"unknown","revision":1,"policyUpdatedAt":null,"updatedAt":"2026-12-23T00:00:00.000Z"}', '2026-12-23T00:00:00.000Z'),
('agoda', 'active', 1, '{"id":"agoda","name":"Agoda","eventName":"Agoda","officialUrl":"https://www.agoda.com/","status":"active","policyVisible":true,"policyNote":"","links":["www.agoda.com/partners/partnersearch.aspx cid={n}"],"collectionMode":"file","adapter":"agoda-report","attributionStatus":"unknown","revision":1,"policyUpdatedAt":null,"updatedAt":"2026-12-23T00:00:00.000Z"}', '2026-12-23T00:00:00.000Z'),
('omio', 'active', 1, '{"id":"omio","name":"Omio","eventName":"Omio","officialUrl":"https://www.omio.jp/","status":"active","policyVisible":true,"policyNote":"","links":["omio.sjv.io/{id} u?@www.omio.com|www.omio.jp|www.omio.co.uk","omio.sjv.io/c/{n}/{n}/{n} u?@www.omio.com|www.omio.jp|www.omio.co.uk"],"collectionMode":"api","adapter":"impact","attributionStatus":"unknown","revision":1,"policyUpdatedAt":null,"updatedAt":"2026-12-23T00:00:00.000Z"}', '2026-12-23T00:00:00.000Z'),
('klook', 'active', 1, '{"id":"klook","name":"Klook","eventName":"Klook","officialUrl":"https://www.klook.com/ja/","status":"active","policyVisible":false,"policyNote":"","links":["www.klook.com/* aid=149879"],"collectionMode":"file","adapter":"klook-report","attributionStatus":"unknown","revision":1,"policyUpdatedAt":null,"updatedAt":"2026-12-23T00:00:00.000Z"}', '2026-12-23T00:00:00.000Z');
INSERT INTO affiliate_provider_revisions (provider_id, revision, payload, saved_at)
  SELECT id, revision, payload, updated_at FROM affiliate_providers;

UPDATE affiliate_offers SET provider_id = (
  SELECT p.id FROM affiliate_providers p
  WHERE json_extract(p.payload, '$.eventName') = json_extract(affiliate_offers.payload, '$.provider')
);
