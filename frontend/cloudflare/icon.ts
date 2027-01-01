// Server-side iOS home-screen icon selector for Finance Home.
// Kept outside worker.ts because Cloudflare workerd treats named exports from
// the entrypoint module as Worker Entrypoints/Durable Objects.

export type IconTheme = "light" | "dark";

export const ICON_COOKIE_NAME = "finance_icon";
export const TOUCH_ICON_LIGHT = "/finance-home-fg-touch-icon.png";
export const TOUCH_ICON_DARK = "/finance-home-fg-touch-icon-dark.png";

// Requests matched by `assets.run_worker_first` bypass static `_headers`, so
// the Worker re-applies the exact same security headers here.
const SECURITY_HEADERS: ReadonlyArray<readonly [string, string]> = [
  ["X-Frame-Options", "DENY"],
  ["X-Content-Type-Options", "nosniff"],
  ["Referrer-Policy", "strict-origin-when-cross-origin"],
  ["Permissions-Policy", "camera=(), microphone=(), geolocation=()"],
];

function parseCookie(header: string | null, name: string): string | null {
  if (!header) return null;
  for (const part of header.split(";")) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    if (part.slice(0, eq).trim() === name) {
      return part.slice(eq + 1).trim();
    }
  }
  return null;
}

export function resolveIconTheme(request: Request): { theme: IconTheme; fromQuery: boolean } {
  const url = new URL(request.url);
  const query = url.searchParams.get("icon");
  if (query === "dark" || query === "light") {
    return { theme: query, fromQuery: true };
  }
  const cookie = parseCookie(request.headers.get("cookie"), ICON_COOKIE_NAME);
  if (cookie === "dark" || cookie === "light") {
    return { theme: cookie, fromQuery: false };
  }
  return { theme: "light", fromQuery: false };
}

function appendVary(headers: Headers, value: string) {
  const existing = headers.get("vary");
  if (!existing) {
    headers.set("Vary", value);
    return;
  }
  const parts = existing.split(",").map((part) => part.trim().toLowerCase());
  if (!parts.includes(value.toLowerCase())) {
    headers.set("Vary", `${existing}, ${value}`);
  }
}

export async function withTouchIconHtml(request: Request, response: Response): Promise<Response> {
  const headers = new Headers(response.headers);
  for (const [name, value] of SECURITY_HEADERS) {
    if (!headers.has(name)) headers.set(name, value);
  }

  const contentType = headers.get("content-type") || "";
  if (!contentType.toLowerCase().includes("text/html")) {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const { theme, fromQuery } = resolveIconTheme(request);
  appendVary(headers, "Cookie");
  headers.set("Cache-Control", "private, no-cache");

  if (fromQuery) {
    const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
    headers.append(
      "Set-Cookie",
      `${ICON_COOKIE_NAME}=${theme}; Path=/; Max-Age=31536000; SameSite=Lax${secure}`,
    );
  }

  if (theme !== "dark") {
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }

  const html = (await response.text()).replaceAll(TOUCH_ICON_LIGHT, TOUCH_ICON_DARK);
  headers.delete("content-length");
  headers.delete("etag");
  return new Response(html, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
