-- Finished dashboard answers, so the same question (ChatGPT asks it again and
-- again) is not worked out from every day's search rows each time.
-- Only aggregates already shown to the operator are kept; never identifiers.
CREATE TABLE analytics_view_cache (
  key TEXT PRIMARY KEY,
  version TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created_at TEXT NOT NULL
) WITHOUT ROWID;
