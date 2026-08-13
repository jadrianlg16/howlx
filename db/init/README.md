# Database bootstrap

These run **once**, in filename order, when Postgres initialises an empty data
directory (`docker-entrypoint-initdb.d`). To re-run them all:

```bash
docker compose down -v && docker compose up -d
```

Each file is idempotent, so any single one can also be replayed by hand:

```bash
docker compose exec -T db psql -U howlx -d howlx < db/init/04-missing-objects.sql
```

| File | What it does |
|---|---|
| `00-extensions.sql` | Enables pgvector |
| `01-schema.sql` | Copy of the Prisma-generated `web/init.sql` |
| `02-seed-demo.sql` | The demo login and reference companies/clients |
| `03-schema-drift.sql` | Reconciles `calls` with `prisma/schema.prisma` |
| `04-missing-objects.sql` | The three objects that were missing from the repo |
| `05-seed-calls.sql` | Three analysed calls so the UI has data |

## Demo login

```
demo@howlx.local / demo1234
```

Seeded as an **administrator**. Auth is not bypassed and should not be: every
gated page calls `auth()` and then `getUserRoleFromDb()`
(`web/src/app/api/roles/utils.ts`), which resolves the role by finding a
`consultant` row for the session user and then checking `administration` /
`supervision`. A session with no consultant row yields a null role, so
disabling login would leave the app just as unusable. `02-seed-demo.sql` seeds
that whole chain instead.

## The three reconstructed objects

`04-missing-objects.sql` rebuilds objects that running code depends on but that
existed only in the production Aiven database. They were derived from how the
callers consume them, **not** from the originals:

| Object | Consumer | Reconstruction |
|---|---|---|
| `companies` | `api/callAnalysis/route.ts:38` INNER JOINs it; the schema defines `company`, singular | A view over `company` |
| `get_transcript_by_call_id(int)` | `api/app/rag_chat.py:75`, as a scalar | Returns `calls.diarized_transcript` as TEXT — `rag_chat.py:82-95` takes the string branch and JSON-parses it |
| `get_calls_by_range_v3(int, date, text)` | `smartRecom/services/feedbackManagerService.ts:35` | Returns the twelve columns mapped at lines 40-52, over a **two-period** window — `generateFeedbackMetrics` splits the same result set at `currentStart` to compute deltas |

All three are exercised end to end against the seeded data: Logs, Call Analysis
and the Feedback Manager (current/previous/deltas) all return real rows.

## Schema drift

`03-schema-drift.sql` fixes where `web/init.sql` had fallen behind
`prisma/schema.prisma` — `calls.name` and `calls.diarized_transcript` were
missing, and `calls.risk_words` was `TEXT` where Prisma expects `String[]`.
Prisma is the source of truth because it is what the running code is generated
against.

Note `satisfaction` is on a **0-10** scale — `callLogs/route.ts:83` classifies a
call as Positive at `>= 7`.
