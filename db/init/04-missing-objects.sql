-- The three database objects that running code depends on but that exist
-- nowhere in this repo. They lived only in the production Aiven database.
--
-- Reconstructed from how the callers consume them, not from the originals —
-- each one documents the evidence it was derived from. Treat the two functions
-- as best-effort until they've been exercised against real data.
--
-- Idempotent: safe to re-run by hand with
--     docker compose exec -T db psql -U howlx -d howlx < db/init/04-missing-objects.sql

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. `companies`
--
-- web/src/app/api/callAnalysis/route.ts:38 does
--     INNER JOIN companies co ON ci.company_id = co.id   ... SELECT co.name
-- while the schema defines `company`, singular. Nothing else distinguishes the
-- two, so an updatable view is the honest fix — one source of truth, both
-- names work.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE VIEW "companies" AS SELECT * FROM "company";


-- ---------------------------------------------------------------------------
-- 2. get_transcript_by_call_id(int)
--
-- api/app/rag_chat.py:75 calls it as a scalar:
--     SELECT get_transcript_by_call_id(<id>) as diarized_transcript
-- and rag_chat.py:82-95 then accepts either a JSON string — optionally carrying
-- a literal "TRANSCRIPT: " prefix — or an already-decoded value. Returning TEXT
-- takes the string branch, which is the one the parser actually exercises.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_transcript_by_call_id(p_call_id INTEGER)
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
    SELECT COALESCE(c.diarized_transcript::TEXT, c.transcript)
    FROM "calls" c
    WHERE c.id = p_call_id;
$$;


-- ---------------------------------------------------------------------------
-- 3. get_calls_by_range_v3(int, date, text)
--
-- web/src/app/smartRecom/services/feedbackManagerService.ts:35 calls
--     SELECT * FROM get_calls_by_range_v3($1, $2::date, $3)
-- and maps exactly these twelve columns (lines 40-52). first_name / last_name /
-- email come from the client, not the consultant — groupByClient() keys them by
-- client_id (line 62-73).
--
-- The window covers TWO periods, not one: routers/feedbackManager.ts:25-37
-- derives currentStart and previousStart from `today`, then
-- generateFeedbackMetrics() splits the same result set at currentStart
-- (lines 122-123) to compute period-over-period deltas. Returning only the
-- current period would silently zero every delta.
--
--     'dia'    -> previousStart = today - 1 day
--     'semana' -> previousStart = today - 14 days
--     'mes'    -> previousStart = today - 60 days
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION get_calls_by_range_v3(
    p_consultant_id INTEGER,
    p_date          DATE,
    p_interval      TEXT
)
RETURNS TABLE (
    id                 INTEGER,
    name               TEXT,
    date               DATE,
    duration           INTEGER,
    satisfaction       INTEGER,
    summary            TEXT,
    client_id          INTEGER,
    type               VARCHAR(50),
    sentiment_analysis TEXT,
    first_name         VARCHAR(100),
    last_name          VARCHAR(100),
    email              VARCHAR(255)
)
LANGUAGE plpgsql
STABLE
AS $$
DECLARE
    v_from DATE;
BEGIN
    v_from := CASE lower(p_interval)
                  WHEN 'dia'    THEN p_date - INTERVAL '1 day'
                  WHEN 'semana' THEN p_date - INTERVAL '14 days'
                  WHEN 'mes'    THEN p_date - INTERVAL '60 days'
                  ELSE p_date - INTERVAL '14 days'
              END::DATE;

    RETURN QUERY
    SELECT c.id,
           c.name,
           c.date,
           c.duration,
           c.satisfaction,
           c.summary,
           c.client_id,
           c.type,
           c.sentiment_analysis,
           cl.firstname,
           cl.lastname,
           cl.email
    FROM "calls" c
    JOIN "client" cl ON cl.id = c.client_id
    WHERE c.consultant_id = p_consultant_id
      AND c.date >= v_from
      AND c.date <= p_date
    ORDER BY c.date DESC;
END;
$$;

COMMIT;
