from datetime import datetime
from typing import Optional

from pydantic import BaseModel
from sqlmodel import Field, SQLModel

from .. import __version__


class VersionOut(BaseModel):
    version: str
    workspace_host: Optional[str] = None

    @classmethod
    def from_metadata(cls):
        try:
            from databricks.sdk import WorkspaceClient

            host = WorkspaceClient().config.host
        except Exception:
            host = None
        return cls(version=__version__, workspace_host=host)


# --- Lakebase Models (persisted) ---


class PipelineEvent(SQLModel, table=True):
    __tablename__ = "pipeline_events"
    __table_args__ = {"schema": "dlt_monitor"}

    id: Optional[int] = Field(default=None, primary_key=True)
    event_id: str = Field(index=True)
    pipeline_id: str = Field(index=True)
    pipeline_name: Optional[str] = None
    update_id: str = Field(index=True)
    event_type: str = Field(index=True)
    timestamp: datetime
    table_name: Optional[str] = None
    flow_name: Optional[str] = None
    status: Optional[str] = None
    message: Optional[str] = None
    level: Optional[str] = None
    num_output_rows: Optional[int] = None
    num_upserted_rows: Optional[int] = None
    num_deleted_rows: Optional[int] = None
    num_output_bytes: Optional[int] = None
    executor_time_ms: Optional[int] = None
    schema_json: Optional[str] = None
    data_quality_passed: Optional[int] = None
    data_quality_failed: Optional[int] = None
    raw_event: Optional[str] = None


class TableMetrics(SQLModel, table=True):
    __tablename__ = "table_metrics"
    __table_args__ = {"schema": "dlt_monitor"}

    id: Optional[int] = Field(default=None, primary_key=True)
    pipeline_id: str = Field(index=True)
    pipeline_name: Optional[str] = None
    update_id: str = Field(index=True)
    table_name: str = Field(index=True)
    source_system: Optional[str] = None
    status: str
    num_output_rows: int = 0
    num_upserted_rows: int = 0
    num_deleted_rows: int = 0
    executor_time_ms: int = 0
    schema_json: Optional[str] = None
    timestamp: datetime
    is_new_table: bool = False


class SchemaSnapshot(SQLModel, table=True):
    __tablename__ = "schema_snapshots"
    __table_args__ = {"schema": "dlt_monitor"}

    id: Optional[int] = Field(default=None, primary_key=True)
    pipeline_id: str = Field(index=True)
    table_name: str = Field(index=True)
    update_id: str
    schema_json: str
    previous_schema_json: Optional[str] = None
    has_changed: bool = False
    timestamp: datetime


class UpdateRun(SQLModel, table=True):
    """Tracks the lifecycle of a pipeline update (start, end, duration, state)."""

    __tablename__ = "update_runs"
    __table_args__ = {"schema": "dlt_monitor"}

    id: Optional[int] = Field(default=None, primary_key=True)
    pipeline_id: str = Field(index=True)
    pipeline_name: Optional[str] = None
    update_id: str = Field(index=True, unique=True)
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    duration_ms: Optional[int] = None
    state: Optional[str] = None  # CREATED, RUNNING, COMPLETED, FAILED, CANCELED


class ScalingEvent(SQLModel, table=True):
    """Captures OOM and scaling-related warning/error messages from the event log."""

    __tablename__ = "scaling_events"
    __table_args__ = {"schema": "dlt_monitor"}

    id: Optional[int] = Field(default=None, primary_key=True)
    pipeline_id: str = Field(index=True)
    pipeline_name: Optional[str] = None
    update_id: str = Field(index=True)
    event_id: str
    timestamp: datetime
    level: str  # WARN, ERROR
    message: str
    raw_event: Optional[str] = None


# --- API Response Models ---


class PipelineStatus(BaseModel):
    pipeline_id: str
    pipeline_name: Optional[str]
    update_id: Optional[str]
    state: Optional[str]
    last_updated: Optional[datetime]
    total_tables: int = 0
    completed_tables: int = 0
    failed_tables: int = 0
    duration_ms: Optional[int] = None
    restart_count: int = 0


class TableStatus(BaseModel):
    table_name: str
    pipeline_id: str
    pipeline_name: Optional[str]
    source_system: Optional[str]
    status: str
    num_output_rows: int = 0
    executor_time_ms: int = 0
    last_updated: Optional[datetime]
    is_new_table: bool = False
    schema_changed: bool = False


class TrendPoint(BaseModel):
    update_id: str
    timestamp: datetime
    num_output_rows: int = 0
    executor_time_ms: int = 0
    status: str


class TableTrend(BaseModel):
    table_name: str
    trends: list[TrendPoint]


class SchemaChangeOut(BaseModel):
    table_name: str
    update_id: str
    timestamp: datetime
    previous_schema: Optional[str]
    current_schema: str


class UpdateRunOut(BaseModel):
    pipeline_id: str
    pipeline_name: Optional[str]
    update_id: str
    start_time: Optional[datetime]
    end_time: Optional[datetime]
    duration_ms: Optional[int]
    state: Optional[str]


class ScalingEventOut(BaseModel):
    pipeline_id: str
    pipeline_name: Optional[str]
    update_id: str
    timestamp: datetime
    level: str
    message: str


class JobInfo(BaseModel):
    job_id: int
    job_name: str
    pipeline_ids: list[str]


class DashboardSummary(BaseModel):
    pipelines: list[PipelineStatus]
    tables: list[TableStatus]
    new_tables: list[str]
    untouched_tables: list[str]
    schema_changes: list[SchemaChangeOut]
    scaling_events: list[ScalingEventOut] = []
    total_rows_processed: int = 0
    total_tables: int = 0
