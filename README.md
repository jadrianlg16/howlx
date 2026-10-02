# HowlX

**Every support call, turned into intelligence.** Upload a customer-service
call and get back a diarized transcript and a structured, schema-validated
report you can question.

HowlX is a call-intelligence platform for customer-service teams. A consultant
uploads or records a call; the system transcribes it with speaker diarization
and writes a report: summary, coaching feedback, key topics, emotions,
sentiment, risk words, a 0–5 agent rating and a 0–10 customer-satisfaction
score. Reports are stored against a client, a company and a consultant, so
supervisors get searchable call logs, dashboards and cross-call analysis
instead of a folder of recordings nobody has time to listen to.

**[Live guided demo](https://www.adriangaona.dev/demos/howlx/)** (the real
interface on sample data, no server behind it) ·
**[Project page](https://www.adriangaona.dev/work/howlx)**

![The call workspace: the analysed call's report in the centre, the assistant's grounded answer on the right, and the guided demo's caption bar at the bottom](docs/media/workspace.png)

The interface is in Spanish; the demo's captions are in English.

HowlX began as a Tecnológico de Monterrey capstone with NEORIS as the industry
partner (see [Team](#team)). It originally ran across Vercel, Aiven, an Oracle
Cloud sandbox and Pinecone; it now runs from one `docker compose up` with one
API key. [docs/MIGRATION.md](docs/MIGRATION.md) records what each of those
services was actually doing.

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Engineering highlights](#engineering-highlights)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Tests and checks](#tests-and-checks)
- [Configuration](#configuration)
- [Project structure](#project-structure)
- [Limitations](#limitations)
- [Documentation](#documentation)
- [Team](#team)
- [License](#license)
- [Author](#author)

## Features

| Upload, with progress by stage | The diarized transcript |
|---|---|
| ![The upload dialog at step 4 of 5, "Identificando a los participantes"](docs/media/upload-stages.png) | ![The Full Transcript tab, with Agente and Cliente turns and their timestamps](docs/media/transcript.png) |

- **Capture.** Upload audio **or video** (a Zoom, Teams or Meet export works
  as is), or record in the browser. The recorder mixes the microphone with tab
  or system audio, so both sides of a call are captured, and warns when the
  shared screen carries no audio.
- **Staged analysis.** The upload runs as a background job and reports which
  stage it is in: receiving, extracting audio, transcribing, naming the
  speakers, writing the report. A failure names the stage and the reason; it
  never stores a placeholder result.
- **Diarized transcript.** Speaker turns with timings, relabelled from
  `SPEAKER_00`/`SPEAKER_01` to the agent and the customer.
- **A structured report.** Every field is validated against a Pydantic schema.
  The scoring rubric is versioned configuration: an administrator edits it, and
  a new version must pass a validation run on a real transcript before it can
  be activated.
- **Per-call assistant.** Answers questions from that call's report and full
  transcript.
- **Notes**, about the call as a whole or pinned to a moment in it, and export
  of a call as **PDF or Markdown**.
- **Logs, dashboards and clients.** Visibility is scoped by role: consultants
  see their own calls, supervisors their team's, administrators everything.
  The dashboard charts volume, satisfaction, categories and sentiment by
  company and period.
- **AI tools over the history.** Deep Analysis (questions across selected calls,
  answered with cited transcript excerpts), Client Insight (a pre-call briefing
  on a client) and the Feedback Manager (per-consultant metrics over a period,
  with deltas and a written coaching summary).
- **In-app help.** An assistant that answers questions about the app itself from
  a written guide and offers to open the right screen.
- **Six model backends**, switchable at runtime from the admin settings page:
  Gemini, OpenAI, Claude, Ollama, LM Studio, or any OpenAI-compatible endpoint.
  Transcription can use a different backend from analysis, including a local
  Whisper service, so the audio never has to leave the machine.
- **API tokens and an MCP server.** A user can create a personal token and
  connect an AI assistant through [`mcp/`](mcp/README.md); it sees exactly what
  that user can see.
- **Sign-in** with email and password, or Microsoft Entra ID. The layout works
  on a phone.

## How it works

```mermaid
flowchart LR
    browser["Browser"] --> web["web: Next.js 15<br/>pages, tRPC, auth"]
    mcp["mcp/ server"] -- "personal token" --> web
    web --> db[("Postgres 16")]
    web -- "allowlisted /backend/* rewrite<br/>and Node routes that authorize first" --> api["api: FastAPI"]
    api --> db
    api --> providers["Provider abstraction<br/>Gemini · OpenAI · Claude<br/>Ollama · LM Studio · custom"]
```

Three containers: `web`, `api` and `db`, plus an optional local Whisper
service. Only `web` publishes a port. The browser reaches the FastAPI service
through the web origin, and only through routes the web app has decided to
forward.

**An upload, end to end.** The browser posts the file to `/api/analyze/start`,
a Node route that checks the session and streams the body to FastAPI. FastAPI
extracts the speech audio with ffmpeg (16 kHz mono Opus, about 11MB per hour),
then, on the default Gemini setup, makes three model calls: transcription with
diarization, a speaker relabelling pass, and the report. The browser polls for the stage until the
report is ready, and the user saves it against a company and a client.

Key design decisions:

- **Authorization lives in one place.** Every rule about who may see what
  (consultant, supervisor, administrator, who supervises whom) is resolved from
  the session in the web app. The Python service has no notion of identity, so
  it is never published, and anything that needs authorization (retrieval over
  call ids, admin settings) goes through a Node route that resolves the caller
  first. The MCP endpoint reuses the same tRPC procedures instead of
  reimplementing the rules.
- **One AI path.** Every model call goes through one provider interface in
  Python, including the TypeScript features, which call `POST /generate`. The
  provider chosen in the settings page applies everywhere, and retries and
  errors behave the same everywhere.
- **No vector database.** Deep Analysis searches only the handful of calls the
  user selected, so it embeds them per request and ranks with an exact
  in-memory dot product. pgvector is enabled in the database for when the
  corpus outgrows memory; no table uses it yet
  ([why](docs/MIGRATION.md#why-not-just-move-to-pgvector)).
- **Fail loudly.** A transcription or report failure is an error with a stage
  and a reason. The original pipeline stored placeholder reports that then
  counted in every dashboard average.

The full design of the AI layer (the provider interface, the capability matrix,
retries, the pipeline, retrieval, prompts and the injection defence) is in
[docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md).

## Engineering highlights

- **Deny-by-default access to the AI service.**
  [`web/src/middleware.ts`](web/src/middleware.ts) lets signed-in users reach
  only `help/*`, `providers` and `chat` through the `/backend/*` rewrite;
  everything else is refused with a 403 that names the route to use instead. A
  new Python endpoint is unreachable from a browser until someone decides who
  may call it. FastAPI's CORS list is empty, because nothing should arrive
  cross-origin ([`api/app/main.py`](api/app/main.py)).
- **A layered API with dependency injection.** `providers/` (model backends),
  `services/` (the pipeline, retrieval, media), `routers/` (HTTP only) and
  `storage/` (Postgres and the transcript cache).
  [`api/app/dependencies.py`](api/app/dependencies.py) builds a provider per
  request from the settings in force when the request arrived, so a settings
  change cannot alter an analysis already running, and tests swap in a fake
  provider without touching the network.
- **Validated output that fails loudly.**
  [`api/app/schemas/analysis.py`](api/app/schemas/analysis.py) rejects an
  out-of-range score outright and coerces an unknown category, so a model that
  has been talked into misbehaving cannot write a bad number into the
  dashboards. [`api/app/services/analysis.py`](api/app/services/analysis.py)
  raises instead of returning placeholders.
- **Production-shaped containers.** [`web/Dockerfile`](web/Dockerfile) is a
  multi-stage build that ships Next's standalone output and runs as a non-root
  user. [`api/Dockerfile`](api/Dockerfile) installs CPU-only PyTorch and bakes
  the embedding model into the image, so the first question is not a
  90-second download.
- **Strict types, and tests that need no services.** TypeScript runs in
  `strict` mode with `noUncheckedIndexedAccess`
  ([`web/tsconfig.json`](web/tsconfig.json)). The API's pytest suite (214 tests
  on 2026-10-01) runs against in-memory fakes, with no database and no API key
  (see [Tests and checks](#tests-and-checks)).

## Tech stack

| Layer | Technology | Why |
|---|---|---|
| Web | Next.js 15 (App Router), React 18, TypeScript, Tailwind | Server routes and the UI in one typed codebase |
| Client–server API | tRPC v11, plus REST route handlers | End-to-end types for the app; plain HTTP where a route must stream or proxy |
| Auth | next-auth v5 (email and password, Microsoft Entra ID) | Sessions for the web app. A separate JWT surface at `/api/app/*` serves an iOS client that is not in this repository |
| Data | Postgres 16 (`pgvector/pgvector:pg16` image), Prisma 5 | One database for both services |
| AI service | FastAPI, Pydantic 2, asyncpg | Python is where the speech, embedding and model tooling is |
| Models | Gemini by default; OpenAI, Claude, Ollama, LM Studio, OpenAI-compatible | Only `google-generativeai` is a vendor SDK; the rest are spoken to over HTTP |
| Retrieval | `intfloat/e5-small-v2` via sentence-transformers | Small enough to bake into the image and run on CPU |
| Media | ffmpeg | Pulls the speech audio out of any audio or video upload |
| Runtime | Docker Compose | The whole stack from one command |

## Getting started

**Prerequisites**

- Docker with Compose v2, for the full stack.
- A [Gemini API key](https://aistudio.google.com/apikey) for anything that calls
  a model. The free tier is enough to try it.
- Node.js 20 (the version the web image uses) to run the web checks, the demo or
  the MCP server outside Docker.
- Python 3.12 and ffmpeg to run the API tests.

### Run the stack

```bash
cp .env.example .env    # then set AUTH_SECRET (openssl rand -base64 32) and GEMINI_API_KEY
docker compose up --build
```

Open **http://localhost:5029** and sign in with the seeded administrator,
`demo@howlx.local` / `demo1234`. **That account is for local development only.**
It is created by `db/init/02-seed-demo.sql` along with sample companies, clients
and three analysed calls; never deploy the seed to a reachable server. See
[db/init/README.md](db/init/README.md).

The first build takes a while: it installs CPU-only PyTorch and downloads the
embedding model into the image.

FastAPI is not published to the host, and the web app forwards only an
allowlist of its routes, so FastAPI's own `/docs` page is not reachable in this
setup. The route table is in
[docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md#the-endpoint-surface).

**If the sign-in fails or Logs is empty, you have a stale database volume.**
Postgres runs `db/init` only on an empty data directory, so a volume left over
from an older version is reused silently. Start clean (this deletes the
project's database volume):

```bash
docker compose down -v && docker compose up --build
```

**Free-tier quota is the first limit you will hit.** One upload costs three
model calls, so a free key runs out after a handful of uploads. The default
model is pinned to `gemini-2.5-flash` rather than a `-latest` alias for this
reason ([details](docs/AI-ARCHITECTURE.md#why-the-default-model-is-pinned)).

### Optional: transcribe locally

Transcription and analysis are separate backends. To keep the audio on your
machine, start the optional Whisper service and download a model into it once:

```bash
docker compose --profile local-whisper up -d
docker compose exec whisper curl -X POST http://localhost:8000/v1/models/Systran/faster-whisper-small
```

Then, in the admin AI settings page under **Transcription backend**, choose
provider `openai`, base URL `http://whisper:8000/v1`, model
`Systran/faster-whisper-small` and any non-empty API key. What you give up is
diarization: Whisper returns no speaker information, so the turns are inferred
from the words by the analysis model.

### Optional: the guided demo

[`demo/`](demo/README.md) builds the call workspace as a static page with no
server. It imports the real components from `web/src` and replaces only tRPC,
next-auth, a few Next modules and three HTTP endpoints with fixtures, so it
changes whenever the app does. Because it imports from `web/src`, the web
dependencies must be installed first:

```bash
cd web && npm ci
cd ../demo && npm ci && npm run dev    # http://localhost:5173
```

## Tests and checks

**API** (Python 3.12). From `api/`:

```bash
python3.12 -m venv .venv && source .venv/bin/activate    # Windows: py -3.12 -m venv .venv, then .venv\Scripts\activate
pip install torch==2.5.1 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-dev.txt
pytest
```

The suite covers the providers (message mapping, JSON mode, retries and
backoff), the analysis pipeline and its schemas, prompt construction, retrieval,
the rubric gate, media extraction, background-job tracking and the in-app guide.
It uses in-memory fakes for the providers and the database, so it needs no API
key and no Postgres. Two caveats: the in-app guide's tests load the real
embedding model, so the first run downloads about 130MB from Hugging Face; and
the two tests that shell out to ffmpeg skip when it is not on `PATH`. On Linux,
installing CPU-only PyTorch first keeps pip from pulling the much larger CUDA
build.

**Web** (Node.js 20). From `web/`:

```bash
npm ci
SKIP_ENV_VALIDATION=1 npm run check    # next lint, then tsc --noEmit
npm test                               # Jest
SKIP_ENV_VALIDATION=1 npm run build
```

`src/env.js` validates environment variables whenever Next loads its config, so
lint and build need `SKIP_ENV_VALIDATION=1` outside Docker (the web Dockerfile
sets it too). Run `tsc` through `npm run check` or after a build: it needs
`next-env.d.ts`, which is generated by Next and not committed. The Jest tests
cover the sign-in and sign-up forms, API-token minting and checking, and the
Markdown export. Lint reports warnings but no errors.

There is no CI. The tests are run by hand.

## Configuration

Copy `.env.example` to `.env`. Compose reads these:

| Variable | Default | Purpose |
|---|---|---|
| `AUTH_SECRET` | none (required) | Signs next-auth sessions. Compose refuses to start without it |
| `GEMINI_API_KEY` | empty | The default model provider. Every AI feature needs it unless you switch provider |
| `OPENAI_API_KEY` | empty | Only if you switch analysis or transcription to OpenAI |
| `JWT_SECRET` | empty | Signs the tokens issued by `/api/app/auth/login` for the iOS client |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `howlx`, `howlx_local_dev`, `howlx` | Database credentials. Compose builds `DATABASE_URL` and the `DB_*` variables from them |
| `WEB_PORT` | `5029` | Host port for the web app |
| `SITE_URL` | `http://localhost:5029` | The public origin, also used as next-auth's `AUTH_URL`. Change it together with `WEB_PORT` |
| `MAX_UPLOAD_MB` | `500` | Upload size ceiling |
| `OLLAMA_BASE_URL` | empty | Where Ollama is when the settings page leaves the base URL blank. Unset, a containerised API uses `host.docker.internal:11434` |
| `AUTH_MICROSOFT_ENTRA_ID_ID`, `_SECRET`, `_ISSUER` | empty | Optional Microsoft Entra ID sign-in |

Model choice, keys for Claude or a custom endpoint, and the transcription
backend are set at runtime on the admin AI settings page and stored in the
`ai_settings` table, so they survive restarts. A few variables the API reads are
not forwarded by `docker-compose.yml`; [api/Readme.md](api/Readme.md#configuration)
lists them.

## Project structure

```text
howlx/
├── api/                    FastAPI service
│   ├── app/
│   │   ├── main.py         app factory, lifespan, CORS, router registration
│   │   ├── config.py       environment and persisted runtime settings
│   │   ├── dependencies.py per-request provider and analyzer, admin gate
│   │   ├── providers/      six model backends behind one interface
│   │   ├── services/       analysis pipeline, media extraction, RAG, embeddings, help
│   │   ├── routers/        the HTTP endpoints
│   │   ├── prompts/        prompt templates and the generated report contract
│   │   ├── schemas/        Pydantic models for the pipeline
│   │   ├── storage/        asyncpg pool, transcript cache, rubrics, AI settings
│   │   └── help/           the in-app guide (Markdown, in Spanish)
│   ├── tests/              pytest suite
│   └── Dockerfile
├── web/                    Next.js app
│   ├── src/
│   │   ├── app/            pages, components and route handlers (app/api/)
│   │   │   └── smartRecom/ Client Insight, client resolver, Feedback Manager
│   │   ├── server/         tRPC routers, authorization rules, next-auth config
│   │   └── middleware.ts   the deny-by-default gate on /backend/*
│   ├── prisma/             schema.prisma
│   ├── tests/unit-jest/    Jest tests
│   └── Dockerfile
├── db/init/                Postgres bootstrap: schema, drift fixes, seed, feature tables
├── demo/                   the call workspace as a static build on fixtures
├── mcp/                    MCP server over personal API tokens
├── docs/                   design notes and screenshots
└── docker-compose.yml
```

## Limitations

- **Not hardened for the open internet.** The FastAPI service has no
  authentication of its own and relies on not being published. Its optional
  admin token is not forwarded by `docker-compose.yml`, and sign-up is public.
  Run it locally or behind a network you control.
- **Keys entered in the settings page are stored as plain text** in the
  `ai_settings` table. A database dump contains them.
- **Background jobs live in process memory.** The API runs a single worker for
  that reason, and a restart loses any analysis in flight.
- **Uneven prompt-injection coverage.** The report pipeline fences transcripts
  and validates every response; the per-call assistant and `/generate` are free
  text with no fence. See
  [docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md#what-replaced-it).
- **Diarization is model judgment** with no confidence score, and the local
  Whisper path has none at all.
- **Rebuilt database objects.** Three database objects existed only in the
  original production database and were rebuilt from how their callers use
  them, not from the originals. Treat them as best-effort until they meet real
  data. See
  [db/init/README.md](db/init/README.md#the-three-reconstructed-objects).
- **Mock copy on the landing page.** It shows follow-up email drafting, which
  is not a shipped feature.
- **No maintained end-to-end tests.** The Cypress specs under
  `web/tests/e2e-cypress` come from the original course project and are not
  part of the documented checks.

## Documentation

| Document | What it covers |
|---|---|
| [docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md) | The AI layer: the provider interface and capabilities, the analysis pipeline, retrieval, prompts and the injection defence, the endpoint surface, known gaps |
| [docs/MIGRATION.md](docs/MIGRATION.md) | From managed cloud to self-hosted: what Pinecone, LangChain, Oracle Cloud, the Hugging Face token and WhisperX actually did, and what replaced them |
| [docs/STATE.md](docs/STATE.md) | A dated walkthrough of what worked and what was broken, driven against a live instance, with the later fixes listed at the top |
| [db/init/README.md](db/init/README.md) | The schema bootstrap, the seed, and the reconstructed database objects |
| [api/Readme.md](api/Readme.md) · [web/README.md](web/README.md) | Notes specific to each service |
| [demo/README.md](demo/README.md) · [mcp/README.md](mcp/README.md) | The static demo, and the MCP server |

## Team

HowlX was built as a capstone project at Tecnológico de Monterrey, with
**NEORIS** (Digital Consulting) as the industry partner, by a team of six:

- Alejandra Coeto Sánchez
- Diego de Jesús Esparza Ruiz
- Jesús Adrián López Gaona
- Luis Gerardo Juárez García
- Mónica Soberón Zubía
- Santiago De la Riva Juárez

## License

Copyright © 2025–2026 the HowlX team. All rights reserved. The source is public
so it can be read and evaluated; no license is granted to reuse or redistribute
it.

Third-party components keep their own licenses, including the npm and PyPI
dependencies, the `intfloat/e5-small-v2` embedding model (MIT) and the
Alexandria typeface (SIL Open Font License).

## Author

**Adrián Gaona** · [adriangaona.dev](https://www.adriangaona.dev) · [LinkedIn](https://www.linkedin.com/in/jesus-lopez-95762b2b6) · [GitHub](https://github.com/jadrianlg16)
