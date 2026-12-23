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
partner, built by a team of six; it took first place at Expo Ingenierías 2025
(see [Team](#team)). It originally ran across Vercel, Aiven, an Oracle
Cloud sandbox and Pinecone; it now runs from one `docker compose up` with one
API key. [docs/MIGRATION.md](docs/MIGRATION.md) records what each of those
services was actually doing.

After the capstone, Adrián Gaona (Jesús Adrián López Gaona in the team list)
rebuilt it to run from a single `docker compose` on any of six model providers,
or entirely offline with local Whisper and a local model.

## Contents

- [Features](#features)
- [How it works](#how-it-works)
- [Engineering highlights](#engineering-highlights)
- [Tech stack](#tech-stack)
- [Getting started](#getting-started)
- [Tests and checks](#tests-and-checks)
- [Configuration](#configuration)
- [Security](#security)
- [Project structure](#project-structure)
- [Limitations](#limitations)
- [Documentation](#documentation)
- [Team](#team)
- [License](#license)
- [Author](#author)

## Features

| Upload, with progress by stage | The diarized transcript |
|---|---|
| ![The upload dialog at step 4 of 5, "Identificando a los participantes"](docs/media/upload-stages.png) | ![The Transcripción completa tab, with Agente and Cliente turns and their timestamps](docs/media/transcript.png) |

- **Capture.** Upload audio **or video** (a Zoom, Teams or Meet export works
  as is), or record in the browser. The recorder mixes the microphone with tab
  or system audio, so both sides of a call are captured, and warns when the
  shared screen carries no audio.
- **Staged analysis.** The upload runs as a background job and reports which
  stage it is in: receiving, extracting audio, transcribing, naming the
  speakers, writing the report. It keeps going while you visit another screen
  and, once the file is uploaded, through a reload. One that fails stays listed
  with a retry and a download of the recording, which for a call recorded in
  the browser is the only copy.
- **Diarized transcript.** Speaker turns with timings, relabelled from
  `SPEAKER_00`/`SPEAKER_01` to the agent and the customer.
- **Long calls.** The report covers the whole call. One that does not fit the
  context ceiling set for a local model is read in parts, each part reports
  what happened and scores nothing, and one final pass scores the call against
  the same rubric a short call gets. The report says when that happened.
- **A structured report**, written in the language of the call. Every field is
  validated against a Pydantic schema. The scoring rubric is versioned
  configuration: an administrator edits it, and a new version must pass a
  validation run on a real transcript before it can be activated.
- **Per-call assistant.** Answers questions from that call's report and
  transcript, for a call just analysed or one saved months ago. Under a context
  ceiling it reads the opening and the close of a call that does not fit, and
  is told that the middle is missing.
- **Notes**, about the call as a whole or pinned to a moment in it, and export
  of a call as **PDF or Markdown**.
- **Logs, dashboards and clients.** Visibility is scoped by role: consultants
  see their own calls, supervisors their team's, administrators everything.
  Any call in Logs opens in the workspace, with its transcript, notes and
  assistant. The dashboard charts volume, satisfaction, categories and
  sentiment by company and period.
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
- **Sign-in** with email and password, or Microsoft Entra ID, with repeated
  wrong passwords throttled. The layout works on a phone.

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

Three containers, `web`, `api` and `db`, plus an optional local Whisper
service. Only `web` publishes a port; the FastAPI service is reachable only
through routes the web app chooses to forward.

**An upload, end to end.** The browser posts the file to `/api/analyze/start`,
a Node route that checks the session and streams the body to FastAPI. FastAPI
extracts the speech audio with ffmpeg (16 kHz mono Opus, about 11MB per hour),
then, on the default Gemini setup, makes three model calls: transcription with
diarization, a speaker relabelling pass, and the report. The browser polls for
the stage until the report is ready, and the user saves it against a company
and a client.

**Retrieval without a vector database.** Deep Analysis searches only the
handful of calls the user selected, so it embeds them per request and ranks
with an exact in-memory dot product. pgvector is enabled for when the corpus
outgrows memory; no table uses it yet
([why](docs/MIGRATION.md#why-not-just-move-to-pgvector)).

The full design of the AI layer (the provider interface, the capability matrix,
retries, the pipeline, retrieval, prompts and the injection defence) is in
[docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md).

## Engineering highlights

- **Authorization in one place, deny-by-default.** The Python service has no
  notion of identity; the web app resolves the caller and decides. Its
  [middleware](web/src/middleware.ts) forwards a short allowlist under
  `/backend/*` and refuses the rest, so a new Python endpoint is unreachable
  from a browser until someone decides who may call it (see
  [Security](#security)).
- **One AI path, through a layered API.** Every model call, including the
  TypeScript features (which call `POST /generate`), goes through one provider
  interface, so the provider chosen in the settings page applies everywhere.
  The API is split into `providers/`, `services/`, `routers/` (HTTP only) and
  `storage/`; [`api/app/dependencies.py`](api/app/dependencies.py) builds a
  provider per request from the settings in force when it arrived, so a
  settings change cannot alter an analysis already running, and tests swap in a
  fake provider without touching the network.
- **Validated output that fails loudly.**
  [`api/app/schemas/analysis.py`](api/app/schemas/analysis.py) rejects an
  out-of-range score outright and coerces an unknown category, so a model that
  has been talked into misbehaving cannot write a bad number into the
  dashboards. A failed stage is an error with the stage and the reason
  ([`api/app/services/analysis.py`](api/app/services/analysis.py)); the
  original pipeline stored placeholder reports that then counted in every
  dashboard average.
- **Production-shaped containers.** [`web/Dockerfile`](web/Dockerfile) is a
  multi-stage build that ships Next's standalone output and runs as a non-root
  user. [`api/Dockerfile`](api/Dockerfile) installs CPU-only PyTorch and bakes
  the embedding model into the image, so the first question is not a
  90-second download. Both run as unprivileged users.
- **Strict types, and tests that need no services.** TypeScript runs in
  `strict` mode with `noUncheckedIndexedAccess`
  ([`web/tsconfig.json`](web/tsconfig.json)). The API's pytest suite runs
  against in-memory fakes, with no database, no API key and no network, and
  [CI](.github/workflows/ci.yml) runs lint, type checks, both test suites and
  the web and demo builds; it does not build the Docker images (see
  [Tests and checks](#tests-and-checks)).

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
It is created by `db/init/02-seed-demo.sql` along with sample companies and
clients; `05-seed-calls.sql` adds three analysed calls. Never deploy the seed to
a reachable server. See [db/init/README.md](db/init/README.md).

The first build takes a while: it installs CPU-only PyTorch and downloads the
embedding model into the image.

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

Then, in the admin AI settings page under **Backend de transcripción**, choose
provider `openai`, base URL `http://whisper:8000/v1`, model
`Systran/faster-whisper-small` and any non-empty API key. What you give up is
diarization: Whisper returns no speaker information, so the turns are inferred
from the words by the analysis model.

### Optional: the guided demo

[`demo/`](demo/README.md) builds the call workspace as a static page with no
server. It imports the real components from `web/src` and replaces only tRPC,
next-auth, a few Next modules, three HTTP endpoints and the PDF library with
fixtures and stubs, so it changes whenever the app does. Install the web
dependencies first:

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
ruff check .
ruff format --check .
pytest
```

The suite covers the providers, the analysis pipeline and its schemas,
retrieval, the rubric and admin gates, key encryption, where a provider's base
URL may point, media extraction and the in-app guide, against in-memory fakes:
no API key, database or network. The guide's tests need the
`intfloat/e5-small-v2` model in the local Hugging Face cache and skip
otherwise (`pytest --download-model` fetches it, about 130MB); the two ffmpeg
tests skip without ffmpeg on `PATH`.

**Web** (Node.js 20). From `web/`:

```bash
npm ci
SKIP_ENV_VALIDATION=1 npm run check    # ESLint, then next typegen and tsc --noEmit
npm run format:check                   # Prettier
npm test                               # Jest
SKIP_ENV_VALIDATION=1 npm run build
```

`src/env.js` validates environment variables whenever Next loads its config, so
the type check and the build need `SKIP_ENV_VALIDATION=1` outside Docker.
The Jest tests run the tRPC routers and route handlers against an in-memory
database to check who may read what, and cover sign-in throttling, the CSP,
the AI settings page's logic, API tokens, the forms and the Markdown export.

**CI.** [`.github/workflows/ci.yml`](.github/workflows/ci.yml) runs on pushes to
`main` and on pull requests, with four jobs: **web** (the commands above),
**api** (ruff, then `pytest --download-model` with the embedding model cached
between runs), **mcp** (install and syntax check) and **demo** (the static
build).

## Configuration

Copy `.env.example` to `.env`. The main variables compose reads:

| Variable | Default | Purpose |
|---|---|---|
| `AUTH_SECRET` | none (required) | Signs next-auth sessions. Compose refuses to start without it |
| `GEMINI_API_KEY` | empty | The default model provider. Every AI feature needs it unless you switch provider |
| `OPENAI_API_KEY` | empty | Only if you switch analysis or transcription to OpenAI |
| `JWT_SECRET` | empty | Signs the tokens issued by `/api/app/auth/login` for the iOS client |
| `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` | `howlx`, `howlx_local_dev`, `howlx` | Database credentials. Compose builds `DATABASE_URL` and the `DB_*` variables from them |
| `WEB_PORT` | `5029` | Host port for the web app |
| `WEB_BIND` | `127.0.0.1` | Host address the web app is published on. `0.0.0.0` exposes it to the LAN, with the seeded demo administrator's known password |
| `SITE_URL` | `http://localhost:5029` | The public origin, passed to next-auth as `AUTH_URL`. Change it together with `WEB_PORT` |
| `MAX_UPLOAD_MB` | `500` | Upload size ceiling |
| `HOWLX_SECRET_KEY` | empty | Encrypts the provider keys saved from the admin settings page before they are stored. Unset, they are stored as entered |
| `HOWLX_ADMIN_TOKEN` | empty (set it) | Bearer token the API requires on the endpoints that change the AI configuration or the rubric. Compose gives it to both services, and the web app's admin proxy sends it |
| `AI_REQUEST_TIMEOUT_SECONDS` | `60` | Deadline for each model call. Ollama gets at least 120 and transcription at least 300. Raise it if a local model needs longer |
| `OLLAMA_BASE_URL` | empty | Where Ollama is when the settings page leaves the base URL blank. Unset, a containerised API uses `host.docker.internal:11434` |
| `PROVIDER_URL_DENY_HOSTS` | `db,web` | Host names a provider base URL may not use, refused by name and by address (see [Security](#security)) |
| `PROVIDER_URL_DENY_NETWORKS` | empty | Extra CIDR ranges a provider base URL may not reach, e.g. `192.168.0.0/16` to keep providers off the LAN |
| `TRUSTED_PROXY_HOPS` | `1` | How many reverse proxies append to `X-Forwarded-For`, which the sign-in throttle reads the client address from |
| `AUTH_MICROSOFT_ENTRA_ID_ID`, `_SECRET`, `_ISSUER` | empty | Optional Microsoft Entra ID sign-in |

Model choice, keys for Claude or a custom endpoint, and the transcription
backend are set at runtime on the admin AI settings page and stored in the
`ai_settings` table, so they survive restarts. A few variables the API reads are
not forwarded by `docker-compose.yml`; `.env.example` and
[api/Readme.md](api/Readme.md#configuration) list them.

## Security

- **Who may read what.** Every procedure and route that returns calls,
  transcripts, reports, notes or feedback applies one rule, resolved from the
  session ([`authz.ts`](web/src/server/api/authz.ts)): consultants read their
  own calls, supervisors their team's too, administrators everything. A new
  sign-up has no consultant profile, so it reads nothing and spends no model
  quota (uploads, both assistants and the AI tools all need a profile) until
  an administrator gives it a role. Client emails, the consultant roster and
  client management are for administrators.
- **Sign-in and sign-up**
  ([`loginThrottle.ts`](web/src/server/auth/loginThrottle.ts)). Five wrong
  passwords lock an account for a minute, doubling with each further failure
  up to fifteen; twenty from one address lock that address. Sign-up answers
  the same way whether or not an address is registered, and allows ten
  attempts an hour per address.
- **Where a provider may point**
  ([`egress.py`](api/app/providers/egress.py)). Loopback, private and public
  addresses are allowed, which is where Ollama, LM Studio and the Whisper
  container live. Link-local and cloud-metadata addresses, `0.0.0.0`, other
  schemes and the `db` and `web` services are refused, checked against the
  address actually connected to. Refusals and connection failures each read
  the same; the cause goes to the API's log.
- **Headers** ([`csp.ts`](web/src/server/csp.ts),
  [`next.config.js`](web/next.config.js)). A per-request nonce CSP for scripts
  (`'strict-dynamic'`, no `'unsafe-inline'`, no `eval`), `frame-ancestors
  'none'`, `nosniff`, a strict referrer policy and a Permissions-Policy that
  allows only the recorder's microphone and screen capture. Styles keep
  `'unsafe-inline'`: React style attributes, the charts and the PDF export
  need it.
- **The API's admin endpoints** require `HOWLX_ADMIN_TOKEN` when it is set
  (recommended); the administrator-only proxy is the one caller that sends it.
  Only `web` publishes a port, on `127.0.0.1` by default.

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
│   ├── Dockerfile
│   └── docker-entrypoint.sh hands the transcript volume to the service user, then drops root
├── web/                    Next.js app
│   ├── src/
│   │   ├── app/            pages, components and route handlers (app/api/)
│   │   │   └── smartRecom/ Client Insight, client resolver, Feedback Manager
│   │   ├── server/         tRPC routers, authorization rules, next-auth config
│   │   └── middleware.ts   the deny-by-default gate on /backend/*
│   ├── prisma/             schema.prisma
│   ├── tests/unit-jest/    Jest tests
│   ├── eslint.config.mjs   lint rules
│   └── Dockerfile
├── db/init/                Postgres bootstrap: schema, drift fixes, seed, feature tables
├── demo/                   the call workspace as a static build on fixtures
├── mcp/                    MCP server over personal API tokens
├── docs/                   design notes and screenshots
├── .github/workflows/      CI
└── docker-compose.yml
```

## Limitations

- **Not hardened for the open internet.** Beyond the optional admin token,
  the FastAPI service has no authentication of its own and relies on not being
  published. Run it locally or behind a network you control.
- **Sign-in limits are per process and trust `X-Forwarded-For`** for the
  client address, which a client can set when no proxy does. Several web
  instances would need a shared store, and like any lockout these can be
  tripped on purpose.
- **A provider URL can reach the host and the LAN, by design**, since local
  models live there (`PROVIDER_URL_DENY_NETWORKS` closes ranges), and provider
  calls ignore `HTTP(S)_PROXY`.
- **Keys entered in the settings page are stored as entered unless
  `HOWLX_SECRET_KEY` is set**, in which case they are encrypted in the
  `ai_settings` table. Without it, a database dump contains them.
- **Background jobs live in process memory.** The API runs a single worker for
  that reason, and a restart loses any analysis in flight. The browser says so
  and offers to run it again, for as long as that tab still has the recording:
  a reload picks up a running analysis but does not keep the file.
- **The agent rating is not stored.** The report shows it (0–5) when the call is
  analysed, but the `calls` table has no column for it, so a call opened again
  shows a dash. Customer satisfaction (0–10) is stored.
- **Uneven prompt-injection coverage.** The report pipeline fences transcripts
  and validates every response; the per-call assistant and `/generate` are free
  text with no fence. See
  [docs/AI-ARCHITECTURE.md](docs/AI-ARCHITECTURE.md#what-replaced-it).
- **Diarization is model judgment** with no confidence score, and the local
  Whisper path has none at all.
- **A call read in parts gets a weaker report.** The score is written from notes
  on each part, so it cannot see what only shows up by comparing minute five
  with minute fifty. When there are too many parts for their notes to fit
  together, neighbouring notes are merged first, which loses more detail. Only a
  local model with a context ceiling set is split; hosted providers, and a local
  model with no ceiling, are read in one pass.
- **A context ceiling has to hold the answer too.** The window is shared by the
  call and `max tokens`, so 8,192 with 8,000 leaves nothing to read with. The
  settings page refuses such a pair; a long custom rubric can still use up the
  room, and then the analysis stops at the first part and names the settings.
- **Rebuilt database objects.** Three database objects existed only in the
  original production database and were rebuilt from how their callers use
  them, not from the originals. Treat them as best-effort until they meet real
  data. See
  [db/init/README.md](db/init/README.md#the-three-reconstructed-objects).
- **No end-to-end tests.** The automated checks are lint, type checks, unit
  tests and builds; no test drives the running stack in a browser.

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
**NEORIS** (Digital Consulting) as the industry partner, by a team of six; it
took first place at Expo Ingenierías 2025. The team:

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
