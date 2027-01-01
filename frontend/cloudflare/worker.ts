// Cloudflare Worker entrypoint for Finance Home.
// IMPORTANT: Export ONLY `default` from this entrypoint module — Cloudflare workerd
// treats named exports as Worker Entrypoints/DOs and crashes if a primitive is exported.
import { withTouchIconHtml } from "./icon";
import { runCloudflareSync, scheduledRequestId } from "./sync";

interface AssetFetcher {
  fetch(request: Request): Promise<Response>;
}

interface Env {
  ASSETS: AssetFetcher;
  FINANCE_AUTOMATION_URL?: string;
  FINANCE_AUTOMATION_TOKEN?: string;
}

interface ScheduledController {
  cron: string;
  scheduledTime: number;
  noRetry?: () => void;
}

interface ExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?: () => void;
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const response = await env.ASSETS.fetch(request);
    return withTouchIconHtml(request, response);
  },

  async scheduled(controller: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    const requestId = scheduledRequestId(controller.scheduledTime);
    ctx.waitUntil(runCloudflareSync(env.FINANCE_AUTOMATION_URL, env.FINANCE_AUTOMATION_TOKEN, requestId));
  },
};
