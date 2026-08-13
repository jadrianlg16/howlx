# HOWLX FastAPI backend.
#
# Build context is ./api (NOT ./api/app, which is what the old
# api/app/Dockerfile used — that context excluded api/static/ entirely).
#
# Serves plain HTTP on 8000. The old image ran uvicorn with --ssl-keyfile
# key.pem / --ssl-certfile fullchain.pem; both files are gitignored and absent,
# so that build could never succeed. TLS belongs at the proxy, not here.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    # Set before any import so huggingface_hub resolves its cache constants
    # here. embeddings.py used to set these at call time, far too late, and
    # pointed at a CWD-relative path that the bind mount masked.
    HF_HOME=/opt/hf-cache \
    TRANSFORMERS_CACHE=/opt/hf-cache \
    HF_HUB_DOWNLOAD_TIMEOUT=600

WORKDIR /app

# ffmpeg backs the audio duration probe in main.py.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# CPU-only torch first, so sentence-transformers resolves against it instead of
# pulling the CUDA wheel (~2.5GB unpacked, 10-20 min of build time).
RUN pip install --no-cache-dir torch==2.5.1 --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Bake the embedding model into the image so the first RAG query isn't a 90s
# stall (or a failure with no network), and so the retry/backoff ladder in
# embeddings.py never fires on a cold start.
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('intfloat/e5-small-v2')"

# Copied as a package (/app/app), not as loose top-level modules, so the code
# can use package-relative imports and be imported by tests without path games.
COPY app/ /app/app/
# rag_chat_polling.html only ever existed at api/static/, outside the old build
# context, so GET /rag_polling returned a 500 in every built image.
COPY static/ /app/app/static/

# Analysis JSON is written here; compose mounts a named volume over it so the
# chat history survives `--force-recreate`.
RUN mkdir -p /app/transcript_storage

EXPOSE 8000

# --workers 1 is deliberate: request_tracker.py holds async RAG job state in a
# process-local dict, so a second worker would 404 half the status polls.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
