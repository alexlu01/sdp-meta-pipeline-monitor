import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useDashboard, useJobs, type DashboardSummary, type JobInfo } from "@/lib/api";
import { subscribeToEvents, type LiveEvent } from "@/lib/sse";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_sidebar/dashboard")({
  component: () => <Dashboard />,
});

function statusColor(status: string | null): string {
  switch (status?.toUpperCase()) {
    case "COMPLETED":
      return "bg-green-500/10 text-green-700 border-green-300";
    case "RUNNING":
      return "bg-blue-500/10 text-blue-700 border-blue-300";
    case "FAILED":
      return "bg-red-500/10 text-red-700 border-red-300";
    case "QUEUED":
    case "STARTING":
      return "bg-yellow-500/10 text-yellow-700 border-yellow-300";
    default:
      return "bg-gray-500/10 text-gray-700 border-gray-300";
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

function formatRows(n: number): string {
  if (n >= 1000000) return `${(n / 1000000).toFixed(1)}M`;
  if (n >= 1000) return `${(n / 1000).toFixed(1)}K`;
  return n.toString();
}

function timeAgo(ts: string | null): string {
  if (!ts) return "N/A";
  const diff = Date.now() - new Date(ts).getTime();
  if (diff < 60000) return "Just now";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}m ago`;
  return `${Math.floor(diff / 3600000)}h ago`;
}

function Dashboard() {
  const [selectedJobId, setSelectedJobId] = useState<string | null>(null);
  const { data: jobsResp } = useJobs();
  const allJobs: JobInfo[] = jobsResp?.data ?? [];

  const selectedJob = allJobs.find((j) => String(j.job_id) === selectedJobId);
  const pipelineIds = selectedJob ? selectedJob.pipeline_ids.join(",") : undefined;

  const { data: resp, isLoading, refetch } = useDashboard({
    params: pipelineIds ? { pipeline_ids: pipelineIds } : undefined,
  });
  const [liveEvents, setLiveEvents] = useState<LiveEvent[]>([]);

  const data: DashboardSummary | undefined = resp?.data;

  useEffect(() => {
    const unsub = subscribeToEvents((evt) => {
      setLiveEvents((prev) => [evt, ...prev].slice(0, 50));
      if (evt.type === "flow_progress" || evt.type === "update_progress") {
        refetch();
      }
    });
    return unsub;
  }, [refetch]);

  if (isLoading) {
    return (
      <div className="p-6 flex items-center justify-center h-full">
        <div className="animate-pulse text-muted-foreground">
          Loading dashboard...
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-6 text-center text-muted-foreground">
        No pipeline data yet. Run your DLT pipelines to see metrics here.
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-4">
          <h1 className="text-2xl font-bold">DLT Pipeline Monitor</h1>
          <select
            className="text-sm border rounded-md px-3 py-1.5 bg-background"
            value={selectedJobId ?? ""}
            onChange={(e) =>
              setSelectedJobId(e.target.value || null)
            }
          >
            <option value="">All Jobs</option>
            {allJobs.map((j) => (
              <option key={j.job_id} value={String(j.job_id)}>
                {j.job_name}
              </option>
            ))}
          </select>
        </div>
        <Badge variant="outline" className="gap-1">
          <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
          Live
        </Badge>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Tables</CardDescription>
            <CardTitle className="text-3xl">
              {data.total_tables ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Rows Processed</CardDescription>
            <CardTitle className="text-3xl">
              {formatRows(data.total_rows_processed ?? 0)}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>New Tables</CardDescription>
            <CardTitle className="text-3xl text-blue-600">
              {data.new_tables.length}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Schema Changes</CardDescription>
            <CardTitle className="text-3xl text-amber-600">
              {data.schema_changes.length}
            </CardTitle>
          </CardHeader>
        </Card>
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Scaling Warnings</CardDescription>
            <CardTitle className="text-3xl text-red-600">
              {data.scaling_events?.length ?? 0}
            </CardTitle>
          </CardHeader>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pipeline Status</CardTitle>
          <CardDescription>
            Current status of all DLT pipelines
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {data.pipelines.map((p) => (
              <Link
                key={p.pipeline_id}
                to="/pipelines/$pipelineId"
                params={{ pipelineId: p.pipeline_id }}
                className="block"
              >
                <Card className="border hover:border-blue-300 hover:shadow-md transition-all cursor-pointer">
                  <CardHeader className="pb-2">
                    <div className="flex items-center justify-between">
                      <CardTitle className="text-sm font-medium truncate">
                        {p.pipeline_name || p.pipeline_id}
                      </CardTitle>
                      <Badge className={statusColor(p.state)}>{p.state}</Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="pt-0">
                    <div className="flex justify-between text-sm text-muted-foreground">
                      <span>
                        {p.completed_tables ?? 0}/{p.total_tables ?? 0} tables
                      </span>
                      <span>{timeAgo(p.last_updated)}</span>
                    </div>
                    <div className="flex justify-between text-sm text-muted-foreground mt-1">
                      {p.duration_ms != null && (
                        <span>Runtime: {formatDuration(p.duration_ms)}</span>
                      )}
                      {(p.restart_count ?? 0) > 0 && (
                        <Badge
                          variant="outline"
                          className="text-xs bg-red-100 text-red-700 border-red-300"
                        >
                          {p.restart_count} restart{p.restart_count === 1 ? "" : "s"}
                        </Badge>
                      )}
                    </div>
                    {(p.total_tables ?? 0) > 0 && (
                      <div className="mt-2 h-2 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-green-500 rounded-full transition-all duration-500"
                          style={{
                            width: `${((p.completed_tables ?? 0) / (p.total_tables ?? 1)) * 100}%`,
                          }}
                        />
                      </div>
                    )}
                  </CardContent>
                </Card>
              </Link>
            ))}
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Table Status</CardTitle>
          <CardDescription>
            Status of all tables across pipelines
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Table</TableHead>
                <TableHead>Pipeline</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Rows</TableHead>
                <TableHead className="text-right">Duration</TableHead>
                <TableHead>Updated</TableHead>
                <TableHead>Flags</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {data.tables.map((t) => (
                <TableRow key={`${t.pipeline_id}-${t.table_name}`}>
                  <TableCell className="font-mono text-sm">
                    {t.table_name}
                  </TableCell>
                  <TableCell className="text-sm truncate max-w-[200px]">
                    {t.pipeline_name || t.pipeline_id}
                  </TableCell>
                  <TableCell>
                    <Badge
                      className={statusColor(t.status)}
                      variant="outline"
                    >
                      {t.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatRows(t.num_output_rows ?? 0)}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatDuration(t.executor_time_ms ?? 0)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {timeAgo(t.last_updated)}
                  </TableCell>
                  <TableCell>
                    <div className="flex gap-1">
                      {t.is_new_table && (
                        <Badge
                          variant="secondary"
                          className="text-xs bg-blue-100 text-blue-700"
                        >
                          NEW
                        </Badge>
                      )}
                      {t.schema_changed && (
                        <Badge
                          variant="secondary"
                          className="text-xs bg-amber-100 text-amber-700"
                        >
                          SCHEMA
                        </Badge>
                      )}
                    </div>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {data.untouched_tables.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader>
            <CardTitle className="text-amber-700">Untouched Tables</CardTitle>
            <CardDescription>
              Tables not updated in the latest pipeline run
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="flex flex-wrap gap-2">
              {data.untouched_tables.map((t) => (
                <Badge
                  key={t}
                  variant="outline"
                  className="text-amber-700 border-amber-300"
                >
                  {t}
                </Badge>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {(data.scaling_events?.length ?? 0) > 0 && (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle className="text-red-700 flex items-center gap-2">
              Scaling Warnings
              <Badge variant="outline" className="text-xs bg-red-100 text-red-700 border-red-300">
                {data.scaling_events.length}
              </Badge>
            </CardTitle>
            <CardDescription>
              OOM and memory-related events detected during pipeline runs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[200px] overflow-y-auto">
              {data.scaling_events.slice(0, 10).map((se, i) => (
                <div
                  key={i}
                  className="flex items-start justify-between text-sm p-2 rounded bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900"
                >
                  <div className="flex-1">
                    <div className="flex items-center gap-2 mb-1">
                      <Badge
                        variant="outline"
                        className={
                          se.level === "ERROR"
                            ? "text-xs bg-red-100 text-red-700 border-red-300"
                            : "text-xs bg-amber-100 text-amber-700 border-amber-300"
                        }
                      >
                        {se.level}
                      </Badge>
                      <span className="font-mono text-xs text-muted-foreground">
                        {se.pipeline_name || se.pipeline_id}
                      </span>
                    </div>
                    <p className="text-sm text-red-800 dark:text-red-200">{se.message}</p>
                  </div>
                  <span className="text-xs text-muted-foreground ml-2 whitespace-nowrap">
                    {timeAgo(se.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {liveEvents.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Live Feed
              <span className="h-2 w-2 rounded-full bg-green-500 animate-pulse" />
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {liveEvents.slice(0, 10).map((evt, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between text-sm p-2 rounded bg-muted/50"
                >
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="text-xs">
                      {evt.type}
                    </Badge>
                    <span className="font-mono">
                      {evt.table_name || "\u2014"}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    {evt.status && (
                      <Badge
                        className={statusColor(evt.status)}
                        variant="outline"
                      >
                        {evt.status}
                      </Badge>
                    )}
                    {evt.num_output_rows != null && (
                      <span className="text-muted-foreground">
                        {formatRows(evt.num_output_rows)} rows
                      </span>
                    )}
                    <span className="text-muted-foreground text-xs">
                      {evt.timestamp
                        ? new Date(evt.timestamp).toLocaleTimeString()
                        : ""}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
