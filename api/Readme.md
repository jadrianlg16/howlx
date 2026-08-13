# api/ — the FastAPI AI service

Transcription, report generation, the per-call assistant and RAG. Start at the
[root README](../README.md) to run the stack; the AI design is documented in
[docs/AI-ARCHITECTURE.md](../docs/AI-ARCHITECTURE.md).

> **Note on history.** This file previously documented an Oracle Cloud setup
> walkthrough and a standalone `api/docker-compose.yml`. Neither applies: no
> application code has ever imported the `oci` SDK, and that compose file is
> dead — it builds from `./app`, publishes 443, mounts `./.oci` and pins a
> long-gone image tag. The root `docker-compose.yml` is the one that runs.
> See [docs/MIGRATION.md](../docs/MIGRATION.md#oracle-cloud-a-private-key-for-a-hardcoded-string).

## Running it

The service is not meant to be run alone — it needs Postgres and is not
published to the host. From the repo root:

```bash
docker compose up --build
```

FastAPI is reachable through the web origin at `/backend/*`, so the OpenAPI page
is at **http://localhost:5029/backend/docs**.

Tests need no network, no database and no model download — but they do **not**
run inside the container: `.dockerignore` keeps `tests/`, `pytest.ini` and
`requirements-dev.txt` out of the runtime image on purpose. Run them from `api/`:

```bash
pip install -r requirements.txt -r requirements-dev.txt && pytest
```

## Layout

```
api/
├── app/
│   ├── main.py          app assembly, lifespan, router registration (105 lines)
│   ├── config.py        Environment + RuntimeSettings + SettingsStore
│   ├── dependencies.py  per-request provider construction, admin gate
│   ├── tracking.py      in-process state for background RAG jobs
│   ├── providers/       six backends behind one interface
│   ├── services/        analysis pipeline, RAG, embeddings, audio probing
│   ├── routers/         the 15 HTTP endpoints
│   ├── prompts/         every prompt this service sends
│   ├── schemas/         Pydantic contracts for the analysis pipeline
│   ├── storage/         asyncpg pool + the transcript cache
│   └── static/          two debug HTML pages
├── static/              a third one (rag_chat_polling.html) — the Dockerfile
│                        copies this into app/static/ in the image
├── tests/               pytest, in-memory fakes only
├── Dockerfile
└── requirements.txt
```

The pre-refactor service was four files doing most of this: `main.py` (612
lines), `ai_providers.py` (693), `rag_chat.py` (510) and `secure_prompts.py`
(373). `main.py` is now 105.

## Configuration

Everything is read from the environment; see [`.env.example`](../.env.example)
for the annotated list. This service reads exactly twelve variables:

| Variable | Default | Forwarded by compose? | Purpose |
|---|---|:---:|---|
| `GEMINI_API_KEY` | — | ✅ | Default provider. Required for any AI feature |
| `OPENAI_API_KEY` | — | ✅ | Only if you switch the provider to OpenAI |
| `DB_HOST` `DB_PORT` `DB_NAME` `DB_USER` `DB_PASSWORD` `DB_SSL` | compose defaults | ✅ | |
| `HOWLX_ADMIN_TOKEN` | *(unset)* | ❌ | Gates `POST /settings` and `POST /test_provider`. **When unset those endpoints are open** — the service warns about this at boot |
| `EMBEDDING_MODEL` | `intfloat/e5-small-v2` | ❌ | Must match what the Dockerfile bakes, or the container downloads at runtime |
| `LOG_LEVEL` | `INFO` | ❌ | |
| `TRANSCRIPT_STORAGE_DIR` | `/app/transcript_storage` | ❌ | The per-call chat cache. Backed by a named volume |

The four marked ❌ are read by the code but absent from the `api` service's
`environment:` block, so putting them in `.env` does nothing — add them to
`docker-compose.yml` to use them. Conversely, compose *does* forward
`PINECONE_KEY` and `OCI_SENTIMENT_ENABLED`, which no module reads.

There is no `ANTHROPIC_API_KEY`. Claude, LM Studio and custom-endpoint
credentials can only be entered through the admin settings page — and because
runtime settings are **process-local and not persisted**, they are lost on every
restart.

## Three things that look like bugs and are not

**`--workers 1` in the Dockerfile CMD.** Background RAG job state lives in a
process-local dict. A second worker would 404 roughly half the status polls.

**The healthcheck probes `GET /`, not `GET /health`.** `/health` round-trips the
live model and spends real API quota on every hit; at 30-second intervals that
is ~2,880 billed calls a day against an idle container.

**`torch` is absent from `requirements.txt`.** The Dockerfile installs the
CPU-only wheel first, from the PyTorch CPU index. Listing it here would let
`sentence-transformers` resolve the CUDA build instead — ~2.5GB unpacked and
10–20 minutes of build time.

## Dependency hygiene

`requirements.txt` still declares nine packages that no application module
imports — `langchain`, `langchain-google-genai`, `pinecone`, `scikit-learn`,
`oci`, `psycopg2-binary`, `docstring_parser`, `requests` and `python-dotenv` —
and two packages that *are* imported arrive only transitively: `numpy` and
`httpx`. Neither breaks anything today; both are worth cleaning up. The history
behind each is in
[docs/MIGRATION.md](../docs/MIGRATION.md#dependency-inventory).
