import { createFileRoute } from "@tanstack/react-router";
import { useSchemaChanges } from "@/lib/api";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

export const Route = createFileRoute("/_sidebar/schema-changes")({
  component: () => <SchemaChangesPage />,
});

function parseSchema(json: string | null): Record<string, string> {
  if (!json) return {};
  try {
    const parsed = JSON.parse(json);
    const fields = parsed.fields || [];
    return Object.fromEntries(
      fields.map((f: { name: string; type: string | object }) => [
        f.name,
        typeof f.type === "string" ? f.type : JSON.stringify(f.type),
      ]),
    );
  } catch {
    return {};
  }
}

function SchemaChangesPage() {
  const { data: resp } = useSchemaChanges();
  const changes = resp?.data || [];

  return (
    <div className="p-6 space-y-6">
      <h1 className="text-2xl font-bold">Schema Changes</h1>

      {changes.length === 0 ? (
        <Card>
          <CardContent className="p-6 text-center text-muted-foreground">
            No schema changes detected yet.
          </CardContent>
        </Card>
      ) : (
        changes.map((c, i) => {
          const prev = parseSchema(c.previous_schema);
          const curr = parseSchema(c.current_schema);
          const allKeys = new Set([
            ...Object.keys(prev),
            ...Object.keys(curr),
          ]);
          const added = [...allKeys].filter(
            (k) => !(k in prev) && k in curr,
          );
          const removed = [...allKeys].filter(
            (k) => k in prev && !(k in curr),
          );
          const changed = [...allKeys].filter(
            (k) => k in prev && k in curr && prev[k] !== curr[k],
          );

          return (
            <Card key={i} className="border-amber-200">
              <CardHeader>
                <div className="flex items-center justify-between">
                  <CardTitle className="font-mono">{c.table_name}</CardTitle>
                  <Badge
                    variant="outline"
                    className="text-amber-700 border-amber-300"
                  >
                    Schema Changed
                  </Badge>
                </div>
                <CardDescription>
                  Update: {c.update_id.slice(0, 12)}... |{" "}
                  {new Date(c.timestamp).toLocaleString()}
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                {added.length > 0 && (
                  <div>
                    <h4 className="text-sm font-medium text-green-700 mb-1">
                      Added Columns
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {added.map((k) => (
                        <Badge
                          key={k}
                          className="bg-green-100 text-green-800 border-green-300"
                          variant="outline"
                        >
                          + {k}: {curr[k]}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {removed.length > 0 && (
                  <div>
                    <h4 className="text-sm font-medium text-red-700 mb-1">
                      Removed Columns
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {removed.map((k) => (
                        <Badge
                          key={k}
                          className="bg-red-100 text-red-800 border-red-300"
                          variant="outline"
                        >
                          - {k}: {prev[k]}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
                {changed.length > 0 && (
                  <div>
                    <h4 className="text-sm font-medium text-amber-700 mb-1">
                      Changed Types
                    </h4>
                    <div className="flex flex-wrap gap-2">
                      {changed.map((k) => (
                        <Badge
                          key={k}
                          className="bg-amber-100 text-amber-800 border-amber-300"
                          variant="outline"
                        >
                          {k}: {prev[k]} &rarr; {curr[k]}
                        </Badge>
                      ))}
                    </div>
                  </div>
                )}
              </CardContent>
            </Card>
          );
        })
      )}
    </div>
  );
}
