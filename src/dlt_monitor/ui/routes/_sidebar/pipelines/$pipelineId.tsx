import { createFileRoute, Link } from "@tanstack/react-router";
import {
  useDashboard,
  useUpdateRuns,
  useScalingEvents,
  useSchemaChanges,
  useVersion,
  type PipelineStatus,
  type TableStatus,
  type UpdateRunOut,
  type ScalingEventOut,
  type SchemaChangeOut,
} from "@/lib/api";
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
import { ArrowLeft, ExternalLink } from "lucide-react";

export const Route = createFileRoute("/_sidebar/pipelines/$pipelineId")({
  component: () => <PipelineDetail />,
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
    case "CREATED":
      return "bg-yellow-500/10 text-yellow-700 border-yellow-300";
    case "CANCELED":
      return "bg-gray-500/10 text-gray-700 border-gray-300";
    default:
      return "bg-gray-500/10 text-gray-700 border-gray-300";
  }
}

function formatDuration(ms: number | null | undefined): string {
  if (ms == null || ms === 0) return "\u2014";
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
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}h ago`;
  return `${Math.floor(diff / 86400000)}d ago`;
}

function formatTimestamp(ts: string | null): string {
  if (!ts) return "\u2014";
  return new Date(ts).toLocaleString();
}

function PipelineDetail() {
  const { pipelineId } = Route.useParams();

  const { data: dashResp, isLoading: dashLoading } = useDashboard({
    params: { pipeline_ids: pipelineId },
  });
  const { data: runsResp } = useUpdateRuns({
    params: { pipeline_id: pipelineId },
  });
  const { data: scalingResp } = useScalingEvents({
    params: { pipeline_id: pipelineId },
  });
  const { data: schemaResp } = useSchemaChanges({
    params: { pipeline_id: pipelineId },
  });
  const { data: versionResp } = useVersion();

  const dash = dashResp?.data;
  const pipeline: PipelineStatus | undefined = dash?.pipelines?.[0];
  const tables: TableStatus[] = dash?.tables ?? [];
  const runs: UpdateRunOut[] = runsResp?.data ?? [];
  const scalingEvents: ScalingEventOut[] = scalingResp?.data ?? [];
  const workspaceHost = versionResp?.data?.workspace_host;

  const schemaChanges: SchemaChangeOut[] = schemaResp?.data ?? [];

  const workspaceUrl = workspaceHost
    ? `${workspaceHost}#joblist/pipelines/${pipelineId}`
    : null;

  if (dashLoading) {
    return (
      <div className="p-6 flex items-center justify-center h-full">
        <div className="animate-pulse text-muted-foreground">
          Loading pipeline...
        </div>
      </div>
    );
  }

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center gap-4">
        <Link
          to="/dashboard"
          className="text-muted-foreground hover:text-foreground transition-colors"
        >
          <ArrowLeft size={20} />
        </Link>
        <div className="flex-1">
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-bold">
              {pipeline?.pipeline_name || pipelineId}
            </h1>
            {pipeline?.state && (
              <Badge className={statusColor(pipeline.state)}>
                {pipeline.state}
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground font-mono mt-1">
            {pipelineId}
          </p>
        </div>
        {workspaceUrl && (
          <a
            href={workspaceUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 px-4 py-2 text-sm border rounded-md hover:bg-accent transition-colors"
          >
            View in Workspace
            <ExternalLink size={14} />
          </a>
        )}
      </div>

      {/* Summary cards */}
      {pipeline && (
        <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Tables</CardDescription>
              <CardTitle className="text-2xl">
                {pipeline.completed_tables ?? 0}/{pipeline.total_tables ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Runtime</CardDescription>
              <CardTitle className="text-2xl">
                {formatDuration(pipeline.duration_ms)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Rows Processed</CardDescription>
              <CardTitle className="text-2xl">
                {formatRows(dash?.total_rows_processed ?? 0)}
              </CardTitle>
            </CardHeader>
          </Card>
          <Card>
            <CardHeader className="pb-2">
              <CardDescription>Restarts</CardDescription>
              <CardTitle className="text-2xl">
                {pipeline.restart_count ?? 0}
              </CardTitle>
            </CardHeader>
          </Card>
        </div>
      )}

      {/* Tables */}
      {tables.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Tables</CardTitle>
            <CardDescription>
              All tables in this pipeline
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Table</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Rows</TableHead>
                  <TableHead className="text-right">Duration</TableHead>
                  <TableHead>Updated</TableHead>
                  <TableHead>Flags</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tables.map((t) => (
                  <TableRow key={t.table_name}>
                    <TableCell>
                      <Link
                        to="/trends"
                        search={{ table: t.table_name }}
                        className="font-mono text-sm text-blue-600 hover:underline"
                      >
                        {t.table_name}
                      </Link>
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
                      {formatDuration(t.executor_time_ms)}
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
      )}

      {/* Update Runs */}
      {runs.length > 0 && (
        <Card>
          <CardHeader>
            <CardTitle>Update Runs</CardTitle>
            <CardDescription>
              History of pipeline update runs
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Update ID</TableHead>
                  <TableHead>State</TableHead>
                  <TableHead>Started</TableHead>
                  <TableHead>Ended</TableHead>
                  <TableHead className="text-right">Duration</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {runs.map((r) => (
                  <TableRow key={r.update_id}>
                    <TableCell className="font-mono text-sm">
                      {r.update_id.slice(0, 12)}...
                    </TableCell>
                    <TableCell>
                      <Badge
                        className={statusColor(r.state)}
                        variant="outline"
                      >
                        {r.state}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatTimestamp(r.start_time)}
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {formatTimestamp(r.end_time)}
                    </TableCell>
                    <TableCell className="text-right font-mono">
                      {formatDuration(r.duration_ms)}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}

      {/* Schema Changes */}
      {schemaChanges.length > 0 && (
        <Card className="border-amber-200">
          <CardHeader>
            <CardTitle className="text-amber-700 flex items-center gap-2">
              Schema Changes
              <Badge
                variant="outline"
                className="text-xs bg-amber-100 text-amber-700 border-amber-300"
              >
                {schemaChanges.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              {schemaChanges.map((sc, i) => (
                <div
                  key={i}
                  className="flex items-center justify-between text-sm p-2 rounded bg-amber-50 dark:bg-amber-950/20 border border-amber-200 dark:border-amber-900"
                >
                  <span className="font-mono">{sc.table_name}</span>
                  <span className="text-xs text-muted-foreground">
                    {timeAgo(sc.timestamp)}
                  </span>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Scaling Events */}
      {scalingEvents.length > 0 && (
        <Card className="border-red-200">
          <CardHeader>
            <CardTitle className="text-red-700 flex items-center gap-2">
              Scaling Warnings
              <Badge
                variant="outline"
                className="text-xs bg-red-100 text-red-700 border-red-300"
              >
                {scalingEvents.length}
              </Badge>
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2 max-h-[300px] overflow-y-auto">
              {scalingEvents.map((se, i) => (
                <div
                  key={i}
                  className="flex items-start justify-between text-sm p-2 rounded bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900"
                >
                  <div className="flex-1">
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
                    <p className="text-sm text-red-800 dark:text-red-200 mt-1">
                      {se.message}
                    </p>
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

      {/* Empty state */}
      {!pipeline && !dashLoading && (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            No data found for this pipeline. It may not have run yet.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
