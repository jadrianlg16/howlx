"""Background request tracking."""

from __future__ import annotations

from app.tracking import RequestStatus, RequestTracker


def test_lifecycle():
    tracker = RequestTracker()
    request_id = tracker.create()
    assert tracker.get(request_id)["status"] == RequestStatus.PENDING.value

    tracker.mark_processing(request_id)
    assert tracker.get(request_id)["status"] == RequestStatus.PROCESSING.value

    tracker.mark_completed(request_id, {"answer": "done"})
    finished = tracker.get(request_id)
    assert finished["status"] == RequestStatus.COMPLETED.value
    assert finished["result"] == {"answer": "done"}


def test_failure_records_the_reason():
    tracker = RequestTracker()
    request_id = tracker.create()
    tracker.mark_failed(request_id, "provider exploded")
    status = tracker.get(request_id)
    assert status["status"] == RequestStatus.FAILED.value
    assert status["error"] == "provider exploded"


def test_unknown_id_returns_none():
    assert RequestTracker().get("nope") is None


def test_finished_entries_expire():
    """The original was an unbounded dict that only ever grew."""
    tracker = RequestTracker(ttl_seconds=-1)  # everything is immediately stale
    first = tracker.create()
    tracker.mark_completed(first, {"answer": "x"})
    tracker.create()  # creation triggers eviction
    assert tracker.get(first) is None


def test_in_flight_requests_are_never_evicted():
    tracker = RequestTracker(ttl_seconds=-1)
    running = tracker.create()  # never marked finished
    tracker.create()
    assert tracker.get(running) is not None


def test_updating_a_missing_request_does_not_raise():
    # Can happen if an entry is evicted while its background task is still running.
    RequestTracker().mark_completed("gone", {"answer": "x"})
