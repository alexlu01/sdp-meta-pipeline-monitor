export interface LiveEvent {
  type: string;
  pipeline_id?: string;
  table_name?: string;
  status?: string;
  num_output_rows?: number;
  timestamp?: string;
  is_scaling_event?: boolean;
  message?: string;
}

export function subscribeToEvents(
  onEvent: (event: LiveEvent) => void,
): () => void {
  const eventSource = new EventSource("/api/events/stream");
  eventSource.onmessage = (e) => {
    const data = JSON.parse(e.data);
    if (data.type !== "heartbeat") {
      onEvent(data);
    }
  };
  return () => eventSource.close();
}
