# HowlX FastAPI service. Build context: ./api.
#
# Serves plain HTTP on 8000 and is not published to the host; TLS, if any,
# belongs at a proxy in front of the web app.
FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    # Set before any import, because huggingface_hub reads its cache location
    # once, when it is first imported.
    HF_HOME=/opt/hf-cache \
    HF_HUB_DOWNLOAD_TIMEOUT=600

WORKDIR /app

# ffmpeg extracts the speech audio from uploads; ffprobe reads their duration.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg \
    && apt-get clean && rm -rf /var/lib/apt/lists/*

# The base image's pip (25.0.1) has advisories about extracting crafted
# archives (fixed by 26.2); it is only a build tool here, but it stays in the
# image, so it is brought up to date before it installs anything.
RUN pip install --no-cache-dir --upgrade pip==26.2.1

# CPU-only torch first, so sentence-transformers resolves against it instead of
# pulling the CUDA wheel (~2.5GB unpacked, 10-20 min of build time).
RUN pip install --no-cache-dir torch==2.5.1 --index-url https://download.pytorch.org/whl/cpu

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt

# Bake the embedding model into the image, so the first question is not a 90s
# download (or a failure with no network).
RUN python -c "from sentence_transformers import SentenceTransformer; SentenceTransformer('intfloat/e5-small-v2')"

# The model is in the image, so the running service never needs Hugging Face.
# Online, loading it would still check every file against huggingface.co at
# each start; offline, those checks retried for over two minutes before
# falling back to the copy here. Set HF_HUB_OFFLINE=0 to let a different
# EMBEDDING_MODEL download at runtime.
ENV HF_HUB_OFFLINE=1

# Copied as a package (/app/app), not as loose top-level modules, so the code
# can use package-relative imports and be imported by tests without path games.
COPY app/ /app/app/

# The per-call analysis cache behind POST /chat; compose mounts a named volume
# here so it survives a container being recreated.
#
# The service runs as `howlx`, not root. The image stays root only so the
# entrypoint can hand over a volume an older, root-run image wrote to, and then
# it drops to `howlx` before starting uvicorn (see docker-entrypoint.sh).
RUN useradd --system --uid 10001 --user-group --home-dir /app --no-create-home \
        --shell /usr/sbin/nologin howlx \
    && mkdir -p /app/transcript_storage \
    && chown howlx:howlx /app/transcript_storage

COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh
# A Windows checkout with core.autocrlf gives the script CRLF line endings,
# which /bin/sh cannot run.
RUN sed -i 's/\r$//' /usr/local/bin/docker-entrypoint.sh \
    && chmod 755 /usr/local/bin/docker-entrypoint.sh

EXPOSE 8000

ENTRYPOINT ["docker-entrypoint.sh"]
# --workers 1 is deliberate: app/tracking.py holds background job state in a
# process-local dict, so a second worker would 404 half the status polls.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--workers", "1"]
