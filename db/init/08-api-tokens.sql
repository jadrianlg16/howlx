-- Personal API tokens.
--
-- These exist so something outside a browser — an MCP server, a script, a
-- scheduled export — can act as a specific person, and be limited to exactly
-- what that person can already see.
--
-- Why this rather than opening the Python API: that service has no identity at
-- all. Its CORS list is empty and the only gate in it covers two settings
-- endpoints. Every real authorization rule in this product — consultant,
-- supervisor, administrator, who supervises whom — lives in the tRPC layer and
-- is resolved from a session. So a token here resolves to a `User`, the request
-- is served through a tRPC caller carrying that user's session, and every
-- existing rule applies unchanged. Nothing is reimplemented, which is the point:
-- a second copy of an authorization rule is a second thing to get wrong.
--
-- The token itself is never stored. `token_hash` is the SHA-256 of a 32-byte
-- random value, which is the right primitive for a high-entropy secret — bcrypt
-- exists to slow down guessing at low-entropy passwords, and there is nothing
-- to guess here. `prefix` is the first few characters, kept in clear so a
-- person can tell their tokens apart in a list.
--
-- Idempotent: safe to re-run by hand with
--     docker compose exec -T db psql -U howlx -d howlx < db/init/08-api-tokens.sql

BEGIN;

CREATE TABLE IF NOT EXISTS "api_token" (
    "id"           SERIAL       PRIMARY KEY,
    "user_id"      TEXT         NOT NULL,

    -- What it is for, in the owner's words, so revoking is an informed choice.
    "name"         TEXT         NOT NULL DEFAULT '',

    -- SHA-256 hex of the token. Unique so a lookup is a single indexed probe
    -- and a collision is impossible rather than merely unlikely.
    "token_hash"   TEXT         NOT NULL UNIQUE,

    -- Displayable fragment, e.g. "hlx_a1b2c3d4".
    "prefix"       TEXT         NOT NULL,

    "created_at"   TIMESTAMP(6) NOT NULL DEFAULT now(),

    -- Answers "is this still in use?", which is what makes cleaning up safe.
    "last_used_at" TIMESTAMP(6),

    -- Revocation is a tombstone, not a delete: a token that was used should
    -- stay auditable after it stops working.
    "revoked_at"   TIMESTAMP(6)
);

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'api_token_user_id_fkey'
    ) THEN
        ALTER TABLE "api_token"
            ADD CONSTRAINT "api_token_user_id_fkey"
            FOREIGN KEY ("user_id") REFERENCES "User"("id")
            ON DELETE CASCADE ON UPDATE NO ACTION;
    END IF;
END $$;

CREATE INDEX IF NOT EXISTS "api_token_user_id_idx" ON "api_token" ("user_id");

COMMIT;
