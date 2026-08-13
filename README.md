<div align="center">

<img src="docs/media/brand.webp" alt="HowlX — powered by artificial intelligence" width="820">

**Every support call, turned into intelligence.**

</div>

---

HowlX is a call-intelligence platform for a customer-service organisation. A
consultant uploads or records a customer call; the system transcribes it with
speaker diarization, then produces a structured report — summary, coaching
feedback, key topics, emotions, sentiment, risk words, a 0–5 rating and a
category. Reports are stored against a client, company and consultant, so the
platform accumulates a searchable history that powers call logs, satisfaction
dashboards and cross-call analytics.

Built as a Tecnológico de Monterrey capstone with NEORIS Digital Consulting as
industry partner, by a team of six. Awarded at EXP TEC.

<img src="docs/media/home.webp" alt="Call workspace: transcript, AI-generated report, and the assistant panel">

## What it does

**Capture** — upload an audio file or record in-browser. The recorder mixes
microphone and system/tab audio through the Web Audio API, so both sides of a
call are captured.

**Analyse** — the call is transcribed with speaker diarization, a second LLM
pass renames `SPEAKER_00`/`SPEAKER_01` to Agent/Customer, and a third produces
the structured report. Every LLM response is schema-validated with a
deterministic fallback.

**Ask** — a per-call assistant answers questions grounded in that call's report
and transcript, and drafts follow-up emails.

**Aggregate** — call logs with role-scoped visibility (consultants see their own
calls, supervisors their supervisees, administrators everything), satisfaction
dashboards per company, and client/company management.

**Three AI tools** on top of the accumulated history:

| Tool | What it does |
|---|---|
| Client Insight | Fuzzy-matches a client name in chat, returns a pre-call briefing — summary, dominant emotion, top-3 topics, recommendation |
| Feedback Manager | Per-consultant metrics over day/week/month with period-over-period deltas, charts, top-5 clients, and an AI-written coaching summary |
| Deep Analysis | RAG Q&A across selected calls, answering with per-source relevance and the exact quoted speaker lines |

<img src="docs/media/devices.webp" alt="The AI Tools hub across desktop, laptop and phone">

## Stack

**web/** — Next.js 15 (App Router) on the T3 stack: React 18, TypeScript,
Tailwind, Prisma 5, tRPC v11, next-auth v5. Sign in with email + password or
Microsoft Entra ID SSO. A separate JWT REST surface at `/api/app/*` serves a
SwiftUI iOS client.

**api/** — FastAPI. Transcription, report generation, chat and RAG. Six LLM
providers (Gemini, OpenAI, Claude, Ollama, LM Studio, and any OpenAI-compatible
endpoint) behind one interface, switchable at runtime from the admin settings
page. Embeddings via `intfloat/e5-small-v2`; retrieval ranks in-process with
sklearn cosine similarity.

**db** — Postgres 16 with pgvector.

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

The app is at **http://localhost:5029**. The FastAPI service is not published
to the host — the browser reaches it through the web origin at `/backend/*`, so
`/backend/docs` gets you the OpenAPI page.

First build takes a while: it installs the CPU-only PyTorch wheel and bakes the
embedding model into the image so the first RAG query isn't a 90-second stall.

### What works today, and what doesn't

The stack builds, boots, and serves the landing and auth pages. **The Logs,
Dashboard and AI Tools pages will error** until three database objects are
authored — `get_transcript_by_call_id`, `get_calls_by_range_v3`, and a
`companies` table. They existed only in the production database and were never
committed. `init.sql` has also drifted from `prisma/schema.prisma`.

Both are written up in **[docs/ANALYSIS.md](docs/ANALYSIS.md)**, alongside the
full credential inventory, 27 verified boot blockers, and a prioritised cleanup
plan for the AI modules.

## Repo layout

```
howlx/
├── web/            Next.js 15 app
│   ├── src/app/    routes, components, tRPC + REST handlers
│   ├── prisma/     schema and migrations
│   └── docs/       original course deliverables
├── api/            FastAPI backend
│   ├── app/        main.py, ai_providers.py, rag_chat.py, embeddings/
│   └── tests/      pytest suite
├── db/init/        Postgres bootstrap (schema + pgvector)
└── docs/           ANALYSIS.md
```
