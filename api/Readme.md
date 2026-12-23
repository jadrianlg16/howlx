# api/: the FastAPI AI service

Transcription, report generation, the per-call assistant, retrieval across
calls, the in-app help and the scoring rubric. Start at the
[root README](../README.md) to run the stack; the AI design is documented in
[docs/AI-ARCHITECTURE.md](../docs/AI-ARCHITECTURE.md).

> **Note on history.** Earlier versions of this file documented an Oracle Cloud
> setup walkthrough and a standalone compose file for this service. Neither
> applied: no application code ever imported the `oci` SDK, and that compose
> file could not build. Both are gone; the root `docker-compose.yml` is the one
> that runs. See
> [docs/MIGRATION.md](../docs/MIGRATION.md#oracle-cloud-a-private-key-for-a-hardcoded-string).

## Running it

In the stack, from the repo root:

```bash
docker compose up --build
```

The service is not published to the host there. The browser reaches it only
through the web app, which forwards an allowlist of routes (see
[the endpoint surface](../docs/AI-ARCHITECTURE.md#the-endpoint-surface)), so
FastAPI's own `/docs` page is not reachable in that setup.

To explore the API on its own, run it from the virtual environment set up under
[Tests and checks](#tests-and-checks), from `api/`:

```bash
uvicorn app.main:app --port 8000
```

`http://localhost:8000/docs` then lists every endpoint. Without Postgres the
service still starts: it logs that stored settings cannot be read,
`GET /health/db` answers 503, and anything that touches the database fails.

## Tests and checks

The tests do **not** run inside the container: `.dockerignore` keeps `tests/`,
`requirements-dev.txt` and the tool configs out of the runtime image on
purpose. With Python 3.12, from `api/`:

```bash
python3.12 -m venv .venv && source .venv/bin/activate    # Windows: py -3.12 -m venv .venv, then .venv\Scripts\activate
pip install torch==2.5.1 --index-url https://download.pytorch.org/whl/cpu
pip install -r requirements-dev.txt
ruff check .
ruff format --check .
pytest
```

The suite needs no database, no API key and no network: providers, Postgres
and HTTP are in-memory fakes (`tests/conftest.py`). It covers the providers
(message mapping, JSON mode, timeouts, retries and backoff), the analysis
pipeline and its schemas, prompt construction, retrieval and the answer
pipeline, the rubric gate, the admin gate, per-provider key storage and its encryption, media
extraction, background-job tracking and the in-app guide.

Two groups of tests depend on the machine:

- **The in-app guide's refusal tests** retrieve over the real guide with the
  real `intfloat/e5-small-v2` embedding model, and carry the `model` marker.
  `pytest` runs them with Hugging Face forced offline when the model is already
  in the local cache, and skips them with a reason when it is not. To fetch the
  model (about 130MB) and run everything:

  ```bash
  pytest --download-model
  ```

  `pytest -m model` runs only those tests; `pytest -m "not model"` leaves them
  out.
- **The two media tests that shell out to ffmpeg** skip when `ffmpeg` and
  `ffprobe` are not on `PATH`.

Lint and formatting are [ruff](https://docs.astral.sh/ruff/), configured in
[`ruff.toml`](ruff.toml).

## Layout

```text
api/
├── app/
│   ├── main.py          app factory, lifespan, CORS, router registration
│   ├── config.py        Environment, RuntimeSettings and the SettingsStore
│   ├── credentials.py   API keys stored per provider and endpoint, and their row layout
│   ├── dependencies.py  per-request provider and analyzer construction, admin gate
│   ├── tracking.py      in-process state for background uploads and RAG jobs
│   ├── providers/       six model backends behind one interface
│   ├── services/        analysis pipeline, media extraction, RAG, embeddings, the help guide
│   ├── routers/         HTTP endpoints, one module per area
│   ├── prompts/         prompt templates, and the report contract generated from the schema
│   ├── schemas/         Pydantic contracts for the analysis pipeline
│   ├── storage/         asyncpg pool, transcript cache, rubric versions, AI settings and their encryption
│   └── help/            the in-app guide, as Markdown (in Spanish)
├── tests/               pytest, in-memory fakes
├── Dockerfile
├── docker-entrypoint.sh hands the transcript volume to the service user, then drops root
├── requirements.txt     runtime dependencies, pinned
├── requirements-dev.txt pytest, pytest-asyncio and ruff
├── pytest.ini
└── ruff.toml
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
| `PROVIDER_URL_DENY_HOSTS` | `db,web` | yes | Host names a provider base URL may not use, refused by name and by the addresses they resolve to. Empty means the default (see below) |
| `PROVIDER_URL_DENY_NETWORKS` | empty | yes | Extra CIDR ranges a provider base URL may not reach, comma-separated. A malformed range stops the service starting |
| `MAX_UPLOAD_MB` | `500` | yes | Upload size ceiling; larger uploads get a 413 |
| `HOWLX_SECRET_KEY` | empty | yes | Encrypts the API keys saved from the settings page (see below). Generate one with `openssl rand -base64 32`. Unset, keys are stored unencrypted and the service says so at boot |
| `HOWLX_ADMIN_TOKEN` | empty | yes | Recommended. Gates the seven endpoints that change the AI settings or the scoring rubric: they then need `Authorization: Bearer <token>`, which the web app's admin proxy sends. **When unset those endpoints are open here**; the service lists them at boot |
| `AI_REQUEST_TIMEOUT_SECONDS` | `60` | yes | Deadline for each model call. Ollama gets at least 120s, and transcription 300s, or this value if it is longer. A local model that misses it is not asked again |
| `EMBEDDING_MODEL` | `intfloat/e5-small-v2` | no | Must match what the Dockerfile bakes. Pointing it elsewhere also needs `HF_HUB_OFFLINE=0`, so the container can download the model |
| `HF_HUB_OFFLINE` | `1` in the image | no | Keeps Hugging Face offline: the embedding model is already in the image |
| `LOG_LEVEL` | `INFO` | no | |
| `TRANSCRIPT_STORAGE_DIR` | `/app/transcript_storage` | no | The per-call chat cache. Backed by a named volume |

The ones marked "no" are read by the code but absent from the `api` service's
`environment:` block, so putting them in `.env` does nothing; add them to
`docker-compose.yml` to use them.

### Keys entered on the settings page

There is no `ANTHROPIC_API_KEY`. Claude, LM Studio and custom-endpoint
credentials are entered on the admin settings page. That configuration is
stored in the `ai_settings` table and restored at startup, so it survives a
restart.

**Each key belongs to one provider and endpoint**
([`app/credentials.py`](app/credentials.py)). It is saved under the provider it
was entered for and, for providers that take a base URL, that URL; it is only
ever sent there. The form's `api_key` and `transcription_api_key` fields mean:

| The form sends | The service uses |
|---|---|
| A new key | That key, saved for the selected provider and URL |
| Nothing, or a "no key" placeholder | The key saved for the selected provider and URL, or the environment's |
| A masked key (`********1234`) | The saved key it is the mask of, **only** if that key belongs to the selected provider and URL. Anything else is a 400: "Enter a key for this provider" |

So switching provider, or pointing a provider at another address, never sends
the previous key along: the new backend needs its own. `POST /test_provider`
and `POST /providers/models` follow the same rule. Ollama is the exception
only in that it never sends a key, so a masked one submitted for it is
ignored. `GEMINI_API_KEY` fills only the Gemini slot, and `OPENAI_API_KEY` only
OpenAI at `https://api.openai.com/v1`. `GET /settings` lists in
`available_keys` which backends have a key, saved or from the environment,
without the keys themselves.

With `HOWLX_SECRET_KEY` set, every saved key is encrypted before it is written
and decrypted when it is read
([`app/storage/encryption.py`](app/storage/encryption.py)), so a database dump
does not carry usable keys. Rows written by earlier versions still load: one
holding a single `api_key` (plaintext or encrypted) is migrated at startup to
a key for the provider that row had selected, and nothing else, and is
rewritten in the per-provider layout, encrypted when a secret is set. If the
secret changes or goes missing, the keys that cannot be decrypted are ignored,
with an error in the log, and their ciphertext is kept, through later saves
too: restore the secret, or enter the keys again.

### Where a base URL may point

Every REST provider connects through
[`app/providers/egress.py`](app/providers/egress.py). Allowed: `http` and
`https` to loopback, private and public addresses, so Ollama and LM Studio on
`localhost`, `host.docker.internal` or the LAN, and the Whisper container,
keep working. Refused: any other scheme; link-local addresses
(`169.254.0.0/16`, `fe80::/10`), which is where AWS, GCP and Azure serve
instance metadata, plus `fd00:ec2::254`, `100.100.100.200` and the
`metadata.google.internal` name; `0.0.0.0/8`, `::`, multicast and broadcast;
and the hosts in `PROVIDER_URL_DENY_HOSTS`, by name and by the addresses they
resolve to, so a container's IP is no way round its name.

The rule is applied in the connection pool's network backend: it resolves the
host once, refuses if any of its addresses is blocked, and connects to the
address it checked. A name that resolves to an allowed address when the URL is
saved and to a metadata address later is refused when it is used.
`POST /settings` (400), `POST /test_provider` and `POST /providers/models`
(200 with the error) also check up front. Every refusal carries the same
message, and every failure to connect reads "the provider could not be reached
at the configured base URL"; which one it was (refused, reset, not HTTP, timed
out) is logged, not returned, so the settings page cannot be used to map ports.

## Five things that look like bugs and are not

**The image starts as root.** The entrypoint needs root for one step: a
`howlx_transcripts` volume written by an earlier image holds root-owned files,
created mode 0600, so it hands anything there to the `howlx` user, then drops
to that user with `setpriv` before uvicorn starts. uvicorn never runs as root.

**`--workers 1` in the Dockerfile CMD.** Background upload and RAG job state
lives in a process-local dict. A second worker would 404 roughly half the
status polls.

**The healthcheck probes `GET /`, not `GET /health`.** `/health` round-trips the
live model and spends real API quota on every hit; at 30-second intervals that
is ~2,880 billed calls a day against an idle container. `GET /health/db` checks
Postgres without calling a model.

**`torch` is absent from `requirements.txt`.** The Dockerfile installs the
CPU-only wheel first, from the PyTorch CPU index. Listing it here would let
`sentence-transformers` resolve the CUDA build on Linux instead: ~2.5GB unpacked
and 10–20 minutes of build time.

**The image runs with `HF_HUB_OFFLINE=1`.** The embedding model is baked in at
build time. Without the flag, loading it still checked every file against
huggingface.co at each start, and with no network the container took over two
minutes to start while those checks retried.

## Dependencies

`requirements.txt` lists exactly what `app/` imports or needs to run, pinned,
plus `setuptools` 83.0.0: torch needs it, and the CPU wheel index would
otherwise install 78.1.0, which has two advisories fixed by 83.0.0. The
Dockerfile also upgrades the base image's pip, whose 25.0.1 has advisories
about extracting crafted archives. `pip-audit` over the packages installed in
the image reports advisories in two packages only, and fixing them
needs a major upgrade: `sentence-transformers` 3.3.1 (fixed in 5.6.0) and the
`transformers` 4.x it requires. Each concerns loading an untrusted model
repository or checkpoint, or a training or saving utility; this service loads
one model, fixed at build time, and uses neither of the others.

`google-generativeai` is the only vendor SDK, and Google now marks it as legacy
in favour of `google-genai`. It still works; moving
[`app/providers/google.py`](app/providers/google.py) to the new SDK is the
natural next change to this layer.
