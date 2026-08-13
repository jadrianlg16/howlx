# web/ — the Next.js application

The user-facing half of HowlX. Start at the [root README](../README.md) for what
the product does and how to run the stack; this file covers the web app
specifically.

> **Note on history.** This file used to be the original Tec course README and
> described a stack that no longer matches the code: Microsoft Graph/Teams
> integration, webhooks, KeyBERT and PyAnnotate return zero hits anywhere in the
> repository, and Pinecone — listed there as the semantic-search engine — is a
> declared pip dependency that no module has ever imported (see
> [docs/MIGRATION.md](../docs/MIGRATION.md#pinecone-a-hard-boot-gate-on-an-unused-code-path)).
> The original project description and team credits are preserved at the bottom.

## Stack

- **Next.js 15**, App Router, `output: "standalone"`
- **React 18** + TypeScript + Tailwind
- **tRPC v11** for typed client↔server calls
- **Prisma 5** for the ORM, plus a raw `pg` pool in `src/lib/database.ts` used by
  eight modules — five route handlers, the shared role resolver
  (`api/roles/utils.ts`), the Feedback Manager service and the Sheets importer.
  That pool reads the split `DB_*` variables independently of `DATABASE_URL`,
  which is why compose passes both.
- **next-auth v5**, JWT strategy — email + password, or Microsoft Entra ID SSO

## How it reaches the AI backend

Two different routes, for one specific reason.

**Most calls** go through a rewrite: `/backend/:path*` → `${HOWLX_API_URL}/:path*`,
declared in `next.config.js`. `src/middleware.ts` gates that prefix with a
next-auth JWT check and returns JSON 401 rather than a redirect. Keeping it
same-origin avoids CORS entirely.

`HOWLX_API_URL` has to be a **build** argument — Next evaluates rewrites during
`next build` and freezes them into `routes-manifest.json`, so setting it only at
runtime silently leaves the proxy pointed at localhost.

**Uploads bypass all of that** and post to `/api/analyze`, a Node route handler.
Next buffers and size-caps a request body its middleware matches; an 11.6MB
recording died with a socket hang up at exactly 30 seconds. The handler checks
the session itself, then streams the body onward with `duplex: "half"`.

## The AI code in this directory

`src/app/smartRecom/` is a **second, independent AI path**. It imports
`@google/genai` and calls Gemini directly, bypassing the Python provider
abstraction entirely — so Client Insight, the conversational client resolver and
the Feedback Manager's coaching summary are Gemini-only regardless of what the
admin AI-settings page says.

It is authenticated (all four tRPC routers use `protectedProcedure`) but has no
retry, no prompt-injection fencing and no response-schema validation, and
truncates context at 5,000 characters against the Python path's 50,000. Details
and the full comparison: [docs/AI-ARCHITECTURE.md](../docs/AI-ARCHITECTURE.md#the-one-thing-to-know-first-there-are-two-ai-paths).

`src/app/utils/gemini.ts` is entirely inside a block comment and has no callers;
`@google/generative-ai` and `openai` are declared in `package.json` but imported
nowhere.

## Local development

The app expects Postgres and the FastAPI service to be reachable. The simplest
path is to run the whole stack:

```bash
docker compose up --build
```

To run just the web app against a compose-provided database, set `DATABASE_URL`
and `HOWLX_API_URL` to point at the running containers, then:

```bash
npm install
npm run dev
```

`src/env.js` validates environment variables at build time via `@t3-oss/env`.
Set `SKIP_ENV_VALIDATION=1` to bypass it — which is what the Dockerfile builder
stage does, since the build only needs the schema to parse.

---

## Original project description

*Preserved from the capstone submission. Some integrations described here were
scoped but not built; see the note at the top.*

This repository contains the development of the project related to the "Platform
for Improving Customer Service" within the Digital Consulting area of NEORIS.
The focus of the project is to design a Web App that allows visualizing and
analyzing customer conversations, transcribing in real-time, analyzing emotions,
detecting key topics, and generating reports with relevant metrics.

**Objectives** — analyse customer service calls; evaluate customer satisfaction
through emotion analysis; generate call transcriptions; provide reports with key
metrics; implement filters to facilitate information search and analysis.

**Team**

- Alejandra Coeto Sánchez
- Diego de Jesús Esparza Ruiz
- Jesús Adrián López Gaona
- Luis Gerardo Juárez García
- Mónica Soberón Zubía
- Santiago De la Riva Juárez
