# SDP-Meta Pipeline Monitor

Real-time observability dashboard for [SDP-Meta](https://github.com/databrickslabs/dlt-meta) (formerly DLT-Meta) pipelines, deployed as a Databricks App backed by Lakebase (Databricks Database).

![Dashboard](docs/dashboard-preview.png)

## Features

- **Pipeline overview** — status, table completion, total runtime, restart count per pipeline
- **Per-table metrics** — rows processed, execution time, new table detection
- **Trend analysis** — historical rows and duration per table across pipeline runs
- **Schema change tracking** — automatic detection and diff of column additions, removals, and type changes
- **OOM / scaling detection** — surfaces memory-related warnings and errors from event logs
- **Live event feed** — real-time Server-Sent Events (SSE) stream of pipeline activity
- **Job filtering** — filter the dashboard by Databricks Workflow job to focus on specific pipeline groups

## Prerequisites

- A Databricks workspace with **Unity Catalog** enabled
- **SDP-Meta pipelines** already deployed and running (bronze, silver, or both)
- [Databricks CLI](https://docs.databricks.com/dev-tools/cli/index.html) v0.200+ installed and authenticated
- [uv](https://github.com/astral-sh/uv) (Python package manager)
- [bun](https://bun.sh/) (Node.js runtime, for building the frontend)

## Quick Start

### 1. Clone and configure

```bash
git clone https://github.com/<your-org>/sdp-meta-pipeline-monitor.git
cd sdp-meta-pipeline-monitor
```

Copy the environment template:

```bash
cp .env.example .env
```

The default `.env` sets `PGAPPNAME=sdp-meta-pipeline-monitor`, which must match the Lakebase instance name in `databricks.yml`. Adjust if you changed the instance name.

### 2. Configure your workspace

Edit `databricks.yml` to target your workspace. Add a `profile` under `targets.dev.workspace` if you use named Databricks CLI profiles:

```yaml
targets:
  dev:
    mode: development
    default: true
    workspace:
      profile: my-workspace-profile  # optional — omit to use default auth
```

You can also customize the app and database instance names in `databricks.yml` if needed. If you change the instance name, update `PGAPPNAME` in `.env` to match.

### 3. Build the frontend

```bash
bun install
bun run build
```

This compiles the React UI into `src/dlt_monitor/__dist__/`.

### 4. Prepare the deployment bundle

```bash
# Install Python dependencies
uv sync

# Package the app for deployment
uv run apx build
```

This creates the `.build/` directory that gets deployed to Databricks.

### 5. Deploy

```bash
databricks bundle deploy --target dev
```

This provisions:
- A **Lakebase instance** (`sdp-meta-pipeline-monitor`) for persistent storage
- A **Databricks App** serving the FastAPI backend + React frontend

After deployment, the CLI prints the app URL. Open it in your browser — the dashboard will be empty until you populate it with pipeline data.

### 6. Populate with existing pipeline data

Use the backfill script to load historical events from your existing SDP-Meta pipelines into the monitor database.

First, gather your DLT pipeline IDs. You can find them in:
- The Databricks UI under **Workflows > Delta Live Tables**
- Or via CLI: `databricks pipelines list`

Then run:

```bash
export PIPELINE_IDS="bronze_pipeline:<pipeline-id-1>,silver_pipeline:<pipeline-id-2>"

uv run python scripts/backfill_events.py --profile <your-profile>
```

**Environment variables for the backfill script:**

| Variable | Default | Description |
|---|---|---|
| `PIPELINE_IDS` | *(required)* | Comma-separated `name:id` pairs for your DLT pipelines |
| `MONITOR_INSTANCE_NAME` | `sdp-meta-pipeline-monitor` | Lakebase instance name |
| `MONITOR_DB_NAME` | `databricks_postgres` | Database name |
| `MONITOR_SCHEMA` | `dlt_monitor` | Schema for monitor tables |

**Example with multiple pipelines:**

```bash
export PIPELINE_IDS="orders_bronze:abc123-def456,orders_silver:789abc-012def,customers_bronze:345ghi-678jkl"

uv run python scripts/backfill_events.py --profile my-workspace
```

The script reads from the [DLT Pipeline Events API](https://docs.databricks.com/api/workspace/pipelines/listpipelineevents) and writes to Lakebase. It processes `flow_progress`, `flow_definition`, `update_progress`, and `create_update` events, plus any OOM/scaling warnings.

### 7. (Optional) Enable real-time event streaming

To get live updates in the dashboard as pipelines run, add an event hook to your SDP-Meta pipeline notebook:

```python
from src.dataflow_pipeline import on_event_hook
import requests

@on_event_hook
def send_to_monitor(event):
    app_url = spark.conf.get("monitor.app_url", "")
    if app_url:
        requests.post(f"{app_url}/api/events", json=event, timeout=5)
```

Then set `monitor.app_url` in your DLT pipeline configuration:

```yaml
configuration:
  monitor.app_url: "https://<your-app-name>-<workspace-id>.<cloud>.databricksapps.com"
```

## Architecture

```
┌──────────────────────────────────────────────────┐
│                  Databricks App                   │
│                                                   │
│  ┌─────────────┐         ┌──────────────────┐    │
│  │  React UI   │ ──API── │  FastAPI Backend  │    │
│  │  (dashboard,│         │  (router.py)      │    │
│  │   trends,   │         └────────┬─────────┘    │
│  │   schema,   │                  │               │
│  │   live)     │                  ▼               │
│  └─────────────┘         ┌──────────────────┐    │
│                          │    Lakebase       │    │
│                          │  (PostgreSQL)     │    │
│                          └──────────────────┘    │
└──────────────────────────────────────────────────┘
         ▲                          ▲
         │ SSE                      │ Events
         │                          │
    Browser                SDP-Meta Pipeline Event Hook
                           or backfill_events.py
```

**Data flow:**
1. SDP-Meta pipelines emit events (via webhook or backfill script)
2. FastAPI ingests events → extracts metrics, detects schema changes and OOM patterns → writes to Lakebase
3. React frontend polls API endpoints and subscribes to SSE for live updates

## Dashboard Views

| View | Description |
|---|---|
| **Dashboard** | Pipeline status cards, table completion grid, scaling warnings, live event ticker |
| **Pipeline Detail** | Per-pipeline deep dive — tables, update runs, schema changes, scaling events |
| **Tables** | Searchable list of all tables across pipelines with status and metrics |
| **Trends** | Historical rows processed and execution time charts per table |
| **Schema Changes** | Diff view showing added/removed/changed columns across runs |
| **Live Feed** | Real-time stream of pipeline events with OOM highlighting |

## Project Structure

```
├── databricks.yml              # DABs bundle config (app + Lakebase instance)
├── app.yml                     # Uvicorn entrypoint
├── pyproject.toml              # Python project config
├── package.json                # Node dependencies (React, TanStack, Vite)
├── .env.example                # Environment variable template
├── scripts/
│   └── backfill_events.py      # Standalone backfill from DLT event API
└── src/dlt_monitor/
    ├── backend/
    │   ├── app.py              # FastAPI application
    │   ├── router.py           # API endpoints
    │   ├── models.py           # SQLModel + Pydantic models
    │   └── core/               # Config, Lakebase connection, dependencies
    └── ui/
        ├── routes/             # TanStack Router pages
        ├── components/         # React components (shadcn/ui)
        └── lib/                # API client, SSE, utilities
```

## Customization

**Change the app name:** Update all three locations:
1. `databricks.yml` — `bundle.name`, `resources.apps.*.name`, `resources.database_instances.*.name`
2. `pyproject.toml` — `project.name`, `tool.apx.metadata.app-name`
3. `.env` — `PGAPPNAME`

**Add a production target:** Add a new target block in `databricks.yml`:

```yaml
targets:
  prod:
    workspace:
      profile: prod-workspace
      host: https://your-prod-workspace.cloud.databricks.com
```

Deploy with: `databricks bundle deploy --target prod`

## License

Apache-2.0
