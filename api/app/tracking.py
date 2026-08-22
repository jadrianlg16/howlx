"""Status tracking for background RAG requests.

Deliberately in-process. It is why the service must run with a single uvicorn
worker: with two, a status poll would land on whichever worker the load
balancer picked, and half of them would 404 a request that is running perfectly
well in the other process.

That constraint is documented in ``api/Dockerfile`` next to ``--workers 1``.
Moving to multiple workers means moving this state to Redis or Postgres, not
just raising the worker count.

Completed entries are evicted after a TTL so a long-lived process does not
accumulate every answer it has ever produced — the previous implementation was
an unbounded dict that only grew.
"""

from __future__ import annotations

import logging
import threading
import time
import uuid
from dataclasses import dataclass, field
from enum import Enum
from typing import Any

logger = logging.getLogger(__name__)

#: How long a finished request stays pollable. Comfortably longer than any
#: reasonable client poll loop.
RESULT_TTL_SECONDS = 30 * 60

#: Hard ceiling on retained entries, in case something polls far more often
#: than it collects.
MAX_TRACKED = 1000


class RequestStatus(str, Enum):
    PENDING = "pending"
    PROCESSING = "processing"
    COMPLETED = "completed"
    FAILED = "failed"


@dataclass(slots=True)
class TrackedRequest:
    request_id: str
    status: RequestStatus = RequestStatus.PENDING
    #: Which step of a multi-stage job is running.
    #:
    #: "processing" is true for the whole of an upload analysis and says
    #: nothing useful for two minutes. An upload spends most of that time in
    #: one of three named stages, and on a phone a silent spinner that long
    #: reads as a crash rather than as work.
    stage: str | None = None
    result: dict[str, Any] | None = None
    error: str | None = None
    created_at: float = field(default_factory=time.monotonic)
    finished_at: float | None = None

    def to_dict(self) -> dict[str, Any]:
        return {
            "request_id": self.request_id,
            "status": self.status.value,
            "stage": self.stage,
            "result": self.result,
            "error": self.error,
        }


class RequestTracker:
    """Thread-safe registry of in-flight and recently finished requests.

    Guarded by a lock because FastAPI background tasks and request handlers can
    touch it from different threads.
    """

    def __init__(self, *, ttl_seconds: float = RESULT_TTL_SECONDS) -> None:
        self._requests: dict[str, TrackedRequest] = {}
        self._lock = threading.Lock()
        self._ttl = ttl_seconds

    def create(self) -> str:
        """Register a new request and return its id."""
        request_id = uuid.uuid4().hex
        with self._lock:
            self._evict_locked()
            self._requests[request_id] = TrackedRequest(request_id=request_id)
        return request_id

    def get(self, request_id: str) -> dict[str, Any] | None:
        with self._lock:
            tracked = self._requests.get(request_id)
            return tracked.to_dict() if tracked else None

    def mark_processing(self, request_id: str, stage: str | None = None) -> None:
        self._update(request_id, status=RequestStatus.PROCESSING, stage=stage)

    def mark_stage(self, request_id: str, stage: str) -> None:
        """Move a running job to its next named step."""
        self._update(request_id, status=RequestStatus.PROCESSING, stage=stage)

    def mark_completed(self, request_id: str, result: dict[str, Any]) -> None:
        self._update(request_id, status=RequestStatus.COMPLETED, result=result)

    def mark_failed(self, request_id: str, error: str) -> None:
        self._update(request_id, status=RequestStatus.FAILED, error=error)

    def _update(
        self,
        request_id: str,
        *,
        status: RequestStatus,
        stage: str | None = None,
        result: dict[str, Any] | None = None,
        error: str | None = None,
    ) -> None:
        with self._lock:
            tracked = self._requests.get(request_id)
            if tracked is None:
                # Can happen if the entry was evicted while the work ran. Worth
                # a log line, but not worth failing the background task over.
                logger.warning("Tracked request %s disappeared before it finished", request_id)
                return
            tracked.status = status
            if stage is not None:
                tracked.stage = stage
            if result is not None:
                tracked.result = result
            if error is not None:
                tracked.error = error
            if status in (RequestStatus.COMPLETED, RequestStatus.FAILED):
                tracked.finished_at = time.monotonic()

    def _evict_locked(self) -> None:
        """Drop expired entries. Caller must hold the lock."""
        now = time.monotonic()
        expired = [
            key
            for key, tracked in self._requests.items()
            if tracked.finished_at is not None and now - tracked.finished_at > self._ttl
        ]
        for key in expired:
            del self._requests[key]

        # Backstop: if something is creating requests faster than they expire,
        # shed the oldest rather than growing without bound.
        if len(self._requests) > MAX_TRACKED:
            oldest = sorted(self._requests.values(), key=lambda t: t.created_at)
            for tracked in oldest[: len(self._requests) - MAX_TRACKED]:
                del self._requests[tracked.request_id]


request_tracker = RequestTracker()
