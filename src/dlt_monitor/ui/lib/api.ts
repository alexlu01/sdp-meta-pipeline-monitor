import { useQuery, useSuspenseQuery, useMutation } from "@tanstack/react-query";
import type { UseQueryOptions, UseSuspenseQueryOptions, UseMutationOptions } from "@tanstack/react-query";
export class ApiError extends Error {
    status: number;
    statusText: string;
    body: unknown;
    constructor(status: number, statusText: string, body: unknown){
        super(`HTTP ${status}: ${statusText}`);
        this.name = "ApiError";
        this.status = status;
        this.statusText = statusText;
        this.body = body;
    }
}
export interface DashboardSummary {
    new_tables: string[];
    pipelines: PipelineStatus[];
    scaling_events?: ScalingEventOut[];
    schema_changes: SchemaChangeOut[];
    tables: TableStatus[];
    total_rows_processed?: number;
    total_tables?: number;
    untouched_tables: string[];
}
export interface HTTPValidationError {
    detail?: ValidationError[];
}
export interface JobInfo {
    job_id: number;
    job_name: string;
    pipeline_ids: string[];
}
export interface PipelineStatus {
    completed_tables?: number;
    duration_ms?: number | null;
    failed_tables?: number;
    last_updated: string | null;
    pipeline_id: string;
    pipeline_name: string | null;
    restart_count?: number;
    state: string | null;
    total_tables?: number;
    update_id: string | null;
}
export interface ScalingEventOut {
    level: string;
    message: string;
    pipeline_id: string;
    pipeline_name: string | null;
    timestamp: string;
    update_id: string;
}
export interface SchemaChangeOut {
    current_schema: string;
    previous_schema: string | null;
    table_name: string;
    timestamp: string;
    update_id: string;
}
export interface TableStatus {
    executor_time_ms?: number;
    is_new_table?: boolean;
    last_updated: string | null;
    num_output_rows?: number;
    pipeline_id: string;
    pipeline_name: string | null;
    schema_changed?: boolean;
    source_system: string | null;
    status: string;
    table_name: string;
}
export interface TableTrend {
    table_name: string;
    trends: TrendPoint[];
}
export interface TrendPoint {
    executor_time_ms?: number;
    num_output_rows?: number;
    status: string;
    timestamp: string;
    update_id: string;
}
export interface UpdateRunOut {
    duration_ms: number | null;
    end_time: string | null;
    pipeline_id: string;
    pipeline_name: string | null;
    start_time: string | null;
    state: string | null;
    update_id: string;
}
export interface ValidationError {
    ctx?: Record<string, unknown>;
    input?: unknown;
    loc: (string | number)[];
    msg: string;
    type: string;
}
export interface VersionOut {
    version: string;
    workspace_host?: string | null;
}
export interface DashboardParams {
    pipeline_ids?: string | null;
}
export const dashboard = async (params?: DashboardParams, options?: RequestInit): Promise<{
    data: DashboardSummary;
}> =>{
    const searchParams = new URLSearchParams();
    if (params?.pipeline_ids != null) searchParams.set("pipeline_ids", String(params?.pipeline_ids));
    const queryString = searchParams.toString();
    const url = queryString ? `/api/dashboard?${queryString}` : "/api/dashboard";
    const res = await fetch(url, {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const dashboardKey = (params?: DashboardParams)=>{
    return [
        "/api/dashboard",
        params
    ] as const;
};
export function useDashboard<TData = {
    data: DashboardSummary;
}>(options?: {
    params?: DashboardParams;
    query?: Omit<UseQueryOptions<{
        data: DashboardSummary;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: dashboardKey(options?.params),
        queryFn: ()=>dashboard(options?.params),
        ...options?.query
    });
}
export function useDashboardSuspense<TData = {
    data: DashboardSummary;
}>(options?: {
    params?: DashboardParams;
    query?: Omit<UseSuspenseQueryOptions<{
        data: DashboardSummary;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: dashboardKey(options?.params),
        queryFn: ()=>dashboard(options?.params),
        ...options?.query
    });
}
export const ingestEvent = async (data: Record<string, unknown>, options?: RequestInit): Promise<{
    data: unknown;
}> =>{
    const res = await fetch("/api/events", {
        ...options,
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            ...options?.headers
        },
        body: JSON.stringify(data)
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export function useIngestEvent(options?: {
    mutation?: UseMutationOptions<{
        data: unknown;
    }, ApiError, Record<string, unknown>>;
}) {
    return useMutation({
        mutationFn: (data)=>ingestEvent(data),
        ...options?.mutation
    });
}
export const streamEvents = async (options?: RequestInit): Promise<{
    data: unknown;
}> =>{
    const res = await fetch("/api/events/stream", {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const streamEventsKey = ()=>{
    return [
        "/api/events/stream"
    ] as const;
};
export function useStreamEvents<TData = {
    data: unknown;
}>(options?: {
    query?: Omit<UseQueryOptions<{
        data: unknown;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: streamEventsKey(),
        queryFn: ()=>streamEvents(),
        ...options?.query
    });
}
export function useStreamEventsSuspense<TData = {
    data: unknown;
}>(options?: {
    query?: Omit<UseSuspenseQueryOptions<{
        data: unknown;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: streamEventsKey(),
        queryFn: ()=>streamEvents(),
        ...options?.query
    });
}
export const jobs = async (options?: RequestInit): Promise<{
    data: JobInfo[];
}> =>{
    const res = await fetch("/api/jobs", {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const jobsKey = ()=>{
    return [
        "/api/jobs"
    ] as const;
};
export function useJobs<TData = {
    data: JobInfo[];
}>(options?: {
    query?: Omit<UseQueryOptions<{
        data: JobInfo[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: jobsKey(),
        queryFn: ()=>jobs(),
        ...options?.query
    });
}
export function useJobsSuspense<TData = {
    data: JobInfo[];
}>(options?: {
    query?: Omit<UseSuspenseQueryOptions<{
        data: JobInfo[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: jobsKey(),
        queryFn: ()=>jobs(),
        ...options?.query
    });
}
export interface ScalingEventsParams {
    pipeline_id?: string | null;
}
export const scalingEvents = async (params?: ScalingEventsParams, options?: RequestInit): Promise<{
    data: ScalingEventOut[];
}> =>{
    const searchParams = new URLSearchParams();
    if (params?.pipeline_id != null) searchParams.set("pipeline_id", String(params?.pipeline_id));
    const queryString = searchParams.toString();
    const url = queryString ? `/api/scaling-events?${queryString}` : "/api/scaling-events";
    const res = await fetch(url, {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const scalingEventsKey = (params?: ScalingEventsParams)=>{
    return [
        "/api/scaling-events",
        params
    ] as const;
};
export function useScalingEvents<TData = {
    data: ScalingEventOut[];
}>(options?: {
    params?: ScalingEventsParams;
    query?: Omit<UseQueryOptions<{
        data: ScalingEventOut[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: scalingEventsKey(options?.params),
        queryFn: ()=>scalingEvents(options?.params),
        ...options?.query
    });
}
export function useScalingEventsSuspense<TData = {
    data: ScalingEventOut[];
}>(options?: {
    params?: ScalingEventsParams;
    query?: Omit<UseSuspenseQueryOptions<{
        data: ScalingEventOut[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: scalingEventsKey(options?.params),
        queryFn: ()=>scalingEvents(options?.params),
        ...options?.query
    });
}
export interface SchemaChangesParams {
    pipeline_id?: string | null;
}
export const schemaChanges = async (params?: SchemaChangesParams, options?: RequestInit): Promise<{
    data: SchemaChangeOut[];
}> =>{
    const searchParams = new URLSearchParams();
    if (params?.pipeline_id != null) searchParams.set("pipeline_id", String(params?.pipeline_id));
    const queryString = searchParams.toString();
    const url = queryString ? `/api/schema-changes?${queryString}` : "/api/schema-changes";
    const res = await fetch(url, {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const schemaChangesKey = (params?: SchemaChangesParams)=>{
    return [
        "/api/schema-changes",
        params
    ] as const;
};
export function useSchemaChanges<TData = {
    data: SchemaChangeOut[];
}>(options?: {
    params?: SchemaChangesParams;
    query?: Omit<UseQueryOptions<{
        data: SchemaChangeOut[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: schemaChangesKey(options?.params),
        queryFn: ()=>schemaChanges(options?.params),
        ...options?.query
    });
}
export function useSchemaChangesSuspense<TData = {
    data: SchemaChangeOut[];
}>(options?: {
    params?: SchemaChangesParams;
    query?: Omit<UseSuspenseQueryOptions<{
        data: SchemaChangeOut[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: schemaChangesKey(options?.params),
        queryFn: ()=>schemaChanges(options?.params),
        ...options?.query
    });
}
export interface TableTrendParams {
    table_name: string;
}
export const tableTrend = async (params: TableTrendParams, options?: RequestInit): Promise<{
    data: TableTrend;
}> =>{
    const res = await fetch(`/api/trends/${params.table_name}`, {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const tableTrendKey = (params?: TableTrendParams)=>{
    return [
        "/api/trends/{table_name}",
        params
    ] as const;
};
export function useTableTrend<TData = {
    data: TableTrend;
}>(options: {
    params: TableTrendParams;
    query?: Omit<UseQueryOptions<{
        data: TableTrend;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: tableTrendKey(options.params),
        queryFn: ()=>tableTrend(options.params),
        ...options?.query
    });
}
export function useTableTrendSuspense<TData = {
    data: TableTrend;
}>(options: {
    params: TableTrendParams;
    query?: Omit<UseSuspenseQueryOptions<{
        data: TableTrend;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: tableTrendKey(options.params),
        queryFn: ()=>tableTrend(options.params),
        ...options?.query
    });
}
export interface UpdateRunsParams {
    pipeline_id?: string | null;
}
export const updateRuns = async (params?: UpdateRunsParams, options?: RequestInit): Promise<{
    data: UpdateRunOut[];
}> =>{
    const searchParams = new URLSearchParams();
    if (params?.pipeline_id != null) searchParams.set("pipeline_id", String(params?.pipeline_id));
    const queryString = searchParams.toString();
    const url = queryString ? `/api/update-runs?${queryString}` : "/api/update-runs";
    const res = await fetch(url, {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const updateRunsKey = (params?: UpdateRunsParams)=>{
    return [
        "/api/update-runs",
        params
    ] as const;
};
export function useUpdateRuns<TData = {
    data: UpdateRunOut[];
}>(options?: {
    params?: UpdateRunsParams;
    query?: Omit<UseQueryOptions<{
        data: UpdateRunOut[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: updateRunsKey(options?.params),
        queryFn: ()=>updateRuns(options?.params),
        ...options?.query
    });
}
export function useUpdateRunsSuspense<TData = {
    data: UpdateRunOut[];
}>(options?: {
    params?: UpdateRunsParams;
    query?: Omit<UseSuspenseQueryOptions<{
        data: UpdateRunOut[];
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: updateRunsKey(options?.params),
        queryFn: ()=>updateRuns(options?.params),
        ...options?.query
    });
}
export const version = async (options?: RequestInit): Promise<{
    data: VersionOut;
}> =>{
    const res = await fetch("/api/version", {
        ...options,
        method: "GET"
    });
    if (!res.ok) {
        const body = await res.text();
        let parsed: unknown;
        try {
            parsed = JSON.parse(body);
        } catch  {
            parsed = body;
        }
        throw new ApiError(res.status, res.statusText, parsed);
    }
    return {
        data: await res.json()
    };
};
export const versionKey = ()=>{
    return [
        "/api/version"
    ] as const;
};
export function useVersion<TData = {
    data: VersionOut;
}>(options?: {
    query?: Omit<UseQueryOptions<{
        data: VersionOut;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useQuery({
        queryKey: versionKey(),
        queryFn: ()=>version(),
        ...options?.query
    });
}
export function useVersionSuspense<TData = {
    data: VersionOut;
}>(options?: {
    query?: Omit<UseSuspenseQueryOptions<{
        data: VersionOut;
    }, ApiError, TData>, "queryKey" | "queryFn">;
}) {
    return useSuspenseQuery({
        queryKey: versionKey(),
        queryFn: ()=>version(),
        ...options?.query
    });
}
