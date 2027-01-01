// Cloudflare Worker entry for Finance Home:
// 1. Static SPA assets are served directly at the edge via [assets] + public/_headers.
// 2. Hourly Cron Trigger (7 * * * *) calls the home PC backend's /api/automation/sync
//    with bounded retries and an idempotent request ID. No Render keep-warm ping is needed.

export interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

export interface Env {
  ASSETS: AssetFetcher;
  FINANCE_AUTOMATION_URL?: string;
  FINANCE_AUTOMATION_TOKEN?: string;
}

export interface ScheduledController {
  cron: string;
  scheduledTime: number;
  noRetry?: () => void;
}

export interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?: () => void;
}

export const SYNC_BUDGET_MS = 3 * 60_000;
const STAGE_TIMEOUT_MS = 25_000;
const MAX_ATTEMPTS_PER_STAGE = 4;
const DIAGNOSTIC_HEADERS = [
  "server", "retry-after", "cf-ray", "x-request-id", "x-render-request-id",
] as const;

export type SyncRuntime = {
  fetch: typeof fetch;
  now: () => number;
  random: () => number;
  sleep: (ms: number) => Promise<void>;
  info: (event: string, details?: unknown) => void;
  error: (event: string, details?: unknown) => void;
};

function runtimeWith(overrides: Partial<SyncRuntime>): SyncRuntime {
  return {
    fetch: (...args) => fetch(...args),
    now: () => Date.now(),
    random: () => Math.random(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    info: (event, details) => console.info(event, details),
    error: (event, details) => console.error(event, details),
    ...overrides,
  };
}

function secureOrigin(value: string | undefined): string | null {
  if (!value) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null;
    if (url.pathname !== "/" && url.pathname !== "") return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function validRequestId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9._:-]{1,128}$/.test(value);
}

export function scheduledRequestId(scheduledTime?: number): string {
  if (typeof scheduledTime === "number" && Number.isFinite(scheduledTime)) {
    return `cloudflare-hourly:${new Date(scheduledTime).toISOString()}`;
  }
  return `cloudflare-manual:${crypto.randomUUID()}`;
}

function safeHeaders(headers: Headers, token: string): Record<string, string> {
  const result: Record<string, string> = {};
  for (const key of DIAGNOSTIC_HEADERS) {
    const value = headers.get(key);
    if (value) {
      result[key] = value.split(token).join("[redacted]").replace(/[\r\n]/g, " ").slice(0, 160);
    }
  }
  return result;
}

class RequestDeadline extends Error {}

async function boundedRequest<T>(
  runtime: SyncRuntime,
  url: string,
  init: RequestInit,
  timeoutMs: number,
  consume: (response: Response) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new RequestDeadline());
    }, timeoutMs);
  });
  try {
    return await Promise.race([
      runtime.fetch(url, { ...init, redirect: "error", signal: controller.signal }).then(consume),
      deadline,
    ]);
  } finally {
    clearTimeout(timer);
  }
}

type Stage = "health" | "sync";
type Attempt = {
  kind: "ready" | "scheduled" | "already_running" | "already_accepted" | "retry" | "failed";
  reason?: string;
  status?: number;
  headers?: Record<string, string>;
  retryAfter?: string | null;
};

async function attemptRequest(
  stage: Stage,
  origin: string,
  token: string,
  requestId: string,
  timeoutMs: number,
  runtime: SyncRuntime,
): Promise<Attempt> {
  try {
    return await boundedRequest(runtime, `${origin}/api/${stage === "health" ? "health" : "automation/sync"}`, {
      method: stage === "health" ? "GET" : "POST",
      ...(stage === "sync" ? { headers: { "X-Automation-Token": token, "X-Automation-Request-ID": requestId } } : {}),
    }, timeoutMs, async (response): Promise<Attempt> => {
      const metadata = { status: response.status, headers: safeHeaders(response.headers, token) };
      if (!response.ok) {
        await response.body?.cancel();
        return {
          ...metadata,
          kind: [429, 502, 503, 504].includes(response.status) ? "retry" : "failed",
          reason: "http_error",
          retryAfter: response.headers.get("retry-after"),
        };
      }
      let payload: unknown;
      try {
        payload = await response.json();
      } catch {
        return { ...metadata, kind: "failed", reason: "invalid_response" };
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
        return { ...metadata, kind: "failed", reason: "invalid_response" };
      }
      const data = payload as Record<string, unknown>;
      if (stage === "health" && data.status === "ok") return { kind: "ready" };
      if (stage === "sync" && data.accepted === true && data.status === "scheduled") return { kind: "scheduled" };
      if (stage === "sync" && data.accepted === false && data.status === "already_running") return { kind: "already_running" };
      if (stage === "sync" && data.accepted === false && data.status === "already_accepted") return { kind: "already_accepted" };
      return { ...metadata, kind: "failed", reason: "invalid_response" };
    });
  } catch (error) {
    const timeout = error instanceof RequestDeadline || (error instanceof Error && ["AbortError", "TimeoutError"].includes(error.name));
    const retryable = timeout || error instanceof TypeError;
    return { kind: retryable ? "retry" : "failed", reason: timeout ? "request_timeout" : "network_error" };
  }
}

function retryAfterMs(value: string | null | undefined, now: number): number {
  if (!value) return 0;
  if (/^\d+(?:\.\d+)?$/.test(value.trim())) return Number(value) * 1_000;
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

export async function runCloudflareSync(
  backendUrl: string | undefined,
  suppliedToken: string | undefined,
  requestId: string,
  overrides: Partial<SyncRuntime> = {},
): Promise<boolean> {
  const runtime = runtimeWith(overrides);
  const origin = secureOrigin(backendUrl);
  const token = suppliedToken?.trim() ?? "";
  if (!origin || !token || !validRequestId(requestId)) {
    runtime.error("finance_cf_sync_failed", { reason: "configuration_invalid" });
    return false;
  }

  const deadline = runtime.now() + SYNC_BUDGET_MS;
  for (const stage of ["health", "sync"] as const) {
    for (let attempt = 0; attempt < MAX_ATTEMPTS_PER_STAGE; attempt += 1) {
      const remaining = deadline - runtime.now();
      if (remaining <= 0) {
        runtime.error("finance_cf_sync_failed", { stage, reason: "budget_exhausted" });
        return false;
      }
      const outcome = await attemptRequest(stage, origin, token, requestId, Math.min(remaining, STAGE_TIMEOUT_MS), runtime);
      if (outcome.kind === "ready") break;
      if (outcome.kind === "scheduled" || outcome.kind === "already_running" || outcome.kind === "already_accepted") {
        runtime.info("finance_cf_sync_accepted", { status: outcome.kind });
        return true;
      }
      const details = { stage, attempt: attempt + 1, reason: outcome.reason, status: outcome.status, headers: outcome.headers };
      if (outcome.kind === "failed" || attempt === MAX_ATTEMPTS_PER_STAGE - 1) {
        runtime.error("finance_cf_sync_failed", details);
        return false;
      }
      const delay = Math.max(
        Math.min(15_000 * 2 ** attempt, 60_000) + Math.floor(runtime.random() * 3_000),
        retryAfterMs(outcome.retryAfter, runtime.now()),
      );
      if (delay >= deadline - runtime.now()) {
        runtime.error("finance_cf_sync_failed", { ...details, reason: "retry_exceeds_budget" });
        return false;
      }
      runtime.info("finance_cf_sync_retry", { ...details, delayMs: delay });
      await runtime.sleep(delay);
    }
  }
  return false;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    return env.ASSETS.fetch(request);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const requestId = scheduledRequestId(controller.scheduledTime);
    ctx.waitUntil(runCloudflareSync(env.FINANCE_AUTOMATION_URL, env.FINANCE_AUTOMATION_TOKEN, requestId));
  },
};
