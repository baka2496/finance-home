const configuredApiUrl = String(import.meta.env.VITE_API_BASE_URL || "").replace(/\/$/, "");
const API_BASE = configuredApiUrl ? `${configuredApiUrl}/api` : "/api";
const AUTH_TOKEN_KEY = "finance:authToken";

// This is a deployment assertion, not the source of truth for a live session.
// The backend /auth/status response decides whether access is currently allowed.
export const CLOUD_AUTH_EXPECTED = import.meta.env.VITE_AUTH_REQUIRED === "true";

export type AuthStatus = {
  required: boolean;
  authenticated: boolean;
  session_expires_at: string | null;
  data_location: "local" | "cloud";
};

export type AuthGateState = "authenticated" | "anonymous" | "configuration-error";

export function resolveAuthGate(status: AuthStatus, cloudAuthExpected: boolean): AuthGateState {
  if (
    !status
    || typeof status.required !== "boolean"
    || typeof status.authenticated !== "boolean"
    || (status.data_location !== "local" && status.data_location !== "cloud")
  ) {
    return "configuration-error";
  }
  if (cloudAuthExpected && (!status.required || status.data_location !== "cloud")) {
    return "configuration-error";
  }
  if (status.required && !status.authenticated) return "anonymous";
  return "authenticated";
}

export const REFRESHED_AUTH_HEADER = "X-Refreshed-Auth-Token";

export function getAuthToken() {
  return localStorage.getItem(AUTH_TOKEN_KEY) || "";
}

export function setAuthToken(token: string) {
  localStorage.setItem(AUTH_TOKEN_KEY, token);
  window.dispatchEvent(new Event("finance:auth-changed"));
}

/** Silently rolls the saved token forward when the backend extends an active session. */
export function refreshStoredAuthToken(token: string, expectedCurrent: string) {
  if (!token || !expectedCurrent || getAuthToken() !== expectedCurrent) return;
  localStorage.setItem(AUTH_TOKEN_KEY, token);
}

export function clearAuthToken() {
  if (!localStorage.getItem(AUTH_TOKEN_KEY)) return;
  localStorage.removeItem(AUTH_TOKEN_KEY);
  window.dispatchEvent(new Event("finance:auth-changed"));
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The server could not be reached at all (no network, computer off). Still a TypeError, like fetch's own. */
export class NetworkError extends TypeError {}

/** Whether the saved login has not run out yet, judged on the phone. The server still checks every request. */
export function savedLoginStillValid(now = Date.now()) {
  try {
    const payload = getAuthToken().split(".")[0].replace(/-/g, "+").replace(/_/g, "/");
    return Number(JSON.parse(atob(payload)).exp) * 1000 > now;
  } catch {
    return false;
  }
}

async function apiResponse(
  path: string,
  options: RequestInit = {},
): Promise<Response> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData)) {
    headers.set("Content-Type", "application/json");
  }
  const token = getAuthToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, { ...options, headers });
  } catch (cause) {
    throw cause instanceof TypeError ? new NetworkError("連不上伺服器，請確認網路後再試一次") : cause;
  }
  if (!response.ok) {
    let message = `操作失敗（${response.status}）`;
    try {
      const payload = await response.json();
      message = typeof payload.detail === "string" ? payload.detail : Array.isArray(payload.detail)
        ? "部分欄位格式不正確，請檢查日期、金額與必填欄位後重試。" : message;
    } catch {
      // Keep the generic message when the server did not return JSON.
    }
    if (
      response.status === 401
      && path !== "/auth/login"
      && !options.signal?.aborted
      && getAuthToken() === token
    ) clearAuthToken();
    throw new ApiError(response.status, message);
  }
  const refreshed = response.headers.get(REFRESHED_AUTH_HEADER)?.trim();
  if (refreshed && token) refreshStoredAuthToken(refreshed, token);
  return response;
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await apiResponse(path, options);
  return response.status === 204 ? undefined as T : response.json() as Promise<T>;
}

export async function apiBlob(path: string): Promise<Blob> {
  return (await apiResponse(path)).blob();
}

export function jsonBody(value: unknown): RequestInit {
  return { body: JSON.stringify(value) };
}
