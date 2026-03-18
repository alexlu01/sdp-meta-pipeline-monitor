#!/usr/bin/env python3
"""
Backfill the Pipeline Monitor Lakebase DB from SDP-Meta (DLT) pipeline event logs.

Usage:
  1. Set DATABRICKS_HOST and DATABRICKS_TOKEN env vars, or use --profile flag
  2. Set PIPELINE_IDS env var (format: "name1:id1,name2:id2")
  3. Run: uv run python scripts/backfill_events.py [--profile <profile>]

This script connects directly to Lakebase (bypassing the app's API) and
populates pipeline_events, table_metrics, and schema_snapshots tables
from the DLT pipeline event log API.
"""
import argparse
import json
import os
import subprocess
import sys
from datetime import datetime

import requests
from databricks.sdk import WorkspaceClient
from sqlalchemy import create_engine, event, text
from sqlmodel import Session, SQLModel

# --- Config: edit these for your deployment ---
INSTANCE_NAME = os.environ.get("MONITOR_INSTANCE_NAME", "sdp-meta-pipeline-monitor")
DB_NAME = os.environ.get("MONITOR_DB_NAME", "databricks_postgres")
SCHEMA = os.environ.get("MONITOR_SCHEMA", "dlt_monitor")

# Map of descriptive name -> pipeline ID.
# Set via PIPELINE_IDS env var (format: "name1:id1,name2:id2") or edit directly.
PIPELINES = {}
_pipeline_ids_env = os.environ.get("PIPELINE_IDS", "")
if _pipeline_ids_env:
    for pair in _pipeline_ids_env.split(","):
        if ":" in pair:
            name, pid = pair.split(":", 1)
            PIPELINES[name.strip()] = pid.strip()
else:
    # Fill in your pipeline IDs manually if not using env var:
    # PIPELINES = {
    #     "my_bronze_pipeline": "<pipeline-id>",
    #     "my_silver_pipeline": "<pipeline-id>",
    # }
    pass


def main():
    parser = argparse.ArgumentParser(description="Backfill Pipeline Monitor from DLT event logs")
    parser.add_argument("--profile", default=None, help="Databricks CLI profile name")
    args = parser.parse_args()

    if not PIPELINES:
        print("ERROR: No pipelines configured. Edit PIPELINES dict in this script.")
        sys.exit(1)

    # --- Connect to Lakebase ---
    ws_kwargs = {"profile": args.profile} if args.profile else {}
    ws = WorkspaceClient(**ws_kwargs)
    instance = ws.database.get_database_instance(INSTANCE_NAME)
    username = ws.current_user.me().user_name
    engine_url = f"postgresql+psycopg://{username}:@{instance.read_write_dns}:5432/{DB_NAME}"

    engine = create_engine(engine_url, connect_args={"sslmode": "require"})

    @event.listens_for(engine, "do_connect")
    def _on_connect(dialect, conn_rec, cargs, cparams):
        cred = ws.database.generate_database_credential(instance_names=[INSTANCE_NAME])
        cparams["password"] = cred.token

    # Create schema + tables
    with engine.connect() as conn:
        conn.execute(text(f"CREATE SCHEMA IF NOT EXISTS {SCHEMA}"))
        conn.commit()

    # Import models (they register with SQLModel.metadata)
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))
    from dlt_monitor.backend.models import (
        PipelineEvent, TableMetrics, SchemaSnapshot, UpdateRun, ScalingEvent,
    )

    SQLModel.metadata.create_all(engine)
    print("Connected to Lakebase and tables ready.")

    # --- Get auth token ---
    if args.profile:
        result = subprocess.run(
            ["databricks", "auth", "token", "--profile", args.profile],
            capture_output=True, text=True,
        )
        token = json.loads(result.stdout).get("access_token", "")
    else:
        token = os.environ.get("DATABRICKS_TOKEN", "")

    host = ws.config.host.rstrip("/")
    headers = {"Authorization": f"Bearer {token}"}

    # --- Backfill ---
    total = 0
    for name, pipeline_id in PIPELINES.items():
        print(f"\n=== {name} ({pipeline_id}) ===")

        resp = requests.get(
            f"{host}/api/2.0/pipelines/{pipeline_id}/events",
            headers=headers,
            params={"max_results": 100, "order_by": "timestamp asc"},
        )
        events = resp.json().get("events", [])
        print(f"  Found {len(events)} events")

        with Session(engine) as session:
            for ev in events:
                et = ev.get("event_type", "")
                # Also capture events with OOM/scaling messages regardless of type
                msg = ev.get("message", "") or ""
                level = ev.get("level", "") or ""
                has_scaling_msg = level in ("WARN", "ERROR") and any(
                    pat in msg for pat in _SCALING_PATTERNS
                )
                if et not in ("flow_progress", "flow_definition", "update_progress", "create_update") and not has_scaling_msg:
                    continue
                try:
                    process_event(session, ev)
                    total += 1
                except Exception as e:
                    print(f"  Error: {e}")
            session.commit()
        print(f"  Processed events for {name}")

    print(f"\nTotal events processed: {total}")


def parse_timestamp(ts_str):
    return datetime.fromisoformat(ts_str.replace("Z", "+00:00"))


# OOM / scaling message patterns
_SCALING_PATTERNS = [
    "OUT_OF_MEMORY",
    "out of memory",
    "OutOfMemoryError",
    "memory exhaustion",
    "terminated abnormally",
    "executor lost",
    "ExecutorLostFailure",
]

_TERMINAL_STATES = {"COMPLETED", "FAILED", "CANCELED"}


def process_event(session, ev):
    from dlt_monitor.backend.models import PipelineEvent, TableMetrics, SchemaSnapshot, UpdateRun, ScalingEvent

    origin = ev.get("origin", {})
    details = ev.get("details", {})
    event_type = ev.get("event_type", "")
    flow_progress = details.get("flow_progress", {})
    flow_metrics = flow_progress.get("metrics", {})
    flow_dq = flow_progress.get("data_quality", {})
    flow_def = details.get("flow_definition", {})

    flow_name = origin.get("flow_name", "")
    table_name_raw = origin.get("table_name") or origin.get("dataset_name")
    if not table_name_raw and flow_name:
        table_name_raw = flow_name.rsplit(".", 1)[-1] if "." in flow_name else flow_name

    pe = PipelineEvent(
        event_id=ev.get("id", ""),
        pipeline_id=origin.get("pipeline_id", ""),
        pipeline_name=origin.get("pipeline_name"),
        update_id=origin.get("update_id", ""),
        event_type=event_type,
        timestamp=parse_timestamp(ev["timestamp"]) if "timestamp" in ev else datetime.utcnow(),
        table_name=table_name_raw,
        flow_name=flow_name,
        status=flow_progress.get("status") or details.get("update_progress", {}).get("state"),
        message=ev.get("message"),
        level=ev.get("level"),
        num_output_rows=flow_metrics.get("num_output_rows"),
        num_upserted_rows=flow_metrics.get("num_upserted_rows"),
        num_deleted_rows=flow_metrics.get("num_deleted_rows"),
        num_output_bytes=flow_metrics.get("num_output_bytes"),
        executor_time_ms=flow_metrics.get("executor_time_ms"),
        schema_json=flow_def.get("schema_json"),
        data_quality_passed=sum(e.get("passed_records", 0) for e in flow_dq.get("expectations", [])) if flow_dq else None,
        data_quality_failed=sum(e.get("failed_records", 0) for e in flow_dq.get("expectations", [])) if flow_dq else None,
        raw_event=json.dumps(ev),
    )
    session.add(pe)

    if event_type == "flow_progress" and table_name_raw:
        fp_status = flow_progress.get("status", "")
        if flow_metrics or fp_status == "COMPLETED":
            _upsert_table_metrics(session, pe, table_name_raw)

    if event_type == "flow_definition" and flow_def.get("schema_json"):
        tname = origin.get("table_name") or origin.get("dataset_name")
        if tname:
            _track_schema(session, pe, tname, flow_def["schema_json"])

    # Track update lifecycle
    if event_type == "create_update":
        _upsert_update_run(session, pe, is_start=True)
    elif event_type == "update_progress":
        update_state = details.get("update_progress", {}).get("state", "")
        _upsert_update_run(session, pe, is_start=False, state=update_state)

    # Detect OOM / scaling events
    msg = ev.get("message", "") or ""
    level = ev.get("level", "") or ""
    if level in ("WARN", "ERROR") and any(pat in msg for pat in _SCALING_PATTERNS):
        se = ScalingEvent(
            pipeline_id=pe.pipeline_id,
            pipeline_name=pe.pipeline_name,
            update_id=pe.update_id,
            event_id=pe.event_id,
            timestamp=pe.timestamp,
            level=level,
            message=msg,
            raw_event=json.dumps(ev),
        )
        session.add(se)


def _upsert_update_run(session, pe, is_start, state="CREATED"):
    from sqlmodel import select
    from dlt_monitor.backend.models import UpdateRun

    existing = session.exec(
        select(UpdateRun).where(UpdateRun.update_id == pe.update_id)
    ).first()

    if existing:
        if is_start:
            existing.start_time = pe.timestamp
        else:
            existing.state = state
            if state in _TERMINAL_STATES:
                existing.end_time = pe.timestamp
                if existing.start_time:
                    # Normalize both to naive UTC for safe subtraction
                    st = existing.start_time.replace(tzinfo=None) if existing.start_time.tzinfo else existing.start_time
                    et = pe.timestamp.replace(tzinfo=None) if pe.timestamp.tzinfo else pe.timestamp
                    existing.duration_ms = int((et - st).total_seconds() * 1000)
    else:
        run = UpdateRun(
            pipeline_id=pe.pipeline_id,
            pipeline_name=pe.pipeline_name,
            update_id=pe.update_id,
            start_time=pe.timestamp if is_start else None,
            end_time=pe.timestamp if not is_start and state in _TERMINAL_STATES else None,
            state=state if not is_start else "CREATED",
        )
        session.add(run)


def _upsert_table_metrics(session, pe, table_name):
    from sqlmodel import select
    from dlt_monitor.backend.models import TableMetrics

    existing = session.exec(
        select(TableMetrics).where(
            TableMetrics.pipeline_id == pe.pipeline_id,
            TableMetrics.table_name == table_name,
            TableMetrics.update_id == pe.update_id,
        )
    ).first()

    is_first_ever = session.exec(
        select(TableMetrics).where(
            TableMetrics.pipeline_id == pe.pipeline_id,
            TableMetrics.table_name == table_name,
        )
    ).first() is None

    if existing:
        if pe.num_output_rows is not None:
            existing.num_output_rows = pe.num_output_rows
        if pe.executor_time_ms is not None:
            existing.executor_time_ms = pe.executor_time_ms
        if pe.status == "COMPLETED":
            existing.status = "COMPLETED"
        existing.timestamp = pe.timestamp
    else:
        tm = TableMetrics(
            pipeline_id=pe.pipeline_id,
            pipeline_name=pe.pipeline_name,
            update_id=pe.update_id,
            table_name=table_name,
            status=pe.status or "RUNNING",
            num_output_rows=pe.num_output_rows or 0,
            num_upserted_rows=pe.num_upserted_rows or 0,
            num_deleted_rows=pe.num_deleted_rows or 0,
            executor_time_ms=pe.executor_time_ms or 0,
            timestamp=pe.timestamp,
            is_new_table=is_first_ever,
        )
        session.add(tm)


def _track_schema(session, pe, table_name, schema_json):
    from sqlmodel import select
    from dlt_monitor.backend.models import SchemaSnapshot

    prev = session.exec(
        select(SchemaSnapshot)
        .where(SchemaSnapshot.pipeline_id == pe.pipeline_id, SchemaSnapshot.table_name == table_name)
        .order_by(SchemaSnapshot.timestamp.desc())
    ).first()

    ss = SchemaSnapshot(
        pipeline_id=pe.pipeline_id,
        table_name=table_name,
        update_id=pe.update_id,
        schema_json=schema_json,
        previous_schema_json=prev.schema_json if prev else None,
        has_changed=prev is not None and prev.schema_json != schema_json,
        timestamp=pe.timestamp,
    )
    session.add(ss)


if __name__ == "__main__":
    main()
