import { createFileRoute, Link } from "@tanstack/react-router";
import { useState } from "react";
import { useDashboard } from "@/lib/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export const Route = createFileRoute("/_sidebar/tables")({
  component: () => <TablesPage />,
});

function statusColor(status: string): string {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return "bg-green-500/10 text-green-700 border-green-300";
    case "FAILED":
      return "bg-red-500/10 text-red-700 border-red-300";
    default:
      return "bg-gray-500/10 text-gray-700 border-gray-300";
  }
}

function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)}s`;
  return `${(ms / 60000).toFixed(1)}m`;
}

function TablesPage() {
  const { data: resp, isLoading } = useDashboard();
  const [filter, setFilter] = useState("");

  const data = resp?.data;

  if (isLoading || !data) {
    return <div className="p-6 text-muted-foreground">Loading tables...</div>;
  }

  const filtered = data.tables.filter(
    (t) =>
      t.table_name.toLowerCase().includes(filter.toLowerCase()) ||
      (t.pipeline_name || "").toLowerCase().includes(filter.toLowerCase()),
  );

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">All Tables</h1>
        <Input
          placeholder="Filter tables..."
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          className="max-w-xs"
        />
      </div>

      <Card>
        <CardContent className="pt-6">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Table Name</TableHead>
                <TableHead>Pipeline</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Rows Added</TableHead>
                <TableHead className="text-right">Duration</TableHead>
                <TableHead>Last Updated</TableHead>
                <TableHead>Flags</TableHead>
                <TableHead>Trend</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filtered.map((t) => (
                <TableRow key={`${t.pipeline_id}-${t.table_name}`}>
                  <TableCell className="font-mono text-sm font-medium">
                    {t.table_name}
                  </TableCell>
                  <TableCell className="text-sm">
                    {t.pipeline_name || t.pipeline_id}
                  </TableCell>
                  <TableCell>
                    <Badge className={statusColor(t.status)} variant="outline">
                      {t.status}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {(t.num_output_rows ?? 0).toLocaleString()}
                  </TableCell>
                  <TableCell className="text-right font-mono">
                    {formatDuration(t.executor_time_ms ?? 0)}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">
                    {t.last_updated
                      ? new Date(t.last_updated).toLocaleString()
                      : "N/A"}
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
                  <TableCell>
                    <Link
                      to="/trends"
                      search={{ table: t.table_name }}
                      className="text-blue-600 hover:underline text-sm"
                    >
                      View
                    </Link>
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
            <CardTitle className="text-amber-700">
              Untouched Tables ({data.untouched_tables.length})
            </CardTitle>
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
    </div>
  );
}
