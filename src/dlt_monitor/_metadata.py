from pathlib import Path

app_name = "sdp-meta-pipeline-monitor"
app_entrypoint = "dlt_monitor.backend.app:app"
app_slug = "dlt_monitor"
api_prefix = "/api"
dist_dir = Path(__file__).parent / "__dist__"