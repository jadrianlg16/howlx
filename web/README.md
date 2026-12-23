# web/: the Next.js application

The user-facing half of HowlX. Start at the [root README](../README.md) for what
the product does and how to run the stack; this file covers the web app
specifically.

> **Note on history.** This file used to be the original course README. It
> described features that were scoped but never built (real-time transcription,
> Microsoft Graph/Teams integration, webhooks, KeyBERT, PyAnnotate), and listed
> Pinecone as the semantic-search engine, though no module ever imported it (see
> [docs/MIGRATION.md](../docs/MIGRATION.md#pinecone-a-hard-boot-gate-on-an-unused-code-path)).
> The original project description is preserved at the bottom.

## Stack

- **Next.js 15**, App Router, `output: "standalone"`
- **React 18** + TypeScript (`strict`, `noUncheckedIndexedAccess`) + Tailwind
- **tRPC v11** for typed client↔server calls (`src/server/api/`)
- **Prisma 5** for the ORM, plus a raw `pg` pool in `src/lib/database.ts` used by
  several route handlers, the middleware, the shared role resolver
  (`src/app/api/roles/utils.ts`) and the Feedback Manager service. That pool
  reads the split `DB_*` variables independently of `DATABASE_URL`, which is
  why compose passes both.
- **next-auth v5** (beta.32), JWT strategy: email and password, or Microsoft
  Entra ID SSO
- A separate JWT REST surface under `src/app/api/app/*`, signed with
  `JWT_SECRET`, for an iOS client that is not in this repository

## Screens

| Route | What it is |
|---|---|
| `/main` | The call workspace: upload or record, the report, the transcript, notes, the assistant. `/main?call=12` opens a saved call |
| `/logs` | Saved calls, scoped by role; each one opens in the workspace |
| `/dashboard` | Call analytics by company and period |
| `/SCD` | AI tools: Deep Analysis, Client Insight, Feedback Manager |
| `/clients`, `/roles` | Client and company management; user roles and supervision |
| `/ai` | Administrators: AI provider settings and the scoring rubric |
| `/profile` | The user's profile and personal API tokens |

## How it reaches the AI backend

The FastAPI service is not published to the host, so every call to it passes
through this app, in one of four ways.

**The allowlisted rewrite.** `next.config.js` rewrites `/backend/:path*` to
`${HOWLX_API_URL}/:path*`. [`src/middleware.ts`](src/middleware.ts), which
runs on the Node runtime, requires a next-auth session (and answers JSON 401
rather than a redirect, because these are `fetch` calls), then lets through only
`help/*`, `providers` and `chat`.
Everything else gets a 403 that names the route to use instead. Keeping these
same-origin avoids CORS entirely.

`HOWLX_API_URL` has to be a **build** argument. Next evaluates rewrites during
`next build` and freezes them into `routes-manifest.json`, so setting it only at
runtime silently leaves the proxy pointed at localhost.

**Node routes that authorize first.** Where "signed in" is not the whole
requirement, a route handler resolves the caller against the database before
forwarding anything:

- `/api/rag/*` checks every call id with `authorizeConsultantAccess`, the same
  rule the workspace and the logs use, before retrieval runs.
- `/api/calls/[id]/chat` is the assistant for a saved call. It applies that
  rule, reads the call from Postgres and posts its report and transcript to
  the API's `POST /chat/record`. A call that was just analysed has an
  unguessable id and uses `/backend/chat`.
- `/api/admin/*` requires an administrator and forwards only an explicit list
  of settings and rubric endpoints, with `HOWLX_ADMIN_TOKEN` as a bearer
  token when it is set.
- `/api/mcp` serves the [MCP server](../mcp/README.md)'s named operations
  through a tRPC caller for the token's user.

**Uploads** go to `/api/analyze/start` and are polled at
`/api/analyze/status/{id}`. Next buffers and size-caps a request body its
middleware matches; an 11.6MB recording died with a socket hang up at exactly
30 seconds. The handler checks the session itself, then streams the body onward
with `duplex: "half"`.

The analyses in progress live outside React, in
[`analysisStore.ts`](src/app/_components/main/analysisStore.ts), so leaving
`/main` and coming back neither stops an upload nor loses a failed one. The ids
the server is already working on are also kept in `sessionStorage` and picked up
after a reload. A failed analysis stays listed with a retry and a download of
the recording. The recording itself is only in memory, so a reload loses it,
and interrupts an upload that has not finished.

**Server-side model calls.** Client Insight, the conversational client resolver
and the Feedback Manager's coaching summary are tRPC procedures under
`src/app/smartRecom/`. Their
[`aiService.ts`](src/app/smartRecom/services/aiService.ts) posts to the API's
`POST /generate` from the Node server, so they run on whatever provider the
admin settings page has configured. Their prompts live inline in
`smartRecom/services/`, in Spanish, and the context they send is trimmed to
5,000 characters. See
[docs/AI-ARCHITECTURE.md](../docs/AI-ARCHITECTURE.md#one-ai-path).

## Security

Authorization is resolved from the session in
[`src/server/api/authz.ts`](src/server/api/authz.ts), and the tRPC procedures
build on it: `protectedProcedure` (signed in), `consultantProcedure` (on the
organisation chart) and `adminProcedure`. Password sign-in, in the browser and
from the iOS client, is throttled per account and per address, and sign-up
per address
([`src/server/auth/loginThrottle.ts`](src/server/auth/loginThrottle.ts)).
Uploads and the two assistants need a consultant profile, checked in
`/api/analyze/start` and in the middleware, since they spend model quota.
The middleware gives every page a fresh CSP nonce
([`src/server/csp.ts`](src/server/csp.ts)) and `next.config.js` adds the
other security headers; because the nonce is per request, the root layout
renders dynamically. The rules are summarised in the
[root README](../README.md#security).

## Development

The dev server needs Postgres and the FastAPI service, and `docker-compose.yml`
publishes neither to the host, so the supported way to run the app is the full
stack described in the [root README](../README.md#run-the-stack). The checks
need neither. With Node.js 20, from `web/`:

```bash
npm ci
SKIP_ENV_VALIDATION=1 npm run check    # ESLint, then next typegen and tsc --noEmit
npm run format:check                   # Prettier
npm test                               # Jest
SKIP_ENV_VALIDATION=1 npm run build
```

`src/env.js` validates environment variables through `@t3-oss/env-nextjs`
whenever Next loads its config, which `next build` and `next typegen` both do.
Set `SKIP_ENV_VALIDATION=1` to bypass it; the Dockerfile builder stage does the
same, since the build only needs the schema to parse.

Lint is the ESLint CLI with a flat config (`eslint.config.mjs`) over the whole
package, tests and config files included, and reports no warnings. `tsc` needs
`next-env.d.ts`, which Next generates and `.gitignore` excludes, so
`npm run typecheck` runs `next typegen` first. The same commands run in CI
(`.github/workflows/ci.yml` at the repository root).

---

## Original project description

*Preserved from the capstone submission. Some integrations described here were
scoped but not built; see the note at the top. The team is credited in the
[root README](../README.md#team).*

This repository contains the development of the project related to the "Platform
for Improving Customer Service" within the Digital Consulting area of NEORIS.
The focus of the project is to design a Web App that allows visualizing and
analyzing customer conversations, transcribing in real-time, analyzing emotions,
detecting key topics, and generating reports with relevant metrics.

**Objectives**: analyse customer service calls; evaluate customer satisfaction
through emotion analysis; generate call transcriptions; provide reports with key
metrics; implement filters to facilitate information search and analysis.
