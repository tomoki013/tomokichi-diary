-- These three guides describe the day in malaysia3 (Batu Caves and the Putra
-- Mosque, 2026-03-14, during Ramadan). They carried their publication date as
-- the travel date, which falls after Ramadan ended.
-- Publication dates and revision pointers stay exactly as they are.
UPDATE articles
SET travel_start_date = '2026-03-14'
WHERE travel_start_date = '2026-03-24'
  AND (
    (id = '57ceb9eb-0c4a-8c50-87e0-11b28602fd4c' AND slug = 'batu-caves-guide')
    OR (id = 'b9cfc506-bee1-8d8a-91cd-faa61e377dae' AND slug = 'putra-mosque-guide')
    OR (id = '85007683-cdd2-8b3a-9214-d1b8e45c9ed1' AND slug = 'putra-mosque-ramadan-hours')
  );
