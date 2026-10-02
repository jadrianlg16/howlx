# demo/ — the workspace, without a server

A static build of the HowlX call workspace, for embedding in a page that has no
database, no API key and no FastAPI service behind it. It is what the portfolio
runs as the [HowlX guided demo](https://www.adriangaona.dev/demos/howlx/).

**It is not a mock.** There is no second copy of the interface here. The
navigation bar and the workspace page are imported straight out of
`../web/src`, and what this project replaces is the five things underneath
them in the table below: four that need a server, and a PDF library the demo
does not need:

| Real module | Replaced by | Why |
|---|---|---|
| `@/trpc/react` | `src/stubs/trpc.tsx` | Nine procedure hooks: five reads answered from fixtures, and four writes that refuse, loudly — `createCall` fires the component's own error toast rather than pretending a row was written |
| `next-auth/react` | `src/stubs/next-auth-react.tsx` | Every gated screen resolves its role from the session; without one the demo would render `RestrictedAccess` |
| `next/image`, `next/link`, `next/navigation` | thin shims | No image server, one page, nowhere to navigate |
| `POST /api/analyze/start`, `GET /api/analyze/status/:id`, `POST /backend/chat` | `src/net.ts` | A `fetch` interceptor answering the same JSON the services return, on a timeline |
| `html2pdf.js` | `src/stubs/html2pdf.ts` | 600KB of jsPDF for a button a demo does not need. The Markdown export is left real, because it is pure string building |

The aliases live in `vite.config.ts`. Everything else — the report panel, the
diarized transcript with its timings, the resizable panes, the stage bar, the
assistant's submit path, the Markdown export — is the application's code
executing normally.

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

The tour yields the moment a visitor touches anything — `event.isTrusted`
separates a real pointer from the synthetic clicks the tour dispatches.

## What is honest about it, and what to watch

* The label **"Demo · sample data · no server"** heads the caption bar, so it
  stays on screen the whole time without covering the product, and the
  portfolio's own chrome repeats it. Neither says *live*.
* The call it analyses is invented. No real recording, customer or company
  appears anywhere in `src/fixtures/`.
* The assistant answers two scripted questions. **Anything a visitor types
  themselves gets told there is no model behind this build** rather than a
  canned reply pretending to be one — see `answerFor` in `src/net.ts`.
* The one cosmetic liberty: the analysis timeline in `src/net.ts` runs in about
  eleven seconds. A real upload takes minutes, and `transcribing` is the stage
  that takes most of them.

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

`dist/` is roughly 630KB: 408KB of JavaScript, 66KB of CSS, a 121KB variable
font and two logo images (32KB). The font is `Alexandria`, converted to woff2
from the TTF the Next app serves out of `../web/public/fonts`.
