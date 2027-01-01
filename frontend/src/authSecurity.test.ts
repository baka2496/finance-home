// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  api,
  clearAuthToken,
  getAuthToken,
  REFRESHED_AUTH_HEADER,
  resolveAuthGate,
  setAuthToken,
  type AuthStatus,
} from "./api";

const localStatus: AuthStatus = {
  required: false,
  authenticated: true,
  session_expires_at: null,
  data_location: "local",
};

afterEach(() => {
  vi.unstubAllGlobals();
  localStorage.clear();
});

describe("authentication gate", () => {
  it("keeps password-free local development available", () => {
    expect(resolveAuthGate(localStatus, false)).toBe("authenticated");
  });

  it("rejects an unprotected backend in a cloud build", () => {
    expect(resolveAuthGate(localStatus, true)).toBe("configuration-error");
  });

  it("requires a valid hosted session before showing financial pages", () => {
    const hostedStatus: AuthStatus = {
      required: true,
      authenticated: false,
      session_expires_at: null,
      data_location: "cloud",
    };
    expect(resolveAuthGate(hostedStatus, true)).toBe("anonymous");
    expect(
      resolveAuthGate(
        {
          ...hostedStatus,
          authenticated: true,
          session_expires_at: "2026-10-21T12:00:00+00:00",
        },
        true,
      ),
    ).toBe("authenticated");
  });

  // 2027-01-02: silently saves rolled tokens from the server without re-triggering auth checks,
  // and never resurrects a session if the user logged out while a request was in flight.
  it("silently persists X-Refreshed-Auth-Token and ignores it after logout", async () => {
    setAuthToken("old-token");
    const onAuthChanged = vi.fn();
    window.addEventListener("finance:auth-changed", onAuthChanged);

    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        [REFRESHED_AUTH_HEADER]: "rolled-token",
      },
    })));

    await api("/accounts");
    expect(getAuthToken()).toBe("rolled-token");
    expect(onAuthChanged).not.toHaveBeenCalled();

    // If user logs out while a request is in flight, a late refreshed header must NOT log them back in.
    vi.stubGlobal("fetch", vi.fn(async () => {
      clearAuthToken();
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: {
          "Content-Type": "application/json",
          [REFRESHED_AUTH_HEADER]: "zombie-token",
        },
      });
    }));

    await api("/accounts");
    expect(getAuthToken()).toBe("");
    window.removeEventListener("finance:auth-changed", onAuthChanged);
  });
});
