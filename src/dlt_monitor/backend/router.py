import asyncio
import json
from collections import defaultdict
from datetime import datetime
from typing import Optional

from fastapi import Query
from fastapi.responses import StreamingResponse
from sqlmodel import select

from .core import Dependencies, create_router
from .models import (
    DashboardSummary,
    JobInfo,
    PipelineEvent,
    PipelineStatus,
    ScalingEvent,
    ScalingEventOut,
    SchemaChangeOut,
    SchemaSnapshot,
    TableMetrics,
    TableStatus,
    TableTrend,
    TrendPoint,
    UpdateRun,
    UpdateRunOut,
    VersionOut,
)

router = create_router()

# In-memory event queue for SSE
_event_subscribers: list[asyncio.Queue] = []

# OOM / scaling message patterns to detect in event log messages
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


def _notify_subscribers(event_data: dict):
    for q in _event_subscribers:
        try:
            q.put_nowait(event_data)
        except asyncio.QueueFull:
            pass


@router.get("/version", response_model=VersionOut, operation_id="version")
async def version():
    return VersionOut.from_metadata()


# --- Jobs endpoint: fetch job-to-pipeline mappings from Databricks ---


@router.get("/jobs", response_model=list[JobInfo], operation_id="jobs")
def get_jobs(session: Dependencies.Session):
    """Return Databricks Workflow Jobs that contain DLT pipeline tasks,
    with the list of pipeline_ids each job orchestrates.
    Only returns jobs whose pipelines have data in the monitor."""
    import logging

    logger = logging.getLogger(__name__)

    known_pipelines = set(
        session.exec(
            select(TableMetrics.pipeline_id).distinct()
        ).all()
    )
    if not known_pipelines:
        return []

    try:
        from databricks.sdk import WorkspaceClient

        ws = WorkspaceClient()
        jobs = []
        for job in ws.jobs.list(expand_tasks=True):
            pipeline_ids = []
            for task in (job.settings.tasks or []):
                if task.pipeline_task and task.pipeline_task.pipeline_id in known_pipelines:
                    pipeline_ids.append(task.pipeline_task.pipeline_id)
            if pipeline_ids:
                jobs.append(
                    JobInfo(
                        job_id=job.job_id,
                        job_name=job.settings.name or f"Job {job.job_id}",
                        pipeline_ids=pipeline_ids,
                    )
                )
        return jobs
    except Exception as e:
        logger.warning(f"Failed to fetch jobs from Databricks API: {e}")
        return []


# --- Event ingestion from DLT event hooks ---


@router.post("/events", operation_id="ingestEvent")
def ingest_event(event: dict, session: Dependencies.Session):
    origin = event.get("origin", {})
    details = event.get("details", {})
    event_type = event.get("event_type", "")
    flow_progress = details.get("flow_progress", {})
    flow_metrics = flow_progress.get("metrics", {})
    flow_dq = flow_progress.get("data_quality", {})
    flow_def = details.get("flow_definition", {})

    # Extract table name from flow_name (fully qualified: catalog.schema.table)
    flow_name = origin.get("flow_name", "")
    table_name_raw = origin.get("table_name") or origin.get("dataset_name")
    if not table_name_raw and flow_name:
        # Extract the last part of the fully qualified name
        table_name_raw = flow_name.rsplit(".", 1)[-1] if "." in flow_name else flow_name

    pe = PipelineEvent(
        event_id=event.get("id", ""),
        pipeline_id=origin.get("pipeline_id", ""),
        pipeline_name=origin.get("pipeline_name"),
        update_id=origin.get("update_id", ""),
        event_type=event_type,
        timestamp=datetime.fromisoformat(event["timestamp"].replace("Z", "+00:00"))
        if "timestamp" in event
        else datetime.utcnow(),
        table_name=table_name_raw,
        flow_name=flow_name,
        status=flow_progress.get("status")
        or details.get("update_progress", {}).get("state"),
        message=event.get("message"),
        level=event.get("level"),
        num_output_rows=flow_metrics.get("num_output_rows"),
        num_upserted_rows=flow_metrics.get("num_upserted_rows"),
        num_deleted_rows=flow_metrics.get("num_deleted_rows"),
        num_output_bytes=flow_metrics.get("num_output_bytes"),
        executor_time_ms=flow_metrics.get("executor_time_ms"),
        schema_json=flow_def.get("schema_json"),
        data_quality_passed=sum(
            e.get("passed_records", 0) for e in flow_dq.get("expectations", [])
        )
        if flow_dq
        else None,
        data_quality_failed=sum(
            e.get("failed_records", 0) for e in flow_dq.get("expectations", [])
        )
        if flow_dq
        else None,
        raw_event=json.dumps(event),
    )
    session.add(pe)

    # Update table_metrics for flow_progress events
    if event_type == "flow_progress" and table_name_raw:
        fp_status = flow_progress.get("status", "")
        if flow_metrics or fp_status == "COMPLETED":
            _upsert_table_metrics(session, pe, table_name_raw)

    # Track schema changes
    if event_type == "flow_definition" and flow_def.get("schema_json"):
        table_name = origin.get("table_name") or origin.get("dataset_name")
        if table_name:
            _track_schema(session, pe, table_name, flow_def["schema_json"])

    # Track update lifecycle (create_update marks start, update_progress terminal marks end)
    if event_type == "create_update":
        _upsert_update_run(session, pe, is_start=True)
    elif event_type == "update_progress":
        update_state = details.get("update_progress", {}).get("state", "")
        _upsert_update_run(session, pe, is_start=False, state=update_state)

    # Detect OOM / scaling warning messages
    msg = event.get("message", "") or ""
    level = event.get("level", "") or ""
    if level in ("WARN", "ERROR") and any(
        pat in msg for pat in _SCALING_PATTERNS
    ):
        se = ScalingEvent(
            pipeline_id=pe.pipeline_id,
            pipeline_name=pe.pipeline_name,
            update_id=pe.update_id,
            event_id=pe.event_id,
            timestamp=pe.timestamp,
            level=level,
            message=msg,
            raw_event=json.dumps(event),
        )
        session.add(se)

    session.commit()

    # Notify SSE subscribers
    sse_payload = {
        "type": event_type,
        "pipeline_id": pe.pipeline_id,
        "table_name": pe.table_name,
        "status": pe.status,
        "num_output_rows": pe.num_output_rows,
        "timestamp": pe.timestamp.isoformat(),
    }
    # Flag scaling events in SSE for live feed highlighting
    if level in ("WARN", "ERROR") and any(
        pat in msg for pat in _SCALING_PATTERNS
    ):
        sse_payload["is_scaling_event"] = True
        sse_payload["message"] = msg

    _notify_subscribers(sse_payload)

    return {"status": "ok"}


def _upsert_table_metrics(session, pe: PipelineEvent, table_name: str):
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
        # Update existing record with latest data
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


def _upsert_update_run(
    session,
    pe: PipelineEvent,
    is_start: bool,
    state: str = "CREATED",
):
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


def _track_schema(session, pe: PipelineEvent, table_name: str, schema_json: str):
    prev = session.exec(
        select(SchemaSnapshot)
        .where(
            SchemaSnapshot.pipeline_id == pe.pipeline_id,
            SchemaSnapshot.table_name == table_name,
        )
        .order_by(SchemaSnapshot.timestamp.desc())  # type: ignore
    ).first()

    has_changed = prev is not None and prev.schema_json != schema_json

    ss = SchemaSnapshot(
        pipeline_id=pe.pipeline_id,
        table_name=table_name,
        update_id=pe.update_id,
        schema_json=schema_json,
        previous_schema_json=prev.schema_json if prev else None,
        has_changed=has_changed,
        timestamp=pe.timestamp,
    )
    session.add(ss)


# --- SSE endpoint for real-time updates ---


@router.get("/events/stream", operation_id="streamEvents")
async def stream_events():
    q: asyncio.Queue = asyncio.Queue(maxsize=100)
    _event_subscribers.append(q)

    async def event_generator():
        try:
            while True:
                try:
                    data = await asyncio.wait_for(q.get(), timeout=30)
                    yield f"data: {json.dumps(data)}\n\n"
                except asyncio.TimeoutError:
                    yield f"data: {json.dumps({'type': 'heartbeat'})}\n\n"
        finally:
            _event_subscribers.remove(q)

    return StreamingResponse(event_generator(), media_type="text/event-stream")


# --- Dashboard API ---


@router.get("/dashboard", response_model=DashboardSummary, operation_id="dashboard")
def get_dashboard(
    session: Dependencies.Session,
    pipeline_ids: Optional[str] = Query(None, description="Comma-separated pipeline IDs to filter by"),
):
    metrics_query = select(TableMetrics)
    if pipeline_ids:
        pid_list = [p.strip() for p in pipeline_ids.split(",") if p.strip()]
        if pid_list:
            metrics_query = metrics_query.where(TableMetrics.pipeline_id.in_(pid_list))  # type: ignore
    all_metrics = session.exec(metrics_query).all()

    latest_by_table: dict[str, TableMetrics] = {}
    all_tables_ever: set[str] = set()

    # Find latest update_id per pipeline
    latest_update: dict[str, str] = {}
    latest_update_ts: dict[str, datetime] = {}
    for m in all_metrics:
        all_tables_ever.add(m.table_name)
        key = m.table_name
        if key not in latest_by_table or m.timestamp > latest_by_table[key].timestamp:
            latest_by_table[key] = m
        if (
            m.pipeline_id not in latest_update_ts
            or m.timestamp > latest_update_ts[m.pipeline_id]
        ):
            latest_update[m.pipeline_id] = m.update_id
            latest_update_ts[m.pipeline_id] = m.timestamp

    tables_in_latest_run: set[str] = set()
    for m in all_metrics:
        if m.update_id in latest_update.values():
            tables_in_latest_run.add(m.table_name)

    untouched = all_tables_ever - tables_in_latest_run

    # Build pipeline statuses
    pipeline_groups: dict[str, list[TableMetrics]] = defaultdict(list)
    for m in all_metrics:
        if m.update_id in latest_update.values():
            pipeline_groups[m.pipeline_id].append(m)

    # Fetch update runs and scaling events for enrichment
    all_update_runs = session.exec(select(UpdateRun)).all()
    runs_by_pipeline: dict[str, list[UpdateRun]] = defaultdict(list)
    for r in all_update_runs:
        runs_by_pipeline[r.pipeline_id].append(r)

    pipelines = []
    for pid, metrics_list in pipeline_groups.items():
        completed = sum(1 for m in metrics_list if m.status == "COMPLETED")
        failed = sum(1 for m in metrics_list if m.status == "FAILED")

        # Get runtime for latest update
        latest_uid = latest_update.get(pid)
        duration_ms = None
        if latest_uid:
            latest_run = next(
                (r for r in runs_by_pipeline.get(pid, []) if r.update_id == latest_uid),
                None,
            )
            if latest_run:
                duration_ms = latest_run.duration_ms

        # Count restarts: consecutive FAILED updates before the latest successful one
        pipeline_runs = sorted(
            runs_by_pipeline.get(pid, []),
            key=lambda r: r.start_time or r.end_time or datetime.min,
        )
        restart_count = sum(1 for r in pipeline_runs if r.state == "FAILED")

        pipelines.append(
            PipelineStatus(
                pipeline_id=pid,
                pipeline_name=metrics_list[0].pipeline_name if metrics_list else None,
                update_id=latest_update.get(pid),
                state="COMPLETED" if failed == 0 else "FAILED",
                last_updated=max(m.timestamp for m in metrics_list)
                if metrics_list
                else None,
                total_tables=len(metrics_list),
                completed_tables=completed,
                failed_tables=failed,
                duration_ms=duration_ms,
                restart_count=restart_count,
            )
        )

    # Build table statuses
    tables = []
    for name, m in latest_by_table.items():
        schema_changed = (
            session.exec(
                select(SchemaSnapshot).where(
                    SchemaSnapshot.table_name == name, SchemaSnapshot.has_changed == True
                )
            ).first()
            is not None
        )
        tables.append(
            TableStatus(
                table_name=name,
                pipeline_id=m.pipeline_id,
                pipeline_name=m.pipeline_name,
                source_system=m.source_system,
                status=m.status,
                num_output_rows=m.num_output_rows,
                executor_time_ms=m.executor_time_ms,
                last_updated=m.timestamp,
                is_new_table=m.is_new_table,
                schema_changed=schema_changed,
            )
        )

    # New tables
    new_tables = [
        m.table_name
        for m in all_metrics
        if m.is_new_table and m.update_id in latest_update.values()
    ]

    # Schema changes
    schema_changes_records = session.exec(
        select(SchemaSnapshot).where(SchemaSnapshot.has_changed == True)
    ).all()
    schema_changes = [
        SchemaChangeOut(
            table_name=sc.table_name,
            update_id=sc.update_id,
            timestamp=sc.timestamp,
            previous_schema=sc.previous_schema_json,
            current_schema=sc.schema_json,
        )
        for sc in schema_changes_records
    ]

    # Scaling events (recent, last 50)
    scaling_records = session.exec(
        select(ScalingEvent)
        .order_by(ScalingEvent.timestamp.desc())  # type: ignore
        .limit(50)
    ).all()
    scaling_events = [
        ScalingEventOut(
            pipeline_id=se.pipeline_id,
            pipeline_name=se.pipeline_name,
            update_id=se.update_id,
            timestamp=se.timestamp,
            level=se.level,
            message=se.message,
        )
        for se in scaling_records
    ]

    return DashboardSummary(
        pipelines=pipelines,
        tables=sorted(tables, key=lambda t: t.table_name),
        new_tables=sorted(set(new_tables)),
        untouched_tables=sorted(untouched),
        schema_changes=schema_changes,
        scaling_events=scaling_events,
        total_rows_processed=sum(m.num_output_rows for m in latest_by_table.values()),
        total_tables=len(all_tables_ever),
    )


# --- Trends ---


@router.get(
    "/trends/{table_name}", response_model=TableTrend, operation_id="tableTrend"
)
def get_table_trend(table_name: str, session: Dependencies.Session):
    metrics = session.exec(
        select(TableMetrics)
        .where(TableMetrics.table_name == table_name)
        .order_by(TableMetrics.timestamp)  # type: ignore
    ).all()

    return TableTrend(
        table_name=table_name,
        trends=[
            TrendPoint(
                update_id=m.update_id,
                timestamp=m.timestamp,
                num_output_rows=m.num_output_rows,
                executor_time_ms=m.executor_time_ms,
                status=m.status,
            )
            for m in metrics
        ],
    )


# --- Update runs (job runtime) ---


@router.get(
    "/update-runs",
    response_model=list[UpdateRunOut],
    operation_id="updateRuns",
)
def get_update_runs(
    session: Dependencies.Session,
    pipeline_id: Optional[str] = Query(None),
):
    query = select(UpdateRun).order_by(UpdateRun.start_time.desc())  # type: ignore
    if pipeline_id:
        query = query.where(UpdateRun.pipeline_id == pipeline_id)
    runs = session.exec(query.limit(100)).all()
    return [
        UpdateRunOut(
            pipeline_id=r.pipeline_id,
            pipeline_name=r.pipeline_name,
            update_id=r.update_id,
            start_time=r.start_time,
            end_time=r.end_time,
            duration_ms=r.duration_ms,
            state=r.state,
        )
        for r in runs
    ]


# --- Scaling events ---


@router.get(
    "/scaling-events",
    response_model=list[ScalingEventOut],
    operation_id="scalingEvents",
)
def get_scaling_events(
    session: Dependencies.Session,
    pipeline_id: Optional[str] = Query(None),
):
    query = select(ScalingEvent).order_by(ScalingEvent.timestamp.desc())  # type: ignore
    if pipeline_id:
        query = query.where(ScalingEvent.pipeline_id == pipeline_id)
    records = session.exec(query.limit(100)).all()
    return [
        ScalingEventOut(
            pipeline_id=se.pipeline_id,
            pipeline_name=se.pipeline_name,
            update_id=se.update_id,
            timestamp=se.timestamp,
            level=se.level,
            message=se.message,
        )
        for se in records
    ]


# --- Schema changes ---


@router.get(
    "/schema-changes",
    response_model=list[SchemaChangeOut],
    operation_id="schemaChanges",
)
def get_schema_changes(
    session: Dependencies.Session,
    pipeline_id: Optional[str] = Query(None),
):
    query = (
        select(SchemaSnapshot)
        .where(SchemaSnapshot.has_changed == True)
        .order_by(SchemaSnapshot.timestamp.desc())  # type: ignore
    )
    if pipeline_id:
        query = query.where(SchemaSnapshot.pipeline_id == pipeline_id)
    records = session.exec(query).all()
    return [
        SchemaChangeOut(
            table_name=r.table_name,
            update_id=r.update_id,
            timestamp=r.timestamp,
            previous_schema=r.previous_schema_json,
            current_schema=r.schema_json,
        )
        for r in records
    ]
