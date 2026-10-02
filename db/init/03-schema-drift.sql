-- Reconcile `calls` with web/prisma/schema.prisma.
--
-- 01-schema.sql was dumped before three schema changes landed, so a database built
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

-- The two FKs above are declared ON DELETE SET NULL (01-schema.sql:230,233)
-- while the columns they point at are NOT NULL, and schema.prisma:118-119
-- declares the relations required with no onDelete, i.e. Prisma's default
-- Restrict. Three answers for one constraint, and the one Postgres actually
-- enforced was the impossible combination: deleting a client or consultant
-- that owned calls raised 23502 "null value in column violates not-null
-- constraint", which surfaced in the UI as a raw Prisma error. RESTRICT is
-- what the Prisma schema says and what the application now checks for
-- explicitly before deleting, so the three agree.
ALTER TABLE "calls" DROP CONSTRAINT IF EXISTS "call_client_id_fkey";
ALTER TABLE "calls" ADD CONSTRAINT "call_client_id_fkey"
    FOREIGN KEY ("client_id") REFERENCES "client"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION;

ALTER TABLE "calls" DROP CONSTRAINT IF EXISTS "call_consultant_id_fkey";
ALTER TABLE "calls" ADD CONSTRAINT "call_consultant_id_fkey"
    FOREIGN KEY ("consultant_id") REFERENCES "consultant"("id")
    ON DELETE RESTRICT ON UPDATE NO ACTION;

COMMIT;
