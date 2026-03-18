import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useDashboard, useTableTrend } from "@/lib/api";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

export const Route = createFileRoute("/_sidebar/trends")({
  component: () => <TrendsPage />,
  validateSearch: (search: Record<string, unknown>) => ({
    table: (search.table as string) || "",
  }),
});

function statusColor(status: string): string {
  switch (status.toUpperCase()) {
    case "COMPLETED":
      return "bg-green-500";
    case "FAILED":
      return "bg-red-500";
    default:
      return "bg-gray-500";
  }
}

function TrendsPage() {
  const { table: initialTable } = Route.useSearch();
  const [selectedTable, setSelectedTable] = useState(initialTable);
  const { data: dashResp } = useDashboard();
  const { data: trendResp } = useTableTrend({
    params: { table_name: selectedTable },
    query: { enabled: !!selectedTable },
  });

  const tableNames = dashResp?.data?.tables.map((t) => t.table_name) || [];
  const trend = trendResp?.data;

  return (
    <div className="p-6 space-y-6">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Trends</h1>
        <Select value={selectedTable} onValueChange={setSelectedTable}>
          <SelectTrigger className="w-[300px]">
            <SelectValue placeholder="Select a table" />
          </SelectTrigger>
          <SelectContent>
            {tableNames.map((t) => (
              <SelectItem key={t} value={t}>
                {t}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {trend && trend.trends.length > 0 ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card>
            <CardHeader>
              <CardTitle>Rows Per Run</CardTitle>
              <CardDescription>{trend.table_name}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {trend.trends.map((t, i) => {
                  const maxRows = Math.max(
                    ...trend.trends.map((p) => p.num_output_rows ?? 0),
                    1,
                  );
                  return (
                    <div key={i} className="space-y-1">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground truncate max-w-[150px]">
                          {t.update_id.slice(0, 8)}...
                        </span>
                        <span className="font-mono">
                          {(t.num_output_rows ?? 0).toLocaleString()} rows
                        </span>
                      </div>
                      <div className="h-4 bg-muted rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${statusColor(t.status)}`}
                          style={{
                            width: `${((t.num_output_rows ?? 0) / maxRows) * 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Duration Per Run</CardTitle>
              <CardDescription>{trend.table_name}</CardDescription>
            </CardHeader>
            <CardContent>
              <div className="space-y-3">
                {trend.trends.map((t, i) => {
                  const maxMs = Math.max(
                    ...trend.trends.map((p) => p.executor_time_ms ?? 0),
                    1,
                  );
                  const ms = t.executor_time_ms ?? 0;
                  const dur =
                    ms < 1000 ? `${ms}ms` : `${(ms / 1000).toFixed(1)}s`;
                  return (
                    <div key={i} className="space-y-1">
                      <div className="flex justify-between text-sm">
                        <span className="text-muted-foreground truncate max-w-[150px]">
                          {t.update_id.slice(0, 8)}...
                        </span>
                        <span className="font-mono">{dur}</span>
                      </div>
                      <div className="h-4 bg-muted rounded-full overflow-hidden">
                        <div
                          className="h-full bg-blue-500 rounded-full transition-all"
                          style={{
                            width: `${(ms / maxMs) * 100}%`,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </CardContent>
          </Card>

          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Run History</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="flex gap-2 flex-wrap">
                {trend.trends.map((t, i) => (
                  <div key={i} className="flex flex-col items-center gap-1">
                    <Badge
                      variant="outline"
                      className={`${statusColor(t.status)} text-white border-0`}
                    >
                      {t.status}
                    </Badge>
                    <span className="text-xs text-muted-foreground">
                      {new Date(t.timestamp).toLocaleDateString()}
                    </span>
                    <span className="text-xs font-mono">
                      {(t.num_output_rows ?? 0).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        </div>
      ) : selectedTable ? (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            No trend data for {selectedTable} yet.
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            Select a table to view trends.
          </CardContent>
        </Card>
      )}
    </div>
  );
}
