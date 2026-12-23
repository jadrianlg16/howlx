# demo/ — the workspace, without a server

A static build of the HowlX landing page, call workspace and dashboard, for
embedding in a page that has no database, no API key and no FastAPI service behind it. It is
what the portfolio runs as the [HowlX guided demo](https://www.adriangaona.dev/demos/howlx/).

**It is not a mock.** There is no second copy of the interface here. The
navigation bar, the landing page, the workspace page and the dashboard are
imported straight out of `../web/src`, and what this project replaces is the six things underneath
them in the table below: five that assume a server, and a PDF library the demo
does not need:

| Real module | Replaced by | Why |
|---|---|---|
| `@/trpc/react` | `src/stubs/trpc.tsx` | Eleven procedure hooks: seven reads answered from fixtures, and four writes that refuse, loudly — `createCall` fires the component's own error toast rather than pretending a row was written |
| `next-auth/react` | `src/stubs/next-auth-react.tsx` | Every gated screen resolves its role from the session; without one the demo would render `RestrictedAccess` |
| `next/image` | a plain `<img>` | No image server |
| `next/link`, `next/navigation` | a three-screen router | `/` is the landing page, `/main` the workspace, `/dashboard` the dashboard. The navbar reads the path through `usePathname()` exactly as under Next, which is what switches it between its transparent landing style and its solid one. A link to a screen the demo does not have says so in a toast and stays put |
| `POST /api/analyze/start`, `GET /api/analyze/status/:id`, `POST /backend/chat`, `GET /api/callLogs` | `src/net.ts` | A `fetch` interceptor answering the same JSON the services return, on a timeline |
| `html2pdf.js` | `src/stubs/html2pdf.ts` | 600KB of jsPDF for a button a demo does not need. The Markdown export is left real, because it is pure string building |

The aliases live in `vite.config.ts`, beside one small transform: the landing
page's `<style jsx global>` is styled-jsx, which only the Next compiler
understands, so its two attributes are dropped and the stylesheet inside is
left as written. Everything else — the landing page's particles, the report
panel, the diarized transcript with its timings, the resizable panes, the stage
bar, the assistant's submit path, the Markdown export — is the application's
code executing normally.

That is the point: when a component in `../web/src` changes, this demo changes
with it on the next build. There is nothing here to keep in sync.

## The guided tour

`src/tour.ts` drives the interface the way a person would — it finds a button
by the label the product shows and clicks it. Nothing reaches into React state,
so a step that can no longer find its target does nothing and the demo carries
on interactively instead of breaking.

Two steps cannot be a click and say so in the source: the file picker is a
native dialog no script may open, so the `<input type="file">` is handed a File
through a `DataTransfer` exactly as the browser would; and the assistant's
question is typed a character at a time through the native value setter, then
submitted with Enter.

An arrow glides to each control before the click, so a visitor sees which
button did what (`src/tourCursor.ts`). It is decoration: paused or skipped
mid-glide, the click still lands, because the next step assumes it did. Under
`prefers-reduced-motion` there is no arrow and nothing glides.

During the wait, `src/AnalysisTheatre.tsx` draws the pipeline over the
product's progress dialog: the waveform, the transcript, the speakers getting
their names, the report's fields. It reads the same clock that answers the
status polls (`src/analysisClock.ts`), so it never shows a stage the product
has not been told about. It is the one picture here that is not the product,
and it says so on screen. A visitor who takes over sees the real dialog.

It starts on the landing page and enters the workspace by clicking **Llamadas**
in the navbar. In the report and the transcript it scrolls the workspace's own
column, section by section, because the report is three frames tall and a tour
that never scrolls only ever shows the first card.

The tour yields the moment a visitor touches anything — a pointer or a wheel.
`event.isTrusted` separates a real one from the synthetic clicks the tour
dispatches.

## What is honest about it, and what to watch

* The label **"Demo · sample data · no server"** stays on screen the whole time,
  in the caption bar rather than over the product (on a phone it shortens to
  "Demo · sample data"), and the portfolio's own chrome repeats it. Neither
  says *live*.
* The call it analyses is invented. No real recording, customer or company
  appears anywhere in `src/fixtures/`.
* The assistant answers two scripted questions. **Anything a visitor types
  themselves gets told there is no model behind this build** rather than a
  canned reply pretending to be one — see `answerFor` in `src/net.ts`.
* The waveform's colours and gaps follow the sample transcript's timings; the
  bar heights are decorative, since there is no recording.
* The dashboard's calls (`src/fixtures/callLogs.ts`) are generated from a fixed
  seed and dated back from today, so its "last 30 days" filter always has calls.
* The analysis timeline in `src/analysisClock.ts` runs in about thirteen seconds. A real
  upload takes minutes, and `transcribing` is the stage that takes most of them.
* **Legibility.** The product sets `font-thin` (weight 100) on `<html>`; this
  build uses `font-light` (300). At 100 the body text is hairlines — the
  colours pass contrast on paper, but in a scaled-down portfolio frame most of
  the report read as blank. Two colours are lifted too, both measured on the
  rendered page: gray-400 captions (2.5:1) to gray-500, and white-on-purple-500
  buttons (3.96:1) to the brand primary (4.53:1). All of it is in
  `src/styles.css` and `index.html`; nothing in `../web/src` changed. The
  running product still has the thin weight.
* The landing video is the product's `owl.mp4` re-encoded for the web —
  1280×720, no audio, 43 MB down to 0.6 MB — with its first frame as a poster
  so the first paint is the owl rather than an empty box.

## Running and building

The components are imported from `../web/src`, and their dependencies resolve
from `../web/node_modules`, so install the web app's dependencies first:

```bash
(cd ../web && npm ci)
npm ci
npm run dev            # http://localhost:5173
npm run build          # dist/
```

The repository's CI workflow (`.github/workflows/ci.yml`) runs the same three
install and build steps. The portfolio builds it with a base path and copies the
output:

```bash
node scripts/build-demos.mjs howlx    # from the portfolio repo
```

`dist/` is roughly 1.8MB: 446KB of JavaScript, another 441KB for the dashboard
and its charts that loads after the first screen, 72KB of CSS, the 612KB landing
video, a 121KB variable font, a 40KB poster, the logos (32KB) and the favicon
(14KB). The font is `Alexandria`, converted to woff2 from the TTF the Next app
serves out of `../web/public/fonts`.

`index.html` carries `<base href="%BASE_URL%">`. The portfolio serves the demo
at `/demos/howlx` with no trailing slash — Next redirects the slash away — and
without the base element a relative URL such as `favicon.ico` would resolve to
`/demos/favicon.ico`. The landing page writes its video as the root-absolute
`/images/owl.mp4`, which the browser would ask the host site for, so
`vite.config.ts` rewrites `src="/images/…"` in the imported components to start
from the build's base.
