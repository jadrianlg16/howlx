# From managed cloud to self-hosted

HowlX was built as a capstone against a fleet of managed services: Vercel for
the web app, Aiven for Postgres, an Oracle Cloud sandbox for the AI backend,
Pinecone for vectors. None of those accounts survive. The stack now boots from
`docker compose up` with one API key.

This document records what each cloud dependency actually did — which in several
cases is *nothing* — and what replaced it. It exists because the honest answer
to "what was the vector database doing?" turned out to be considerably more
interesting than the expected one.

![The original capstone architecture: the FastAPI container on the Tec de Monterrey Oracle sandbox with Gemini, Oracle, OpenAI and WhisperX; the Next.js app on Vercel; Postgres on Aiven; Pinecone for embeddings; Looker Studio dashboards; a Google Cloud forms pipeline; and the iOS client](media/original-capstone-architecture.png)

*The original capstone architecture, as drawn for the course. Everything on it
except the iOS client and the two application containers is gone; the sections
below say what each piece was actually doing.*

---

## The short version

| Was | Now | What actually changed |
|---|---|---|
| Pinecone vector index `howl` | in-memory numpy | Pinecone was **constructed and never queried**. Removing it deleted a required credential, not a feature. |
| LangChain + langchain-google-genai | — | **Never imported.** Installed into the image, zero lines of code. |
| Oracle Cloud AI Language (sentiment) | LLM `sentiment` field | **Never imported.** The value was the hardcoded string `"N/A"`. |
| HuggingFace token at boot | model baked into the image | The `login()` call authenticated nothing the code needed. |
| WhisperX (local diarization) | provider-native diarization | 278 lines, **zero executable**. A UI option that returned 501. |
| Aiven Postgres | `pgvector/pgvector:pg16` container | Real migration. Three DB objects had to be reconstructed. |
| Vercel + OCI sandbox | one compose stack, one port | Real migration. |
| TLS in the app (`--ssl-keyfile`) | plain HTTP, TLS at the proxy | The PEM files were gitignored, so that build could never succeed. |

Five of the eight rows are dependencies that cost real money, real boot time, or
real build weight while doing no work in the request path.

---

## Pinecone: a hard boot gate on an unused code path

This is the one worth reading in full, because the intuitive story — "we moved
off a managed vector DB onto a local one" — is not what happened.

### What the code did

`api/app/embeddings/embeddings.py` (506 lines, of which the first 121 were a
commented-out earlier version of the same class) opened with:

```python
pinecone_key = os.getenv("PINECONE_KEY")
if not pinecone_key:
    logger.error("PINECONE_KEY not found in environment variables")
    raise ValueError("PINECONE_KEY environment variable is required")

self.pc = Pinecone(api_key=pinecone_key)
self.index = self.pc.Index("howl")     # index name hardcoded, no env override
```

Note the ordering: Pinecone is initialised **before** the local embedding model,
with the comment `# Initialize Pinecone first (faster operation)`.

The class then implements everything you would expect — `save_embedding`,
`save_embeddings` (batched at 100, "Pinecone recommended batch size"), `query`
with an optional `call_id` metadata filter, `parse_results`, `health_check`
reporting `total_vector_count`. Vector ids were `f"id-{call_id}-{i}"` and
metadata was two keys: `{"text": ..., "call_id": ...}`.

It looks like a complete, working vector store integration. It is.

### What the request path did

Nothing with it.

The live RAG path was `POST /rag_chat` → `rag_chat()` →
`initialize_embeddings_model()` → `Embeddings()` → `perform_semantic_search()`.
The only method ever called on that instance was `generate_embeddings()`. And
the ranking was this:

```python
# Calculate similarity scores (simplified for demo)
# In a real implementation, we would use a vector database like Pinecone
import numpy as np
from sklearn.metrics.pairwise import cosine_similarity

similarities = cosine_similarity([question_embedding], chunk_embeddings)[0]
top_indices = np.argsort(similarities)[-top_k:][::-1]
```

The code documents its own shortcut. Retrieval ranked freshly-computed
embeddings in-process with sklearn, exactly as it does today with numpy.

`index.upsert()` and `index.query()` are reachable only from `save_embedding`,
`save_embeddings` and `query` — whose sole call sites in the entire repository
were the module's own `if __name__ == "__main__":` demo block and a unit test.
**No vector was ever written to or read from that index by the application.**
The singleton helper `get_embeddings_instance()`, written specifically to avoid
reloading the model, had zero callers anywhere.

### So the net effect was

A paid credential was a **hard boot-time gate for a service that never used
it** — and it gated the local model load, so an unset `PINECONE_KEY` meant no
RAG at all, by way of an error about a vector database that would not have been
consulted anyway.

### What it is now

Exact in-memory cosine similarity, computed per request:

```python
scores = passage_vectors @ query_vector          # both sides L2-normalised
candidates = np.argpartition(-scores, k - 1)[:k] # top-k without a full sort
```

Same algorithm as before, three improvements: the e5 `query:`/`passage:`
prefixes the original omitted entirely, a dot product instead of importing
sklearn inside a hot function, and `argpartition` instead of sorting the whole
array. The embedding model (`intfloat/e5-small-v2`) is unchanged — and is now a
process-wide singleton rather than being reloaded from disk on every question.

### Why not just move to pgvector?

Because nothing in the current design needs it. The corpus is the handful of
calls a user explicitly selected in the Deep Analysis panel — a few hundred
chunks at most, embedded in well under a second. An exact scan over that is
faster than a network round-trip to an index, and it cannot go stale.

A vector database earns its place when the corpus outgrows memory or when
embeddings must persist across requests. Neither is true yet.

**pgvector is nonetheless installed and ready.** The `db` service uses
`pgvector/pgvector:pg16` — a drop-in superset of `postgres:16` — and
`db/init/00-extensions.sql` runs `CREATE EXTENSION IF NOT EXISTS vector`. No
table has a vector column and no code queries one. It is forward-provisioning,
so persisting embeddings later needs a migration rather than a new image.

> `.env.example` used to keep a `PINECONE_KEY` and describe a "local pgvector
> store" to fall back to. Neither did anything, and both are gone.

---

## LangChain: declared, installed, never imported

The expected story is that HowlX was built on LangChain and moved off it. That
is not what the history shows.

```
$ git grep -n -i langchain 7fc1d0f --
7fc1d0f:api/app/requirements4.txt:4:langchain
7fc1d0f:api/app/requirements4.txt:5:langchain-google-genai
```

Two hits, both of them the declarations themselves. **Zero import statements, in
any Python file, at any point in the history.** It was installed into the
runtime image and carried as pure build weight.

The LLM calls went through the project's own abstraction instead:
`AIProviderFactory` dispatched to one of six provider classes in
`ai_providers.py`, of which only `GoogleProvider` used
`import google.generativeai as genai` — the rest spoke raw HTTP, exactly as
they do today. (RAG was the exception that bypassed the factory and called
`genai` directly, which is why choosing OpenAI in the settings page still sent
RAG requests to Google.)

It survived the refactor in the same state, pinned and imported nowhere, until
the dependency cleanup described below removed it.

`langchain-google-genai` was also a live resolution hazard: `requirements2.txt`
pinned `google-generativeai==0.8.5`, and `requirements4.txt` was a *separate*
later `pip install` that could silently move that pin.

---

## The dependency situation was inverted

The original API had **five** requirements files, three of which were installed
by three independent, mutually-unaware `pip` resolutions:

| File | Installed? | Notable contents |
|---|---|---|
| `requirements.txt` | ❌ *both lines commented out in the Dockerfile* | pinecone-client, scikit-learn, numpy, oci, python-dotenv |
| `requirements2.txt` | ✅ | fastapi, psycopg2, oci, google-generativeai==0.8.5 |
| `requirements3.txt` | ✅ | pytest, httpx, sentence-transformers *(unpinned)* |
| `requirements4.txt` | ✅ | pinecone, langchain, langchain-google-genai, asyncpg |
| `requirements-embeddings.txt` | ❌ *referenced by nothing* | uvicorn, fastapi, sentence_transformers |

The file named `requirements.txt` — the one any reasonable person would treat as
the manifest — was the one file the Dockerfile explicitly did not install. It
also names a different Pinecone distribution (`pinecone-client>=2.2.2`) from the
one that was actually installed (`pinecone`), so the two disagreed about which
package the code's `from pinecone import Pinecone` should resolve to.

**The dangerous dependencies were not the unused ones.** They were the reverse:

- `scikit-learn` — imported in the live request path, declared only in the
  never-installed file, satisfied purely transitively through an unpinned
  `sentence-transformers`.
- `huggingface_hub` — declared in **no requirements file at all**, yet imported
  at module level and called at import time.
- `numpy` — same pattern as sklearn.

A `sentence-transformers` release that dropped either transitive would have
broken boot or RAG silently.

### Dependency inventory

Now one `api/requirements.txt` with exact pins, listing exactly what `app/`
imports or needs to run. Getting there took two corrections after the
consolidation:

**Declared but never imported (9), removed:** `langchain`,
`langchain-google-genai`, `pinecone`, `scikit-learn`, `oci`, `psycopg2-binary`,
`docstring_parser`, `requests`, `python-dotenv`. Three of them are still in the
image as other packages' dependencies (`scikit-learn` for
`sentence-transformers`, `requests` for the Google and Hugging Face libraries,
`python-dotenv` for `uvicorn[standard]`); they are just no longer claimed as
ours.

**Imported but never declared (2), declared:** `numpy`
(`services/embeddings.py`) and `httpx` (`providers/_http.py`, the entire HTTP
path for five of the six providers; Gemini is the only one that does not use
it). Both had arrived only transitively, which is exactly the silent-breakage
risk that bit the original.

---

## Oracle Cloud: a private key for a hardcoded string

The original repo documented a 20-line OCI setup walkthrough — generate a config
file and an API key, drop them in `.oci/`, mount them at `/root/.oci` — "to
enable sentiment analysis via OCI Language Services".

There is no `import oci` anywhere in the application code, at any commit.

The only executable references to the SDK were two autouse pytest fixtures that
*mocked* it. The SDK was installed into the runtime image purely so those two
mock targets would resolve. And the sentiment value it was supposedly producing
was the literal string `"N/A"`, written into storage and read back into the chat
prompt as `OCI sentiment: N/A`.

The credentials were real, though. The import commit records removing
`app/.oci.zip` (a live Oracle Cloud API private key), `app/.oci/` (config +
fingerprint) and `app/cert.pem` (a ZeroSSL certificate for the deployed host)
rather than committing them. Git history in this repo starts clean.

Audio was never in OCI Object Storage either — no bucket, namespace or
compartment appears anywhere. Uploads went to a local temp file that was deleted
after analysis; the resulting JSON went to a local `transcript_storage/` folder.
That design survives, as a named Docker volume.

Sentiment is now a real field on the LLM-generated report, validated against a
four-value enum.

---

## HuggingFace: a login that authenticated nothing

`rag_chat.py` opened with a module-level HuggingFace login:

```python
from huggingface_hub import login
hf_token = os.getenv("HF_TOKEN")
if hf_token:
    login(token=hf_token)
else:
    logger.warning("HF_TOKEN not set - model downloads may fail")
```

Because `main.py` imported `rag_chat` unconditionally, this ran on **every
uvicorn boot and every pytest collection** — an authenticated network call
during import. An invalid token would have killed startup before uvicorn bound
its port.

`intfloat/e5-small-v2` is a public model. It needs no token. The only place one
was genuinely required was the pyannote diarization pipeline inside the
fully-commented-out WhisperX module.

The model is now **baked into the image at build time**:

```dockerfile
RUN python -c "from sentence_transformers import SentenceTransformer; \
               SentenceTransformer('intfloat/e5-small-v2')"
```

The image also sets `HF_HUB_OFFLINE=1`, because a baked model alone was not
enough: loading it still checked each file against huggingface.co at every
start, and with no network those checks retried for over two minutes before
falling back to the local copy. With the flag the running container makes no
Hugging Face request at all, the first RAG query is not a 90-second stall, and
the original's retry ladder (3 attempts, a 900s download timeout, 30s then 60s
of backoff, then a fallback to progressively smaller models) has nothing to
do.

---

## WhisperX: a UI option that could not work

`transcription_module.py` was 278 lines with **zero executable lines** — every
non-blank line was a comment, including `# import whisperx`. WhisperX appeared
in no requirements file.

It was nevertheless surfaced to users as a selectable transcription engine in
the settings UI. Choosing it raised `HTTPException(501)` inside a `try` block
whose `except Exception` re-wrapped it, so the caller actually received **HTTP
500** with the detail `Transcription failed: 501: WhisperX not implemented in
this version`.

The enum member survives today, because it is part of the settings shape the UI
sends back and rejecting it would break saving. It now returns a clean 501.
Diarization comes from the provider instead — natively from Gemini, or via a
guarded second pass on the Whisper path. See
[AI-ARCHITECTURE.md](AI-ARCHITECTURE.md#diarization).

---

## The database: the one migration that was real work

The original ran against a managed Aiven Postgres that no longer exists. Three
database objects the code depends on existed **only in that instance** — not in
the dumped schema (`db/init/01-schema.sql`), not in the Prisma schema, not
anywhere in the repository:

| Object | Consumer |
|---|---|
| `get_transcript_by_call_id(int)` | the RAG transcript fetch (`services/rag.py`) |
| `get_calls_by_range_v3(int, date, text)` | the Feedback Manager metrics |
| `companies` (view) | *none any more* — its only consumer, `callAnalysis/route.ts`, INNER JOINed `companies` while the schema defines `company`. That route was deleted when the authorization holes were closed, so the view is now orphaned |

They were **reconstructed from how their callers consume them**, in
`db/init/04-missing-objects.sql`. They return correct shapes end to end, but
they are best-effort until they meet real data.

One reconstruction detail is easy to get wrong: `get_calls_by_range_v3` returns a
**two-period window**, not one — `dia` → 1 day, `semana` → 14 days, `mes` → 60
days. The Feedback Manager splits that single result set at the current-period
boundary to compute period-over-period deltas. Returning only the current period
would silently zero every delta rather than fail.

`03-schema-drift.sql` reconciles the rest: the `calls` table needed a `name`
column (selected as `"tittle"` by the call-logs route), a `diarized_transcript`
JSON column, and `risk_words` converted from `TEXT` to `TEXT[]` because Prisma
expects `String[]`.

---

## Dockerizing it

What the current stack does, and the non-obvious reasons behind it.

**Three services, one published port.** `web` publishes `5029:3000`. `api` and
`db` have no `ports:` key at all — the browser reaches FastAPI same-origin
through a `/backend/*` rewrite. That keeps the stack to one published port and
sidesteps CORS entirely.

**`HOWLX_API_URL` must be a build ARG.** `next.config.js` rewrites are evaluated
by `next build` and frozen into `routes-manifest.json`. Setting it only at
runtime silently leaves the proxy pointed at `localhost`. It is *also* passed as
a runtime variable, because two server-side route handlers read it at request
time to stream uploads straight to FastAPI.

**CPU-only torch, installed before `requirements.txt`.** Otherwise
`sentence-transformers` resolves the CUDA wheel — roughly 2.5GB unpacked and
10–20 minutes of build time. `torch` is deliberately absent from
`requirements.txt` so the Dockerfile's pinned CPU wheel wins.

**`--workers 1`, deliberately.** Background RAG job state lives in a
process-local dict, so a second worker would 404 roughly half the status polls.

**The healthcheck probes `GET /`, not `GET /health`.** `/health` round-trips the
live model. At 30-second intervals that is ~2,880 billed Gemini calls a day
against an idle container.

**`AUTH_URL` is set explicitly.** Without it next-auth derives its URLs from
`HOSTNAME` and advertises `http://0.0.0.0:3000`, which no browser can follow
back.

**The API build context is `./api`, not `./api/app`.** The original used `./app`,
which excluded `api/static/` entirely, so one of the static debug pages was
never in the image and its route returned 500 in every build. Those pages have
since been removed: nothing the browser can reach linked to them.

**TLS moved out.** The original image ran uvicorn with `--ssl-keyfile key.pem
--ssl-certfile fullchain.pem` on port 443, and both PEM files are gitignored —
that build could never have succeeded from a clean checkout. The service now
serves plain HTTP on 8000 and TLS belongs at a proxy.

---

## What the stack needs from the outside world now

One LLM API key.

That is the complete list. No Pinecone, no Oracle Cloud, no HuggingFace access
at runtime, no managed Postgres, no Vercel. `GEMINI_API_KEY` is free from Google
AI Studio; everything else in the stack is a local container.

If you point the provider at **Ollama or LM Studio**, the requirement drops to
zero. Neither can process audio, so new calls also need the local Whisper
service set as the transcription backend
([how](../README.md#optional-transcribe-locally)). With both, the stack ingests
and analyses calls with nothing outside the machine, once the images and the
model weights have been downloaded.
