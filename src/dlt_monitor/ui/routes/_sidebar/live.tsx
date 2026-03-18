import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState, useRef } from "react";
import { subscribeToEvents, type LiveEvent } from "@/lib/sse";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_sidebar/live")({
  component: () => <LivePage />,
});

function statusColor(status: string | undefined): string {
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

function LivePage() {
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [connected, setConnected] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setConnected(true);
    const unsub = subscribeToEvents((evt) => {
      setEvents((prev) => [...prev, evt].slice(-200));
    });
    return () => {
      unsub();
      setConnected(false);
    };
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [events]);

  return (
    <div className="p-6 space-y-6 h-full flex flex-col">
      <div className="flex items-center justify-between">
        <h1 className="text-2xl font-bold">Live Event Feed</h1>
        <Badge variant="outline" className="gap-1">
          <span
            className={`h-2 w-2 rounded-full ${connected ? "bg-green-500 animate-pulse" : "bg-red-500"}`}
          />
          {connected ? "Connected" : "Disconnected"}
        </Badge>
      </div>

      <Card className="flex-1 overflow-hidden">
        <CardHeader className="pb-2">
          <CardTitle className="text-sm text-muted-foreground">
            {events.length} events received
          </CardTitle>
        </CardHeader>
        <CardContent className="overflow-y-auto max-h-[calc(100vh-250px)]">
          {events.length === 0 ? (
            <div className="text-center text-muted-foreground py-12">
              Waiting for pipeline events...
              <br />
              <span className="text-sm">
                Events will appear here in real-time as DLT pipelines run.
              </span>
            </div>
          ) : (
            <div className="space-y-1">
              {events.map((evt, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-between text-sm p-2 rounded hover:bg-muted/50 transition-colors ${
                    evt.is_scaling_event
                      ? "bg-red-50 dark:bg-red-950/20 border border-red-200 dark:border-red-900"
                      : ""
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="text-xs text-muted-foreground w-[80px]">
                      {evt.timestamp
                        ? new Date(evt.timestamp).toLocaleTimeString()
                        : ""}
                    </span>
                    <Badge
                      variant="outline"
                      className={`text-xs w-[120px] justify-center ${
                        evt.is_scaling_event
                          ? "bg-red-100 text-red-700 border-red-300"
                          : ""
                      }`}
                    >
                      {evt.is_scaling_event ? "OOM WARNING" : evt.type}
                    </Badge>
                    <span className="font-mono text-sm">
                      {evt.is_scaling_event
                        ? evt.message || evt.pipeline_id || "\u2014"
                        : evt.table_name || evt.pipeline_id || "\u2014"}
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
                      <span className="text-muted-foreground font-mono text-xs">
                        {evt.num_output_rows.toLocaleString()} rows
                      </span>
                    )}
                  </div>
                </div>
              ))}
              <div ref={bottomRef} />
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
