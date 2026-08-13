-- Reconcile `calls` with web/prisma/schema.prisma.
--
-- init.sql was dumped before three schema changes landed, so a database built
-- from it alone 500s the moment anything touches calls:
--
--     GET /api/callLogs  ->  column c.name does not exist
--
-- Prisma is the source of truth here (schema.prisma:99-120) because it is what
-- the running code is generated against.
--
-- Idempotent: safe to re-run by hand with
--     docker compose exec -T db psql -U howlx -d howlx < db/init/03-schema-drift.sql

BEGIN;

-- calls.name — selected as "tittle" by web/src/app/api/callLogs/route.ts:70.
ALTER TABLE "calls" ADD COLUMN IF NOT EXISTS "name" TEXT;

-- calls.diarized_transcript — written by
-- web/src/app/api/app/calls/analyzeCall/route.ts:75 and read by the RAG path.
ALTER TABLE "calls" ADD COLUMN IF NOT EXISTS "diarized_transcript" JSON;

-- calls.risk_words is TEXT here but String[] in Prisma and z.array(z.string())
-- in callSchema.ts:28, so Prisma throws on every read. Convert in place,
-- preserving whatever is already stored as a single-element array.
DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'calls' AND column_name = 'risk_words'
          AND data_type <> 'ARRAY'
    ) THEN
        ALTER TABLE "calls"
            ALTER COLUMN "risk_words" TYPE TEXT[]
            USING CASE
                WHEN "risk_words" IS NULL OR "risk_words" = '' THEN '{}'::TEXT[]
                ELSE ARRAY["risk_words"]
            END;
    END IF;
END $$;

-- consultant_id / client_id are required in Prisma (schema.prisma:109-110) but
-- nullable here. Only tighten them if no offending rows exist, so this stays
-- safe to run against a database that already holds data.
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM "calls" WHERE "consultant_id" IS NULL) THEN
        ALTER TABLE "calls" ALTER COLUMN "consultant_id" SET NOT NULL;
    END IF;
    IF NOT EXISTS (SELECT 1 FROM "calls" WHERE "client_id" IS NULL) THEN
        ALTER TABLE "calls" ALTER COLUMN "client_id" SET NOT NULL;
    END IF;
END $$;

COMMIT;
