-- Notes on a call.
--
-- The product analyses a call and produces a report, but a human watching that
-- report had nowhere to put what they thought about it. Everything a reviewer
-- knew — "the refund policy was misquoted at 4:12", "coach this one on holds"
-- — lived outside the app, in whatever document the reviewer kept themselves.
--
-- Two kinds of note, one table:
--
--   anchor_seconds IS NULL      a note about the call as a whole
--   anchor_seconds IS NOT NULL  a note pinned to a moment in the transcript
--
-- The pinned kind is the reason this is a table and not a `calls.notes` TEXT
-- column: a note has a position, an author and a time, and a column of prose
-- can hold none of those.
--
-- Visibility follows the call. Anyone authorized to read the call reads its
-- notes — that is what makes a supervisor's coaching note useful — but only
-- the author may edit or delete their own. Enforced in
-- `web/src/server/api/routers/notes.ts`; the FKs here only keep the graph
-- honest.
--
-- Idempotent: safe to re-run by hand with
--     docker compose exec -T db psql -U howlx -d howlx < db/init/06-call-notes.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "call_note" (
    "id"            SERIAL       PRIMARY KEY,
    "call_id"       INTEGER      NOT NULL,
    "consultant_id" INTEGER      NOT NULL,
    "body"          TEXT         NOT NULL,

    -- Offset into the recording, in whole seconds. NULL means the note is
    -- about the call rather than a moment in it.
    "anchor_seconds" INTEGER,

    "created_at"    TIMESTAMP(6) NOT NULL DEFAULT now(),
    "updated_at"    TIMESTAMP(6) NOT NULL DEFAULT now()
);

DO $$
BEGIN
    -- CASCADE from the call: a note about a call that no longer exists is not
    -- a record worth keeping, and an orphan row here would be invisible to
    -- every query in the app.
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'call_note_call_id_fkey'
    ) THEN
        ALTER TABLE "call_note"
            ADD CONSTRAINT "call_note_call_id_fkey"
            FOREIGN KEY ("call_id") REFERENCES "calls"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION;
    END IF;

    -- RESTRICT on the author, matching what 03-schema-drift.sql does to
    -- `calls`: deleting a consultant should fail loudly rather than quietly
    -- erase what they wrote.
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'call_note_consultant_id_fkey'
    ) THEN
        ALTER TABLE "call_note"
            ADD CONSTRAINT "call_note_consultant_id_fkey"
            FOREIGN KEY ("consultant_id") REFERENCES "consultant"("id")
            ON DELETE RESTRICT ON UPDATE NO ACTION;
    END IF;
END $$;

-- The only access pattern: every note on one call, pinned ones in playback
-- order, then the call-level ones.
CREATE INDEX IF NOT EXISTS "call_note_call_id_anchor_idx"
    ON "call_note" ("call_id", "anchor_seconds" NULLS FIRST, "id");

COMMIT;
