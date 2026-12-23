# HOWLX — What Actually Works

> **POINT-IN-TIME — 2026-08-13**, driven against a live instance. This is a
> status report, not a design document: for how the AI layer is built read
> [AI-ARCHITECTURE.md](AI-ARCHITECTURE.md), and for what it replaced,
> [MIGRATION.md](MIGRATION.md).
>
> ---
>
> **CALL WORKSPACE — 2026-12-22.** Driven against a live stack (Whisper and
> `llama3.1:8b`, made-up audio), before and after. An analysis now survives a
> reload and a change of screen, and a failed one stays with its reason, a
> retry and the recording. The assistant answers about saved calls; it returned
> 404 for them. A saved call shows a dash for the agent rating, which is not
> stored, where it showed 0/5. Calls are dated by the caller's day rather than
> the container's, and the report is written in the language of the call. Long
> Spanish calls no longer fail under a context ceiling. Speakers inferred from
> text are told apart better: on a made-up call of 22 lines, 20 went to the
> right person where 12 did before (one run each). Saving the AI settings no
> longer erases stored keys the service could not read at start-up.
> The help button no longer covers the send button, the main screens fit a
> phone, and the brand font loads: its stylesheet was never imported.
>
> ---
>
> **SECURITY REVIEW — 2026-10-02.** Client Insight returned other
> consultants' summaries and transcripts to any signed-in account; it now
> briefs only from calls the caller may read. The client directory, the
> consultant roster and the AI tools need a consultant profile, and client
> emails are for administrators. Saving a call under another consultant's id is
> refused. Provider base URLs can no longer reach metadata addresses or the
> `db` and `web` services, and connection errors no longer tell ports apart.
> Password sign-in is throttled, the web app sends a nonce-based
> Content-Security-Policy and the other security headers, and the API runs as
> an unprivileged user. Sign-up no longer reveals registered addresses and is
> limited per address, every model-spending endpoint needs a consultant
> profile, the admin token is wired through compose and the admin proxy, and a
> role change is a real transaction. See the
> [root README](../README.md#security).
>
> ---
>
> **SUPERSEDED IN PART — 2026-08-21.** Everything the tables below call
> Broken has since been fixed, and most of what they call Partly works. The
> narrative and the tables are left as written, because they record what the
> product did on 13 August and the evidence behind each claim; read them as
> history, and this list as the delta. Nine commits, each verified against a
> running instance before and after.
>
> **Numbers and units.** The API emits ISO-8601 dates and the UI parses them
> as local dates, so the logs table no longer renders every call a day early
> and a saved call is no longer filed under a transposed month. `duration` is
> seconds everywhere and is displayed as such — the table, the details modal,
> Client Insight and the coaching prompt all printed it as minutes. Both
> satisfaction charts use the 0-10 scale of the column they read. The report's
> meta block shows the agent rating and the customer satisfaction separately,
> each labelled with its own scale. The Logs stat cards derive a real 30-day
> series and a real delta instead of `Math.random()` and three constants.
>
> **Data the app was throwing away.** Emotions are stored and read back
> (`emotions` + `call_emotions` had DDL and zero rows). Transcript `start`/`end`
> survive the save — the zod schema was stripping them. Risk words render.
> Saving a second call for the same client on the same day no longer destroys
> the first.
>
> **Authorization.** Company and client mutations, and the survey comments,
> are administrator-only; `/clients` and `/SCD` have gates; `/api/supervision`
> resolves the caller from the session instead of trusting a URL parameter;
> `calls.getAll` (unscoped, no callers, every transcript in the database) and
> `POST /api/importData` (unauthenticated, always "success") are deleted; and
> an administrator can no longer demote the last administrator.
>
> **Dead controls.** "Test Connection" works, switching provider resets the
> model, the Transcription Engine option no longer 422s the whole form,
> editing a company works, "Todas las empresas" no longer empties the table,
> `/profile` and sign-out land on a page that exists, and the sidebar's dead
> "Guardar llamadas en log" button is gone. Promoting a user to Supervisor
> works — including a brand-new one — the "Gestionar Supervisados" modal is
> reachable, and "No Asignado" sticks.
>
> **Failures that looked like loading.** Client Insight and the AI coaching
> summary report errors instead of spinning forever; an analysis failure shows
> the stage and reason the API already sent rather than "check the console";
> deleting a client or company that still has dependents explains what is in
> the way; and an account with no consultant row is told it is awaiting
> activation rather than shown a raw Spanish error.
>
> **The Dashboard** no longer embeds someone else's retired Looker report. It
> charts the call data — volume, satisfaction distribution, category mix,
> sentiment, per-company breakdown — with company and period filters.
>
> **Capture and capabilities.** The recorder releases the microphone when the
> share picker is cancelled and says so when the shared screen carries no
> audio. The workspace no longer pushes the assistant's input below the fold.
> The sidebar lists saved calls and opens them, which also makes the stored
> diarized transcripts reachable for the first time. Transcription has its own
> 32k output ceiling instead of sharing the 4k completion ceiling that capped
> it at 7-10 minutes. The Whisper transport was dead at the multipart layer
> and now works — and the settings page reports diarization separately, since
> Whisper infers speakers from text rather than hearing them. Three-party
> calls keep their third speaker instead of collapsing into two.
>
> ---
>
> **SUPERSEDED AGAIN IN PART — 2026-08-22.** Six further commits. Everything
> above still holds; this is the delta.
>
> **A data-exposure hole, found by reviewing the retrieval path and closed.**
> `/backend/*` had authentication and no authorization. A brand-new account
> with no consultant profile — one every screen refuses, with
> `calls.getWorkspaceFile(4)` answering "Your account is not linked to a
> consultant profile" — could `POST /backend/rag_chat` with `call_ids: ["4"]`
> and receive that call's verbatim transcript. Call ids are sequential and
> signup is public, so that was every transcript in the database to anyone who
> could reach the app. The same account got a 200 from `POST /backend/settings`,
> whose `base_url` decides where recordings are sent, and a 201 from
> `POST /rubric`. The middleware is an allowlist now: only `help/*`,
> `providers` and `chat` reach the service through the rewrite. Retrieval goes
> through `/api/rag`, which resolves every call id through
> `authorizeConsultantAccess` before anything reaches the pipeline;
> configuration goes through `/api/admin`, which requires an administrator.
> Both re-driven with two accounts: the administrator gets 200s, the
> profile-less account 403s on every path.
>
> **Retrieval bugs.** One malformed segment used to fail an entire question —
> `float(seg["start"])` raised out of `fetch_transcripts`, so a single
> non-numeric timing turned every question spanning that call into a 500, while
> the function's own docstring promised such calls were skipped. An
> out-of-range call id was a 500 rather than a 400. The request had no bounds
> at all: 5,000 ids and a 20,000-character question were accepted. Citations
> pointed at the wrong excerpt, because excerpts were numbered over the
> retrieved set while the panel rendered a filtered one — dormant only because
> `MIN_SOURCE_SCORE = 0.3` never fired once, measured e5 similarities for this
> corpus spanning 0.730-0.840.
>
> **New.** Notes on a call, pinned to the moment they are about. Markdown
> rendering (replacing three hand-rolled parsers, two of which pushed
> unescaped model output through `dangerouslySetInnerHTML`) and a Markdown
> export carrying the transcript timings and the notes. The scoring rubric as
> versioned configuration, where a version must produce a parseable,
> non-empty report before it can be activated. An in-app guide bot that
> answers from a written guide and offers to navigate. An MCP server, in front
> of tRPC rather than the Python API, so it inherits the existing
> authorization rather than reimplementing it.
>
> **Still open from the list below**, unchanged: dependency hygiene,
> `02-seed-demo.sql` idempotency, `npm run db:migrate` P3005, the hardcoded
> `localhost:8000` in `api/app/static`, `/testtt2`, the CI workflow paths, the
> monologue gate counting time slices rather than distinct speakers, and the
> seeded calls carrying no emotions. (All but the last two have since been
> closed; see below.) Deep Analysis still re-embeds every chunk
> per question (measured: 0.8s per 120 chunks). `HOWLX_ADMIN_TOKEN` still
> cannot reach the api container (closed 2026-10-02; see below) — it appears
> nowhere in `docker-compose.yml` — but it is no longer the only thing standing
> between a signed-in stranger and the settings endpoint.

> **Closed since, in the API and the database scripts (2026-10-01).** The
> Python dependencies are exactly what the code imports, pinned, with the
> vulnerable FastAPI/Starlette and python-multipart versions upgraded.
> `02-seed-demo.sql` really is idempotent now. The static tooling pages are
> gone, and so is `GET /testdb`, which returned call data. Keys saved from the
> settings page are stored per provider and endpoint, so switching provider
> can no longer send one provider's key to another's address, and are
> encrypted at rest when `HOWLX_SECRET_KEY` is set, which compose now
> forwards. Every Gemini call has a deadline.
>
> **Closed since, in the web app (2026-10-02).** `/testtt2` is deleted, and the
> Client Insight and Feedback Manager screens that lived in `testttt/` and
> `testFM/` are now components under `web/src/app/_components/SCD/`, so the
> paths cited in the walkthrough below no longer exist. `web/init.sql`, a copy
> of `db/init/01-schema.sql`, is gone, as are the unused `googleapis`
> dependency, the broken `npm run db:migrate` script, the uncalled
> `/api/analyze` route and `api/.github/workflows/cicd.yml`. Compose now
> passes `HOWLX_ADMIN_TOKEN` to both services and the admin proxy sends it, so
> the Python service's seven configuration endpoints require it.
>
> **Still open.** Deep Analysis re-embeds every chunk on
> every question. The seeded calls carry no emotions, since they predate the
> write path. A single-speaker recording can still be presented as a
> fabricated two-person dialogue: the gate that is supposed to catch it counts
> time slices rather than distinct speakers, which the three-party fix does not
> address.
>
> **Not verified end to end**, for want of a key or a long recording: OpenAI
> transcription past the transport fix (covered by unit tests at the transport
> layer only), transcription of a recording longer than ten minutes, and the
> three-speaker path against real audio (unit-tested).

## The short answer

HOWLX is a real call-analysis pipeline wrapped in a dashboard that is mostly decoration: audio upload → Gemini transcription → diarization → structured report → Postgres → RAG Q&A is genuine, working engineering, and I drove it end to end. The Dashboard page shows **zero real analytics** — its default tab is a hardcoded Google Looker Studio iframe pointing at the original team's retired data source, which renders six Spanish "cannot connect to your dataset" errors, and the admin-only second tab reads a table (`client_feedback`) that nothing in this repo can ever populate. The AI features are real and reachable — Deep Analysis RAG, the Client Insight chat, the Feedback Manager metrics and the per-call assistant all call Gemini and answer from real seeded rows — but every AI panel fails silently or spins forever when the provider errors, and the free-tier key allows roughly six uploads per day before everything 429s. Speaker diarization works well on the default Gemini path and is the single most impressive part of the product, but it is unverifiable model judgment with no confidence score, the alternate Whisper path is dead at the transport layer, and the in-browser recorder failed 100% of the time because it labelled WebM audio as `video/wav` — fixed in the same commit that added this report, so the walkthrough below predates the fix.

---

## What the user sees

### Sign in — works
`/auth?mode=login` renders the login card; `demo@howlx.local` / `demo1234` signs in, a toast says "Login successful", and the browser lands on `/main` (`loginCard.tsx:37-52`, `server/auth/config.ts:58-91`). Verified live: `POST /api/auth/callback/credentials` → 302 → `/main` with a session cookie.

A **self-registered** account is a different story. `signup.ts:31-33` creates a `User` row and no `consultant` row, so `/logs` shows a bare `Error: No se pudo determinar el rol del usuario`, saving a call shows `Error: usuario no identificado como consultor` (`reportDisplay.tsx:157-160`), and nothing anywhere tells the user their account is pending provisioning. An admin *can* fix it (`api/roleManagement/access/route.ts:83-86` creates the consultant row), but the new user is given no clue that this is what's needed.

### `/main` — the workspace
Three panels under a 129px navbar. Because the workspace is `h-screen` (`main/page.tsx:179`) below an in-flow navbar (`navBar.tsx:38`), the document overflows by exactly the navbar height on every screen size — measured live at 1280×800, the AI assistant's input box sits at y=875 in an 800px viewport, i.e. **entirely below the fold at load**.

- **Left — "Historial de llamadas."** Fed only from `sessionStorage` (`main/page.tsx:21-35`), capped at 10, wiped when the tab closes. The three seeded analysed calls **never appear here** — a fresh login shows the EmptyState. The prominent purple "Guardar llamadas en log" button at the bottom has no `onClick` at all (`callSidebar.tsx:49-53`).
- **Center — upload and report.** Uploading an `.mp3` genuinely works: verified live, HTTP 200 in 2m19s, 22 segments already relabelled Agent/Customer, real rating/satisfaction/topics/risk words. The report renders all seven sections plus a diarized "Full Transcript" tab and exports to PDF. Two visible defects: the meta block is labelled **"Calificación de Satisfacción" while displaying the 0-5 agent `rating`** (`reportDisplay.tsx:393-398`) — on my run the screen said 5 while the value actually saved and charted was satisfaction 9 — and in the transcript both speakers render the same purple because the colour test is `entry.speaker === 'Alex'`, a dummy-data relic (`transcriptSection.tsx:11`).
- **Recording.** Both recorder modes capture and play back perfectly, then **always** fail on "Analizar llamada" with `Error uploading file. Check console for details.` The blob is destroyed before the upload resolves (`recording.tsx:31-32`, `recordModal.tsx:23-25`), so there is nothing to retry with.
- **Right — the per-call assistant.** Answers correctly and fast off the cached analysis (verified: 0.72s, grounded in that call's transcript). But the conversation evaporates on any panel drag, modal open, or call switch, because the persistence guard at `main/page.tsx:165` tests `typeof id !== "number"` while `FileData.id` is a uuid **string**.
- **Saving.** "Guardar Llamada" → green toast. Saving a *second* call for the same client on the same day silently overwrites the first (`calls.ts:70-101`) — against the seeded data, the very first save destroys seeded call id 3. And the date is parsed wrong: the API emits `DD/MM/YYYY`, `reportDisplay.tsx:165-166` feeds it to `new Date()`, so on the 1st-12th the day and month swap and on the 13th-31st it silently falls back to "now".

### `/logs`
Three stat cards then a filterable, sortable, paginated table. **Client Calls = 3** and **Positive calls = 2** are real, derived from the SQL at `api/callLogs/route.ts:82-85`. **Average Time reads "308:40"** — a claimed five-hour average call — because `CallStatsDashboard.tsx:87` assumes `duration` is minutes when the column is seconds; the honest value is 5:09. All three sparklines are `Math.random()` regenerated on every mount, and all three "-9.4% / -8.2% / +4.5% From last month" badges are hardcoded constants.

The table works (search, filter by company/category/rating, sort, paginate) but the **"Duración (min)" column prints raw seconds** — a 7-minute seeded call shows "420". Every date renders one day early (`logsTable.tsx:46` parses an ISO date-only string as UTC midnight). The details modal shows five real sections, but "Palabras de Riesgo" never appears (SQL selects `c.risk_words`, the modal reads `callLog.riskWords`) and "Emociones" is never selected at all. There is no transcript anywhere in Logs and no link back to the report.

### `/dashboard` — the weakest screen in the product
Default tab "Análisis", which is **the entire page for any non-admin**, is a 700px iframe titled "Sales Performance" pointing at a hardcoded Looker Studio report (`dashboardClientView.tsx:46-51`, `lookerDashboard.tsx:18-23`). I loaded that exact URL: the report is publicly link-shared so the shell renders, its real title is "Info por Empresa", and every panel shows **"Error de configuración del conjunto de datos — Data Studio no se puede conectar a tu conjunto de datos."** Six error blocks, eight empty panel titles, and the only digits on the page are the page-selector "1" and "2". Nothing a local user does can change a pixel of it.

The admin-only "Comentarios" tab is real, correct code (`feedback.ts:13-36`) reading a table that is seeded nowhere and has no in-app submission path. Live: `SELECT count(*) FROM client_feedback` = 0. The user sees a heading, a working dropdown, and permanent blank space that re-queries every 10 seconds.

### `/SCD` — "AI Tools" (the actual product)
Three image cards launch the three real tools. This is where the engineering lives.

- **Client Insight** — type "dame info de Eric Adams" and a Gemini + Fuse resolver identifies the client, then four parallel Gemini calls produce a summary, emotion chips, topic chips and a recommendation. Verified live. For the **three of six** seeded clients with no calls (Miguel Cuesta, Dana Dominguez, Oscar Piastri) the spinner runs and then simply vanishes — no error, no message, because neither mutation registers an `onError` (`testttt/page.tsx:68-115`). Report rows show "126 min" for a 2-minute call, and "Transcripción" can never render because `clientInsight.ts:37` leaves `transcript` commented out. The largest element on the page is a "coming soon" card that touches no data.
- **Feedback Manager** — genuinely real analytics off a reconstructed stored procedure. Llamadas Totales / Duración Promedio / Duración Total, the category pie, the sentiment gauge and the Top-5 clients table are all correct and all change with Hoy / Esta semana / Este mes. The two satisfaction charts are broken by a 0-10 vs 1-5 scale mismatch: on "Hoy" and "Esta semana" the histogram is completely empty under a header reading "Total: 1 evaluaciones | Promedio: 9.00", and the score bar is 100% filled at every real value. The right-hand "Resumen Inteligente" spins forever whenever Gemini errors — which, on a quota-exhausted key, is right now.
- **Deep Analysis** — the best-built feature in the repo. Select calls, ask a question, get a grounded RAG answer with expandable "Source Evidence" cards showing speaker-labelled excerpts and relevance scores; question and answer survive a reload; failures show a real red "Analysis Failed" card with the actual error. Verified end to end: 4.0s, three sources at 0.83, real Spanish answer citing specific excerpts. Thin only because the seeded transcripts are 2-3 segments each.

### Admin screens
`/roles` gates correctly and the gate is enforced server-side on every backing endpoint. Role promotion mostly persists. But: "No Asignado" never sticks (the `DELETE FROM consultant` is commented out at `access/route.ts:132`); promoting a brand-new user straight to Supervisor silently does nothing (`roleManagementTable.tsx:111`); and **there is no last-administrator guard** — on the seeded database the only row is your own, and selecting "Consultor" on it locks you out of `/roles`, `/clients` and `/ai` in one click, recoverable only via psql. I reproduced this on a throwaway admin.

`/clients` is **not** admin-restricted despite the nav entry being admin-only: the role check exists only as commented-out code (`clients/page.tsx:57-78`) and every mutation is a bare `protectedProcedure`. Clicking "Editar" on any of the 6 seeded companies fails 100% of the time with a raw Prisma error, because the seed creates no `address` rows and `company.ts:72` uses a nested `update` instead of `upsert`.

`/ai` loads its provider catalogue correctly, saves settings correctly, and then: "Test Connection" **can never succeed** (the UI sends `model_name`, the API reads `model`), switching provider keeps the previous provider's model in state while displaying the new one, and the "Transcription Engine" dropdown offers a value the backend rejects — while that option is selected, *nothing* on the form can be saved.

---

## Feature status

### Works

| Feature | What the user sees | Blocker |
|---|---|---|
| Sign in (seeded demo account) | Login card, toast, lands on `/main` | none |
| Upload audio → analysis (`/api/analyze/start` → FastAPI `/upload/start`) | Full report + diarized transcript, auto-selected | none |
| Speaker diarization (Gemini, the default path) | Alternating Agent / Customer blocks, correct on real 2-party calls | none |
| SPEAKER_00/01 → Agent/Customer relabeling | Role names, not raw speaker ids | none |
| Graceful degradation when relabeling fails | Upload still succeeds, transcript shows raw `SPEAKER_00` | none |
| Timing preservation through API + JSON cache | Nothing — timings are never displayed | none |
| Diarized transcript persisted to `calls.diarized_transcript` | Toast, call appears in Logs, RAG cites it correctly | none |
| PDF export of report / transcript | Letter-format PDF downloads, toast confirms | none |
| Deep Analysis (RAG Q&A over selected calls) | Grounded answer + expandable cited source excerpts | none |
| `/SCD` "AI Tools" hub and three-card launcher | Three image cards, panel mounts, chevron restores grid | none |
| Feedback Manager — stat cards, pie, gauge, top clients | 1 / 2.1 min / 2.1 min on Hoy, changes with interval | none |
| smartRecom StatCards (`Nuevo` badge on empty prior period) | Honest empty state rather than a fake delta | none |
| CategoryPieChart | Technology 2 (66.7%), Billing 1 (33.3%) | none |
| SentimentGauge | 67% positive / 33% negative, tracks the real column | none |
| Roles page admin gate + admin-only nav entries | "Rol actual: Administrador", user table | none |
| Transactional safety of a role change | Commits correctly, failures roll back cleanly | none (concurrency hardening still advisable) |
| AI settings — provider catalogue from `/backend/providers` | Live descriptions, 5 real Gemini models | none |
| iOS JWT `/api/app/auth/login` + `/verify` | 7-day HS256 token, 401 on bad creds | none |
| iOS JWT `getUserDetails` / `getClients` / `getCalls` | Profile with live call count, clients, own 15 recent calls | none |
| iOS `POST /api/app/calls/analyzeCall` | Full analyse-and-save round trip (verified, row id 11) | none |
| Profile page (`/profile`) signed in | Read-only account card | none for what it claims |

### Partly works

| Feature | What the user sees | Blocker |
|---|---|---|
| Sign up as a new user, then use the product | Login works, analysis works, saving and `/logs` fail with raw Spanish errors | `signup.ts:31-33` creates no `consultant` row; no "pending approval" UI |
| Reviewing the report on screen | All sections render, but the only score is labelled "Calificación de Satisfacción" while showing the 0-5 agent rating | `reportDisplay.tsx:393-398` names the wrong metric |
| Saving the analysed call into `calls` | Green toast — but a second call for the same client on the same day overwrites the first | `calls.ts:70-77` treats (client, consultant, day) as one call |
| Finding the call again on Logs | Row appears; "Duración (min)" shows seconds; risk words and emotions never render; no transcript | unit mislabel + `risk_words` vs `riskWords` key mismatch |
| Logs stat card — Client Calls | `3`, correctly role-scoped | fake sparkline and "-9.4% From last month" around a real number |
| Logs stat card — Positive calls | `2`, real | fake delta and sparkline around it |
| Stats strip as a whole | Two real numbers, one wrong number, three fake trends | no endpoint supplies trend or delta data |
| Call history sidebar / persistence | Stacks, selects, survives refresh — but tab-scoped, capped at 10, blind to the DB; purple button is dead | `callSidebar.tsx:49-53` has no handler |
| Per-call AI assistant (`/backend/chat`) | Correct grounded answers; conversation evaporates on any re-render; a recoverable 429 shows as a hard error | `main/page.tsx:165` string/number guard; Next's 30s proxy timeout < provider's 60s retry |
| Workspace layout under the navbar | Assistant input box is below the fold at load on every viewport | `h-screen` under a 129px in-flow navbar |
| Recorder capturing both sides of a call | Mixes mic + tab audio correctly when "Share tab audio" is ticked; otherwise records half the call with no warning; cancelling the picker leaks a live mic | no detection of a missing system-audio track |
| Feedback Manager metrics pipeline (end to end) | Numbers change correctly per interval; histogram and score bar wrong; AI pane can hang | 0-10 vs 1-5 scale; no error UI on the summary |
| SatisfactionScoreBar | Correct number (9.0 / 6.7), bar 100% filled always, "+9.00" delta against an empty period | same scale mismatch |
| TopClientsTable | Real names, emails, durations, satisfaction; footer always says "Ordenado por: Duración promedio" | copy-paste ternary at `TopClientsTable.tsx:160-165` |
| "Resumen Inteligente" AI summary | Real Gemini coach narrative — or an eternal spinner on any failure; durations in the prompt are 60x wrong | `testFM/page.tsx:90-93` only `console.error`s; `:338` makes failure identical to loading |
| Client Insight — chat resolver | Identifies the client, shows the Client ID chip, then the insight | 6 Gemini calls per interaction; no `onError` anywhere |
| Client Insight — the insight itself | Full card for 3 of 6 seeded clients; the other 3 spin then vanish | `clientInsightService.ts:52-54` throws for zero-call clients, unhandled |
| Client Insight — per-report modal | Correct rating and sentiment pills; "126 min" for a 2-minute call; Emociones and Transcripción never appear | seconds shown as minutes; `emotions: []` and `transcript` commented out |
| `/testtt2` orphaned prototype (deleted since) | Unlinked older Client Insight page; happy path works | dead route superseded by `/testttt` |
| Diarized transcript rendering (Full Transcript tab) | Readable speaker cards, but both roles are the same colour, no timestamps, no audio | dead `'Alex'` colour test; tab unreachable for any stored call |
| 3+ speakers on one call | Third speaker gets an invented role or is silently merged | no cardinality detection; report prompt assumes exactly 2 parties |
| Monologue / single-speaker recording | Still transcribes; can be presented as a fabricated 2-person dialogue and scored as one | the single-speaker gate counts time slices, not speakers |
| Large-file uploads | Accepts up to 200MB; long calls die with an opaque 502 | 4000-token output ceiling caps calls at roughly 7-10 minutes |
| Dashboard admin/consultant role gating | Correct for the seeded admin; silently invisible for anyone else | unhandled promise rejection instead of an error state |
| DB init on a machine with a pre-existing volume | On a stale volume: no demo user, no calls, no functions | Postgres skips `db/init` on a non-empty data dir; README doesn't say so |
| Role promotion / demotion | Consultant ↔ supervisor ↔ administrator persists | "No Asignado" and unassigned→supervisor do not |
| Setting a user back to "No Asignado" | Dropdown snaps to it, reverts to "Consultor" on reload | `DELETE FROM consultant` commented out at `access/route.ts:132` |
| Company list / search / pagination / creation | All 6 companies, search and paging work; new company saves | new company's panel opens at 0px width; every date renders one day early |
| Deleting a company | Company disappears; its client is silently detached | no cascade warning; orphan's "Ver Empresa" renders a stray "0" |
| Client list / create / edit | Lists and saves correctly | "Todas las empresas" filters everything out; all four column headers are copy-pasted from the company table |
| Deleting a client | Works for call-less clients; 3 of 6 seeded clients fail with a raw Prisma error | FK `ON DELETE SET NULL` vs `calls.client_id NOT NULL` |
| AI settings — Save Settings | Green banner, settings really propagate | no model/provider compatibility validation; a `whisper` selection 422s the entire payload |

### Broken

| Feature | What the user sees | Blocker |
|---|---|---|
| Dashboard → "Análisis" tab (default; the whole page for non-admins) | Six "no se puede conectar a tu conjunto de datos" errors under eight empty panel titles; zero analytics values | hardcoded Looker embed bound to a retired external data source |
| Dashboard → "Comentarios" tab | Heading, a dropdown, permanent blank space, re-querying every 10s | `client_feedback` has 0 rows and no runnable path to a first row |
| `client_feedback` ingest | Nothing — no UI triggers it; the unauthenticated endpoint always returns success | hardcoded foreign Google Sheet + missing service-account credentials |
| Logs stat card — Average Time | "308:40" for a real 5:09 average | seconds consumed as minutes (`CallStatsDashboard.tsx:87-92`) |
| SatisfactionHistogram | Empty chart under a header reading "Promedio: 9.00"; on "Este mes" only the 3/10 call shows | 1-5 buckets fed the 0-10 satisfaction column |
| Feedback Manager satisfaction visuals (both) | Empty histogram + permanently saturated score bar | same 0-10 vs 1-5 mismatch |
| In-browser recorder → transcription | Records and plays back, then always fails; recording is destroyed | `recording.tsx:91,96` hardcodes `video/wav` on WebM bytes |
| Recovering from an analysis failure | Every failure is one identical alert; from the recorder there is nothing to retry | the 502 detail reaches the browser and is thrown away unread |
| The date a saved call is filed under | Day/month swapped on the 1st-12th; silent fallback to "now" otherwise | `DD/MM/YYYY` parsed by the US `MM/DD` JS heuristic |
| Transcribing a call longer than a few minutes | Long recording fails after a long wait with the generic alert | transcription inherits the 4000-token chat ceiling |
| Speaker diarization on the Whisper / OpenAI path | Alert on every upload; no transcript ever produced | client-level `Content-Type: application/json` kills the multipart boundary |
| Gemini vs Whisper diarization equivalence | UI advertises both as interchangeable with "Audio Support: ✅" | Whisper infers speakers from text with no audio, and is dead at the transport anyway |
| "Transcription Engine" selector | Red "Failed to save settings"; while selected, nothing on the form saves | UI sends `whisper`, API accepts `ai_provider`/`whisperx` |
| AI settings — Test Connection | "❌ Test failed: Test request failed", always, in every configuration | UI sends `model_name`, API reads `model`/`llm_model` |
| AI settings — provider switch keeps the old model | Screen shows `gpt-4o-mini`, server stores `gemini-2.5-flash` under `openai` | `!prev.llm_model` guard never resets the model |
| Promoting a new user straight to Supervisor | Modal opens, "Guardar" does nothing — no request, no error | early return on a `consultantId` that cannot exist yet |
| "Gestionar Supervisados" modal | Unreachable on seeded data; the only path to it reports success then reverts | the promotion call is dead code; the self-row is never written |
| Last-administrator self-demotion protection | One click locks you out of `/roles`, `/clients`, `/ai`; psql-only recovery | no self-target or last-admin check anywhere |
| `/clients` restricted to administrators | Any signed-in user can create, rename and delete companies and clients | the role check exists only as commented-out code |
| Editing a company | Red Prisma error on all 6 seeded companies; form stays stuck in edit mode | nested `update` on a to-one `address` row that doesn't exist |
| Profile redirect for signed-out users | `/profile` bounces to `/login`, which is a 404 | one wrong path string (`/auth?mode=login` everywhere else) |
| `POST /api/importData` | Anyone, signed in or not, gets `✅ Data imported successfully` while nothing imports | no auth, unconditional success, no credentials configured |
| `GET /api/supervision` authorization | Any signed-in user can read any supervisor's roster | the check reads the request parameter, not the session |

### Placeholder

| Feature | What the user sees | Blocker |
|---|---|---|
| Logs stat cards — three sparkline charts | Three jagged 30-point "trends" that reshape on every reload while the numbers hold still | `Math.random()`; comment at `CallStatsDashboard.tsx:71` concedes it |
| Logs stat cards — three percent-change badges | "-9.4% / -8.2% / +4.5% From last month", identical for every user forever | hardcoded constants; no prior-period query exists |
| Client Insight "Client Insight Dashboard" card (the biggest element on the page) | Animated card → "Smart Recommendations… coming soon" modal → "Got it!" | intentional stub; the working feature is the chat box beside it |
| Anything consuming the `/api/app/*` iOS surface | Nothing — no client exists in this repo | the SwiftUI client is not in this repository |

---

## Speaker diarization

**This is the strongest part of the product, and it is one model call.**

### How it works
There is no acoustic diarization anywhere in `api/`. No pyannote, no whisperx, no VAD. `TranscriptionEngine.whisperx` exists as an enum name and returns 501 (`api/app/config.py:41-51`, `api/app/routers/analysis.py:39-43`).

The default path is a single multimodal Gemini call: `providers/google.py:281-323` sends `["Transcribe this audio to JSON.", {inline_data: …}]` with `TRANSCRIPTION_SYSTEM_PROMPT` (`prompts/templates.py:49-66`), temperature forced to 0.0, `response_mime_type=application/json`. Gemini hears the audio and attributes each utterance itself. The JSON is validated into `Transcript` by Pydantic after the fact — no `response_schema` is set on the call.

A **second** model call then maps `SPEAKER_00/01` to role names: `routers/analysis.py:76-77` calls `identify_speakers` → `apply_speaker_mappings` (`services/analysis.py:126-167`). Critically this runs *before* the report is generated, so the report model sees "Agent" and "Customer". If that stage fails it degrades rather than raising — returns `[]`, leaves labels untouched, upload still succeeds (`services/analysis.py:145-147`).

Total: 3 Gemini calls per upload (transcribe → identify_speakers → generate_report).

### How good it is
Genuinely good on two-party calls. Evidence from the live container's cache (`/app/transcript_storage`, four real analyses):

| Check | Result |
|---|---|
| Segments with valid float `start`/`end` | 39 / 39 |
| Attribution pattern | Clean Agent / Customer alternation, English and Spanish |
| Audio lengths tested | 31s and 2m06s |
| Repeatability | Same 2-minute Spanish file uploaded twice → identical 7/7 attribution (segment text varied, so not a cached replay) |

Downstream consumption is real: the diarized JSON feeds the per-call assistant (`routers/chat.py:41-44`) and the RAG pipeline (`services/rag.py:150-158`), and the seeded transcripts carry proper `Agent`/`Customer` labels.

### Where it degrades

| Condition | Behaviour |
|---|---|
| **Whisper / OpenAI provider** | Dead. `_build_headers` pins `Content-Type: application/json` on the shared httpx client (`openai_compatible.py:61-65`), so the multipart boundary is never declared and OpenAI 400s. I reproduced it in-container and confirmed that popping that one header makes the whole path complete. Whisper also doesn't diarize at all — every segment is stamped `SPEAKER_00` (`:185-214`), then a **text-only** LLM pass guesses turn boundaries with no access to the audio. |
| **3+ speakers** | Never crashes; the third speaker keeps whatever label the model invents, or is folded into an existing role. Merges are irreversible — the raw `SPEAKER_NN` attribution is never stored (`routers/analysis.py:87,93`). The report prompt scores "the AGENT" and "the CUSTOMER", singular. |
| **Monologue** | Still produces a transcript and a report. The consistency guard checks text but never the speaker field (`openai_compatible.py:244-258`), and `api/tests/test_providers.py:156` explicitly pins that a lone `SPEAKER_00` relabelled to `SPEAKER_01` is *accepted*. `CallReport.rating` and `.satisfaction` are required with no default, so the model cannot decline to score a customer who was never there. |
| **In-browser recording** | Fails 100% of the time. `recording.tsx:91-97` labels WebM/Opus bytes as `video/wav`; that string is forwarded unnormalized into Gemini's `inline_data`. Fixed since; see the note at the top. |
| **Call longer than ~7-10 minutes** | Transcription inherits `max_output_tokens=4000` (`providers/google.py:171-175` ← `base.py:36`). The JSON truncates mid-object, `_parse_json_object` raises, and the user gets the generic alert. Verified by running the app's own parser: truncated at `start=453.9s`. |
| **One missing timestamp** | `TranscriptSegment.start/end` are required with no default (`schemas/analysis.py:50-51`). One malformed segment turns the whole upload into a 502 — for a field no user ever sees. |
| **Rendering** | Both roles render identical purple (`transcriptSection.tsx:11` tests for `'Alex'`), no timestamps are ever shown, there is no audio player, and the tab is unreachable for any *stored* call — `files` is only ever populated from `sessionStorage` or a live upload. |
| **Persistence** | `callSchema.ts:8-12` declares only `{speaker, text, timestamp?}`, so zod strips `start`/`end` on save. Verified: the API emits timings, the DB row does not have them. Zero user-visible impact today (nothing reads them), but it's a one-line fix worth making before any waveform/seek UI. |

**The honest framing:** attribution is unverifiable model judgment. There is no diarization confidence, no way to correct a mislabelled turn, and nothing in the UI tells the user the speaker labels are a guess rather than a measurement.

---

## The gap between the demo and the product

### Real engineering
- **The analysis pipeline.** `providers/` is a proper abstraction with retries, backoff honouring server hints, typed errors, and a registry of six providers. `services/analysis.py` has staged error handling with field-level messages. `schemas/analysis.py` is strict Pydantic with real validators. This is production-shaped code.
- **The RAG pipeline.** Transcript fetch via a stored procedure with bound parameters, chunking, e5-small-v2 embeddings baked into the image, top-k retrieval with a relevance floor, background job + status polling, sourced citations. Verified working end to end at 4.0s.
- **Authorization on the newer code.** `authz.ts`, `protectedProcedure`, `middleware.ts` gating `/backend/*`, the `/roles` gate re-checked server-side on every backing endpoint, the iOS JWT surface with real signature verification (I tested forged, expired and `alg:none` tokens — all 401).
- **The Feedback Manager aggregation.** Real SP, real period windowing, real per-client grouping, honest "Nuevo" badges instead of fabricated deltas.
- **The DB reconstruction.** `04-missing-objects.sql` correctly rebuilds `get_calls_by_range_v3` and `get_transcript_by_call_id` with types that match the live schema — I verified there's no `RETURNS TABLE` mismatch.

### Shell
- **The entire Dashboard page.** There is no analytics implementation in this repo. The default tab is someone else's Looker report, and the admin tab reads a table with no writer. This is the screen a stakeholder opens first and it contains zero of this product's data.
- **The Logs stats strip's ornamentation.** Three random-number sparklines and three hardcoded percentages under a "From last month" caption, wrapped around two real counts and one 60x-wrong one.
- **The Client Insight hero card.** The most visually prominent element on the AI Tools page is a "coming soon" modal — advertising a capability the chat box six inches to its right already delivers.
- **The iOS surface.** Six fully working, tested, JWT-authenticated endpoints with no client. Not scaffolding — I drove all of them — but nothing consumes them.
- **`/api/importData`.** An unauthenticated endpoint that always reports success while importing nothing from a spreadsheet belonging to the original team.

### The cross-cutting tax nobody sees in the code
The free-tier `gemini-2.5-flash` key allows **20 requests per day, per model, per project**. One upload spends 3. That is roughly **six analyses per day** before every AI feature in the product starts returning 429 — and because the failure UI ranges from "an eternal spinner" (Feedback Manager summary) to "the spinner vanishes and nothing renders" (Client Insight) to "one generic alert" (upload), an exhausted quota is indistinguishable from a broken app. During this assessment the quota ran out mid-verification more than once.

### If you fix five things
1. **`recording.tsx:91,96`** — the in-browser recorder, the app's headline capture feature, fails 100% of the time on a two-word MIME string.
2. **The Dashboard page** — either wire the Looker panel to this Postgres, replace it with the Feedback Manager's already-working aggregation, or delete it. A stakeholder's first screen currently shows six connection errors.
3. **Error surfaces** — `main/page.tsx:93-95` reads none of the API's excellent 400/413/502 detail; `testttt/page.tsx` and `testFM/page.tsx` register no `onError`. Every AI failure in the product is silent or generic.
4. **The two unit bugs** — `CallStatsDashboard.tsx:87` (seconds as minutes, "308:40") and the 0-10 vs 1-5 satisfaction scale in `SatisfactionHistogram.tsx` / `SatisfactionPhaseBar.tsx`. Four visible numbers, all wrong, all one-line fixes.
5. **A last-administrator guard in `api/roleManagement/access/route.ts`** — the seeded demo can lock itself out of its own admin panel in one click.