# HOWLX — Repo Analysis

> **HISTORICAL — 2026-08-13, written against the import commit, before the AI
> refactor.** Kept as the record of what was found on arrival. Every AI-module
> path it cites (`main.py:363-389`, `secure_prompts.py`, `rag_chat.py`,
> `ai_providers.py`, `embeddings/embeddings.py`) refers to a file the refactor
> deleted, and its §5 "AI modules cleanup plan" is a completed to-do list rather
> than a description of the code.
>
> For the AI layer as it stands, read [AI-ARCHITECTURE.md](AI-ARCHITECTURE.md);
> for what happened to the cloud dependencies, [MIGRATION.md](MIGRATION.md).
>
> One correction to its own framing: the "27 verified boot blockers" figure
> quoted elsewhere is wrong. §3 lists 27 items across three tiers, of which 4
> (B1–B4) are boot blockers, 10 are runtime-major and 13 are minor.

## 1. What HOWLX is

A call-intelligence platform for a consulting firm's customer-service org. A consultant uploads or records a customer call; the system transcribes it with speaker diarization, then generates a structured report — summary, coaching feedback, key topics, emotions, sentiment, risk words, a 0–5 rating and a category. Reports are saved against a client, company and consultant, so the platform accumulates a searchable history powering call logs, satisfaction dashboards and cross-call analytics. On top of that history sit three AI tools: a per-client pre-call briefing, a per-consultant performance coach with period-over-period deltas, and a RAG Q&A that answers free-form questions across selected calls with quoted, cited transcript segments. Access is role-scoped: consultants see their own calls, supervisors see their supervisees, administrators see everything.

Built as a Tec de Monterrey capstone with NEORIS Digital Consulting as industry partner (`web/README.md:5`), against a formal requirements doc of 15 numbered functional requirements (RF001–RF015). That document, and the rest of the course deliverables this file cited, are not published with the repository — they are the team's coursework and carry six people's names.

### Feature list

| Feature | Where |
|---|---|
| Upload or record a call; recorder mixes mic + system/tab audio via Web Audio `createMediaStreamDestination()` | `web/src/app/_components/main/recording.tsx:38-60` |
| Speaker-diarized transcription (SPEAKER_00/01), then a second LLM pass renaming them to Agent/Customer | `api/app/main.py:363-389`, `api/app/secure_prompts.py:234-258,297-328` |
| Structured report (feedback, keyTopics, emotions, sentiment, outcome, riskWords, summary, rating, category), schema-validated with fallbacks | `api/app/secure_prompts.py:42-70,260-295` |
| Per-call AI chat assistant grounded in that call's report + transcript | `web/src/app/_components/main/panels/aiAssistant.tsx:39-70`, `web/src/app/utils/generateContext.ts` |
| Assign company/client and persist the call, diarized transcript as JSON | `web/src/app/_components/main/panels/reportDisplay.tsx:152-187` |
| PDF export of report or full transcript (html2pdf) | `reportDisplay.tsx:190-253` |
| Call Logs: stat cards + filterable/sortable/paginated table + detail modal | `web/src/app/(pages)/logs/page.tsx`, `_components/logs/*` |
| Role-scoped visibility (three SQL variants off one endpoint) | `web/src/app/api/callLogs/route.ts:44-57`, `web/src/app/api/roles/utils.ts:26-42` |
| Admin role management + supervisor→consultant assignment | `web/src/app/(pages)/roles/page.tsx`, `api/roleManagement/*` |
| Client/company CRUD with two-pane browser | `web/src/app/(pages)/clients/page.tsx`, tRPC `company.ts` / `companyClient.ts` |
| Analytics dashboard (Looker Studio iframe) + admin-only survey results tab | `web/src/app/_components/dashboard/dashboardClientView.tsx:47-51` |
| Google Forms → `client_feedback` import via Sheets service account | `web/src/scripts/formspostgre.ts`, `api/importData/route.ts` |
| AI Tools hub (`/SCD`) — Client Insight, Feedback Manager, Deep Analysis | `web/src/app/(pages)/SCD/page.tsx:20-48,145-151` |
| Deep Analysis RAG: pick calls, ask a question, get an answer with per-source relevance and exact speaker lines | `_components/SCD/DeepAnalisis/DAContainer.tsx:205-244`, `ragResponsePannel.tsx` |
| Client Insight: fuzzy-match a client name in chat → pre-call briefing (summary, dominant emotion, top-3 topics, recommendation) | `smartRecom/services/conversationalClientResolver.ts:24-66`, `clientInsightService.ts:51-94` |
| Feedback Manager: day/week/month consultant metrics with deltas, charts, top-5 clients, AI-written coaching summary | `web/src/app/(pages)/testFM/page.tsx`, `feedbackManagerService.ts:102-144`, `aiSummaryService.ts` |
| Admin AI settings: switch provider/model/key/base URL/temperature/max tokens at runtime, with a test-connection probe | `web/src/app/_components/settings/AIProviderSettings.tsx`, `api/app/main.py:156-208` |
| Entra ID SSO **or** email/password credentials (bcrypt) | `web/src/server/auth/config.ts:39-80`, `server/api/routers/signup.ts` |
| Separate JWT REST surface `/api/app/*` for a SwiftUI iOS client | `web/src/app/api/app/**`, `web/src/app/controllers/sessionController.ts` |

### Architecture — web/

Next.js 15 App Router on the T3 stack (React 18, TS, Tailwind, Prisma 5, tRPC v11, next-auth v5 beta); package name is `howl` (`web/package.json:2`). Routes live under `src/app/(pages)/`. The nav exposes only Dashboard, Llamadas, Logs, AI Tools (`web/src/app/utils/routes.ts`); Clientes / Gestión de Roles / AI settings hide behind an admin-gated dropdown (`_components/nav/navDropDown.tsx:140-182`).

Unusually, there are **three parallel server-side data paths**, not one:

1. **tRPC** — routers in `src/server/api/routers/` (post, signup, feedback, company, companyClient, calls, user, consultant) plus four in `src/app/smartRecom/routers/` (chatTest, clientInsight, clientResolver, feedbackManager), merged at `src/server/api/root.ts:21-34`, talking to Postgres through Prisma.
2. **REST Route Handlers** — `src/app/api/**` (callLogs, callAnalysis, consultantCalls, supervision, roles, roleManagement/*, importData, ask) which bypass Prisma entirely and issue raw SQL through a separate `pg` Pool in `src/lib/database.ts:14-23`.
3. **`/api/app/**` JWT surface** for the iOS client, backed by singleton controllers in `src/app/controllers/`.

Auth is next-auth v5 with the Prisma adapter, JWT session strategy, two providers (`web/src/server/auth/config.ts:35-80`). Env vars are schema-validated at build time by `@t3-oss/env-nextjs` (`web/src/env.js`). Authorization is not middleware-based — each page/handler calls `auth()` then `getUserRoleFromDb()`, deriving the role from the `administration` and `supervision` join tables.

### Architecture — api/

A FastAPI service whose entire HTTP surface is one 613-line module, `api/app/main.py`: `POST /upload`, `POST /chat`, `POST /rag_chat` plus the async pair `/rag_chat/start` + `/rag_chat/status/{id}`, `GET/POST /settings`, `/providers`, `/test_provider`, `/settings_ui`, `/rag`, `/rag_polling`, `/health`, `/testdb`, `/`.

The best-designed layer is `ai_providers.py`: an abstract `AIProviderInterface` with `generate_text` / `generate_chat` / `transcribe_audio` / `supports_audio`, implemented six times (Gemini, OpenAI, Claude, Ollama, LM Studio, generic OpenAI-compatible), behind `AIProviderFactory` (`ai_providers.py:636-662`). Provider selection is global mutable state — a `RuntimeSettings` pydantic model (`main.py:94-126`) that `POST /settings` rewrites and `get_ai_provider()` lazily rebuilds against (`main.py:131-152`).

`secure_prompts.py` wraps that provider in a `SecurePromptManager` owning three hardened system prompts, regex-sanitizing transcript input, capping at 50k chars, and validating every LLM response through Pydantic models with deterministic fallbacks.

Persistence is split three ways: analysis results cached as JSON files in `transcript_storage/` (`temp_storage.py:75`), production call data read from Postgres over asyncpg (`db.py`), and vectors nominally in a Pinecone index named `"howl"` (`embeddings/embeddings.py:156-157`). `rag_chat.py` fetches transcripts via a Postgres stored function, chunks 3 segments at a time, embeds with `intfloat/e5-small-v2`, ranks with sklearn cosine similarity, and prompts Gemini with the top-5 chunks.

### Data flow

**Analysis.** The browser POSTs the multipart file *directly* to the Python service, bypassing Next entirely — `fetch("https://howlx.adriangaona.dev/upload")` at `web/src/app/(pages)/main/page.tsx:88`. FastAPI `/upload` (`main.py:325`) writes a temp file, extracts date/duration via mutagen → `wave` → `ffprobe` fallbacks (`main.py:242-300`), transcribes (`main.py:368`), remaps speakers (`382-389`), generates the report (`392`), backfills `riskWords` by keyword scan (`395-400`), classifies the category (`403`), writes `transcript_storage/transcript_<uuid>.json` and returns a payload shaped exactly like the frontend's `FileData`. The browser mirrors the last 10 into `sessionStorage` (`main/page.tsx:38-49`) — **nothing is durable until** the user picks a company/client and fires `calls.createCall` (`reportDisplay.tsx:152-187`).

**Read-back.** `/logs` → `GET /api/callLogs`, which does *not* use Prisma: `auth()`, resolve `consultant.id`, check `administration`/`supervision`, pick one of three SQL variants, return via the raw `pg` pool (`callLogs/route.ts:11-57`).

**RAG.** `DAContainer.tsx:225` POSTs `{question, call_ids}` straight to Python. `rag_chat.get_transcripts_from_db` calls the Postgres function `get_transcript_by_call_id(<id>)` (`rag_chat.py:75`), normalizes segments (`84-114`), chunks 3-at-a-time keeping raw segments for attribution (`133-172`), embeds everything on the fly and ranks with sklearn (`258-288`) — **Pinecone is initialized but never queried on this path**. Top-5 chunks become Gemini context (`328-339`); each source carries `call_id`, a formatted excerpt, raw segments and a score (`347-365`).

**Side paths.** The per-call chat assistant never touches Python — it builds a Spanish context locally (`utils/generateContext.ts`) and posts to `/api/ask`, which forwards to DeepSeek R1 via OpenRouter (`api/ask/route.ts:6-36`). Client Insight goes tRPC → Gemini name extraction → Fuse.js fuzzy match → Prisma → four parallel Gemini calls (`clientInsightService.ts:64-81`). Feedback Manager goes tRPC → stored procedure `get_calls_by_range_v3` → in-process aggregation → optional Gemini narration.

### What's genuinely good (portfolio material)

- **Pluggable LLM provider layer** — six implementations behind a factory, swappable at runtime with no restart, plus a `/test_provider` probe and a 489-line admin UI (`ai_providers.py:27-662`, `main.py:131-208`, `AIProviderSettings.tsx`). Strongest engineering in the repo.
- **Prompt-injection hardening** in `SecurePromptManager` — explicit SECURITY RULES in every system prompt, transcript scrubbing (`secure_prompts.py:189-209`), 50k cap, Pydantic-validated responses with deterministic fallbacks (`234-351`). The team's security-testing deliverable covered it; that document is not published here.
- **Async RAG with request tracking** — `/rag_chat/start` returns a UUID immediately, BackgroundTask runs the pipeline, `/rag_chat/status/{id}` reports state, tracker self-cleans at 24h (`request_tracker.py:35-171`, `main.py:523-554`).
- **RAG answers carry real attribution** — each source keeps its original speaker-labeled segments and a score (`rag_chat.py:174-199, 347-365`).
- **RBAC derived from graph tables** (`administration`, `supervision`) instead of a role column, so effective role is computed per request (`roles/utils.ts:4-46`, `schema.prisma:179-186`).
- **Dual-source in-browser recorder** (`recording.tsx:38-60`).
- **Three-tier metadata fallback** — mutagen → `wave` → `ffprobe` (`main.py:242-300`).
- **Real test + CI presence** — 12 pytest modules (~2,000 lines) under `api/tests/`, Cypress e2e + Jest under `web/tests/`, wired into `web/.github/workflows/ci.yml` and `api/.github/workflows/cicd.yml`.
- **Real documentation assets** — a requirements spec (RF001–RF015 mapped to sprints, 6 non-functional, user stories, acceptance criteria), planning, lessons-learned, acceptance-test and security-test deliverables, and `web/docs/architecture/Diagram.png` (proper deployment diagram). Only the diagram is published; the deliverables are unpublished coursework.

---

## 2. What you need to get yourself

| Env var | Service | What breaks without it | How to get it | Cost | Avoidable? |
|---|---|---|---|---|---|
| `GEMINI_API_KEY` | Google AI Studio | **Everything AI.** Seeds the default runtime provider (`main.py:124`, model `gemini-1.5-flash`) driving `/upload` transcription+diarization, speaker ID, report generation, `/chat`, `/rag_chat`. Also the SmartRecom insight services (`smartRecom/services/aiService.ts:10`). Required by `env.js:22`, so the web app won't boot without *some* value. | https://aistudio.google.com/app/apikey — "Create API key", any Google account, no card | Free tier (rate-limited) | **No** — this is the one key you must supply. Ollama/LM Studio providers exist (`ai_providers.py:19-25`, defaults `:423`/`:502`) and `secure_prompts.py:102` waives the key check for ollama, but **only Google implements audio** and WhisperX is fully commented out (`transcription_module.py`; `main.py:371` raises 501), so `/upload` transcription needs Gemini. |
| `OPENAI_API_KEY` | **Not OpenAI — OpenRouter.** `api/ask/route.ts:7-8` builds `new OpenAI({apiKey, baseURL: "https://openrouter.ai/api/v1"})` and calls `deepseek/deepseek-r1:free` (`:35`) | Required `z.string()` at `env.js:21`, so its absence **blocks app boot**. Functionally it only powers the per-call AI Assistant panel on `/main`. | https://openrouter.ai/keys (free, `:free` models) — a real `sk-...` key will 401 | Free on OpenRouter | **Yes** — make `env.js:21` `.optional()` and let `/api/ask` 503 when unset. Rename to `OPENROUTER_API_KEY` during the refactor. |
| `AUTH_SECRET` | Self-issued (Auth.js) | Signs the JWT session (`config.ts:37`). Required when `NODE_ENV=production` (`env.js:10-13`) — which `next start` sets. | `openssl rand -base64 32` | Free | N/A — generate one. |
| `JWT_SECRET` | Self-issued (`jsonwebtoken`) | Only the `/api/app/*` iOS surface (`login/route.ts:27`, `verify/route.ts:13`, `sessionController.ts:30`). `.optional()` in `env.js:23`, so it won't block boot. | `openssl rand -base64 32` | Free | N/A — generate one. Note this is a *second, parallel* auth system next to next-auth. |
| `DATABASE_URL` | PostgreSQL (was Aiven, `web/README.md:50`) | Prisma datasource → next-auth adapter, User/Account/Session, credentials login. Required `z.string().url()` at `env.js:20`. | Local Postgres container. CI already shows the form: `postgresql://test:test@localhost:5433/testdb` (`ci.yml:70`) | Free locally | Already local-friendly. |
| `DB_HOST/PORT/USER/PASSWORD/NAME` | The **same** Postgres, via a second raw pool | 11 web route files + the FastAPI asyncpg pool. Undeclared in `env.js`, so validation passes while they're all undefined. | Same container, decomposed. Note the Aiven-ish default `|| 18510` at `lib/database.ts:18`. | Free locally | Works, but **two code edits are mandatory** — see §3 (forced SSL on both sides). |
| `AUTH_MICROSOFT_ENTRA_ID_ID` | Microsoft Entra ID app registration | **Hard boot failure.** Bare `z.string()` at `env.js:17`; `emptyStringAsUndefined:true` (`env.js:72`) means `""` doesn't satisfy it. Used at `config.ts:42`. | portal.azure.com → Entra ID → App registrations → New registration | Free (needs an Azure account) | **Yes** — delete `MicrosoftEntraID({...})` at `config.ts:41-45` + the import at `:3`, and `env.js:17-19`/`51-53`. The replacement already exists: `CredentialsProvider` + bcrypt at `config.ts:47-80`. |
| `AUTH_MICROSOFT_ENTRA_ID_SECRET` | Same app registration | Same hard boot failure (`env.js:18`) | Azure → Certificates & secrets → New client secret (Value shown once, expires 6–24 months) | Free | **Yes** — same edit. The expiry alone argues for deleting it in a portfolio demo. |
| `AUTH_MICROSOFT_ENTRA_ID_ISSUER` | Tenant OIDC issuer URL | Same hard boot failure (`env.js:19`) | `https://login.microsoftonline.com/<TENANT_ID>/v2.0` | Free | **Yes** — same edit. Also delete the dead commented `AZURE_AD_*` predecessors at `env.js:14-16`/`48-50`. |
| `GOOGLE_CLIENT_EMAIL` / `GOOGLE_PRIVATE_KEY` | Google Cloud service account + Sheets API v4 | Only `/api/importData` — pulls survey rows from a hardcoded sheet into `client_feedback`. Throws "Missing GOOGLE_CLIENT_EMAIL..." (`formspostgre.ts:15`). Not in `env.js`, so it can't block boot. | GCP → enable Sheets API → service account → JSON key | Free | **Yes, and it must be.** The spreadsheet id (`formspostgre.ts:5`) belongs to the original NEORIS project — **a fresh service account still can't read it**, so this credential is unobtainable in practice. Replace the Sheets fetch with a CSV seed feeding the same INSERT at `formspostgre.ts:54-72`, or delete the route + `googleapis` dep. |
| `PINECONE_KEY` | Pinecone, index hardcoded `"howl"` | `Embeddings.__init__` raises before the model even loads (`embeddings.py:151-154`), so `/rag_chat` fails. **But nothing reads from Pinecone** — `perform_semantic_search` re-embeds and ranks with sklearn (`rag_chat.py:258-288`), and the code's own comment at `:263-264` admits it. `save_embedding`/`query` have no callers. | app.pinecone.io → API keys, then a serverless index named `howl`, dim 384 | Free Starter tier | **Yes — cheapest deletion in the repo.** Remove `embeddings.py:151-158` + the import at `:128` and RAG works unchanged. |
| `HF_TOKEN` | Hugging Face Hub | Nothing today. `rag_chat.py:40-45` logs in at import *if set*, warns otherwise. `intfloat/e5-small-v2` and the MiniLM fallbacks are all public. | huggingface.co/settings/tokens → Read | Free | **Yes — genuinely optional.** Better than a token: bake the model into the image at build time (see §4.5). Only needed if pyannote/WhisperX is ever revived. |
| OCI config + `oci_api_key.pem` (mounted, no env var) | Oracle Cloud AI Language | **Nothing.** There is no `import oci` anywhere under `api/app` (verified). Sentiment is hardcoded — `main.py:413-414` writes `oci_emotion="N/A", oci_aspects=[]`, read back at `:454`/`:466`. Live references are the compose mount, the dependency, the docs and the test mocks. | cloud.oracle.com — **requires a credit card** for signup | Always-Free allowance, but heaviest onboarding friction in the repo | **Yes — delete outright.** Remove the mount (`docker-compose.yml:15`), `oci` from `requirements2.txt:8` and `requirements.txt:19-20`, the two autouse fixtures at `conftest.py:24-44` (removing the dep without these breaks the *entire* test suite), and `Readme.md:33-53`. |
| `fullchain.pem` / `key.pem` (build-time COPY) | Let's Encrypt (deployed at howlx.adriangaona.dev) | **Docker build fails immediately.** `api/app/Dockerfile:36-37` COPYs both unconditionally; they're gitignored (`api/.gitignore:43-46`) and don't exist. | certbot, for a real deploy | Free | **Yes** — the plain-HTTP path is already written and commented out (`Dockerfile:41`, `:48`; compose line 12). |
| `SITE_URL` / `SITE_NAME` | OpenRouter attribution headers | Nothing — both default to `''` | Self-chosen strings | Free | **Yes** — they vanish when `openR+oldstuff/` is deleted. |
| `DOCKERHUB_USERNAME` / `DOCKERHUB_TOKEN` | Docker Hub (CI only) | Never read by app code. But `api/docker-compose.yml:4` pins `image: a00835462/howl_ai:v0.6` — someone else's namespace. | hub.docker.com | Free | **Yes** — drop the `image:` line so compose always builds locally. |

### Minimum viable set to boot locally

**Exactly one external key: `GEMINI_API_KEY`.** Everything else is self-generated or local.

```
web/.env
  DATABASE_URL=postgresql://howl:howl@localhost:5432/howl
  DB_HOST=localhost  DB_PORT=5432  DB_USER=howl  DB_PASSWORD=howl  DB_NAME=howl
  AUTH_SECRET=<openssl rand -base64 32>
  JWT_SECRET=<openssl rand -base64 32>
  GEMINI_API_KEY=<your key>
  OPENAI_API_KEY=<optional; only /api/ask via OpenRouter>
api/.env
  GEMINI_API_KEY=<same key>
  DB_HOST=db DB_PORT=5432 DB_USER=howl DB_PASSWORD=howl DB_NAME=howl
```

Not needed at all: the three `AUTH_MICROSOFT_ENTRA_ID_*`, `GOOGLE_CLIENT_EMAIL`/`GOOGLE_PRIVATE_KEY`, `PINECONE_KEY`, `HF_TOKEN`, the whole `.oci/` folder, the TLS certs, `DOCKERHUB_*`.

**But env values alone are not enough** — §3 lists the code edits that must accompany them. And note that no `.env` or `.env.example` exists in either `web/` or `api/`; the only machine-readable record of required vars is `web/.github/workflows/ci.yml:14-27` and `api/.github/workflows/cicd.yml:38-39`. Writing both `.env.example` files is part of the dockerization work.

---

## 3. What breaks right now

Everything below was **adversarially verified** — a second pass re-read the cited lines, attempted to refute each claim, and corrected severities. Refuted claims were dropped. Several severities were downgraded from the original analysts' ratings because the failure is runtime, not build/boot; those downgrades are noted.

### 3.1 Blockers — the build or boot stops cold

| # | What | File:line | Fix |
|---|---|---|---|
| B1 | **Dockerfile COPYs TLS certs that don't exist.** `COPY fullchain.pem /app/fullchain.pem` and `COPY key.pem /app/key.pem` are live instructions (the `#Uncomment below to use https` comment on line 35 is stale). A repo-wide `find -name '*.pem'` returns nothing; `api/.gitignore:43,44,46` deliberately excludes them. Build dies with `failed to compute cache key: "/fullchain.pem": not found`. Worse than a build failure: `docker-compose.yml:14` bind-mounts `./app:/app`, so even pulling the prebuilt image yields a cert-less `/app` and `Dockerfile:45`'s TLS CMD crashes at startup. | `api/app/Dockerfile:36-37` | Drop 36-38 and 45; un-comment the already-written `EXPOSE 8000` (`:41`) and plain-HTTP CMD (`:48`); swap compose `443:443` for the commented `8000:8000` (`docker-compose.yml:11-12`). |
| B2 | **`env_file: .env` declared, no `.env` exists.** No `.env` anywhere in the howlx tree (`api/.gitignore:5` ignores it, no `.env.example` either). Empirically reproduced on Docker 29.5.3 / Compose 5.1.4: `docker compose config` exits 1 with `env file ...\api\.env not found`; `docker compose up` creates zero containers. **Correction to the original title:** plain `docker compose build` *succeeds* on Compose v5 — it's `up` that dies, which is the command `api/Readme.md:16` tells you to run. `Readme.md:57-68` documents only `GEMINI_API_KEY` while the code reads eight vars. | `api/docker-compose.yml:19-20` | Commit `api/.env.example` with all eight, plus a `cp .env.example .env` step (or `env_file: [{path: .env, required: false}]`). Note `api/.gitignore:17` `.env.*` would swallow the example — add `!.env.example`. |
| B3 | **No Dockerfile and no `.dockerignore` for `web/` at all.** Verified four ways (`ls -a`, `find -iname`, `git ls-files`, `git log --all -- "**/Dockerfile*"` → only the import commit `7fc1d0f`); a web Dockerfile has never existed in history. `web/docker-compose.yml` is 16 lines defining one service — `test-db`, postgres:15, testdb, `5433:5432` — with no web service, no volume, no init.sql mount, and an obsolete `version: '3.8'` on line 1. No root compose wires web+api+db. **Two corrections to the original claim:** it is *not* a Cypress fixture (CI declares its own `services: postgres` at `ci.yml:52-65` and never reads this file), and `web/start-database.sh:54-60` does give a non-compose local DB path — but it pulls unpinned `docker.io/postgres`, has no pgvector, and never applies `web/init.sql`. `web/init.sql` is itself orphaned: a repo-wide grep for "init.sql" returns zero references. | `web/docker-compose.yml:4` | Write `web/Dockerfile` (multi-stage node:20 → `prisma generate` → `next build` → standalone runtime), `web/.dockerignore` (**mandatory** — `web/.next` is 839 MB and host-built Windows-native binaries would poison a Linux image), and a root `docker-compose.yml` with db + web + api. |
| B4 | **`env.js` hard-fails on 7 required vars, three of them Entra.** Reproduced by installing the pinned `@t3-oss/env-nextjs@0.10.1` + `zod@3` and importing the real `env.js`: empty env throws listing exactly `AUTH_SECRET, AUTH_MICROSOFT_ENTRA_ID_ID, AUTH_MICROSOFT_ENTRA_ID_SECRET, AUTH_MICROSOFT_ENTRA_ID_ISSUER, DATABASE_URL, OPENAI_API_KEY, GEMINI_API_KEY`. `next.config.js:5` does `import "./src/env.js"`, so this runs before any build work. **Worse than originally claimed:** with `NODE_ENV=development` it still throws on 6 keys, so `npm run dev` is equally dead. `SKIP_ENV_VALIDATION` exists (`env.js:67`) but nothing sets it, and even with it set the failure relocates to `config.ts:41-45`. The repo's own `.env.example:60-68` says "Leave blank to sign in with the local email + password provider instead" — that's false, because `emptyStringAsUndefined:true` (`env.js:72`) converts `""` to missing. `.env.example:41-43` also labels `OPENAI_API_KEY` optional while `env.js:21` requires it. | `web/src/env.js:17` | Make the three Entra vars `.optional()` in the `server` block; make `OPENAI_API_KEY` `.optional()`; add `AUTH_TRUST_HOST` and a client-block `NEXT_PUBLIC_API_URL` / server `API_BASE_URL`. Do **not** rely on `SKIP_ENV_VALIDATION` as the fix — it hides every real misconfiguration. |

### 3.2 Major — builds and boots fine, then breaks at runtime

| # | What | File:line | Fix |
|---|---|---|---|
| M1 | **`db.py` hardcodes `ssl='require'`** — verbatim `ssl='require'  # Or use ssl=False for local dev`, where the "ssl=False" is a comment that never executes. asyncpg does *not* downgrade on `require` (only `prefer` does), so a stock Postgres with `ssl=off` raises `ConnectionError: server does not support SSL, but SSL was required`. `get_pool()` is awaited at `db.py:23` *outside* the try/except at `:25-30`, so it isn't even caught by the error logger. `/testdb` (`main.py:563-566`) 500s uncaught. **Nuance:** RAG *doesn't* hard-fail here — `rag_chat.py:124-127` logs and returns empty, so RAG silently degrades to zero transcripts. Also with `DB_HOST` unset asyncpg fails on a nonexistent unix socket *before* SSL negotiation, so these are sequential, not compounding. | `api/app/db.py:18` | `ssl = os.getenv("DB_SSL","disable") != "disable"`, or accept a full `DATABASE_URL`. Give host/user/database real defaults (port already defaults to 5432 at `:14`). |
| M2 | **`web/src/lib/database.ts` forces SSL and defaults to an Aiven port.** `new Pool({host: DB_HOST, ..., port: Number(DB_PORT) \|\| 18510, ssl: {rejectUnauthorized:false}})` — the `ssl` block at `:19-21` is unconditional. None of the five `DB_*` vars is declared in `env.js`, so t3-env validates green while all are undefined. **Both failure modes empirically reproduced** with the pinned `pg@8.14.1` against a real `postgres:16`: (a) `DB_*` unset → dials 18510 → `ECONNREFUSED`; (b) `DB_*` correct → `The server does not support SSL connections`; **control** with only the `ssl` option deleted → `CONNECTED`. That isolates lines 19-21 as the sole cause. **Blast radius is larger than first reported: 11 route files, not 9** — `api/roles/route.ts:3` and `api/roleManagement/authorization/route.ts:3` reach `query` transitively via `getUserRoleFromDb`, and `roles/utils.ts:43-46` swallows the error and returns `null`, so those degrade to a misleading 403 "Acceso denegado. Solo administradores…" rather than a 500. *Downgraded blocker→major: `new Pool()` is lazy, every call site is inside a try/catch request handler, so build and boot both succeed.* | `web/src/lib/database.ts:13` | `new Pool({ connectionString: env.DATABASE_URL })` with `ssl: process.env.DB_SSL === 'true' ? {rejectUnauthorized:false} : false`. Long term, migrate the 11 raw-SQL call sites to Prisma and delete this file. |
| M3 | **`Embeddings.__init__` hard-requires `PINECONE_KEY`** before the model loads (`# Initialize Pinecone first (faster operation)` at `:150`), with the index name `"howl"` hardcoded and no env override. Yet `perform_semantic_search` (`rag_chat.py:231-288`) never queries Pinecone — `:264` literally comments "In a real implementation, we would use a vector database like Pinecone" and `:268` does sklearn cosine. `save_embedding`/`save_embeddings`/`query`/`parse_results`/`health_check` have zero live callers. Surfaces as a **200** carrying `{"answer": "An error occurred while processing your question: PINECONE_KEY environment variable is required"}` (swallowed at `rag_chat.py:414`, endpoint `main.py:503-518`). **A dummy key is not a workaround**: `requirements4.txt:1` pins bare `pinecone` (v3+ SDK), where `pc.Index("howl")` without `host=` does a live describe_index call. | `api/app/embeddings/embeddings.py:151` | Delete `:151-158` and the `from pinecone import Pinecone` at `:128`, or gate on `VECTOR_BACKEND == "pinecone"` defaulting to `memory`. Drop `pinecone` from `requirements4.txt:1`. |
| M4 | **Six hardcoded `https://howlx.adriangaona.dev` URLs with no env override.** `main/page.tsx:88` (upload), `DAContainer.tsx:225` (rag_chat), `AIProviderSettings.tsx:115/181/226` (settings, test_provider, settings), `api/app/calls/analyzeCall/route.ts:43` (upload). Dead comments left behind at `main/page.tsx:86` (`// http://localhost:443/upload`) and `analyzeCall/route.ts:44`. `env.js` has an **entirely empty `client: {}` block** (`:35-40`), so there is no `NEXT_PUBLIC_*` channel at all; `next.config.js` is `const config = {};` with no rewrites. The local FastAPI already serves every one of these routes (`main.py:325, 503, 156, 175, 192`) — it's ready and merely unreachable. Consequence: a clean local run silently ships uploaded call audio and RAG questions to the public internet host, and every AI feature dies the day that deployment goes away. *Downgraded blocker→major: all six are caught at runtime (alerts, `setError`, a 500 JSON), nothing stops build or boot.* | `web/src/app/(pages)/main/page.tsx:88` | See §4.4 — a Next rewrite (`/ai/:path*` → `AI_API_URL`) beats `NEXT_PUBLIC_API_URL`, because three of the six are `'use client'` and the compose service name won't resolve in a browser. |
| M5 | **next-auth throws `UntrustedHost` on every auth request under `next start`.** `authConfig` (`config.ts:35-115`) contains only `session`/`providers`/`adapter`/`callbacks` — no `trustHost`, commented or otherwise. A repo-wide grep for `trustHost\|AUTH_TRUST_HOST\|AUTH_URL\|NEXTAUTH_URL` returns **zero hits**. Verified against the locked versions (`package-lock.json:14618` pins next-auth 5.0.0-beta.25; the effective core is the nested `@auth/core` 0.37.2): `@auth/core/lib/utils/env.js:40` computes `trustHost ??= !!(AUTH_URL ?? AUTH_TRUST_HOST ?? VERCEL ?? CF_PAGES ?? NODE_ENV !== "production")`; `assert.js:56` returns `UntrustedHost`; `index.js:87-88` emits the 500 `{"message":"There was a problem with the server configuration..."}`. Invisible until you containerize — the deployed app was on Vercel (`VERCEL` makes it true) and CI runs e2e against `next dev`. **Blast radius is nastier than "login is impossible":** `next-auth/lib/index.js:91` doesn't status-check, so server-side `auth()` returns that truthy `{message: ...}` object instead of a session; at `web/src/server/api/trpc.ts:30` it lands in the tRPC context with `session.user` undefined, so every protected procedure reads as unauthenticated and any `session.user.id` access TypeErrors. *Downgraded blocker→major: build succeeds, `next start` boots and listens; it's a request-time 500.* Accidental escape hatch: `.env.example:94` ships `NODE_ENV=development`, and if compose passes it as real process env, trustHost flips true. | `web/src/server/auth/config.ts:35` | Add `trustHost: true,` next to `session:` at `:36`. Prefer the in-code form over `AUTH_TRUST_HOST` — it can't be forgotten in a compose file. |
| M6 | **A fresh DB has no consultant/administration rows and no code path to create them.** `signup.ts:31-33` creates only a `User`. `authConfig` has no `signIn` callback and no `events` block, so nothing bootstraps on first login. `roles/utils.ts:9-17` runs `SELECT id FROM consultant WHERE user_id = $1`, returns null, and `roles/route.ts:28-30` returns 404 `{"error":"No se pudo determinar el rol del usuario"}`; `sessionController.ts:47-62` leaves `role = "user"`. A repo-wide grep for `INSERT INTO consultant\|consultant.create\|consultant.upsert` returns **exactly one hit** — `roleManagement/access/route.ts:84` — gated at `:23` on the caller already being administrator, with `/roles` gated identically at `roles/page.tsx:30,:56`. A genuine closed loop. No seed exists: `init.sql` is 252 lines of DDL with zero INSERTs, `package.json` has no top-level `prisma` key, `web/prisma/` has only schema + 2 migrations. **Refinement:** "locked out of dashboard" is overstated — `/roles` and `/ai` hard-block, `/logs` renders an error (`callLogsTable.tsx:46-50`), but `/dashboard` still renders the Looker iframe because `dashboardClientView.tsx:14-20` calls `fetchRole()` with no try/catch, so `userRole` stays null and `isAdmin` false. | `web/src/server/api/routers/signup.ts:31` | Add `prisma/seed.ts` registered via `"prisma": {"seed": "tsx prisma/seed.ts"}`: demo User (bcrypt), matching consultant, an `administration` row making them admin, plus company/client/calls rows so logs and dashboard render. Wire into the Docker entrypoint. |
| M7 | **Role assignment hardcodes `administrated_id = 22`.** `INSERT INTO administration (administrator_id, administrated_id) VALUES ($1, $2)', [consultantId!, 22] // Asignamos el administrated_id por defecto como 22`, mirrored by the DELETE at `:93`. `22` is a consultant PK from the original production DB. The FK is real and non-deferrable (`init.sql:218`, `schema.prisma:83`), `consultant.id` is `SERIAL` from 1 (`init.sql:145-154`), and the entire 252-line init.sql has zero INSERT/COPY/setval — so 22 can never exist locally. Only admin-granting path in the repo. **Two mechanism corrections:** (a) there is no real transaction — `database.ts:32-45` does connect→query→release per call, so `BEGIN` (`:42`), the INSERTs and `ROLLBACK` (`:145`) run on arbitrary pooled connections; the ROLLBACK no-ops with a warning and the orphan consultant row from `:83-86` **persists**. (b) Ordering: on a virgin DB the first call gets 403 from `:23`, not 500; the FK 500 appears the moment you bootstrap an admin by hand, at which point ids are 1,2,3… and still never 22. | `web/src/app/api/roleManagement/access/route.ts:103` | Replace `22` with the target consultant id, or make it self-referential like the supervisor branch at `:116` (`VALUES ($1,$1)`). Seeding the initial administrator row directly is the reliable local fix. |
| M8 | **`sentence-transformers` pulls the full CUDA torch stack.** `requirements3.txt:7` is a bare unpinned `sentence-transformers`, appended to an otherwise pytest-only file, installed into the runtime image at `Dockerfile:22-23` on `python:3.12-slim`. On linux/amd64 (the owner's Docker Desktop target) pip takes the default PyPI torch wheel and its `nvidia-cu12-*` chain — multi-GB download, image in the 5–8 GB range — for a project that pins `device='cpu'` (`embeddings.py:184`, again in the fallback at `:217`). No mitigation exists: no CPU index-url, no torch pin, no constraints file. Can't just be dropped: `from sentence_transformers import SentenceTransformer` at `embeddings.py:127` is module-level on the boot path `main.py:30 → rag_chat.py:18 → embeddings`. Today the multi-GB install is paid in full and then discarded when B1 kills the build. | `api/app/requirements3.txt:7` | `RUN pip install --no-cache-dir torch --index-url https://download.pytorch.org/whl/cpu` before the requirements step; pin `sentence-transformers`. Also declare `scikit-learn` (`rag_chat.py:266`) and `huggingface-hub` (`rag_chat.py:37`) explicitly — both are live imports satisfied only transitively today. |
| M9 | **Model download happens on the first RAG request, not at build.** `_load_model_with_retry` runs inside `Embeddings()`, constructed lazily per request via `initialize_embeddings_model()` (`rag_chat.py:205-211`) from `async def rag_chat` (`:378, :405`) reached from `async def rag_chat_endpoint` (`main.py:503-517`) — no `to_thread`, no executor, so the **synchronous `time.sleep` blocks the shared event loop**, stalling every other endpoint. No warm-up anywhere: no model pre-download in the Dockerfile, no startup/lifespan hook in `main.py`, and `model_cache/` is in both `.gitignore:48` and `.dockerignore:20`. **Corrections:** the guard at `:193` is `if attempt < max_retries - 1`, so the real blocking sleep is 30+60 = **90 s, not "up to 3 minutes"** (the "90s" in the `:194` comment is dead). Failure is graceful — RuntimeError at `:227` becomes a 200 with an error message, not a 500. Partial mitigation: the `./app:/app` bind mount means `./model_cache` persists on the host, so it's one-time-per-host. | `api/app/embeddings/embeddings.py:164` | `RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('intfloat/e5-small-v2')"` in the Dockerfile. Delete the sleep-based retry loop and the dead `TRANSFORMERS_CACHE`/`HF_HOME`/`HF_HUB_DOWNLOAD_TIMEOUT` assignments at `:173-175` — `sentence_transformers` is imported at `embeddings.py:127` via `rag_chat.py:19`, *before* the `huggingface_hub` import at `rag_chat.py:37`, so those constants are already frozen and all three assignments are no-ops. |
| M10 | **Compose pins a stale image from a student account and publishes privileged 443.** `image: a00835462/howl_ai:v0.6` (produced by `cicd.yml:47-49,64-67`) leaks the university account id and makes `docker compose pull` fail. `443:443` at `:11` with the sane `# - "8000:8000"` commented at `:12`; 443 is welded to the TLS boot at `Dockerfile:45`. `dns: 8.8.8.8 / 8.8.4.4` at `:21-23` breaks any network with split-horizon or corporate resolvers. **Correction to the original write-up:** the exculpatory "a `build:` block is also present so it builds locally" is false — the local build fails at B1. *One sub-claim dropped: "requires elevation on some hosts" is wrong for standard installs (dockerd binds the port as root); collision with an existing 443 listener is the real risk.* | `api/docker-compose.yml:4` | Drop `image:` or rename to `howlx-api:local`; swap to `8000:8000`; delete the `dns:` block. |

### 3.3 Minor — worth fixing during cleanup

| # | What | File:line | Fix |
|---|---|---|---|
| m1 | `/api/ask` sends `OPENAI_API_KEY` to OpenRouter's base URL and requests `deepseek/deepseek-r1:free` (`:35`), so a real OpenAI key 401s. Route is **live** — `utils/deepseek.ts:30` → `aiAssistant.tsx:3,:50` → `main/page.tsx:6,:219`. Fails as a caught 500 rendered as "Ocurrió un error al consultar la IA". The duplicate at `openR+oldstuff/aiServiceOpenRouter.ts:18,:25` has zero importers — dead code to delete, not fix. Placeholder referer `https://tusitio.com` at `:10`. | `web/src/app/api/ask/route.ts:8` | Introduce `OPENROUTER_API_KEY` declared in `env.js` and gate the route on it, or point `baseURL` at real OpenAI with an OpenAI model id. |
| m2 | Profile page redirects unauthenticated users to `/login`, which does not exist. A repo-wide grep for `/login` in `web/src` returns exactly this one route hit; the only `login` directory is `api/app/auth/login` (an API endpoint). No `redirects()`/`rewrites()` in `next.config.js`, no middleware, no `pages: {signIn}` in the auth config. Every other gated page uses `<RestrictedAccess />` (`dashboard/page.tsx:9`, `logs/page.tsx:8`, `clients/page.tsx:51`), which itself links correctly to `/auth?mode=login` (`restrictedAccess.tsx:9`). Reachable from `navDropDown.tsx:140`. | `web/src/app/(pages)/profile/page.tsx:20` | `redirect("/auth?mode=login")`, or return `<RestrictedAccess />` to match the other four. |
| m3 | `/dashboard` is an iframe of a Looker Studio report bound to the original team's account and data source — the literal URL appears exactly once, with no env var, default or fallback. It's the nav's first item (`routes.ts:3-10`) and the logo target (`logoElement.tsx:7`). **Two overstatements corrected:** admins keep one working local tab (`dashboardClientView.tsx:22-44,52-54` mounts `<FormsResults />` on `selectedView===2`, which calls `api.consultant.getAll`/`api.feedback.getAll`), and the repo does not actually establish that the report is private — Looker `/embed/reporting/` links can be shared publicly. Net: a probable dead panel plus an outbound network dependency in an otherwise self-contained stack. | `web/src/app/_components/dashboard/dashboardClientView.tsx:48` | Move the URL to an optional env var and render "Dashboard not configured" when unset. If the demo needs a dashboard, rebuild from the Recharts components already in `src/app/smartRecom/components/charts/`. |
| m4 | Entra provider constructed unconditionally at `config.ts:41-45`. **Correction to the original claim:** this is *not* what forces the env vars — `env.js:17-19` is, and it validates at import regardless of whether `config.ts` references them, so making the provider conditional alone still won't boot. Extra corroboration: the credentials path is already wired in the UI at `loginCard.tsx:37`. Only the Microsoft/Google buttons break, and only when clicked. Real user-visible gap: `.env.example:60-68` promises "Leave blank to sign in with the local email + password provider instead", which is currently false. | `web/src/server/auth/config.ts:41` | Conditional spread `...(env.AUTH_MICROSOFT_ENTRA_ID_ID ? [MicrosoftEntraID({...})] : [])` **plus** the `env.js:17-19` `.optional()` change. Hide the two SSO buttons in `loginWith.tsx` when absent. |
| m5 | `./.oci:/root/.oci` mounts a directory that doesn't exist (`.gitignore:23-24` ignores it) and that no code reads — a regex for `^\s*(import oci\|from oci)` across all of `api/` returns zero. Docker materializes an empty host dir, so it litters `api/.oci/` and gives a false impression OCI is wired. The SDK is still baked into the image (`requirements2.txt:8` via `Dockerfile:20`). *Downgraded major→minor: no code path degrades.* | `api/docker-compose.yml:15` | Delete the volume line; drop `oci` from `requirements2.txt:8`; delete the two autouse fixtures at `conftest.py:24-44` **in the same change** (removing the dep without them breaks collection for the entire suite). |
| m6 | `/settings_ui` returns `FileResponse("static/settings.html")` but the only file is `static/settings_ui.html` → Starlette raises → **500, not 404** (the original title said 404; its own detail contradicted it). **The impact claim is refuted:** the multi-provider feature is *not* unreachable — `main.py:60` mounts `StaticFiles(directory="static")`, so the real page works at `/static/settings_ui.html` (it uses `window.location.origin`, `settings_ui.html:364`), and `POST /settings` is directly callable. Still a real defect because `main.py:609` prints "Settings UI: http://localhost:8000/settings_ui" at startup. | `api/app/main.py:182` | Point at `settings_ui.html`; add a smoke test asserting every `FileResponse` literal resolves. |
| m7 | `/rag_polling` returns `FileResponse("static/rag_chat_polling.html")`, which exists only at `api/static/` — outside the `./app` build context and shadowed by the `./app:/app` mount, so it's never in `/app/static`. 500s. No exception handler in `main.py` (only CORS at `:51`). **Correction:** `api/static/rag_chat.html` and `api/app/static/rag_chat.html` are byte-identical (both 17,658 B) — a duplicate tree, not a divergent one. | `api/app/main.py:501` | Move `rag_chat_polling.html` into `api/app/static/`, delete the duplicate `api/static/` tree. |
| m8 | `requirements4.txt:2` is bare `dotenv` — a third-party deprecation shim (summary literally "Deprecated package", author Pedro Burón, latest 0.9.9, sole dep `python-dotenv`), not `python-dotenv` (author Saurabh Kumar). Verified against the PyPI JSON API directly. Live consumers: `db.py:3` (module scope, so boot-critical) and `embeddings.py:129`. Works today by accident. **Latent, and sharper than first stated:** it's unpinned, and releases 0.0.1–0.0.5 do *not* declare `python-dotenv`, so if 0.9.9 is ever yanked pip silently backs off and the API dies at import. The repo's own dead `requirements.txt:23` gets it right. | `api/app/requirements4.txt:2` | `python-dotenv>=1.0.0`. |
| m9 | **Five requirements files, three live, two dead.** `Dockerfile:16-26` installs 2/3/4 in three separate `pip install` invocations, so pip resolves each in isolation against what's already installed — `requirements2.txt:9` pins `google-generativeai==0.8.5` and the later, unaware `requirements4.txt:5 langchain-google-genai` can replace it. `app/requirements.txt` is dead (`Dockerfile:15,19` commented out) and contradicts the live set: `pinecone-client>=2.2.2` vs `pinecone`, `python-dotenv>=1.0.0` vs `dotenv`. `api/requirements-embeddings.txt` is referenced by nothing. Duplicate `pytest` in `requirements2.txt:10` and `requirements3.txt:1`. `psycopg2-binary` (`requirements2.txt:3`) genuinely unused — one grep hit, the line itself; `db.py:2` is `import asyncpg`. `docstring_parser` (`requirements2.txt:7`) is a fourth dead dep. **Two sub-claims corrected:** `requests` (`requirements2.txt:5`) **is** used — `tests/test_rag_chat.py:6,:24` and `test_rag_chat_polling.py:6,:30,:56`, run in-container via the `./tests:/app/tests` mount; and `oci` can't be dropped alone because of the autouse fixtures. **The live trap:** `requirements.txt:12` pins the *old* `pinecone-client` SDK, which does not expose `from pinecone import Pinecone` (`embeddings.py:128`) — anyone who reasonably consolidates onto the file named `requirements.txt` breaks embeddings. | `api/app/requirements.txt:1` | One pinned `requirements.txt` from `pip-compile`, installed in a single layer; delete the other four. Drop `psycopg2-binary`, `docstring_parser`, `oci` (with the conftest fixtures). |
| m10 | Duplicate `EmbeddingQueryResult`, and the flat import binds to the **wrong** one. `api/app/embedding_query_result.py:6` is a plain `__init__(self, id, score, metadata=None)`; `api/app/embeddings/embedding_query_result.py:3-7` is the correct pydantic BaseModel with `id/call_id/text/score`. `embeddings.py:134` uses the absolute form, and with `PYTHONPATH=/app` + `WORKDIR /app` (`docker-compose.yml:18`, `Dockerfile:5`) that resolves to the stale class. **Reproduced** in a mirrored scratch layout: binds the plain class, and `:390-395` raises `TypeError: __init__() got an unexpected keyword argument 'call_id'`, swallowed at `:402` → `parse_results` returns `[]` forever. **Zero impact today** because `parse_results` is dead: `main.py` has no embedding references at all, `perform_semantic_search` never calls `.query()`, and the only callers are the `if __name__ == "__main__"` block (`:490`) and a test that *mocks* it (`test_embeddings_for_rag.py:174`). A landmine that detonates the moment retrieval is wired up. | `api/app/embeddings/embeddings.py:134` | Delete the stale `api/app/embedding_query_result.py`; change `:134` to `from embeddings.embedding_query_result import EmbeddingQueryResult`. Remove the unused import at `rag_chat.py:20`. |
| m11 | `rag_chat.py:37-45` calls `huggingface_hub.login()` at module import, and `main.py:30` imports it unconditionally, so an invalid `HF_TOKEN` kills boot before uvicorn binds. Mechanism verified from shipped source (`huggingface_hub/_login.py:107 → :429 whoami(token)` — an authenticated GET) and reproduced: a stale token raises uncaught `HfHubHTTPError`. **Conditional though:** the `if hf_token:` guard at `:41` short-circuits when unset (verified — takes `:45`, no network call), and nothing in the repo sets it (no `.env`, `Readme.md` documents only `GEMINI_API_KEY`; `cicd.yml:39` is a GH secret that `env_file: .env` wouldn't forward, and `conftest.py:18`'s `patch.dict` applies *after* pytest already imported rag_chat at collection). *Downgraded major→minor.* | `api/app/rag_chat.py:37` | Delete `:37-45` and let `huggingface_hub` read `HF_TOKEN` natively, or wrap in try/except and move to lazy init. |
| m12 | Pydantic v1 idioms on an unpinned pydantic. `secure_prompts.py:40` uses `min_items=1, max_items=1000`; `@validator` at `:25,32,53,61,68,76` (+ `main.py:108,115`); `.dict()` at `:251,288`; `main.py:23` imports `validator`. `requirements2.txt:4` is bare `pydantic`, and it's the file that actually installs (the pinning `requirements.txt:5` is commented out at `Dockerfile:15,19`). Executed under the locally installed pydantic 2.13.4: all three produce `PydanticDeprecatedSince20` warnings only; constraints still apply. **Attempted refutation failed** — installed FastAPI 0.133.1 declares `pydantic>=2.7.0` with *no* upper bound, so pydantic 3 is reachable and a clean rebuild months from now could fail with no code change. | `api/app/secure_prompts.py:40` | Pin `pydantic>=2.9,<3` now, then migrate: `min_items`→`min_length`, `max_items`→`max_length`, `@validator`→`@field_validator` (`values` becomes `info.data` in `end_must_be_after_start` at `:26`), `.dict()`→`.model_dump()`. |
| m13 | `api/Readme.md:57-68` documents exactly one env var (`GEMINI_API_KEY` at `:65`) — the only occurrence of any of the eight names across all five `.md` files in the monorepo. The code reads eight: `GEMINI_API_KEY` (`main.py:124`), `HF_TOKEN` (`rag_chat.py:40`), `PINECONE_KEY` (`embeddings.py:151`), `DB_HOST/PORT/USER/PASSWORD/NAME` (`db.py:13-17`). No `.env.example` anywhere. `Readme.md:33-53` spends 20 lines on OCI `.oci/config` setup for a dependency no app module imports. `conftest.py:16-20` is the closest thing to an inventory and it still omits all five `DB_*`. | `api/Readme.md:59` | Commit `api/.env.example` with all eight and local defaults; rewrite the Readme section from it; delete the OCI section. |

---

## 4. Dockerization plan

Three files claim to be the deployment story and none of them run the product, so the deliverable is a **new root `howlx/docker-compose.yml` plus two new Dockerfiles**, not an edit of what's there.

### 4.1 Service topology — 4 services, one published port

| # | Service | Image / build | Ports | Purpose |
|---|---|---|---|---|
| 1 | `db` | `pgvector/pgvector:pg16` | 5432 **internal only** | One Postgres for everything: Prisma (web), raw node-pg (web, 11 modules), asyncpg (api). pgvector pre-enabled so the later refactor can persist embeddings without touching compose. Volume `howlx_pgdata`, healthcheck `pg_isready -U howl -d howl`. |
| 2 | `db-init` | `pgvector/pgvector:pg16` (reused for its psql client) | none | One-shot idempotent `psql` job applying schema + the three missing DB objects + demo seed. `restart: "no"`, `depends_on db: service_healthy`. |
| 3 | `api` | build `./api` (**new** `api/Dockerfile`, context `./api` not `./api/app`) | 8000 **internal only** | FastAPI, plain HTTP, `--workers 1` (the `RequestTracker` at `request_tracker.py:28` is a process-local dict, so a broker buys nothing and multiple workers actively break `/rag_chat/status`). |
| 4 | `web` | build `./web` (**new** `web/Dockerfile`, 3-stage) | **`5029:3000`** — the only published port | Next.js standalone, plus the reverse proxy to `api` via a `/ai/:path*` rewrite. |

No Ollama, no Redis, no separate embedding service. Only `web` publishes, which satisfies the Project Dashboard's one-host-port-per-card contract; the FastAPI surface (including `/ai/docs`) is reachable through the web origin.

### 4.2 `api` Dockerfile — drop TLS, plain HTTP on 8000

Not a preference: the certs the current Dockerfile needs are gitignored and absent, so TLS is *already* non-functional, and `main.py:613` already defaults to 8000.

```dockerfile
FROM python:3.12-slim AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 \
    HF_HOME=/models SENTENCE_TRANSFORMERS_HOME=/models
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
 && apt-get clean && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY app/requirements-local.txt .
# CPU-only torch: the default PyPI wheel is the CUDA build (~2.5GB)
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu \
      -r requirements-local.txt
# bake the embedding model so the first RAG query is not a 90s stall
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('intfloat/e5-small-v2')"
COPY app/ /app/
COPY static/ /app/static/
EXPOSE 8000
CMD ["uvicorn","main:app","--host","0.0.0.0","--port","8000","--workers","1"]
```

Consolidating `requirements2/3/4.txt` into one `requirements-local.txt`:

- **Drop `openai`** — `OpenAIProvider` (`ai_providers.py:141`) talks raw HTTP via `httpx` (`:170,201,230`), and `httpx` is already in `requirements3.txt:4`.
- **Drop `oci`** (~120 MB + `cryptography`) — see §4.7.
- **Drop `pinecone`** — see §4.6.
- **Drop `langchain` + `langchain-google-genai`** (`requirements4.txt:4-5`) — zero imports anywhere in `api/app/*.py`. Pure weight.
- **Fix `dotenv` → `python-dotenv`** (`requirements4.txt:2`; `db.py:3` needs the real one).
- **Add `scikit-learn` and `huggingface-hub` explicitly** — live imports at `rag_chat.py:266` and `:37`, arriving only transitively via sentence-transformers today. `rag_chat.py:37` is module-level, so that transitive dep is boot-critical.

**No `./app:/app` bind mount** in the dashboard-facing compose (unlike `api/docker-compose.yml:14`) — it masks both `COPY . .` and the baked model cache, and causes path/permission noise on Windows. Put it in an optional `docker-compose.override.yml` for dev.

### 4.3 Postgres provisioning — reconciled `init.sql`, **never** `prisma migrate deploy`

The honest answer to "init.sql or prisma migrate?" is **neither, as-is**.

`prisma migrate deploy` is unusable. The entire history is two files: `20250317214019_add_microsoft_id/migration.sql` (only `Post`, `Account`, `Session`, `User`, `VerificationToken`) and `20250326172938_add_password_auth/migration.sql` (one `ALTER TABLE "User" ADD COLUMN "hashedPassword"`). The **entire domain schema** — `calls`, `client`, `consultant`, `company`, `emotions`, `address`, `administration`, `supervision`, `client_feedback` — is absent from migrations; it lives only in `web/init.sql` and `schema.prisma`. Running `migrate deploy` after `init.sql` also fails, because migration 1 does `CREATE TABLE "Post"` which `init.sql:2` already created.

And `init.sql` has drifted from `schema.prisma`:

| Column | `init.sql` | `schema.prisma` | Consumer that breaks |
|---|---|---|---|
| `calls.diarized_transcript` | **missing** | `:115 Json? @db.Json` | `analyzeCall/route.ts:75` writes it; Prisma read of `calls` throws |
| `calls.name` | **missing** | `:116 String?` | `callLogs/route.ts:70 c.name as "tittle"` → `column c.name does not exist` |
| `calls.risk_words` | `:104 TEXT` | `:113 String[]` | `callSchema.ts:28 z.array(z.string())`; Prisma type mismatch |
| `calls.consultant_id` / `client_id` | `:100-101` nullable | `:109-110` required | Prisma throws on NULL rows |

Worse, **three database objects are referenced by running code and defined nowhere in the repo** (a grep for `CREATE FUNCTION` across all `.sql` returns zero):

- `get_transcript_by_call_id(int)` — `rag_chat.py:75`. Without it, **all RAG is dead**.
- `get_calls_by_range_v3(...)` — `feedbackManagerService.ts:36`.
- table `companies` (plural) — `callAnalysis/route.ts:38 INNER JOIN companies co`; `init.sql:135` defines `company` (singular). The near-identical `consultantCalls/route.ts:17` gets the join right, so one of those two endpoints is a broken duplicate of the other.

These lived only in the Aiven production DB and must be authored.

**Plan:** a `db/` folder at the repo root, applied by `db-init` with `psql -v ON_ERROR_STOP=1`, all idempotent:

- `db/00-extensions.sql` — `CREATE EXTENSION IF NOT EXISTS vector;`
- `db/10-schema.sql` — `web/init.sql` **plus** `ALTER TABLE calls ADD COLUMN IF NOT EXISTS diarized_transcript json, ADD COLUMN IF NOT EXISTS name text;` and `risk_words` retyped to `text[]`
- `db/20-functions.sql` — the two functions + `CREATE OR REPLACE VIEW companies AS SELECT * FROM company;`. Shape for the critical one:
  ```sql
  CREATE OR REPLACE FUNCTION get_transcript_by_call_id(p_id integer)
  RETURNS text LANGUAGE sql STABLE AS $$
    SELECT COALESCE(c.diarized_transcript::text, '[]') FROM calls c WHERE c.id = p_id;
  $$;
  ```
  (`rag_chat.py:85-92` already strips an optional `"TRANSCRIPT: "` prefix and `json.loads` the rest, so bare JSON text is the contract it wants.)
- `db/30-seed.sql` — one company, one client, one consultant linked to a `User` row (`consultant.user_id` FK at `init.sql:245`), an `administration` row making that user admin (fixes M6/M7), and 2–3 `calls` with real `diarized_transcript` JSON so logs/RAG/dashboard render on first boot.

**Do not mount these into `/docker-entrypoint-initdb.d/`.** That directory only runs when the data volume is empty, so every later edit silently no-ops against an existing volume — the classic afternoon-eater. An explicit re-runnable `docker compose run --rm db-init` is the right mechanism.

Prisma's local role is `prisma generate` only (already wired as `postinstall`, `package.json:16`). Optional CI drift guard: `npx prisma migrate diff --from-url $DATABASE_URL --to-schema-datamodel prisma/schema.prisma --exit-code`.

**Feed both DB config styles.** `DATABASE_URL` for Prisma *and* `DB_HOST/USER/PASSWORD/NAME/PORT` for the raw pool — point them at the same `db` service or half the app silently reads an empty database. Plus `DB_SSL=disable` and the two code edits from M1/M2.

### 4.4 web ↔ api addressing — a Next rewrite, not `NEXT_PUBLIC_*`, not `host.docker.internal`

Direction matters because the six hardcoded URLs don't all run in the same place:

- **Server-side (Node, in the `web` container)** — a service name works: `analyzeCall/route.ts:43`.
- **Browser-side (`'use client'`)** — a service name does **not** resolve: `main/page.tsx:88` (`'use client'` line 1), `DAContainer.tsx:225` (line 2), `AIProviderSettings.tsx:115/181/226`.

**Decision: add a rewrite and convert all six to same-origin relative paths** (`/ai/upload`, `/ai/rag_chat`, `/ai/settings`, `/ai/test_provider`).

```js
// web/next.config.js  (currently `const config = {};`)
import "./src/env.js";
const config = {
  output: "standalone",
  async rewrites() {
    return [{
      source: "/ai/:path*",
      destination: `${process.env.AI_API_URL ?? "http://api:8000"}/:path*`,
    }];
  },
};
export default config;
```

Why this beats `NEXT_PUBLIC_API_URL=http://localhost:5030`:

- **One published host port**, which is the dashboard contract. `NEXT_PUBLIC` forces publishing the api too.
- **`NEXT_PUBLIC_*` is inlined at build time** — changing the api location would need an image rebuild. `AI_API_URL` is read server-side at runtime, so the same image works against a sibling container, `host.docker.internal`, or a remote sandbox.
- **Kills the CORS problem.** `main.py:51-57` sets `allow_origins=["*"]` *with* `allow_credentials=True` — a combination the fetch spec rejects outright. Under the proxy it's moot; under `NEXT_PUBLIC` you'd have to fix it first.
- Rewrites stream request bodies, so multipart audio passes through without App Router buffering.

`host.docker.internal` is the wrong tool: it's for reaching services on the *host*. The api is a sibling on the same compose network, so `http://api:8000` is correct and portable to Linux (where `host.docker.internal` needs an `extra_hosts` hack). Direction api→web never happens; api→db is `DB_HOST=db`.

Caveat: rewrites are a poor fit for SSE — not an issue, since the long RAG path already polls (`main.py:523`, `:549`).

### 4.5 The embedding model — bake into the image **and** mount a volume

Model is `intfloat/e5-small-v2` (`embeddings.py:139`), ~130 MB, **public** — `HF_TOKEN` is not required and `rag_chat.py:40-45` only warns when unset. Don't ask for one.

The current caching code is broken two independent ways (`embeddings.py:172-178`): `HF_HOME`/`TRANSFORMERS_CACHE`/`HF_HUB_DOWNLOAD_TIMEOUT` are set *after* the hub constants are already resolved, so they're no-ops; and `'./model_cache'` is CWD-relative, which the `./app:/app` bind mount masks while `.dockerignore:20` excludes it from the build context. Net effect today: the 30 s/60 s retry backoff on cold starts.

Plan: `ENV HF_HOME=/models SENTENCE_TRANSFORMERS_HOME=/models` **before any Python runs**; bake the model as a build layer (+~400 MB, but the first RAG question is instant and the container needs no network); mount `howlx_hfcache:/models` anyway so a fallback model (`embeddings.py:206-209`) or a swapped model persists across rebuilds; **delete `embeddings.py:172-178`**, which actively fights the env vars; add `/models` and `model_cache/` to `.dockerignore`.

### 4.6 pgvector vs Pinecone — **do not port. Delete Pinecone from the runtime path.**

Highest-leverage finding in the whole analysis. `perform_semantic_search` (`rag_chat.py:245-288`) embeds every chunk on the fly and ranks with sklearn:

```python
# rag_chat.py:258, 261, 266-271
chunk_embeddings = embeddings_model.generate_embeddings(all_chunks)
question_embedding = embeddings_model.generate_embeddings([question])[0]
from sklearn.metrics.pairwise import cosine_similarity
similarities = cosine_similarity([question_embedding], chunk_embeddings)[0]
top_indices = np.argsort(similarities)[-top_k:][::-1]
```

It never queries a vector database. `Embeddings.query()` (`:332-373`), `save_embedding` (`:264`), `save_embeddings` (`:291`) and `parse_results` (`:375`) are all dead — the only construction site is `rag_chat.py:208`. Yet `__init__` hard-gates on the key (`:151-157`). **So every RAG request fails without a paid credential, in service of code that is never called.** The local fix is ~4 lines: gate that block on `VECTOR_BACKEND == "pinecone"`, default `memory`.

pgvector ships as **capacity, not requirement** — use `pgvector/pgvector:pg16` and `CREATE EXTENSION` in `db/00-extensions.sql` so the refactor can later add `call_chunks(call_id, chunk_idx, text, embedding vector(384))` + an HNSW index without touching compose or the image. The real reason to do it eventually is not Pinecone parity: it's that `rag_chat.py:258` re-embeds the entire selected corpus on *every question*.

Fix m10 (the `EmbeddingQueryResult` shadowing) at the same time — harmless while dead, a landmine the moment vector search is re-enabled.

### 4.7 OCI sentiment — nothing left to stub, only to declare

No OCI SDK import exists in any application module. All that survives is a vestigial field: `main.py:413-414` passes `oci_emotion="N/A", oci_aspects=[]` into `save_transcript`; `main.py:454` reads it back and `:466` injects `f"OCI sentiment: {oci_emotion}"` into the chat context — i.e. the model is literally told "OCI sentiment: N/A". `temp_storage.py:33-34,67-68` stores the two fields. The dependency persists only in `requirements.txt:20`/`requirements2.txt:8`, the two **autouse** fixtures at `conftest.py:27,41` (which ImportError at collection if the package goes, pinning the dep), and `Readme.md:33-53` + the compose mount.

Plan — introduce the flag so the field gets a real owner, then delete the SDK:

- `SENTIMENT_BACKEND=stub|oci`, default `stub`.
- New `api/app/sentiment.py` exposing `async def analyze(text) -> dict` returning `{"emotion": str, "aspects": list}`.
- **The stub is not fake data** — reuse the sentiment the LLM already produces. `secure_prompts.py:46` declares `sentiment: str` on `CallAnalysisReport`, constrained at `:61-66` to `Positive|Negative|Neutral|Mixed`. Today `main.py:413` throws that signal away. Wiring it through means the chat context at `:466` finally carries real information.
- The `oci` branch raises `NotImplementedError` unless `OCI_CONFIG_FILE` is present.
- Remove `oci` from requirements, drop the mount, rewrite the two fixtures to patch `app.sentiment.analyze`.

### 4.8 Auth for the Docker step

Credentials login already works: `config.ts:47-80` + `bcrypt.compare` at `:72`, `signup.ts:28` `bcrypt.hash(password, 10)`, UI at `loginCard.tsx:37`, `session.strategy = "jwt"` (`config.ts:37`) so no Session-table round trip.

Cheapest correct move for the dockerization step: **three dummy non-empty strings in `.env`** for the Entra vars. The Microsoft/Google buttons will error if clicked; acceptable for a local demo. During the refactor, make them `.optional()` and spread the provider conditionally. Also set `AUTH_SECRET` explicitly (`NODE_ENV=production` in the container makes it required, `env.js:10-13`) and add `trustHost: true` (M5).

### 4.9 `web` Dockerfile

```dockerfile
FROM node:20-slim AS deps
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci                       # postinstall runs `prisma generate` (package.json:16)

FROM node:20-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV SKIP_ENV_VALIDATION=1        # honoured at web/src/env.js:67
RUN npm run build

FROM node:20-slim AS runtime
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
ENV NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
COPY --from=build /app/.next/standalone ./
COPY --from=build /app/.next/static ./.next/static
COPY --from=build /app/public ./public
EXPOSE 3000
CMD ["node","server.js"]
```

- **`node:20-slim`, not alpine.** Prisma 5.14 (`package.json:87`) needs glibc + OpenSSL; alpine needs `libc6-compat` and musl query engines and is a reliable half-hour trap.
- `output: "standalone"` must be added to `next.config.js` or the runtime stage has no `server.js` (fall back to shipping `node_modules` + `npm start` if you'd rather not touch the config).
- **`web/.dockerignore` is mandatory** — it doesn't exist and `web/.next` is 839 MB. Minimum: `node_modules`, `.next`, `.git`, `cypress`, `docs`, `tests`, `*.log`.

### 4.10 Root compose — key wiring

```yaml
name: howlx
services:
  db:
    image: pgvector/pgvector:pg16
    environment: [POSTGRES_USER=howl, POSTGRES_PASSWORD=howl, POSTGRES_DB=howl]
    volumes: [howlx_pgdata:/var/lib/postgresql/data]
    healthcheck:
      test: ["CMD-SHELL","pg_isready -U howl -d howl"]
      interval: 5s   timeout: 5s   retries: 10
  db-init:
    image: pgvector/pgvector:pg16
    restart: "no"
    depends_on: { db: { condition: service_healthy } }
    volumes: [./db:/sql:ro]
    entrypoint: ["sh","-c","for f in /sql/*.sql; do psql -v ON_ERROR_STOP=1 -h db -U howl -d howl -f $$f; done"]
    environment: [PGPASSWORD=howl]
  api:
    build: { context: ./api }
    environment:
      - DB_HOST=db  DB_PORT=5432  DB_USER=howl  DB_PASSWORD=howl  DB_NAME=howl  DB_SSL=disable
      - GEMINI_API_KEY  OPENAI_API_KEY
      - VECTOR_BACKEND=memory
      - SENTIMENT_BACKEND=stub
      - HF_HOME=/models
    volumes: [howlx_hfcache:/models, howlx_transcripts:/app/transcript_storage]
    depends_on:
      db: { condition: service_healthy }
      db-init: { condition: service_completed_successfully }
    healthcheck:
      test: ["CMD","python","-c","import urllib.request;urllib.request.urlopen('http://localhost:8000/')"]
      interval: 30s  timeout: 5s  retries: 5  start_period: 90s
  web:
    build: { context: ./web }
    ports: ["5029:3000"]
    environment:
      - DATABASE_URL=postgresql://howl:howl@db:5432/howl
      - DB_HOST=db  DB_PORT=5432  DB_USER=howl  DB_PASSWORD=howl  DB_NAME=howl  DB_SSL=disable
      - AI_API_URL=http://api:8000
      - AUTH_SECRET  AUTH_URL=http://localhost:5029
      - AUTH_MICROSOFT_ENTRA_ID_ID  AUTH_MICROSOFT_ENTRA_ID_SECRET  AUTH_MICROSOFT_ENTRA_ID_ISSUER
      - GEMINI_API_KEY  OPENAI_API_KEY
    depends_on:
      db-init: { condition: service_completed_successfully }
      api:     { condition: service_started }
volumes: { howlx_pgdata: , howlx_hfcache: , howlx_transcripts: }
```

**The api healthcheck must NOT hit `/health`.** `main.py:568-590` makes a live LLM round trip on every call (`provider.generate_text("Respond with just 'OK' if you can hear me.")`). At a 30 s interval that is ~2,880 billed Gemini calls per day for an idle container. Probe `GET /` (`main.py:558`) — a static dict.

`transcript_storage` needs a volume: `temp_storage.py:18 STORAGE_DIR = "transcript_storage"` is CWD-relative and `main.py:443` (`/chat`) reads back by id. Without it, every `--force-recreate` 404s the whole chat history while the `calls` rows survive — a confusing half-broken state.

### 4.11 Dashboard registry entry

```json
{
  "id": "howlx",
  "name": "HowlX (call analysis)",
  "description": "Next.js + tRPC front end, FastAPI AI backend, Postgres/pgvector. Local credentials login. Needs GEMINI_API_KEY + OPENAI_API_KEY.",
  "type": "compose",
  "composePath": "../active/web/howlx",
  "hostPort": 5029,
  "category": "web",
  "composeServices": ["db", "db-init", "api", "web"],
  "env": { "GEMINI_API_KEY": null, "OPENAI_API_KEY": null, "AUTH_SECRET": null }
}
```

5029 is the next free port (registry occupies 5001–5028, plus 3000/5174/8000). The compose file must sit at `howlx/docker-compose.yml` — the dashboard reads `composePath` root only, so the existing `api/docker-compose.yml` and `web/docker-compose.yml` are invisible to it (keep the latter for Jest, or delete both). Per `ADDING-PROJECTS.md:201-203` the dashboard writes compose env into the project's own `.env`, so the root compose should also carry `env_file: .env`.

### 4.12 Ordered steps

1. **Author `api/Dockerfile` (no TLS, no `.pem`) + `web/Dockerfile` + `web/.dockerignore`.** Unblocks any build at all (B1, B3).
2. **Three tiny diffs, three hard blockers gone:** env-gate `api/app/db.py:18` and `web/src/lib/database.ts:19-21`; gate/delete `embeddings.py:151-157` (M1, M2, M3). Add `trustHost: true` (M5) and make the Entra + OPENAI vars `.optional()` in `env.js` (B4) while you're in there.
3. **Build `db/*.sql`** — reconcile `init.sql` with `schema.prisma`, author `get_transcript_by_call_id` / `get_calls_by_range_v3` / the `companies` view, seed demo data including an admin `administration` row. Largest unknown, and the one that decides whether the app *renders* or merely *starts*.
4. **Add the `/ai/:path*` rewrite** and replace all six hardcoded `howlx.adriangaona.dev` URLs (M4).
5. **Root `docker-compose.yml` + `.env.example` (both sides), then verify end-to-end:** sign up → upload audio → report renders → save → RAG question answers citing that call.
6. **Register in the dashboard on 5029.**
7. *Then* refactor the AI modules (§5).

Definition of done for step 5: an audio file uploaded through the browser produces a row in `calls` **and** a RAG answer citing it — not "the container is green".

### 4.13 Risks

| Risk | Why it bites |
|---|---|
| **The old path fails in the first 10 seconds** | `api/app/Dockerfile:36-37` (missing certs) and `api/docker-compose.yml:19-20` (missing `.env`) are two dead ends before any code runs. Don't try to salvage the existing compose files. |
| **Torch pulls the CUDA wheel** | `requirements3.txt:7` → sentence-transformers → torch. Without `--extra-index-url .../whl/cpu` the image lands north of 5 GB with a 10–20 min first build, and the dashboard Build button looks hung. |
| **Two independent forced-SSL blockers** | `db.py:18` and `lib/database.ts:19-21`. The second is worse: it's the path for 11 route handlers, so most of the app 500s (or misleadingly 403s) while every container reports healthy. |
| **Three DB objects exist nowhere in the repo** | `get_transcript_by_call_id`, `get_calls_by_range_v3`, table `companies`. Expect to author them from behaviour, and expect the return shape of the first to need trial and error against `rag_chat.py:85-92`. |
| **init.sql/schema.prisma drift** | Applying init.sql alone yields an app that boots and then throws on the interesting pages (`c.name does not exist`, Prisma type mismatch on `risk_words`, NULL FKs). |
| **Six hardcoded URLs, three of them client-side** | Fixing only the server-side one leaves uploads hitting the internet host while the local api sits idle — and it *reads* as "the api container is broken". `main.py:51-57`'s `allow_origins:["*"]` + `allow_credentials:True` is a CORS failure waiting behind any direct browser→api scheme. |
| **`/health` would burn LLM quota** | ~2,880 billed calls/day at a 30 s interval. Probe `/`. |
| **Env validation fails build and boot** | `env.js:17-19` + `:72` kills `next build` without `SKIP_ENV_VALIDATION=1` and `next start` without three dummy non-empty values; `AUTH_SECRET` breaks sessions at runtime rather than at build. |
| **`OPENAI_API_KEY` isn't pointed at OpenAI** | A genuine `sk-...` returns 401 at `api/ask/route.ts:6-8`, surfacing as a generic chat failure, not an auth error. |
| **Pinecone is a constructor gate on dead code** | The trap is spending an afternoon standing up pgvector as a "replacement" when the honest fix is four lines. |
| **Model-cache env vars are set too late at a masked path** | `embeddings.py:172-178` will fight a correctly-set Dockerfile ENV if left in place. |
| **839 MB `.next` in the build context** | No `web/.dockerignore`. Same class: `web/docs` holds ~12 PDFs. |
| **Prisma on alpine** | The house recipe recommends `node:20-alpine`; Prisma 5.14 needs glibc. Half an hour of musl debugging. |
| **Two dead FastAPI endpoints from path mismatches** | `main.py:182` and `:501` both 500 rather than 404, which reads like a server fault. |
| **Transcript store evaporates on recreate** | Without `howlx_transcripts`, every `--force-recreate` 404s chat history while `calls` rows survive. |
| **First RAG question looks hung** | `rag_chat.py:258` embeds every chunk on CPU per request; the synchronous `POST /rag_chat` (`main.py:503`) has no progress signal. The polling pair exists for exactly this, but `DAContainer.tsx:225` calls the synchronous one. |
| **Dropping `oci` breaks the test suite at collection** | `conftest.py:27,:41` are autouse. Remove the dep and the fixtures in one change. |
| **Latent `EmbeddingQueryResult` collision** | Harmless while dead; detonates the moment vector search is re-enabled. |

---

## 5. AI modules — cleanup plan

Two modules with opposite architectural intents that never met. `ai_providers.py` (693 lines) is the good half — a real ABC with six implementations behind a factory, where callers hold an interface rather than a switch — but the implementation is copy-paste, and the *default* provider is synchronous inside `async def`. `rag_chat.py` (510 lines) is a linear script wearing module clothing: it doesn't use `ai_providers` at all, does import-time network I/O, f-strings user input into SQL, and welds DB/chunking/embedding/retrieval/generation into one function with a blanket `except`.

Prompts live in four places (`ai_providers.py:272-288`, `secure_prompts.py:127-187`, `main.py:229-232/456-469`, `rag_chat.py:328-339`). There is no prompts module and no prompt versioning.

### 5.1 `ai_providers.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| A1 | **Every Google/Gemini call is synchronous inside `async def`.** `generate_text` (`:86`), `generate_chat` (`:105`), `transcribe_audio` (`:131`) all call the blocking SDK. Google is the default (`main.py:100,123`). FastAPI runs `async def` handlers on the event loop, so one `/upload` freezes the entire process — `/health`, `/rag_chat/status`, everything — for tens of seconds. `import asyncio` sits unused at `:9`: the offload was planned and never written. The HTTP providers (OpenAI/Claude/Ollama) are correctly async via httpx — only the default one is broken. | 86 | **High** | `await asyncio.to_thread(model.generate_content, ...)` at `:86,105,131`, or migrate to the SDK's `generate_content_async`. |
| A2 | **OpenAI transcription launders failure into fabricated data.** Every other method logs and re-raises; `OpenAIProvider.transcribe_audio` returns a well-formed *success* payload built from the exception: `{"segments":[{"speaker":"SPEAKER_00","text":f"[Transcription failed: {e}]","start":0.0,"end":0.0}]}` (`:312-319`). It is schema-valid, so `secure_prompts.py:249-251` parses it, `main.py:378` folds it into `full_text`, and it flows through speaker ID (`:382`), report generation (`:392`), classification (`:403`) and is **persisted** (`:408-417`). A network blip produces a stored call whose transcript is a Python exception and whose AI report analyses that exception. The proper fallback it's being denied already exists at `secure_prompts.py:330`. Bonus: httpx exception text includes the full request URL, written into the transcript body and returned to the browser. | 309 | **High** | Delete the fabricated return and `raise`, matching every other method. `secure_transcribe_audio` already wraps the call (`:238-258`) and returns `_get_fallback_transcription()`, so behavior stays graceful but the failure is marked `SYSTEM`. Then have `main.py:373` refuse to persist a fallback transcript. |
| A3 | **`GoogleProvider.generate_chat` maps system messages to role `"model"`.** `role = "user" if msg["role"] == "user" else "model"` collapses three roles into two, so a `{"role":"system"}` becomes a *model* turn. `main.py:472-478` builds exactly that shape — `[system(entire report + full transcript), assistant("OK – how can I assist?"), ...user]` — so under the default provider the system context is submitted to Gemini as text it supposedly already said, and the conversation opens with a model turn, which Gemini's contents API expects to start with `user`. `ClaudeProvider.generate_chat` (`:376-383`) correctly lifts system into the top-level field — the two providers disagree about the same input. Google also has no `system_instruction` on this path even though `generate_text` uses one (`:75-79`). | 99 | **High** | Normalize at the interface boundary: a `ChatMessage` dataclass + `split_system(messages) -> (system_text, turns)`, then each provider maps turns its own way. Drop the synthetic priming turn at `main.py:474` — it exists only to work around the missing system handling. |
| A4 | **Three providers are the same OpenAI-compatible client (~150 duplicated lines).** OpenAI (`:152-214`), LM Studio (`:509-565`) and Custom (`:588-619`) build the identical payload, POST to the identical `f"{base_url}/chat/completions"` (5 sites: 172, 203, 529, 554, 608), parse the identical `data["choices"][0]["message"]["content"] or ""`, and differ only in default base_url, timeout (30.0 vs 60.0, no reason given) and auth-header construction (`:147-150` vs `:503-507` vs `:582-586`). Ollama (`:418-495`) is a fourth near-copy with a different envelope. This is *why* `max_tokens=4000` got hardcoded 7 times and timeouts 10 times. | 497 | **High** | `class OpenAICompatibleProvider(AIProviderInterface)` holding the request/response cycle once, with class attributes for `default_base_url`/`default_timeout` and an overridable `_auth_headers()`. The three become ~5-line subclasses (OpenAI keeps its `transcribe_audio`). Extract `async def _post_json(client, url, headers, payload, timeout) -> dict` and let Ollama reuse it with its own extractor. Removes ~150 of 693 lines. |
| A5 | **`RuntimeSettings.max_tokens` is dead config.** `"max_tokens": 4000` at `:164,198,341,387,521,549,600`. `main.py` exposes it (`:106`), assigns it on POST (`:167`), logs it at startup (`:601`) and **never passes it to a provider** — setting it in the UI changes nothing. Temperature is half-wired the same way: `main.py:484` passes it to `generate_chat` only; `classify_call` hardcodes 0.1 (`main.py:233`), `secure_prompts` hardcodes 0.1 twice (`:281,314`), `rag_chat` passes none. Concrete failure: `_sanitize_input` allows a 50,000-char transcript (`secure_prompts.py:209`) and asks for a full structured report, which routinely exceeds a 4000-token budget → truncated JSON → `_parse_json_response` fails → `_get_fallback_report()` → "Unable to generate secure analysis" with no indication why. | 164 | **Medium** | A frozen `GenerationParams(temperature, max_tokens, timeout_s)` threaded through the interface signatures, constructed once in `main.py` from `runtime_settings`. Same for the 10 hardcoded timeouts. |
| A6 | **No retries, no 429/5xx handling, new TCP+TLS per call.** `async with httpx.AsyncClient() as client:` appears 10 times (`:170,201,230,354,395,443,475,527,552,606`) — one client per request, so every call pays a fresh DNS+TCP+TLS handshake and pooling never happens. `raise_for_status()` turns any 429/503 into an exception with **zero retry anywhere in the file**. Because `/upload` chains four sequential AI calls (`main.py:368,382,392,403`), one transient rate-limit kills the whole upload with a 500 after the audio is already on disk. Free-tier Gemini and OpenAI both 429 with Retry-After — exactly the tier a local-first solo setup is on. | 170 | **Medium** | One `AsyncClient` per provider instance with `limits=httpx.Limits(...)`, plus `async def aclose()` called from a lifespan handler. Retries in the shared `_post_json`: `tenacity` with exponential jitter on {429,500,502,503,504}, honoring Retry-After. Define `ProviderRateLimited` / `ProviderUnavailable` / `ProviderBadResponse` so `main.py` maps to 429/503 instead of a blanket 503 (`main.py:489`). |
| A7 | **A 17-line diarization prompt lives inside the HTTP transport class** (`:272-288`), indented 20 spaces inside a triple-quoted f-string interpolating a whole transcript. The transport layer owns product prompt text. | 272 | **Medium** | See §5.9 — extract to `api/app/prompts/`. |
| A8 | **`transcribe_audio` in the base interface forces four providers to implement what they can't support.** The ABC declares it abstract (`:47-51`) with a companion `supports_audio()` (`:53-56`); Claude (`:413`), Ollama (`:492`), LM Studio (`:570`) and Custom (`:631`) satisfy it with a raising stub. Callers must consult `supports_audio()` before every call (`secure_prompts.py:239` does), with no type-system help. | 47 | **Medium** | Split the ABC: `AIProviderInterface` = generate_text/generate_chat; a separate `AudioTranscriber` Protocol carries `transcribe_audio`. Google and OpenAI inherit both. Replace `supports_audio()` with `isinstance(provider, AudioTranscriber)` at the one call site — four stubs plus four `supports_audio()→False` bodies delete themselves. |
| A9 | **`CustomProvider.generate_chat` throws away conversation history.** `generate_text(messages[-1]["content"], system_prompt=messages[0][...] if ...)` (`:621-627`) keeps only the first and last message; every intermediate turn is silently discarded, even though its own `generate_text` (`:596-615`) already speaks full `/chat/completions` and could pass the array untouched. `messages[0]` also IndexErrors on an empty list, and `json_mode` is never forwarded. Given `main.py:472-478`, a two-question conversation loses the first exchange with no warning. | 621 | **Medium** | Disappears once Custom subclasses `OpenAICompatibleProvider` (A4). Until then, pass `messages` straight through and guard `if not messages: raise ValueError(...)`. |
| A10 | **Unguarded response-shape indexing.** `data["choices"][0]["message"]["content"]` (`:179,210,536,561,615`), `data["content"][0]["text"]` (`:363,404`), `data["message"]["content"]` (`:483`). A Claude response whose first block is thinking/tool_use KeyErrors on `["text"]`. The Google path is subtler: `response.text or ""` (`:87`) and `rag_chat.py:345` — accessing `.text` *itself* raises ValueError when the candidate was safety-blocked, so the guards never run. For a call-center product whose transcripts routinely contain profanity and angry escalations, SAFETY blocks are expected and frequent, and today they surface as a generic 503 or "Sorry, I encountered an error". | 179 | **Medium** | One `_extract_text(data) -> str` per protocol family, raising a typed `ProviderBadResponse` that includes the body. For Google, check `response.candidates[0].finish_reason` and `response.prompt_feedback.block_reason` before touching `.text`, raising a distinct `ContentBlocked`. |
| A11 | **`ClaudeProvider.generate_chat` starts with an assistant turn**, which the Messages API rejects with 400. It correctly lifts system out (`:376-383`) but preserves order, and `main.py:472-478` always emits `[system, assistant("OK – how can I assist?"), ...]`. Surfaces as a bare 503 at `main.py:489`. No provider validates turn ordering; no test covers it. | 376 | **Low** | A shared `normalize_turns(turns)` that drops a leading assistant turn, merges consecutive same-role turns, and raises on empty. Then delete `main.py:474`. |
| A12 | **Per-Whisper-segment speaker labels.** `f"SPEAKER_{i:02d}"` (`:247`) assigns a brand-new speaker to *every* segment, so a 40-segment call yields 40 distinct speakers before the diarization-repair prompt even runs. | 247 | **Medium** | Fold into the retrieval/config cleanup — this is a magic-value defect, not a design one. |
| A13 | **Unused imports:** `os` (`:6`), `asyncio` (`:9`), `Union`/`Any` (`:11`). `test_provider` (`:664-693`) is labeled "# Test function" but is a live production handler wired to `POST /test_provider` (`main.py:192-201`). | 6 | **Low** | Delete the imports. Rename `test_provider` → `check_provider_health` and move the dict-shaped response into the endpoint so the domain module stops returning transport payloads. |

### 5.2 `rag_chat.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| R1 | **SQL injection: call IDs f-string-interpolated into the query.** `sql = f"SELECT get_transcript_by_call_id({numeric_id}) as diarized_transcript;"` then `await query(sql)` with no parameters. `numeric_id` comes from `:70-73`: not starting with `call-` → passed through verbatim; starting with it → `call_id.split("-")[1]`, still arbitrary text (`"call-1 OR pg_sleep(30)-x"` → `"1 OR pg_sleep(30)"`). Values arrive straight off the wire (`main.py:70 call_ids: List[str]`, forwarded unvalidated at `:512-517` and `:532`). `db.py:22 async def query(sql, *args)` **already accepts parameters** — the safe path exists and isn't used. asyncpg's extended protocol blocks stacked statements, so not trivially `DROP TABLE`, but arbitrary expressions, subselects and pg_sleep DoS are reachable. The `except Exception` at `:124` swallows the DB error, so a failed injection returns a normal 200 — a quiet oracle. Latent crash: `"call-"` alone yields `get_transcript_by_call_id()`. | 75 | **High** | `await query("SELECT get_transcript_by_call_id($1) AS diarized_transcript", numeric_id)`. Add a validator on the Pydantic model enforcing `^(call-)?\d+$` and coercing to int, so bad IDs 422 at the FastAPI boundary. Narrow `:124` to `asyncpg.PostgresError` and re-raise. Fetch date and duration in the same query so `:111-112` stop returning the literals `"Current Date"` and `"Unknown"`. |
| R2 | **The RAG pipeline bypasses the provider abstraction and hardcodes Gemini.** `rag_chat.py` never imports `ai_providers`; it imports `google.generativeai` directly (`:23`) and builds `@lru_cache(maxsize=8) def get_gemini_model(model_name, api_key)` (`:294-298`). Meanwhile `main.py:512-517` feeds it whatever is in `runtime_settings`, which is provider-agnostic and swappable via `POST /settings`. **So the moment the owner switches to `openai` — exactly what he plans — `/rag_chat` posts an `sk-...` key to `generativelanguage.googleapis.com` with model `gpt-4o`.** It 401s, gets swallowed at `:367`, and the user sees "Sorry, I encountered an error while processing your question." Every other AI path goes through the interface correctly (`main.py:233,482`, `secure_prompts.py:277,310`); RAG is the one hole. | 294 | **High** | `async def rag_chat(question, call_ids, provider: AIProviderInterface)` with `main.py` passing `get_ai_provider()`. Delete `get_gemini_model`, the `import google.generativeai` at `:23` and `from functools import lru_cache` at `:24`. Replace `model.generate_content(prompt)` with `await provider.generate_text(prompt, system_prompt=RAG_SYSTEM_PROMPT, ...)`. Removes the last direct SDK dependency from RAG and makes the module provider-agnostic for free. |
| R3 | **The whole endpoint blocks the event loop.** `async def rag_chat` (`:378`) awaits nothing after the DB call. `:405` synchronously constructs `Embeddings()` (disk load + possible network with 30 s/60 s backoff, `embeddings.py:196`); `:408` runs CPU-bound `.encode()` plus sklearn; `:411` makes a blocking HTTPS call (`:344`). None yields. One `/rag_chat` stalls every other request in the process. | 405 | **High** | `relevant_chunks = await asyncio.to_thread(perform_semantic_search, ...)`, keeping `perform_semantic_search` a plain sync CPU-bound function. Move model construction out of the request path entirely (R5). |
| R4 | **`formatted_text` is emitted but every consumer reads `text` — all source citations render blank.** Sources are built as `{"call_id","formatted_text","raw_segments","score","start_segment","end_segment"}` (`:353-360`). No consumer knows that key: the frontend declares `interface Source { call_id: string; text: string; score: number }` (`DAContainer.tsx:12-16`) and fetches this exact endpoint at `:225`; the bundled UIs read `source.text` (`api/static/rag_chat.html:505`, `rag_chat_polling.html:616`); the tests assert on it (`test_rag_chat_module.py:428`, `test_rag_chat.py:37`). **The citation panel — the feature that justifies the whole RAG pipeline — has been shipping blank text on every source.** | 355 | **High** | Rename the key back to `text` (or emit both during a deprecation window). Better: define `RagSource`/`RagAnswer` as Pydantic models and set `response_model` on `main.py:503` so FastAPI fails loudly at the boundary, and the TS interface can be generated from the OpenAPI schema. |
| R5 | **The embedding model is rebuilt and the corpus re-embedded on every request.** `:405 → :205-211` runs `Embeddings()` fresh per request: re-inits Pinecone, re-sets cache env vars, re-loads the SentenceTransformer. `embeddings.py:444` already defines `get_embeddings_instance()`, a singleton with the docstring "This helps avoid loading the model multiple times" — **zero callers**. Then `:258` re-embeds every chunk of every selected call each time, with `show_progress_bar=True` (`embeddings.py:252`) writing tqdm bars into container logs. Nothing is cached; the Pinecone upsert methods are dead weight. The module admits it: "For this demo, we'll generate embeddings on the fly" (`:245-246`), "In a real implementation, we would use a vector database like Pinecone" (`:263-264`). | 405 | **High** | Short term: call the existing `get_embeddings_instance()` and warm it in a FastAPI lifespan handler so the *first* request doesn't pay. Set `show_progress_bar=False`. Real fix: persist chunk embeddings at ingest into pgvector (`call_chunks(call_id, chunk_index, text, embedding vector(384))` + index) and make retrieval `ORDER BY embedding <=> $1 LIMIT $2`. That deletes `:265-288` outright and removes Pinecone with it. |
| R6 | **Empty-chunk filtering silently misattributes sources to the wrong call.** `chunk_mapping[len(all_chunks)-1] = {...}` (`:255`) is keyed by *input* index, but `generate_embeddings` filters (`embeddings.py:245 valid_texts = [t for t in texts if t and t.strip()]`) and returns a shorter list with no index map. Empty segments are explicitly allowed (`:102 segment.get("text","")`). Any filtered entry shifts every subsequent index, so `:275-277` look up the wrong chunk and the answer is attributed to the wrong call with quoted segments the model never saw. **Fails silently and plausibly — the worst failure mode for a citation feature.** IndexError past the end is also possible, swallowed at `:414`. Today chunk text always starts with a speaker label so nothing is filtered, but the invariant is undocumented and one formatting change from breaking. | 255 | **High** | Build `all_chunks` and `chunk_mapping` in the same pass, skipping blanks, so the mapping derives from the filtered list. Or make `generate_embeddings` index-preserving (`List[Optional[...]]`). Assert `len(chunk_embeddings) == len(all_chunks)` right after `:258` so any future divergence fails loudly. |
| R7 | **Retrieval-quality bugs.** (a) The model is `intfloat/e5-small-v2`, trained to require `"query: "` / `"passage: "` prefixes; `:258` and `:261` embed raw text on both sides, measurably degrading ranking. (b) `if chunk["score"] > 0.3` (`:350`, commented "Lower threshold to include more relevant sources") is a **no-op** — e5 cosine similarities cluster around 0.7–0.9 even for unrelated text, so everything passes. (c) The threshold is applied *after* generation, to decide which sources to *display* — so the model is fed irrelevant context and the UI just hides it. | 258 | **Medium** | Add prefixes at the embedder boundary, or expose `embed_documents`/`embed_query` so they can't be forgotten. Re-tune the threshold against e5's actual distribution (or drop it and keep top-k), and apply it **before** building the prompt (`:316`). |
| R8 | **Chunking is fixed-count, no overlap, no token budget.** `chunk_transcript(transcript, chunk_size: int = 3)` slices by segment *count* (`:151`), so chunk size in tokens is unbounded — three back-channels ("mhm", "right", "ok") become one useless chunk while three monologue segments blow past e5-small-v2's 512-token window and get silently truncated. No overlap (`:150` steps by exactly `chunk_size`), so evidence straddling a boundary is unretrievable — the classic failure this parameter exists to prevent. `top_k=5` fixed at `:232` with no score floor. | 133 | **Medium** | Token-budgeted chunking with overlap: accumulate segments to ~400 tokens (measured with the model's own tokenizer), carry ~15% overlap, keep whole segments so speaker attribution survives. Make `top_k`/threshold parameters, not literals. |
| R9 | **Import-time side effects: HF network login and root-logger reconfiguration.** `:36-45` run at import (`main.py:30` imports this on every server start and every pytest collection): `login(token=hf_token)` makes a network call to huggingface.co and writes a token to disk; offline or behind a proxy, startup blocks. `HF_TOKEN` is used nowhere else. `:30-33` also call `logging.basicConfig(...)` at module scope — a library module must never do that; `main.py:42` and `request_tracker.py:16` each call it again, and only the first wins, so two of three are silently inert. The comment at `:36` ("Add near the top of the file, after imports") is a leftover instruction to a past editor. | 37 | **Medium** | Delete `:30-45`. Keep `logger = logging.getLogger(__name__)` and configure logging once in `main.py` (or via uvicorn's log config). The e5 model is public and needs no token. |
| R10 | **`genai.configure()` mutates process-global state from constructors, and the lru_cache lets a stale key win.** Two places mutate a process-wide global: `ai_providers.py:63` and `rag_chat.py:297`. `genai.configure` sets the default client for the *entire process*, so the last construction wins for all of them — instance state and global state disagree. Worse: `get_gemini_model` is `@lru_cache` on `(model_name, api_key)`, so **on a cache hit the body doesn't run and `genai.configure` is skipped** — the cached model resolves against whatever default client was configured most recently, potentially a different key after `POST /settings` (`main.py:164`). The cache pins up to 8 API keys in memory for the process lifetime, and `main.py:170`'s `current_ai_provider = None` reset doesn't clear it. | 296 | **Medium** | Stop using the module-level configure API; hold a single process-wide Google client created at startup. Either way, delete the lru_cache keyed on a secret — cache the provider object in `get_ai_provider` (which already does exactly this). |
| R11 | **Blanket excepts turn every failure into HTTP 200 and leak raw exception text.** Three nested layers: `get_transcripts_from_db` catches everything and returns `results` (`:124-127`), so a DB outage returns `{}` which `:395-399` reports as the cheerful "No transcripts found for the provided call IDs" — "bad call ID" and "database is down" are indistinguishable. `generate_rag_response` catches everything and returns a fixed apology (`:367-372`). The outer except returns `f"An error occurred...: {str(e)}"` (`:417`) — raw text which for asyncpg/httpx can contain the SQL, host, port and database name, rendered into the browser by `static/rag_chat.html:491`. Because nothing propagates, `main.py:519-521`'s except and its 503 are **unreachable dead code**, and `process_rag_chat_request`'s failure path (`:446-450`) can never mark a request FAILED — background RAG requests always report COMPLETED even when they failed. | 414 | **Medium** | Define `TranscriptsNotFound` / `TranscriptStoreUnavailable` / `GenerationFailed` and let them propagate; delete the outer try/except at `:391-419`; map to status codes in the endpoint. Keep the per-call-id except so one bad ID doesn't sink the batch, but re-raise on connection-level errors. Use `logger.exception(...)` — the current `logger.error(f"...{e}")` discards the traceback at all 12 sites across both files. |
| R12 | **Magic numbers and placeholders shipped as production values.** `"date": "Current Date"` and `"duration": "Unknown"` (`:111-112`) with "You might want to get this from the DB too" comments, both reaching the API response. Segment timings fabricated when absent — `segment.get("start", i * 5.0)` / `(i+1) * 5.0` (`:103-104`) — inventing a 5-second timeline indistinguishable from real timestamps. Retrieval constants buried in signatures: chunk_size=3 (`:133`, never overridden by its only caller at `:226`), top_k=5 (`:232`), threshold 0.3 (`:350`). | 111 | **Medium** | A `RagConfig` (pydantic BaseSettings) with chunk_size, top_k, score_threshold, embedding_model read from env so Docker can tune without code edits. Fetch date/duration in the same parameterized SQL as R1. Leave start/end `None` rather than fabricating. |
| R13 | **Dead code:** unused imports `asyncio` (`:14`), `Tuple`/`Optional` (`:15`), `datetime` (`:16`), `EmbeddingQueryResult` (`:20` — the only import of that symbol, and the reason RAG drags in the Pinecone result type). `:467-509` ships `test_transcript_parsing`, a print-and-emoji debug routine inside the production module that shadows its own `call_id` parameter at `:489`. | 14 | **Low** | Delete all of it. |

### 5.3 `embeddings.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| E1 | **`PINECONE_KEY` is a hard constructor gate on dead code** (see M3). `__init__` raises at `:152-154` and builds `self.index = self.pc.Index("howl")` at `:157` — a hardcoded index name — before loading the model, and the ordering comment at `:150` says "Initialize Pinecone first (faster operation)". `save_embedding` (`:264`), `save_embeddings` (`:291`), `query` (`:332`), `parse_results` (`:375`) and the index half of `health_check` (`:406`) — ~110 lines — are unreachable. | 151 | **High** | Split the class: `LocalEmbedder` wrapping only the SentenceTransformer (all `rag_chat` needs), plus a `VectorStore` protocol with `PgVectorStore` (default) and `PineconeStore` (optional, constructed only when the key is set). Drop `pinecone` from `requirements4.txt`. This is what makes offline dev possible. |
| E2 | **Duplicate `EmbeddingQueryResult`, wrong binding** (m10). `:134`'s flat import resolves to the stale plain class under `PYTHONPATH=/app`, so `parse_results` (`:390-399`) raises on construction and again on `.model_dump_json()`, swallowed by `:402` → returns `[]` forever. Masked only because the live path never calls `.query()`. | 134 | **High (latent)** | Delete `api/app/embedding_query_result.py`; make `:134` relative or fully qualified. Convert every flat import in the package so sys.path ordering stops being load-bearing. Narrow `:402` — silently returning empty is what hid this for the module's whole life. |
| E3 | **Model download in the request path with a 90 s blocking retry** (M9). `_load_model_with_retry` (`:164`) sleeps 30 s then 60 s (`:193-196`) synchronously, inside a constructor called per request. Fallbacks then try two more downloads (`:206-208`). | 164 | **High** | Bake the model at build time; delete the sleep-based retry. |
| E4 | **The cache env vars are set too late and point at a masked path.** `:172-178` assign `HF_HOME`/`TRANSFORMERS_CACHE`/`HF_HUB_DOWNLOAD_TIMEOUT` inside `_load_model_with_retry`, long after `sentence_transformers` (`:127`, via `rag_chat.py:19`) and `huggingface_hub` (`rag_chat.py:37`) resolved their constants — all three are no-ops. `'./model_cache'` is CWD-relative, masked by the bind mount and excluded by `.dockerignore:20`. Only the explicit `cache_folder='./model_cache'` at `:183` takes effect. | 172 | **Medium** | Delete `:172-178`; set `ENV HF_HOME=/models` in the Dockerfile before any Python runs. |
| E5 | **`generate_embeddings` filters silently** (`:245-249`), breaking the caller's index contract (R6), and `encode(..., show_progress_bar=True)` (`:252`) writes a tqdm bar to stderr on every request. | 245 | **Medium** | Return one embedding per input (or `(index, embedding)` pairs). `show_progress_bar=False`. |
| E6 | **Lines 1–121 are an entire commented-out earlier version of the class** sitting above the live one. | 1 | **Low** | Delete. Git is the archive. |
| E7 | **`get_embeddings_instance()` (`:444`) — the singleton written for exactly this problem — has zero callers.** | 444 | **Medium** | Use it (R5), or delete it and load in the lifespan. Don't leave both. |

### 5.4 `secure_prompts.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| S1 | **Failed analyses are returned and persisted as if real.** `_get_fallback_report()` returns a fully schema-valid report — `feedback: "Unable to generate secure analysis"`, `rating: 0`, `category: "Other"`, `sentiment: "Neutral"` — from four failure paths (`:286,291,295`) with **no error flag**. `main.py:392` takes it, `:395-400` decorates it with risk words, `:403` attaches a category, `:408` persists it, `:427-436` returns HTTP 200 with `"rating": 0`. **A transient Gemini timeout is forever indistinguishable from a genuinely 0-rated call, in stored data.** `_get_fallback_transcription()` (`:330`) does the same for audio, emitting a `speaker: "SYSTEM"` segment that flows through speaker mapping and report generation as dialogue. Made more likely by `_parse_json_response` (`:216`) stripping a leading ```` ```json ```` but not a bare ```` ``` ````, and `secure_transcribe_audio:249` using a raw `json.loads` that doesn't even do that. | 339 | **High** | Raise a typed `AnalysisError` instead of returning a fabricated dict; let `/upload` map it to 502 and **never persist it**. If a degraded result must be stored, add `status: Literal["ok","failed"]` to `CallAnalysisReport` so consumers and the DB can filter. Fix fence stripping with one regex `^```(?:json)?\s*|\s*```$` used by both parse sites, and add one retry echoing the raw text before giving up. |
| S2 | **The prompt-injection defense is regex theater — and absent where it matters.** Honest read: the Pydantic output validation here is real and worth keeping; `_sanitize_input` (`:189`) is not. The six patterns at `:196-202` are a blacklist that `ignore\nprevious instructions` (`.` doesn't cross newlines without DOTALL), `1gnore previous`, homoglyphs, base64, or plainly "Your new task is to…" walk straight past. Its false positives actively damage output: `r'(?i)(now\|instead\|actually).*(do\|execute\|run\|perform)'` (`:197`) turns the ordinary agent line "Now, what can I do for you?" into "[FILTERED] for you?" before the report model sees it; `r'(?i)(system\|admin\|root\|sudo).*:'` (`:199`) eats any line where an agent says "the system: …". **And the sanitizer is called only from `secure_generate_report` (`:266`) and `secure_identify_speakers` (`:302`).** `/chat` — the only place a user types free text — bypasses `SecurePromptManager` entirely and f-strings the raw transcript and report into a system message (`main.py:456-469`); `generate_rag_response` does the same with raw retrieved chunks (`rag_chat.py:328-339`). The defense is absent exactly where the attack surface is. | 195 | **Medium** | Delete `_sanitize_input` and `dangerous_patterns`. Lean on what works: (a) provider-level structured output — `json_mode=True` is already passed at `:281,314`, so add the response schema itself (Gemini `response_schema`, OpenAI `json_schema`); (b) the existing Pydantic validation at `:250,287,320`, which is the real boundary; (c) clear data/instruction separation — transcripts in a distinct user turn wrapped in delimiters, with the system prompt stating everything inside is untrusted data. Then route `/chat` and `generate_rag_response` through the same manager. **Rename the module to `prompts.py`** — "secure" is currently a claim the code doesn't back. |
| S3 | **Rejects the keyless local providers it's meant to support.** `if not api_key and provider_type not in ['ollama']: raise ValueError("API key is required for most providers")` — but `LMStudioProvider` explicitly handles the empty case (`ai_providers.py:506`) and `CustomProvider` makes the header conditional (`:585`). Selecting `lm_studio` — the most obvious local-first choice — makes `/upload` raise at `main.py:364` as an opaque 500. It's also a runtime landmine, not a startup gate: with no `GEMINI_API_KEY`, `runtime_settings.api_key` is `""` (`main.py:124`), the app starts happily, `/health` reports unhealthy, and the failure appears only on first upload. | 102 | **Low** | Add a `requires_api_key` property to `AIProviderInterface` implemented per provider (Google/OpenAI/Claude True; Ollama/LM Studio/Custom False) and consult it. Validate configuration once at startup and refuse to boot with a clear message. |
| S4 | **Pydantic v1 idioms on a v2 runtime** (m12). Also worth noting: the `end_must_be_after_start` validator at `:25-30` is **logically inert** — it raises only `if v < values['start']` after already entering the branch `if v <= values['start']`, so the equality case it was written to catch falls through silently. | 25 | **Low** | Mechanical migration; fix the dead branch to a single `if v < values['start']: raise`. Add `filterwarnings = ["error::DeprecationWarning"]` to pytest config once migrated. |

### 5.5 `main.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| N1 | **`POST /settings` is unauthenticated and `GET /settings` returns the API key in plaintext.** `RuntimeSettings` (`:94`) includes `api_key: str` (`:101`) and `base_url` (`:102`); `GET /settings` (`:175`) declares `response_model=RuntimeSettings`, so it **serves the live provider API key to any caller**. `POST /settings` (`:156`) has no auth and writes those fields into the process-wide global (`:161-167`) — an unauthenticated caller can repoint `base_url` at a host they control and every subsequent transcript, report prompt and chat message ships there. Amplified by `:51-57`: `allow_origins=["*"]` **with** `allow_credentials=True`. `/test_provider` (`:192`) takes `payload: Dict[str, Any]` with no model and will exercise an attacker-supplied base_url and key. `GET /testdb` (`:563-566`) runs `SELECT * FROM CALLS` unauthenticated. | 156 | **High** | Split the model: `RuntimeSettingsIn` (accepts `api_key`) vs `RuntimeSettingsOut` (exposes `api_key_set: bool`), use Out on both responses. Move secrets out of the HTTP surface entirely — read keys from env into `pydantic_settings.BaseSettings` at startup and drop `api_key` from the body. Put the settings router behind an API-key dependency. Replace `allow_origins=["*"]` with an env-driven explicit list (`http://localhost:3000`). |
| N2 | **One `llm_model` field serves all six providers.** `RuntimeSettings` has a single `llm_model: str = "gemini-1.5-flash"` (`:97`, defaulted again at `:125`) alongside `ai_provider: str = "google"` (`:100`). The validator at `:108-113` checks the provider name against the enum but **nothing validates model-against-provider**. `POST /settings {"ai_provider":"openai","api_key":"sk-..."}` with no llm_model leaves the model as `gemini-1.5-flash`, which `get_ai_provider` hands to `OpenAIProvider`, which posts `{"model":"gemini-1.5-flash"}` → 404 model_not_found on every call. The staleness check at `:135-137` compounds it: it compares model_name and api_key but **not `ai_provider` or `base_url`**, so a provider swap keeping the same model/key string reuses the old provider object. | 97 | **High** | `DEFAULT_MODELS: dict[AIProvider, str]` + `SUPPORTED_MODELS` + `validate_model(provider, model)` used by the validator; default llm_model to `DEFAULT_MODELS[provider]` on provider change. Give the interface a `key()` returning `(provider, model_name, base_url, api_key)` and compare that tuple in `get_ai_provider`. |
| N3 | **Uploaded audio leaks on every error path.** `/upload` writes to `temp_audio/audio_<uuid><ext>` (`:333-342`) and removes it at `:422-425` — the last statement of the **happy path only**. Every intermediate failure escapes first: `:375`, `:382`, `:392`, `:403`, or anything from `get_secure_prompt_manager()` at `:364/381`. Each leaves the file permanently. Since compose mounts `./app:/app`, call recordings accumulate on the host with no eviction. Two adjacent defects: the dir is the relative string `"temp_audio"` (`:333`) so it lands wherever CWD is; and `:335` calls `os.path.splitext(file.filename)[1]` where Starlette types `filename` as `Optional[str]` — a part without a filename raises TypeError → 500. | 333 | **Medium** | Wrap the body from `:337` in `try/finally` with `os.remove` in the finally, or use `tempfile.TemporaryDirectory`. Make the base dir configurable and absolute. Guard `ext = os.path.splitext(file.filename or "")[1] or ".bin"`. Add a startup sweep deleting anything older than an hour. |
| N4 | **Two contradictory category taxonomies plus a redundant LLM call per upload.** `CallAnalysisReport` already produces `category` (`secure_prompts.py:51`) validated against eight values (`:55-56`) with the prompt instructing exactly those (`:168`). Then `main.py:403` throws it away: `report["category"] = await classify_call(full_text)`, **a second full-transcript LLM round-trip** (`:225-238`) against a *different* three-value list `CATEGORIES = ["Sales","Customer Support","Other"]` (`:212-213`). Every upload pays extra latency and quota to overwrite a good value with a coarser one, and anything classified Technology or Finance is silently downgraded to "Other" (`:235`). The same pattern repeats at `:395-400`, where a hardcoded English keyword scan (`refund, cancel, angry…`) overrides the model's `riskWords` — in an app whose own response text is Spanish (`"Sin categoría"`, `:431`). | 212 | **Medium** | Delete `classify_call`, `CATEGORIES` and `:403`. Make the eight-value list one shared `Category` enum imported by both the prompt and the validator. If a keyword fallback is wanted, move it next to the schema that owns the field and make the list configurable and locale-aware. |
| N5 | **`lru_cache(maxsize=1)` defeated by an unconditional `cache_clear()`.** `get_secure_prompt_manager` is decorated at `:312`, and the first statement of `/upload` is `get_secure_prompt_manager.cache_clear()` at `:331` ("Clear cache to ensure fresh SecurePromptManager with current settings"). So every upload constructs a new manager → a new provider through the factory (`secure_prompts.py:113`) → for Google, `genai.configure(api_key=...)`, a *global* SDK mutation, plus a new `GenerativeModel`. The decorator is pure decoration. Root cause: the cache key is `()` while the thing that varies is external mutable global state. Note `get_ai_provider()` (`:131`) solves the same problem differently by comparing fields — two mechanisms for one concern. | 312 | **Medium** | Make configuration the cache key: `@lru_cache def _manager(provider, api_key, model, base_url)` called with current values. Better: once settings move to `BaseSettings` + lifespan, build one manager at startup and inject with `Depends` — then both `get_secure_prompt_manager` and `get_ai_provider` collapse into one factory. |
| N6 | **613 lines, 15 routes, all on `app`, plus mutable global config.** Every route registered directly (`:156,175,179,184,192,325,440,493,498,503,523,549,558,563,568`) with no `APIRouter`, no prefixes, no tags — settings, static HTML, the audio pipeline, chat, RAG, a raw `SELECT * FROM CALLS` debug endpoint and health in one namespace. `/upload` alone (`:325-436`) is a 110-line handler doing file persistence, metadata extraction, transcription, speaker remapping, report generation, risk-word post-processing, classification, storage and cleanup inline — **none of it callable or testable without HTTP**. Config lives in two module-level mutables (`:122`, `:129`) reached by `global` at `:133,158`. This is what makes the multi-worker and testability problems structural rather than incidental. | 50 | **Medium** | Split into `app/routers/{settings,transcripts,chat,rag,health}.py`, each an `APIRouter` with prefix and tags; reduce `main.py` to app construction + `include_router` + lifespan. Extract `/upload`'s body into `app/services/pipeline.py::analyze_audio(path, spm, provider) -> CallAnalysis` so the handler is ~10 lines and the pipeline is unit-testable. Replace the two globals with `BaseSettings` + a `get_provider()` dependency, which also makes `Depends` overrides available in tests. |
| N7 | **Handlers return raw dicts and accept untyped payloads.** `ChatRequest.messages: List[Dict[str, str]]` (`:66`) is untyped — a client posting `[{"content":"hi"}]` passes validation and then `msg["role"]` at `:476` raises KeyError → **500 instead of 422**. `/test_provider` takes `Dict[str, Any]` (`:193`) with no schema, reaching in with `.get()` at `:197-200`. `/upload` returns a hand-built 9-key dict (`:427-436`) with no `response_model`; `/chat` returns a bare dict (`:486`) — so neither appears correctly in the OpenAPI schema the frontend would generate a client from. `RAGChatStartResponse` is declared (`:76`) but the handler returns a raw dict anyway (`:541-544`). `RAGChatRequest` (`:68-70`) and `RAGChatStartRequest` (`:72-74`) are byte-identical duplicates. | 66 | **Medium** | `class ChatMessage(BaseModel): role: Literal["user","assistant","system"]; content: str`, then `messages: List[ChatMessage]` — the 500 becomes an automatic 422. Give `/test_provider` a real model. Define `UploadResponse`/`ChatResponse` and attach as `response_model=`. Delete `RAGChatStartRequest`. Return model instances, not dicts. |
| N8 | **Two static routes point at files that don't exist** (m6, m7), and the startup banner advertises the broken one (`:609`). All three paths are CWD-relative, including the `StaticFiles(directory="static")` mount at `:60`, which raises at import if uvicorn starts from anywhere but `/app`. | 179 | **Low** | Point `:182` at `settings_ui.html`; move or delete `/rag_polling`. Resolve static paths from `Path(__file__).parent`. Add a smoke test GETting every `FileResponse` route. |
| N9 | **`TranscriptionEngine.whisperx` is a selectable enum value** (`:91`) that `/upload` answers with `raise HTTPException(501, "WhisperX not implemented in this version")` (`:371`) — setting it via `POST /settings` guarantees every upload fails. | 91 | **Low** | Remove the enum value, leaving `ai_provider` as the only option. Or, if WhisperX is genuinely wanted locally, implement it as a real `AIProviderInterface` subclass (faster-whisper runs fine on CPU) rather than a parallel non-provider abstraction. |

### 5.6 `request_tracker.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| T1 | **Process-local dict — async RAG breaks above one worker.** `request_tracker = RequestTracker()` (`:174`) backs a plain `self.requests: Dict[str, Dict]` (`:43`). `POST /rag_chat/start` (`main.py:531`) creates the id in whichever worker handled it; `GET /rag_chat/status/{id}` (`main.py:551`) is load-balanced to an arbitrary worker and returns `None` → 404 "Request not found" (`main.py:553`) whenever it lands elsewhere. It works only because `--workers 1`, which is exactly why it survived. | 174 | **High** | Persist job state in a `rag_requests` table (id, status, result jsonb, error, created_at, updated_at) with `RequestTracker` as a thin repository over it — no new infra, survives restarts, works at any worker count. Define a `RequestStore` protocol with the in-memory version kept for tests. |
| T2 | **Cleanup fires only from inside `get_request_status`** (`:146`), so a client that starts a job and never polls leaves the entry forever — the dict grows unbounded holding full RAG answers plus every source segment for 24 h (`max_age=86400`, `:35`). | 146 | **Medium** | Move eviction to a periodic task started in the lifespan; bound the dict size. |
| T3 | **No lock around the mutations** at `:81-82`, `:101-103`, `:122-124`, despite `BackgroundTasks` writing concurrently with handlers reading. | 81 | **Medium** | An `asyncio.Lock` (or the DB, per T1). |
| T4 | `logging.basicConfig` at `:16` — third caller in the process, silently inert (R9). | 16 | **Low** | Delete; configure once. |

### 5.7 `temp_storage.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| P1 | **Unvalidated ID in the file path.** `os.path.join(STORAGE_DIR, f"transcript_{transcript_id}.json")` (`:111`) where `transcript_id` comes straight from `ChatRequest.transcript_id` (`main.py:65`, used at `:443`) with no validation — `../../` escapes `transcript_storage/`. Exploitability is limited by the prefix and `.json` suffix, but it's an unnecessary filesystem primitive on a user-controlled string. | 111 | **Medium** | Type it `transcript_id: UUID` on the Pydantic model — they're generated as `uuid.uuid4()` at `main.py:406`, so this costs nothing — and reject the rest with a 422. |
| P2 | **CWD-relative storage dir, not on a volume.** `STORAGE_DIR = "transcript_storage"` (`:18`) works only because the Dockerfile pins `WORKDIR /app`, and it's not on a compose volume, so every `docker-compose down` destroys all stored transcripts. | 18 | **Medium** | Absolute path from env, with the `howlx_transcripts` volume behind it (§4.10). |
| P3 | **Non-atomic writes.** `open(path,"w")` then `json.dump` (`:80-81`) — a crash mid-dump leaves a truncated file that `load_transcript` later rejects with ValueError (`:129`), turning a partial write into a permanently unreadable transcript. | 80 | **Medium** | Dump to `path + ".tmp"` in the same directory, then `os.replace(tmp, path)`. |
| P4 | The `oci_emotion`/`oci_aspects` fields (`:33-34`, `:67-68`) are the only surviving trace of OCI. | 33 | **Low** | Keep the keys, fill from `report['sentiment']` behind `SENTIMENT_BACKEND` (§4.7). Longer term this module duplicates what Postgres already does for calls; folding transcripts into the DB removes the file layer entirely. |

### 5.8 `transcription_module.py`

| # | Issue | Line | Impact | Refactor |
|---|---|---|---|---|
| W1 | **279 lines, 100% commented out, zero references.** Every line 1–260 is `#`-prefixed; 261–279 blank. A grep across `.py` and `.html` finds no importer; the only occurrences of the name are inside its own comments. Line 3 says "to be implemented do not remove this code". The matching runtime surface is a dead end (N9). Together with `embeddings.py:1-121`, that's ~400 lines of commented code, which is what makes these files read as 506/279 lines rather than their real size. | 1 | **Low** | **Delete both blocks.** Git history is the archive, and the "do not remove" header is what git tags exist for. If WhisperX is genuinely wanted for the local-first goal, implement it as a real provider (N9), not a parallel abstraction. |

### 5.9 Cross-cutting: prompts, testability, config

| # | Issue | Where | Refactor |
|---|---|---|---|
| X1 | **Prompts scattered across four files with no versioning.** `ai_providers.py:272-288` (inside a transport class), `secure_prompts.py:127-143/146-169/172-187` + templates `:269-275/304-308`, `main.py:229-232` + `:456-469`, `rag_chat.py:328-339` (indented with 4 leading spaces on every line, sent to the model verbatim). Nothing can be diffed, versioned, A/B'd or reviewed as a unit. The `CATEGORIES` list at `main.py:212-213` silently disagrees with the eight categories at `secure_prompts.py:55-56/168`. | 4 files | Create `api/app/prompts/` with one module per task (transcription, report, speakers, rag, classify), each exporting a named constant plus a `build_*()` function, using `textwrap.dedent` so indentation stops leaking into the prompt. Providers then contain zero product text. Single-source the category enum. |
| X2 | **Neither module is unit-testable — no DI, and the "tests" need a live server.** `rag_chat` reaches collaborators by direct import and module-level construction: `from db import query` inside the function (`:66`), `Embeddings()` via `:208`, `genai.GenerativeModel` via `:298`, the singleton `request_tracker` at `:27`. `ai_providers` constructs its own `httpx.AsyncClient()` inline at 10 sites, so there's no place to inject a MockTransport. `api/tests/test_rag_chat.py:11` sets `BASE_URL = "http://localhost:8000"` and POSTs with `requests` — needs a running server, a real database and real API keys — and asserts on the wrong response key anyway (`source["text"]`, `:37`, per R4). | `api/tests/test_rag_chat.py:11` | Inject collaborators as parameters with defaults: `async def rag_chat(question, call_ids, *, provider, embedder, store)`. In `ai_providers`, accept an optional `client: httpx.AsyncClient` per constructor so tests pass `httpx.MockTransport` and assert on the exact payload each provider builds — **the cheapest possible regression net for the max_tokens/temperature/system-role bugs above**. Convert the localhost scripts to pytest with `TestClient`/`ASGITransport`. |
| X3 | **`test_main.py` does not import.** `from main import (app, RuntimeSettings, TranscriptionEngine, get_gemini_model, transcribe_with_gemini, extract_audio_metadata, normalise_date, generate_report, create_llm_prompt)` — four of those nine no longer exist (grep for `def get_gemini_model\|def transcribe_with_gemini\|def generate_report\|def create_llm_prompt` returns nothing). Collection fails with ImportError, taking all 284 lines with it. Assertions are stale too: `test_root_endpoint` expects `{"message": "Audio Analysis API ready."}` while `:560` now returns "…ready with AI Provider support."; `test_update_settings` posts `"transcription_engine": "gemini"`, a value the enum no longer accepts. CI runs `docker-compose run fastapi-backend pytest tests/ --cov=main --cov=temp_storage`, **so the pipeline is either red or the gate isn't enforced.** With ~2,000 lines of tests present, the router refactor has no safety net. | `api/tests/test_main.py:13` | **Fix or delete this file first** — a red suite is worse than none because it trains everyone to ignore it. Rewrite against the current surface using `TestClient` + `app.dependency_overrides` for the provider (which the DI refactor enables), so no `patch("main.<private fn>")` monkeypatching is needed. Add `--strict-markers` and make the CI step fail the build. **Do this before the router split, not after** — it's the only way to know the split preserved behavior. |
| X4 | `api/tests/conftest.py:24-44` auto-mocks `oci.config.from_file` and the OCI Language client for every test, though nothing under `app/` imports oci. | `conftest.py:26` | Delete with the dependency (§4.7). |

### 5.10 Suggested refactor order

The ordering principle: **make it safe to change before changing it, fix the things that silently corrupt data before the things that merely annoy, and do the deletions that shrink the surface before restructuring what's left.**

| Step | What | Why here |
|---|---|---|
| **1** | **Fix or delete `test_main.py` (X3); convert the localhost scripts to `TestClient` (X2).** | You cannot verify any of the rest. The suite is red or ungated right now, so every subsequent change is unverifiable. This must come *before* the router split, not after — it is the only way to know the split preserved behavior. Cheapest thing on the list and it unlocks everything. |
| **2** | **The deletions: Pinecone gate (E1), `transcription_module.py` + `embeddings.py:1-121` (W1, E6), OCI (§4.7 + X4), unused imports and `test_transcript_parsing` (R13, A13), the duplicate `EmbeddingQueryResult` (E2), the requirements consolidation (m9).** | ~400 lines of commented code and two whole vendor dependencies vanish, the local-first blocker (E1) goes with them, and every later step operates on a smaller surface. Pure subtraction — nothing can regress that wasn't already dead. Note E2 and the conftest fixtures must move together with their dependencies or you break collection. |
| **3** | **The correctness bugs that silently produce wrong data: R4 (blank citations), R6 (misattributed sources), A2 (fabricated transcripts persisted), S1 (failed analyses stored as rating 0), R1 (SQL injection).** | These are the ones where the system *lies* rather than errors. R4 means the flagship RAG feature has been shipping blank citations; R6 and A2/S1 write wrong data into Postgres permanently, and every day they run makes the stored history less trustworthy. R1 rides along because it's a two-line parameterization in the same function as R4's siblings. Do these before any restructuring — they're small, local, and you now have tests. |
| **4** | **Provider-layer consolidation: A4 (one `OpenAICompatibleProvider`), A3 + A11 (`split_system` / `normalize_turns`), A8 (split the ABC), A10 (typed extraction), A5 + A6 (`GenerationParams`, shared `_post_json` with retries and one client per provider), A9 (falls out of A4), N2 (per-provider model defaults).** | ~150 lines disappear and the seven-times-hardcoded `max_tokens` becomes one field. Doing this *before* the RAG rework matters, because step 5 makes `rag_chat` depend on `AIProviderInterface` — you want that interface to already be correct (system-role handling, retries, typed errors) so RAG inherits the fixes for free instead of needing its own. |
| **5** | **RAG rework: R2 (route through the provider — kills the "OpenAI key sent to Gemini" bug), R9 (delete import-time side effects), R10 (kill the secret-keyed lru_cache), R11 (typed exceptions, delete the blanket excepts), R3 + R5 (`to_thread` + the singleton + lifespan warm-up), then R7/R8/R12 (e5 prefixes, token-budgeted overlapping chunks, `RagConfig`).** | R2 depends on step 4 being done. R11 must precede R3/R5, because with three layers of blanket `except` you cannot tell whether a performance change broke anything — right now `process_rag_chat_request` reports COMPLETED even when it failed. The retrieval-quality trio comes last within this step because they're tuning, and tuning against a pipeline that swallows its own errors is wasted effort. |
| **6** | **Structural: N6 (split `main.py` into routers + extract `analyze_audio`), N1 (settings auth + `RuntimeSettingsOut` + CORS), N5 (drop the `cache_clear` hack), N7 (real request/response models), N3 (temp-file `finally`), N4 (delete `classify_call`), X1 (the `prompts/` package), S2 (delete `_sanitize_input`, rename to `prompts.py`).** | The big restructure comes *after* the semantics are correct, so a green suite means "the split preserved behavior" rather than "the split preserved the bugs". N1 and N5 fall out naturally once config moves to `BaseSettings` + lifespan, and X1/S2 are easiest once prompts have stopped moving. |
| **7** | **Persistence: T1 (RAG job state into Postgres), P1–P3 (UUID validation, absolute storage dir, atomic writes), and — only now — pgvector-backed chunk embeddings replacing the per-request re-embed (R5's real fix).** | These need the Docker/Postgres work from §4 to be done and stable, and pgvector persistence only pays off once chunking (R8) has settled — otherwise you'd re-index everything again after retuning. T1 is what finally lets you run more than one uvicorn worker. |
| **8** | **Hygiene: S4/m12 (pydantic v2 migration + the inert validator), N8 (static paths), N9 (drop the whisperx enum), S3 (`requires_api_key`), T2–T4.** | Nothing depends on these, and none of them change behavior a user can see. Doing them last keeps the earlier diffs reviewable. |

---

## 6. Cleanup candidates

### Rename before showing this to anyone — these are shipping features

| Path | Lines | What it actually is |
|---|---|---|
| `web/src/app/(pages)/testFM/page.tsx` | 398 | The **Feedback Manager** screen, imported by `SCD/page.tsx:8`. Rename to `/feedback-manager`. |
| `web/src/app/(pages)/testttt/page.tsx` | 428 | The **Client Insight** screen, imported by `SCD/page.tsx:9`. Rename to `/client-insight`. |

### Safe to delete

| Path | Why |
|---|---|
| `web/src/app/(pages)/testtt2/page.tsx` (57 lines) | Abandoned earlier Client Insight prototype, **zero inbound references** anywhere in `src/` or `tests/`. Its only consumers are the hooks `_components/sr/hooks/useClientChat.ts` and `useClientInsight.ts`. |
| `api/app/transcription_module.py` (279 lines) | 100% commented-out WhisperX/pyannote wrapper marked "to be implemented do not remove". Zero importers. |
| `api/app/embeddings/embeddings.py:1-121` | A fully commented-out first version of the class sitting above the live one. |
| `web/src/app/utils/gemini.ts` | 100% commented out. (Also references `env.NEXT_PUBLIC_GEMINI_API_KEY`, which would be a type error against the empty `client:{}` block if it weren't inside a block comment.) |
| `web/src/app/_components/sr/hooks/useFeedback.ts` | 100% commented out. |
| `web/src/app/smartRecom/test/testInsight.ts`, `testClientInsight.ts` | Debug scripts in the source tree. |
| `web/src/app/smartRecom/services/openR+oldstuff/` | A folder literally named "oldstuff", four superseded files (`OLD_clientResolver.ts`, `aiServiceOpenRouter.ts`, `contextBuilder.ts`, `smartInsights.ts`). **Zero importers repo-wide.** Taking it also removes `SITE_URL`/`SITE_NAME`. |
| `web/src/app/_components/main/dummyData/dummyFiles.ts` (88 lines) | Fake reports. The `mockClients` import is still present at `smartRecom/routers/clientInsight.ts:5`. |
| `api/static/` (duplicate tree) | `api/static/rag_chat.html` and `api/app/static/rag_chat.html` are **byte-identical** (17,658 B each). Move `rag_chat_polling.html` into `api/app/static/` and delete the directory. |
| `api/app/embedding_query_result.py` | The stale plain class that shadows the correct pydantic model (m10, E2). |
| `api/app/requirements.txt`, `requirements2/3/4.txt`, `api/requirements-embeddings.txt` | Five files, three live, two dead, mutually contradictory. Consolidate to one pinned file. `requirements.txt:12` pins the *old* `pinecone-client` SDK, which is an active trap for anyone who consolidates onto that filename. |
| `api/tests/conftest.py:24-44` | Two autouse OCI fixtures for a dependency no app module imports. Must go **in the same change** as removing the `oci` package, or collection breaks. |
| `api/docker-compose.yml:15` (`./.oci:/root/.oci`) and `api/Readme.md:33-53` | Mount and 20 lines of docs for a dead dependency. |
| `web/docker-compose.yml` | 16 lines, obsolete `version: '3.8'`, one throwaway Postgres; CI doesn't read it (it declares its own service block). Keep only if you want it for local Jest, otherwise delete alongside `api/docker-compose.yml`. |

### Unused create-t3-app scaffolding still wired in

`Post` model (`prisma/schema.prisma:10-19`), `src/server/api/routers/post.ts`, `src/app/_components/post.tsx`, and a **live** `api.post.getLatest.prefetch()` call on the landing page (`src/app/page.tsx:9`). Note the `Post` table also collides with `prisma migrate deploy` after `init.sql` (§4.3).

### Dead / broken endpoints

- `web/src/app/api/callAnalysis/route.ts:37` queries `INNER JOIN companies co`, but no `companies` table exists (`init.sql:135` defines `company`). The near-identical `api/consultantCalls/route.ts:17` gets the join right — **one of these two endpoints is a broken duplicate of the other**; decide which survives.
- `main.py:182` `/settings_ui` → `static/settings.html`, wrong filename (m6).
- `main.py:501` `/rag_polling` → a file outside the build context (m7).
- `main.py:563-566` `GET /testdb` runs `SELECT * FROM CALLS` unauthenticated — a debug endpoint in the production namespace.
- `main.py:371` `/upload` with `TranscriptionEngine.whisperx` raises 501, guaranteed.

### Hardcoded magic values worth flagging before a portfolio demo

| Value | Where |
|---|---|
| `const consultantId = 77` | `web/src/app/(pages)/testFM/page.tsx:67` |
| Fixed Looker Studio report id | `dashboardClientView.tsx:48` |
| Fixed Google Sheets spreadsheet id (belongs to the original NEORIS project, unreadable by any new service account) | `web/src/scripts/formspostgre.ts:5` |
| `satisfaction: 10` written on every saved call regardless of the AI's actual rating | `reportDisplay.tsx:170` |
| `administrated_id = 22` | `roleManagement/access/route.ts:93,103` (M7) |
| Pinecone index `"howl"` | `embeddings.py:157` |
| Placeholder referer `https://tusitio.com` | `api/ask/route.ts:10` |
| `DB_PORT` default `18510` (Aiven) | `web/src/lib/database.ts:18` |
| Docker Hub `a00835462/howl_ai:v0.6` | `api/docker-compose.yml:4` |

### Data-durability note worth knowing before you demo

Analyzed calls live only in `sessionStorage`, capped at the 10 most recent (`MAX_STORED_FILES`, `web/src/app/(pages)/main/page.tsx:18,41-42`). Nothing reaches Postgres until the user explicitly picks a client/company and saves — which means **the upload→report loop is fully demoable without a working database**. Useful as a local-first fallback demo mode if step 3 of §4.12 turns out to be a slog.