-- Private. Keeps the dashboard from walking every search query of every day.
--
-- summary: the day narrowed to the grains the dashboard reads (no search
-- queries, countries, events...). D1 counts every json_each element as a row
-- read, so narrowing at write time instead of at read time is what keeps a
-- dashboard at a few hundred rows instead of tens of thousands.
ALTER TABLE analytics_days ADD COLUMN summary TEXT CHECK(summary IS NULL OR json_valid(summary));
UPDATE analytics_days SET summary=json_object(
  'source',source,'date',date,
  'retrievedAt',json_extract(payload,'$.retrievedAt'),
  'provisional',json(CASE WHEN json_extract(payload,'$.provisional') THEN 'true' ELSE 'false' END),
  'rows',(SELECT json_group_array(json(j.value)) FROM json_each(payload,'$.rows') j
          WHERE json_extract(j.value,'$.grain') IN ('site','page','experience','outbound','device','entry','search_type')));

-- URL × search query for one period beside the period before, worked out once
-- and kept in parts, so a page of the list reads one or two rows. `version`
-- names the collected days it came from; a recollection makes a new one.
-- Part -1 holds the totals and the intent summary.
CREATE TABLE analytics_query_snapshots (
  key TEXT NOT NULL,
  part INTEGER NOT NULL,
  version TEXT NOT NULL,
  payload TEXT NOT NULL CHECK(json_valid(payload)),
  created_at TEXT NOT NULL,
  PRIMARY KEY(key, part)
) WITHOUT ROWID;

-- Counters and locks that cap the heavy work: builds per UTC day, and one
-- build at a time per snapshot.
CREATE TABLE analytics_guard (
  key TEXT PRIMARY KEY,
  count INTEGER NOT NULL,
  expires_at TEXT NOT NULL
) WITHOUT ROWID;
