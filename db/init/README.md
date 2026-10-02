# Database bootstrap

These run **once**, in filename order, when Postgres initialises an empty data
directory (`docker-entrypoint-initdb.d`). To re-run them all (`down -v` deletes
the database volume and everything in it):

```bash
docker compose down -v && docker compose up -d
```

All of them except `01-schema.sql` are idempotent (replaying `02` to `09` twice
over a freshly seeded database changes none of the seeded row counts), so any of
those can be replayed by hand:

```bash
docker compose exec -T db psql -U howlx -d howlx < db/init/04-missing-objects.sql
```

`01-schema.sql` is the raw Prisma-generated DDL — bare `CREATE TABLE` with no
`IF NOT EXISTS` — so replaying it against an initialised database fails with
`relation "Post" already exists`. Use the `down -v` route above instead.

| File | What it does |
|---|---|
| `00-extensions.sql` | Enables pgvector |
| `01-schema.sql` | The base schema, as Prisma generated it |
| `02-seed-demo.sql` | The demo login and reference companies/clients |
| `03-schema-drift.sql` | Reconciles `calls` with `prisma/schema.prisma` |
| `04-missing-objects.sql` | The three objects that were missing from the repo |
| `05-seed-calls.sql` | Three analysed calls so the UI has data |
| `06-call-notes.sql` | `call_note`: notes on a call, optionally pinned to a moment |
| `07-prompt-rubric.sql` | `prompt_rubric`: versions of the scoring rubric |
| `08-api-tokens.sql` | `api_token`: personal API tokens (only the SHA-256 is stored) |
| `09-ai-settings.sql` | `ai_settings`: the AI configuration the admin page saves. Its API keys are kept per provider and encrypted when the API runs with `HOWLX_SECRET_KEY` ([api/Readme.md](../../api/Readme.md#keys-entered-on-the-settings-page)) |

## Demo login

```text
demo@howlx.local / demo1234
```

Seeded as an **administrator**, for **local development only**: never run this
seed against a database a real deployment uses. Auth is not bypassed and should not be: every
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
| `companies` | **No consumer in the current code.** Its only one, `web/src/app/api/callAnalysis/route.ts:38`, INNER JOINed it (the schema defines `company`, singular) and was deleted when the authorization holes were closed | A view over `company`, now orphaned |
| `get_transcript_by_call_id(int)` | `fetch_transcripts` in `api/app/services/rag.py`, as a scalar over a bound `int[]` | Returns `calls.diarized_transcript` as TEXT — `_decode_transcript` takes the string branch and JSON-parses it, tolerating a legacy `"TRANSCRIPT: "` prefix |
| `get_calls_by_range_v3(int, date, text)` | `web/src/app/smartRecom/services/feedbackManagerService.ts` | Returns the twelve columns that service maps, over a **two-period** window — `generateFeedbackMetrics` splits the same result set at `currentStart` to compute deltas |

The two functions are exercised end to end against the seeded data: Deep
Analysis and the Feedback Manager (current/previous/deltas) both return real
rows. The `companies` view is kept because dropping a reconstructed object is
harder to undo than leaving it, but nothing reads it any more.

## Schema drift

`03-schema-drift.sql` fixes where that dumped schema had fallen behind
`web/prisma/schema.prisma` — `calls.name` and `calls.diarized_transcript` were
missing, and `calls.risk_words` was `TEXT` where Prisma expects `String[]`.
Prisma is the source of truth because it is what the running code is generated
against.

Note `satisfaction` is on a **0-10** scale: `web/src/app/api/callLogs/route.ts`
classifies a call as Positive at `>= 7`.
