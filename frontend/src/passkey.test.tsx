// @vitest-environment jsdom
// 2026-12-23: Face ID login. The server's own checks are in backend/tests/test_passkeys.py.
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { api, ApiError, getAuthToken } from "./api";
import { deviceName, passkeyHere, rememberPasskeyHere, toBytes, toText, usedPasskeyHere } from "./passkey";
import { PasskeyPrompt } from "./PasskeySettings";
import SettingsPage from "./pages/SettingsPage";

vi.mock("./api", async (importOriginal) => ({
  ...await importOriginal<typeof import("./api")>(),
  CLOUD_AUTH_EXPECTED: true,
  api: vi.fn(),
}));
vi.mock("./pages/DashboardPage", () => ({ default: () => <div>登入後總覽</div> }));

const bytes = (...values: number[]) => new Uint8Array(values).buffer;
const answer = {
  id: "AQID", rawId: bytes(1, 2, 3), type: "public-key",
  response: { clientDataJSON: bytes(4), authenticatorData: bytes(5), signature: bytes(251, 255), attestationObject: bytes(6) },
};
const get = vi.fn();
const create = vi.fn();
let phone = { faceId: true, available: true, devices: [] as object[] };
let refuse: ApiError | null = null;

function show(page: React.ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(<QueryClientProvider client={client}><MemoryRouter>{page}</MemoryRouter></QueryClientProvider>);
}
const sent = (path: string) => vi.mocked(api).mock.calls.filter(([name]) => name === path);

beforeEach(() => {
  localStorage.clear();
  phone = { faceId: true, available: true, devices: [] };
  refuse = null;
  get.mockReset().mockResolvedValue(answer);
  create.mockReset().mockResolvedValue(answer);
  vi.stubGlobal("PublicKeyCredential", Object.assign(function () {}, { isUserVerifyingPlatformAuthenticatorAvailable: async () => phone.faceId }));
  Object.defineProperty(navigator, "credentials", { configurable: true, value: { get, create } });
  vi.mocked(api).mockReset().mockImplementation(async (path, options) => {
    if (path === "/health") return { status: "ok" } as never;
    if (path === "/activity") return { revision: "one" } as never;
    if (path === "/auth/passkey/options") return (phone.available ? { available: true, options: { challenge: "_-8", rpId: "x", userVerification: "required" } } : { available: false, options: null }) as never;
    if (path === "/auth/passkey/login") { if (refuse) throw refuse; return { token: "from-face-id", passkey_id: 7 } as never; }
    if (path === "/auth/status") return { required: true, authenticated: true, session_expires_at: null, data_location: "cloud" } as never;
    if (path === "/auth/passkeys/options") return { challenge: "AQ", rp: { id: "x", name: "x" }, user: { id: "Ag", name: "x", displayName: "x" }, pubKeyCredParams: [] } as never;
    if (path === "/auth/passkeys" && options?.method === "POST") { phone.devices = [{ id: 7, name: "iPhone", created_at: "2026-12-23T00:00:00", last_used_at: null }]; return phone.devices[0] as never; }
    if (path === "/auth/passkeys/7") { phone.devices = []; return {} as never; }
    if (path === "/auth/passkeys") return { supported: true, items: phone.devices } as never;
    return [] as never;
  });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, "credentials");
  localStorage.clear();
});

describe("logging in with Face ID", () => {
  it("one tap opens the finance pages, and the next visit starts with Face ID instead of the keyboard", async () => {
    show(<App />);
    expect(document.activeElement).toBe(screen.getByLabelText("登入密碼"));
    await userEvent.click(await screen.findByRole("button", { name: "用 Face ID 登入" }));
    expect(await screen.findByText("登入後總覽")).toBeTruthy();
    expect(getAuthToken()).toBe("from-face-id");
    // Asked before the tap, so the iPhone still counts it as opened by the user.
    expect(sent("/auth/passkey/options")).toHaveLength(1);
    expect(new Uint8Array(get.mock.calls[0][0].publicKey.challenge)).toEqual(new Uint8Array([255, 239]));
    expect(JSON.parse(String(sent("/auth/passkey/login")[0][1]?.body)).credential.response.signature).toBe("-_8");

    cleanup();
    localStorage.removeItem("finance:authToken");
    expect(usedPasskeyHere()).toBe(true);
    show(<App />);
    expect(screen.getByRole("button", { name: "用 Face ID 登入" })).toBeTruthy();
    expect(document.activeElement).not.toBe(screen.getByLabelText("登入密碼"));
  });

  it("closing the Face ID sheet is not an error; a refused one says what to do", async () => {
    get.mockImplementationOnce(() => new Promise((_, reject) => setTimeout(() => reject(new DOMException("closed", "NotAllowedError")), 450)));
    show(<App />);
    const button = await screen.findByRole("button", { name: "用 Face ID 登入" });
    await userEvent.click(button);
    await waitFor(() => expect((button as HTMLButtonElement).disabled).toBe(false), { timeout: 3000 });
    expect(screen.queryByRole("alert")).toBeNull();

    // 2026-12-23: a sheet that never opened used to leave a button that seemed dead.
    get.mockRejectedValueOnce(new DOMException("no focus", "NotAllowedError"));
    await userEvent.click(button);
    expect((await screen.findByRole("alert")).textContent).toContain("沒有打開");

    refuse = new ApiError(401, "Face ID 驗證沒有通過，請再試一次或改用密碼");
    await userEvent.click(button);
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("改用密碼"));
    expect(getAuthToken()).toBe("");
  });

  it("asks a new question after a refusal, so the next tap can succeed", async () => {
    // 2026-12-23: an iPad waiting on the login page while the iPhone logged in with the same passkey.
    refuse = new ApiError(401, "Face ID 驗證沒有通過，請再試一次或改用密碼");
    show(<App />);
    const button = await screen.findByRole("button", { name: "用 Face ID 登入" });
    await waitFor(() => expect(sent("/auth/passkey/options")).toHaveLength(1));
    await userEvent.click(button);
    await screen.findByRole("alert");
    await waitFor(() => expect(sent("/auth/passkey/options")).toHaveLength(2));
    refuse = null;
    await userEvent.click(button);
    expect(await screen.findByText("登入後總覽")).toBeTruthy();
  });

  it("shows only the password when no device is set up or the browser has no passkeys", async () => {
    phone.available = false;
    rememberPasskeyHere(7); // removed from another device in the meantime
    show(<App />);
    await waitFor(() => expect(screen.queryByRole("button", { name: "用 Face ID 登入" })).toBeNull());
    expect(usedPasskeyHere()).toBe(false);
    expect(screen.getByLabelText("登入密碼")).toBeTruthy();

    cleanup();
    vi.mocked(api).mockClear();
    vi.stubGlobal("PublicKeyCredential", undefined);
    show(<App />);
    expect(screen.getByLabelText("登入密碼")).toBeTruthy();
    expect(sent("/auth/passkey/options")).toHaveLength(0);
  });
});

describe("switching Face ID on and off in the settings", () => {
  it("adds this device, lists it, and removes it after a confirmation", async () => {
    show(<SettingsPage />);
    create.mockRejectedValueOnce(new DOMException("no focus", "NotAllowedError"));
    await userEvent.click(await screen.findByRole("button", { name: "啟用 Face ID 登入", hidden: true }));
    expect(await screen.findByText("Face ID 沒有打開，請再點一次")).toBeTruthy();
    await userEvent.click(await screen.findByRole("button", { name: "啟用 Face ID 登入", hidden: true }));
    expect(await screen.findByText("Face ID 登入已啟用")).toBeTruthy();
    expect(await screen.findByText("iPhone（這台）")).toBeTruthy();
    expect(passkeyHere()).toBe(7);
    // Nothing left to switch on here.
    expect(screen.queryByRole("button", { name: "啟用 Face ID 登入", hidden: true })).toBeNull();

    const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValue(true);
    const remove = await screen.findByRole("button", { name: "移除 iPhone 的 Face ID 登入", hidden: true });
    await userEvent.click(remove);
    expect(sent("/auth/passkeys/7")).toHaveLength(0);
    await userEvent.click(remove);
    await waitFor(() => expect(screen.queryByText(/iPhone/)).toBeNull());
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(usedPasskeyHere()).toBe(false);
  });

  it("still offers this device when only another one is set up", async () => {
    phone.devices = [{ id: 3, name: "iPad", created_at: "2026-12-22T00:00:00", last_used_at: "2026-12-22T20:00:00" }];
    show(<SettingsPage />);
    expect(await screen.findByText("iPad")).toBeTruthy();
    expect(screen.getByText("上次登入 2026/12/23")).toBeTruthy(); // Taipei time
    await userEvent.click(await screen.findByRole("button", { name: "啟用 Face ID 登入", hidden: true }));
    expect(await screen.findByText("iPhone（這台）")).toBeTruthy();
  });

  it("recognises a device that was set up before but forgot about it", async () => {
    phone.devices = [{ id: 7, name: "iPhone", created_at: "2026-12-22T00:00:00", last_used_at: null }];
    create.mockRejectedValueOnce(new DOMException("already registered", "InvalidStateError"));
    show(<SettingsPage />);
    await userEvent.click(await screen.findByRole("button", { name: "啟用 Face ID 登入", hidden: true }));
    expect(await screen.findByText("這台裝置已經啟用過了")).toBeTruthy();
    expect(await screen.findByText("iPhone（這台）")).toBeTruthy();
    expect(passkeyHere()).toBe(7);
  });

  it("is not shown where it could not be used", async () => {
    phone.faceId = false;
    show(<SettingsPage />);
    await waitFor(() => expect(sent("/auth/passkeys")).toHaveLength(1));
    expect(screen.queryByText("Face ID 登入")).toBeNull();
  });
});

describe("switching Face ID on from the home page", () => {
  // 2026-12-23: still logged in on the iPhone, so no login page ever appeared, and the
  // switch in the settings was never found.
  const iPhone = () => vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)");

  it("one tap switches it on, says so, and it does not come back", async () => {
    iPhone();
    show(<PasskeyPrompt />);
    create.mockRejectedValueOnce(new DOMException("no focus", "NotAllowedError"));
    await userEvent.click(await screen.findByRole("button", { name: "啟用 Face ID 登入" }));
    expect((await screen.findByRole("alert")).textContent).toBe("Face ID 沒有打開，請再點一次");
    await userEvent.click(screen.getByRole("button", { name: "啟用 Face ID 登入" }));
    expect((await screen.findByRole("status")).textContent).toBe("Face ID 登入已啟用");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("button")).toBeNull();
    expect(passkeyHere()).toBe(7);

    cleanup();
    vi.mocked(api).mockClear();
    show(<PasskeyPrompt />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("用 Face ID 登入")).toBeNull();
    expect(sent("/auth/passkeys")).toHaveLength(0);
  });

  it("stays away once it is closed", async () => {
    iPhone();
    show(<PasskeyPrompt />);
    await userEvent.click(await screen.findByRole("button", { name: "不用 Face ID" }));
    expect(screen.queryByText("用 Face ID 登入")).toBeNull();
    cleanup();
    show(<PasskeyPrompt />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText("用 Face ID 登入")).toBeNull();
    expect(create).not.toHaveBeenCalled();
  });

  it("is not shown on a computer, nor on an iPhone without Face ID", async () => {
    show(<PasskeyPrompt />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(sent("/auth/passkeys")).toHaveLength(0);
    cleanup();
    iPhone();
    phone.faceId = false;
    show(<PasskeyPrompt />);
    await waitFor(() => expect(sent("/auth/passkeys")).toHaveLength(1));
    expect(screen.queryByText("用 Face ID 登入")).toBeNull();
  });

  it("is part of the home page", () => {
    expect(readFileSync("src/pages/DashboardPage.tsx", "utf8")).toContain("<PasskeyPrompt />");
  });
});

it("names devices the way people do", () => {
  expect(deviceName("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0)", 5)).toBe("iPhone");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5)).toBe("iPad");
  expect(deviceName("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0)).toBe("Mac");
  expect(deviceName("Mozilla/5.0 (Windows NT 10.0)", 0)).toBe("Windows");
  expect(toText(toBytes("-_8AAQ").buffer)).toBe("-_8AAQ");
});
