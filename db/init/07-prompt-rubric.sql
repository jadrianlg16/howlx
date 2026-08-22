-- Versions of the scoring rubric.
--
-- The rubric is the part of the report prompt that says how a call should be
-- judged. It was a Python constant, so "score refunds as a risk word here but
-- not there" meant forking the image, and every deployment scored calls the
-- same way whether it was a bank or a clinic.
--
-- Why a table and not a settings field:
--
-- * **Versions.** A prompt change alters every report produced afterwards. A
--   single mutable field gives you no way to say what the previous one was, or
--   to go back.
-- * **A validation gate.** `validated_at` is NULL until the version has been
--   run against a real transcript and the response has parsed into
--   `CallReport`. `POST /rubric/{id}/activate` refuses anything still NULL,
--   which is what stops a plausible-sounding edit from taking the analysis
--   pipeline down for everyone.
--
-- The partial unique index is the actual guarantee that at most one version is
-- active; application code enforcing it would be a race.
--
-- Idempotent: safe to re-run by hand with
--     docker compose exec -T db psql -U howlx -d howlx < db/init/07-prompt-rubric.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "prompt_rubric" (
    "id"           SERIAL       PRIMARY KEY,
    "body"         TEXT         NOT NULL,

    -- Why this version exists, in the author's words. Shown in the history so
    -- a rollback is a decision rather than a guess.
    "note"         TEXT         NOT NULL DEFAULT '',

    "created_at"   TIMESTAMP(6) NOT NULL DEFAULT now(),

    -- When this version last produced a response that parsed into CallReport.
    -- NULL means it has never been proven to work.
    "validated_at" TIMESTAMP(6),

    -- What the validation run actually produced, kept so the operator can read
    -- the report their wording generated rather than trust a green tick.
    "validation_sample" JSONB,

    "is_active"    BOOLEAN      NOT NULL DEFAULT false
);

-- At most one active version, enforced by the database rather than by a
-- read-then-write in application code.
CREATE UNIQUE INDEX IF NOT EXISTS "prompt_rubric_one_active"
    ON "prompt_rubric" ("is_active") WHERE "is_active";

CREATE INDEX IF NOT EXISTS "prompt_rubric_created_at_idx"
    ON "prompt_rubric" ("created_at" DESC);

COMMIT;
