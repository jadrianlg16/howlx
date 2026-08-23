-- The AI configuration the admin page edits, kept across restarts.
--
-- It used to live only in process memory. `config.py` said so out loud —
-- "deliberately not persisted — restarting the service returns it to the
-- environment defaults" — and the reasoning was that the environment is the
-- source of truth. That holds for a deployment configured entirely by
-- environment variables. It does not hold for the settings *page*, which
-- exists precisely so an operator can configure things the environment does
-- not carry: a base URL for a local runtime, a model name only that host has,
-- a separate transcription backend.
--
-- Measured before this table existed: select Ollama, set the base URL, pick a
-- model, save, `docker restart` — and the service came back on
-- google/gemini-2.5-flash with a null base URL. Every local-model setup was
-- lost on any restart, and nothing in the UI said it would be.
--
-- One row, id = 1. Not a versioned history like `prompt_rubric`: a rubric
-- change alters how every future call is judged and wants a paper trail,
-- whereas this is a pointer to a backend. The CHECK is what keeps it to one
-- row rather than application code remembering to UPDATE and not INSERT.
--
-- The API key is stored as given. That is the same trust boundary the
-- environment already sets — GEMINI_API_KEY is readable by anyone who can read
-- the container's environment or this database — but it is worth naming: this
-- row is a credential, and a database dump contains it.
--
-- Idempotent: safe to re-run by hand with
--     docker compose exec -T db psql -U howlx -d howlx < db/init/09-ai-settings.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "ai_settings" (
    "id"         SMALLINT     PRIMARY KEY DEFAULT 1,

    -- The whole RuntimeSettings model, as JSON.
    --
    -- A column per field would need a migration every time a provider gains an
    -- option, and this shape is already defined and validated in one place:
    -- the Pydantic model. Unknown keys are ignored on load (extra="ignore"),
    -- so a row written by a newer build does not break an older one.
    "payload"    JSONB        NOT NULL,

    "updated_at" TIMESTAMP(6) NOT NULL DEFAULT now(),

    CONSTRAINT "ai_settings_single_row" CHECK ("id" = 1)
);

COMMIT;
