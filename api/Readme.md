# api/: the FastAPI AI service

Transcription, report generation, the per-call assistant, retrieval across
calls, the in-app help and the scoring rubric. Start at the
[root README](../README.md) to run the stack; the AI design is documented in
[docs/AI-ARCHITECTURE.md](../docs/AI-ARCHITECTURE.md).

> **Note on history.** This file previously documented an Oracle Cloud setup
> walkthrough and a standalone `api/docker-compose.yml`. Neither applies: no
> application code has ever imported the `oci` SDK, and that compose file is
> dead: it builds from `./app`, publishes 443, mounts `./.oci` and pins a
> long-gone image tag. The root `docker-compose.yml` is the one that runs.
> See [docs/MIGRATION.md](../docs/MIGRATION.md#oracle-cloud-a-private-key-for-a-hardcoded-string).

## Running it

The service is not meant to be run alone: it needs Postgres, and it is not
published to the host. From the repo root:

```bash
docker compose up --build
```

The browser reaches it only through the web app, which forwards an allowlist of
routes (see
[the endpoint surface](../docs/AI-ARCHITECTURE.md#the-endpoint-surface)), so
FastAPI's own `/docs` page is not reachable in this setup.

## Tests

The tests do **not** run inside the container: `.dockerignore` keeps `tests/`,
`pytest.ini` and `requirements-dev.txt` out of the runtime image on purpose.
Run them with Python 3.12, from `api/`:

```bash
python3.12 -m venv .venv && source .venv/bin/activate    # Windows: py -3.12 -m venv .venv, then .venv\Scripts\activate
pip install torch==2.5.1 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-dev.txt
pytest
```

No database and no API key: providers, Postgres and the network are replaced by
in-memory fakes (`tests/conftest.py`). The in-app guide's tests load the real
embedding model, so the first run downloads about 130MB from Hugging Face, and
the two tests that shell out to ffmpeg skip when it is not on `PATH`.

## Layout

```text
api/
├── app/
│   ├── main.py          app factory, lifespan, CORS, router registration
│   ├── config.py        Environment, RuntimeSettings and the SettingsStore
│   ├── dependencies.py  per-request provider and analyzer construction, admin gate
│   ├── tracking.py      in-process state for background uploads and RAG jobs
│   ├── providers/       six model backends behind one interface
│   ├── services/        analysis pipeline, media extraction, RAG, embeddings, the help guide
│   ├── routers/         HTTP endpoints, one module per area
│   ├── prompts/         prompt templates, and the report contract generated from the schema
│   ├── schemas/         Pydantic contracts for the analysis pipeline
│   ├── storage/         asyncpg pool, transcript cache, rubric versions, AI settings
│   ├── help/            the in-app guide, as Markdown (in Spanish)
│   └── static/          debug HTML pages
├── static/              rag_chat.html and rag_chat_polling.html; the Dockerfile copies both into app/static/
├── tests/               pytest, in-memory fakes
├── Dockerfile
└── requirements.txt
```

The pre-refactor service was four files doing most of this: `main.py` (612
lines), `ai_providers.py` (693), `rag_chat.py` (510) and `secure_prompts.py`
(373). `main.py` is now only wiring.

## Configuration

Everything is read from the environment; see [`.env.example`](../.env.example)
for the annotated list. The service reads these:

| Variable | Default | Forwarded by compose? | Purpose |
|---|---|:---:|---|
| `GEMINI_API_KEY` | empty | yes | The default provider. Required for any AI feature unless you switch |
| `OPENAI_API_KEY` | empty | yes | Only if you switch analysis or transcription to OpenAI |
| `DB_HOST`, `DB_PORT` | `db`, `5432` | yes | Postgres location |
| `DB_NAME`, `DB_USER`, `DB_PASSWORD` | none | yes | Postgres credentials |
| `DB_SSL` | off | yes | `true` requires TLS to Postgres |
| `OLLAMA_BASE_URL` | empty | yes | Where Ollama is when the settings page leaves the base URL blank. Unset, a containerised service uses `host.docker.internal:11434`, otherwise `localhost:11434` |
| `MAX_UPLOAD_MB` | `500` | yes | Upload size ceiling; larger uploads get a 413 |
| `HOWLX_ADMIN_TOKEN` | empty | **no** | Gates the mutating settings and rubric endpoints at this layer. **When unset those endpoints are open here**; the service warns about it at boot |
| `EMBEDDING_MODEL` | `intfloat/e5-small-v2` | no | Must match what the Dockerfile bakes, or the container downloads a model at runtime |
| `LOG_LEVEL` | `INFO` | no | |
| `TRANSCRIPT_STORAGE_DIR` | `/app/transcript_storage` | no | The per-call chat cache. Backed by a named volume |

The four marked "no" are read by the code but absent from the `api` service's
`environment:` block, so putting them in `.env` does nothing; add them to
`docker-compose.yml` to use them. Conversely, compose forwards `HF_TOKEN`,
`PINECONE_KEY` and `OCI_SENTIMENT_ENABLED`, which no code under `app/` reads.

There is no `ANTHROPIC_API_KEY`. Claude, LM Studio and custom-endpoint
credentials are entered on the admin settings page. That configuration is
stored in the `ai_settings` table and restored at startup, so it survives a
restart; the keys are stored as given.

## Three things that look like bugs and are not

**`--workers 1` in the Dockerfile CMD.** Background upload and RAG job state
lives in a process-local dict. A second worker would 404 roughly half the
status polls.

**The healthcheck probes `GET /`, not `GET /health`.** `/health` round-trips the
live model and spends real API quota on every hit; at 30-second intervals that
is ~2,880 billed calls a day against an idle container.

**`torch` is absent from `requirements.txt`.** The Dockerfile installs the
CPU-only wheel first, from the PyTorch CPU index. Listing it here would let
`sentence-transformers` resolve the CUDA build on Linux instead: ~2.5GB unpacked
and 10–20 minutes of build time.

## Dependency hygiene

`requirements.txt` still declares nine packages that no application module
imports (`langchain`, `langchain-google-genai`, `pinecone`, `scikit-learn`,
`oci`, `psycopg2-binary`, `docstring_parser`, `requests` and `python-dotenv`),
and two packages that *are* imported arrive only transitively: `numpy` and
`httpx`. Neither breaks anything today; both are worth cleaning up. The history
behind each is in
[docs/MIGRATION.md](../docs/MIGRATION.md#dependency-inventory).
