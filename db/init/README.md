# Database bootstrap

These run **once**, when Postgres initialises an empty data directory
(`docker-entrypoint-initdb.d`). To re-run them: `docker compose down -v`.

- `00-extensions.sql` — enables pgvector.
- `01-schema.sql` — a copy of `web/init.sql`, the Prisma-generated schema dump.

## Known gaps

`01-schema.sql` is **not** sufficient for a fully working instance. Three
database objects that running code depends on exist nowhere in this repo —
they only ever lived in the production Aiven database:

| Object | Referenced by |
|---|---|
| `get_transcript_by_call_id(int)` | `api/app/rag_chat.py:75` — without it every RAG answer is "No transcripts found" |
| `get_calls_by_range_v3(...)` | `web/src/app/smartRecom/services/feedbackManagerService.ts:36` |
| table `companies` | `web/src/app/api/callAnalysis/route.ts:38` INNER JOINs it; this schema defines `company`, singular |

`init.sql` has also drifted from `web/prisma/schema.prisma`:

- `calls.name` and `calls.diarized_transcript` exist in the Prisma schema but
  not here (`callLogs/route.ts:70` selects `c.name`).
- `calls.risk_words` is `TEXT` here but `String[]` in Prisma.
- `consultant_id` / `client_id` are nullable here, required in Prisma.

Until those are reconciled the stack builds and boots, and the landing/auth
pages work, but Logs, Dashboard and the AI tools will error. See
`docs/ANALYSIS.md` §4.3.
