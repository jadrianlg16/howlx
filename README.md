<div align="center">

<img src="docs/media/brand.webp" alt="HowlX — powered by artificial intelligence" width="820">

**Every support call, turned into intelligence.**

</div>

---

HowlX is a call-intelligence platform for a customer-service organisation. A
consultant uploads or records a customer call; the system transcribes it with
speaker diarization, then produces a structured report — summary, coaching
feedback, key topics, emotions, sentiment, risk words, a 0–5 agent rating, a
0–10 satisfaction score and a category. Reports are stored against a client,
company and consultant, so the platform accumulates a searchable history that
powers call logs, satisfaction dashboards and cross-call analytics.

Built as a Tecnológico de Monterrey capstone with NEORIS Digital Consulting as
industry partner, by a team of six. Awarded at EXP TEC.

Originally deployed across Vercel, Aiven, an Oracle Cloud sandbox and Pinecone.
It now runs entirely from `docker compose up` on one API key — see
**[docs/MIGRATION.md](docs/MIGRATION.md)** for what each of those services was
actually doing, which in several cases turned out to be nothing.

<img src="docs/media/home.webp" alt="Call workspace: transcript, AI-generated report, and the assistant panel">

## What it does

**Capture** — upload an audio **or video** recording, or record in-browser. A
Zoom, Teams or Meet export works directly: ffmpeg demuxes the audio track and
re-encodes it to 16 kHz mono Opus before anything reaches a model, so an hour
of speech travels as ~11MB instead of the size of the video it came from, and
the MIME type a provider sees is never a guess. The recorder mixes microphone
and system/tab audio through the Web Audio API, so both sides of a call are
captured — and tells you when the shared screen carries no audio, which would
otherwise record one side in silence.

**Analyse** — the call is transcribed with speaker diarization, a second LLM
pass renames `SPEAKER_00`/`SPEAKER_01` to Agent/Customer, and a third produces
the structured report. Every response is parsed into a Pydantic model, and
transcription or report failures **fail loudly** with a 502 rather than storing
a placeholder. The speaker rename is the one stage allowed to degrade — it is
cosmetic, so a failure keeps the raw `SPEAKER_00` labels and the upload
proceeds.

**Ask** — a per-call assistant answers questions grounded in that call's report
*and* full transcript. (The landing page advertises follow-up email drafting;
that is mock copy, not a shipped feature.)

**Aggregate** — call logs with role-scoped visibility (consultants see their own
calls, supervisors their supervisees, administrators everything), satisfaction
dashboards per company, and client/company management.

**Three AI tools** on top of the accumulated history:

| Tool | What it does | Runs on |
|---|---|---|
| Deep Analysis | RAG Q&A across selected calls, answering with per-source relevance and the exact quoted speaker lines | the provider abstraction |
| Client Insight | Fuzzy-matches a client name in chat, returns a pre-call briefing — summary, dominant emotion, top-3 topics, recommendation | the provider abstraction |
| Feedback Manager | Per-consultant metrics over day/week/month with period-over-period deltas, charts, top-5 clients, and an AI-written coaching summary | metrics: SQL · summary: the provider abstraction |

That third column used to matter: there were **two independent AI paths** — one
through the Python provider abstraction, one constructing a Gemini client
directly in TypeScript — so switching provider in the admin settings page
changed the analysis pipeline and nothing else. There is one path now. Every
feature above runs on whatever provider is configured, through `POST /generate`.
See [docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md).

<img src="docs/media/devices.webp" alt="The AI Tools hub across desktop, laptop and phone">

## Stack

**web/** — Next.js 15 (App Router) on the T3 stack: React 18, TypeScript,
Tailwind, Prisma 5, tRPC v11, next-auth v5. Sign in with email + password or
Microsoft Entra ID SSO. A separate JWT REST surface at `/api/app/*` serves a
SwiftUI iOS client.

**api/** — FastAPI. Transcription, report generation, chat and RAG behind one
provider interface. `google-generativeai` is the only vendor LLM SDK actually
imported; OpenAI, Claude, Ollama and LM Studio are all spoken to over raw HTTP.

**db** — Postgres 16 via the `pgvector/pgvector:pg16` image. The extension is
enabled and ready, but no table has a vector column yet — retrieval currently
ranks in memory. See [why](docs/MIGRATION.md#why-not-just-move-to-pgvector).

### The AI layer in one table

| | |
|---|---|
| **Providers** | Gemini · OpenAI · Claude · Ollama · LM Studio · any OpenAI-compatible endpoint |
| **Switchable** | At runtime from the admin settings page, and persisted to the `ai_settings` table so a restart keeps it |
| **Model lists** | Read from the backend on demand, not hardcoded — the settings page asks Ollama/LM Studio/OpenAI/Claude/Gemini what they actually have |
| **Can transcribe** | Gemini and OpenAI only. The other four break uploads, and say so up front |
| **Diarization** | Gemini: native, one multimodal pass. OpenAI: Whisper + a guarded second attribution call |
| **Cost per upload** | 3 LLM calls on Gemini, 4 on OpenAI |
| **Embeddings** | `intfloat/e5-small-v2`, baked into the image, loaded once per process |
| **Retrieval** | Exact in-memory cosine similarity — normalised dot product, `argpartition` top-5. No vector database is queried |
| **Chunking** | 3 transcript segments per chunk, 1 segment of overlap |
| **Injection defence** | Structural fencing + schema validation. The old regex scrubber was removed — it was both [evadable and destructive](docs/AI-ARCHITECTURE.md#what-was-there-before-and-why-it-was-removed) |

Full detail — the interface, the capability matrix, the retry behaviour, the RAG
internals, the prompt layer and the known gaps — is in
**[docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md)**.

## Running it locally

```bash
cp .env.example .env
```

Fill in three values — the rest have working defaults:

| Variable | How to get it |
|---|---|
| `AUTH_SECRET` | `openssl rand -base64 32` |
| `JWT_SECRET` | `openssl rand -base64 32` |
| `GEMINI_API_KEY` | Free at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) |

Then:

```bash
docker compose up --build
```

The app is at **http://localhost:5029**. The FastAPI service is not published to
the host — the browser reaches it through the web origin at `/backend/*`. The
Swagger page at `/backend/docs` renders but cannot load its schema, because
FastAPI is built with no `root_path` and so points the browser at an absolute
`/openapi.json` that the rewrite doesn't cover; `/backend/openapi.json` returns
the spec directly.

First build takes a while: it installs the CPU-only PyTorch wheel and bakes the
embedding model into the image so the first RAG query isn't a 90-second stall.

### If the demo login fails, you have a stale database volume

Postgres runs `db/init` **only on an empty data directory**. A volume left
behind by an earlier run — including one created before the seed and the three
reconstructed functions existed — is silently reused, so the login fails, Logs
is empty and `get_calls_by_range_v3` does not exist, with nothing on screen
explaining why.

Volumes are namespaced by compose project, so running this repo directly and
running it from the Project Dashboard (`-p sidetool-howlx`) build two separate
databases. To start clean:

```bash
docker compose down -v && docker compose up --build
```

`down -v` deletes that project's database volume. Both launch paths also
published 5029; set `WEB_PORT` in `.env` to run them side by side.

### Signing in

The database seeds a demo administrator:

```
demo@howlx.local / demo1234
```

Auth is not bypassed, and shouldn't be — every gated page resolves its role by
looking up a `consultant` row for the session user, so a session without one is
just as stuck. The seed creates that whole chain, plus six companies, six
clients and three analysed calls so Logs, Call Analysis and the Feedback
Manager have something to render. See [db/init/README.md](db/init/README.md).

### Running transcription locally

Transcription and analysis are separate backends. Left alone, one provider does
both — the default, and what every earlier version did. Point them apart and
the audio never leaves the machine:

```bash
docker compose --profile local-whisper up -d
```

Then in **AI settings → Transcription backend**: provider `openai`, base URL
`http://whisper:8000/v1`, model `Systran/faster-whisper-small`, and any
non-empty API key. The service speaks OpenAI's `/v1/audio/transcriptions`, so
no provider code is involved — it is the existing OpenAI-compatible client
pointed somewhere else. Download a model into it once:

```bash
curl -X POST http://localhost:8000/v1/models/Systran/faster-whisper-small
```

Measured on this machine, CPU only: 2:06 of Spanish in 22s, no API cost and no
quota. **What you give up is diarization.** Whisper returns no speaker
information at all, so the turns are inferred from the words afterwards by the
analysis model — weaker than Gemini, which hears the voices. The settings page
reports the two capabilities separately for exactly this reason.

### Free-tier quota is the first thing you'll hit

One upload spends three model calls, so a free key runs out faster than you'd
expect. The default model is pinned to `gemini-2.5-flash` rather than the
`-latest` alias for exactly this reason: the alias resolves to a model whose
free tier allows **20 requests a day**, which is about six uploads. The pinned
default has a workable quota — [the
reasoning](docs/AI-ARCHITECTURE.md#why-the-default-model-is-pinned) is worth
reading before you switch it.

### What works, and what's reconstructed

Logging in, Logs, Clients, the call workspace and the Feedback Manager all work
against the seeded data. Three database objects existed only in the production
database and were **rebuilt from how their callers consume them**:
`get_transcript_by_call_id` and `get_calls_by_range_v3` are both live and return
correct shapes end to end — treat them as best-effort until they've met real
data. The third, the `companies` view, is orphaned: its only consumer was
deleted when the authorization holes were closed.

Anything that calls an LLM (analysing a new upload, the assistant, RAG, Client
Insight, the Feedback Manager summary) needs `GEMINI_API_KEY` set.

### Tests

No network, no database, no model downloads — everything runs against in-memory
fakes. 74 test functions, 91 collected cases.

```bash
cd api && pip install -r requirements.txt -r requirements-dev.txt && pytest
```

They don't run inside the api container: `api/.dockerignore` deliberately keeps
`tests/`, `pytest.ini` and `requirements-dev.txt` out of the runtime image.

## The workspace, without a server

`demo/` builds the call workspace as a static page for embedding somewhere that
has no database, no API key and no FastAPI service — a portfolio page, a slide,
a link in a message.

It is not a mock of the interface: the navigation bar and the workspace page are
imported out of `web/src`, and only the four things underneath them that need a
server are replaced — tRPC, next-auth, Next's own modules and the three HTTP
endpoints, all aliased to fixtures in `demo/vite.config.ts`. When a component
changes, the demo changes with it on the next build, because there is no second
copy of it.

```bash
cd demo && npm install && npm run dev
```

A scripted tour drives it by clicking the same buttons a person would, and
yields as soon as anyone touches the page. What it cannot do is think: no model
runs, the analysed call is invented, and a question the tour did not script gets
told so rather than a canned answer. See [demo/README.md](demo/README.md).

## Documentation

| Document | What it covers |
|---|---|
| [docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md) | The AI layer as it is today: two AI paths, the provider interface and capability matrix, the analysis pipeline, RAG internals, prompts and schema validation, known gaps |
| [docs/MIGRATION.md](docs/MIGRATION.md) | Cloud-era to self-hosted: what Pinecone, LangChain, OCI, the HF token and WhisperX actually did, and what replaced them |
| [docs/STATE.md](docs/STATE.md) | Empirical walkthrough of what works, partly works and is broken, driven against a live instance |
| [docs/AUDIT.md](docs/AUDIT.md) | Post-refactor bug inventory. Partly superseded — several findings are fixed |
| [docs/ANALYSIS.md](docs/ANALYSIS.md) | The original import analysis. **Historical**: its file:line citations point at modules the refactor deleted |
| [db/init/README.md](db/init/README.md) | Schema bootstrap, the demo seed, and the three reconstructed database objects |

## Repo layout

```
howlx/
├── web/                Next.js 15 app
│   ├── src/app/        routes, components, tRPC + REST handlers
│   │   └── smartRecom/ Client Insight, Feedback Manager — the direct-Gemini path
│   ├── prisma/         schema and migrations
│   └── docs/           original course deliverables
├── api/                FastAPI backend
│   ├── app/
│   │   ├── providers/  the six backends behind one interface
│   │   ├── services/   analysis pipeline, RAG, embeddings, audio probing
│   │   ├── routers/    the 15 HTTP endpoints
│   │   ├── prompts/    every prompt the Python path sends
│   │   ├── schemas/    Pydantic contracts for the analysis pipeline
│   │   └── storage/    Postgres pool + the transcript cache
│   └── tests/          pytest suite (no network, no DB)
├── db/init/            Postgres bootstrap: schema, drift fixes, seed
├── demo/               the workspace as a static build, with no server
└── docs/               architecture, migration, audits, media
```
