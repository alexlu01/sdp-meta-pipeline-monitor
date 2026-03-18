#!/usr/bin/env python3
"""
Quick integration test for the new observability features.
Tests the core processing logic directly against an in-memory SQLite DB.
"""
import json
import sys
import os

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from datetime import datetime, timedelta, timezone

from sqlalchemy import create_engine
from sqlmodel import Session, SQLModel, select

from dlt_monitor.backend.models import (
    PipelineEvent, TableMetrics, SchemaSnapshot,
    UpdateRun, ScalingEvent,
)

# Create in-memory SQLite engine — strip schema since SQLite doesn't support it
engine = create_engine("sqlite://", connect_args={"check_same_thread": False})
for table in SQLModel.metadata.tables.values():
    table.schema = None
SQLModel.metadata.create_all(engine)

# Import the backfill processing logic (same as router logic)
sys.path.insert(0, os.path.join(os.path.dirname(__file__)))
from backfill_events import process_event, _SCALING_PATTERNS

PIPELINE_ID = "test-pipeline-001"
PIPELINE_NAME = "test_bronze_pipeline"
BASE_TIME = datetime(2026, 3, 10, 10, 0, 0, tzinfo=timezone.utc)


def make_event(event_type, update_id, ts_offset_min=0, **kwargs):
    ts = BASE_TIME + timedelta(minutes=ts_offset_min)
    return {
        "id": f"evt-{event_type}-{update_id}-{ts_offset_min}",
        "event_type": event_type,
        "timestamp": ts.isoformat(),
        "origin": {
            "pipeline_id": PIPELINE_ID,
            "pipeline_name": PIPELINE_NAME,
            "update_id": update_id,
            **kwargs.pop("origin_extra", {}),
        },
        "details": kwargs.pop("details", {}),
        "message": kwargs.pop("message", ""),
        "level": kwargs.pop("level", "INFO"),
    }


def test_update_runtime():
    """Test that create_update + terminal update_progress computes duration."""
    print("=== Test 1: Update Runtime ===")
    with Session(engine) as session:
        # Start: create_update at t=0
        process_event(session, make_event("create_update", "u-001", ts_offset_min=0))

        # Flow progress at t=5
        process_event(session, make_event(
            "flow_progress", "u-001", ts_offset_min=5,
            origin_extra={"flow_name": "cat.sch.table_a", "table_name": "table_a"},
            details={"flow_progress": {"status": "COMPLETED", "metrics": {"num_output_rows": 100, "executor_time_ms": 3000}}},
        ))

        # End: update_progress COMPLETED at t=10
        process_event(session, make_event(
            "update_progress", "u-001", ts_offset_min=10,
            details={"update_progress": {"state": "COMPLETED"}},
        ))
        session.commit()

        run = session.exec(select(UpdateRun).where(UpdateRun.update_id == "u-001")).first()
        assert run is not None, "UpdateRun not created"
        assert run.state == "COMPLETED", f"Expected COMPLETED, got {run.state}"
        assert run.duration_ms == 600000, f"Expected 600000ms (10 min), got {run.duration_ms}"
        assert run.start_time is not None
        assert run.end_time is not None
        print(f"  Duration: {run.duration_ms}ms (10 min), state: {run.state} ✓")


def test_restart_counting():
    """Test that FAILED updates create UpdateRun records."""
    print("\n=== Test 2: Restart Counting ===")
    with Session(engine) as session:
        # Failed update 1
        process_event(session, make_event("create_update", "u-fail-001", ts_offset_min=20))
        process_event(session, make_event(
            "update_progress", "u-fail-001", ts_offset_min=25,
            details={"update_progress": {"state": "FAILED"}},
        ))

        # Failed update 2
        process_event(session, make_event("create_update", "u-fail-002", ts_offset_min=30))
        process_event(session, make_event(
            "update_progress", "u-fail-002", ts_offset_min=35,
            details={"update_progress": {"state": "FAILED"}},
        ))
        session.commit()

        runs = session.exec(
            select(UpdateRun).where(
                UpdateRun.pipeline_id == PIPELINE_ID,
                UpdateRun.state == "FAILED",
            )
        ).all()
        assert len(runs) == 2, f"Expected 2 failed runs, got {len(runs)}"
        print(f"  Failed update runs: {len(runs)} ✓")

        # Total runs for this pipeline (1 completed + 2 failed)
        all_runs = session.exec(
            select(UpdateRun).where(UpdateRun.pipeline_id == PIPELINE_ID)
        ).all()
        restart_count = sum(1 for r in all_runs if r.state == "FAILED")
        assert restart_count == 2, f"Expected restart_count=2, got {restart_count}"
        print(f"  Restart count: {restart_count} ✓")


def test_oom_scaling_detection():
    """Test that OOM messages are captured as scaling events."""
    print("\n=== Test 3: OOM/Scaling Event Detection ===")
    with Session(engine) as session:
        # OOM error message
        process_event(session, make_event(
            "update_progress", "u-oom-001", ts_offset_min=40,
            details={"update_progress": {"state": "FAILED"}},
            message="Executor got terminated abnormally due to OUT_OF_MEMORY. We observed 12 such issue(s) since 2026-03-10T09:00:00Z.",
            level="ERROR",
        ))

        # WARN level OOM
        process_event(session, make_event(
            "flow_progress", "u-oom-002", ts_offset_min=45,
            origin_extra={"table_name": "wide_table"},
            details={"flow_progress": {"status": "RUNNING", "metrics": {}}},
            message="ExecutorLostFailure: executor exited due to memory pressure",
            level="WARN",
        ))
        session.commit()

        events = session.exec(select(ScalingEvent)).all()
        assert len(events) == 2, f"Expected 2 scaling events, got {len(events)}"
        assert "OUT_OF_MEMORY" in events[0].message or "OUT_OF_MEMORY" in events[1].message
        print(f"  Scaling events captured: {len(events)} ✓")
        for e in events:
            print(f"    [{e.level}] {e.message[:60]}...")


def test_non_oom_not_captured():
    """Test that regular WARN/ERROR messages without OOM patterns are NOT captured."""
    print("\n=== Test 4: Non-OOM Messages Ignored ===")
    with Session(engine) as session:
        initial_count = len(session.exec(select(ScalingEvent)).all())

        # A regular error (not OOM related)
        process_event(session, make_event(
            "update_progress", "u-err-001", ts_offset_min=50,
            details={"update_progress": {"state": "FAILED"}},
            message="Failed to read from source: connection timeout",
            level="ERROR",
        ))
        session.commit()

        final_count = len(session.exec(select(ScalingEvent)).all())
        assert final_count == initial_count, f"Non-OOM error was incorrectly captured as scaling event"
        print(f"  Non-OOM error correctly ignored ✓")


def test_pattern_coverage():
    """Test all OOM patterns are detected."""
    print("\n=== Test 5: Pattern Coverage ===")
    test_messages = [
        ("OUT_OF_MEMORY detected on executor 3", True),
        ("OutOfMemoryError: Java heap space", True),
        ("memory exhaustion during shuffle", True),
        ("executor lost due to heartbeat timeout", True),
        ("terminated abnormally with exit code 137", True),
        ("ExecutorLostFailure (executor 2 exited)", True),
        ("Normal pipeline completion message", False),
        ("WARN: schema drift detected", False),
    ]
    for msg, should_match in test_messages:
        matched = any(pat in msg for pat in _SCALING_PATTERNS)
        status = "✓" if matched == should_match else "✗ FAIL"
        print(f"  {status} '{msg[:50]}...' → {'MATCH' if matched else 'no match'}")
        assert matched == should_match, f"Pattern mismatch for: {msg}"


if __name__ == "__main__":
    print("Testing new observability features...\n")
    try:
        test_update_runtime()
        test_restart_counting()
        test_oom_scaling_detection()
        test_non_oom_not_captured()
        test_pattern_coverage()
        print("\n" + "=" * 50)
        print("✅ All 5 tests passed!")
    except Exception as e:
        print(f"\n❌ Test failed: {e}")
        import traceback
        traceback.print_exc()
        sys.exit(1)
