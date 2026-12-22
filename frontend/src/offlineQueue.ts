// Recording works without a network (2026-12-22). Every entry is written to this phone first,
// then uploaded; it leaves the phone only after the server confirms it. Each entry carries its
// own id, so uploading it again (the answer got lost, two tabs, a restart) never records it twice.
import { useEffect, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, ApiError } from "./api";
import { invalidateFinanceData } from "./appQueries";

export type NewTransaction = {
  account_id: number;
  transaction_date: string;
  description: string;
  amount: number;
  currency: string | null;
  fx_rate: number | null;
  transaction_kind: string;
  category_id: number | null;
  note: string | null;
};

export type PendingTransaction = {
  clientId: string;
  createdAt: string;
  payload: NewTransaction;
  accountName: string;
  /** Set when the server refused the entry: the person has to decide, it is not retried on its own. */
  error?: string;
  /** The refusal was "this entry already exists"; it can be kept as a second purchase. */
  duplicate?: boolean;
  allowDuplicate?: boolean;
};

const QUEUE_KEY = "finance:pending-transactions.v1";
const CHANGED = "finance:pending-changed";
/** While someone waits for the form to close; after this the entry stays on the phone and uploads later. */
export const SAVE_TIMEOUT_MS = 6_000;
const UPLOAD_TIMEOUT_MS = 30_000;
const RETRY_INTERVAL_MS = 30_000;

/** Entries this tab is sending right now. Forgotten on a restart, so they are then uploaded again. */
const sending = new Set<string>();
const empty: PendingTransaction[] = [];
let cachedKey = "";
let cachedList = empty;

function stored(): PendingTransaction[] {
  try {
    const list = JSON.parse(localStorage.getItem(QUEUE_KEY) || "[]");
    return Array.isArray(list) ? list.filter((item) => item?.clientId && item?.payload) : [];
  } catch {
    return [];
  }
}

function changed() {
  window.dispatchEvent(new Event(CHANGED));
}

/** Throws when the phone cannot store it, so the form stays open instead of losing the entry. */
function store(list: PendingTransaction[]) {
  localStorage.setItem(QUEUE_KEY, JSON.stringify(list));
  changed();
}

/** Entries waiting on this phone, without the ones being saved at this moment. */
export function pendingTransactions(): PendingTransaction[] {
  let raw = "";
  try { raw = localStorage.getItem(QUEUE_KEY) || ""; } catch { /* unavailable storage */ }
  const key = `${raw}|${[...sending].join()}`;
  if (key !== cachedKey) {
    cachedKey = key;
    const list = stored().filter((item) => !sending.has(item.clientId));
    cachedList = list.length ? list : empty;
  }
  return cachedList;
}

function subscribe(listener: () => void) {
  window.addEventListener(CHANGED, listener);
  window.addEventListener("storage", listener);
  return () => {
    window.removeEventListener(CHANGED, listener);
    window.removeEventListener("storage", listener);
  };
}

export function usePendingTransactions() {
  return useSyncExternalStore(subscribe, pendingTransactions, () => empty);
}

function newClientId() {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  return [...crypto.getRandomValues(new Uint8Array(16))].map((value) => value.toString(16).padStart(2, "0")).join("");
}

/** No network, no answer, an expired login or a server hiccup: the entry itself is fine, try again later. */
export function isTemporary(cause: unknown) {
  if (cause instanceof ApiError) return cause.status === 401 || cause.status === 408 || cause.status === 429 || cause.status >= 500;
  return cause instanceof TypeError || cause instanceof SyntaxError || (cause instanceof DOMException && cause.name === "AbortError");
}

async function upload(entry: PendingTransaction, timeout: number) {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeout);
  try {
    await api("/transactions", {
      method: "POST",
      body: JSON.stringify({ ...entry.payload, client_id: entry.clientId, ...(entry.allowDuplicate ? { allow_duplicate: true } : {}) }),
      signal: controller.signal,
    });
  } finally {
    window.clearTimeout(timer);
  }
}

export function removePending(clientId: string) {
  store(stored().filter((item) => item.clientId !== clientId));
}

/** Put a refused entry back in line, optionally as a confirmed second purchase. */
export function retryPending(clientId: string, allowDuplicate = false) {
  store(stored().map((item) => item.clientId === clientId
    ? { ...item, error: undefined, duplicate: undefined, allowDuplicate: allowDuplicate || item.allowDuplicate }
    : item));
}

/** "saved" = on the server; "queued" = safe on this phone. Throws only when the entry itself is refused. */
export async function recordTransaction(payload: NewTransaction, accountName: string): Promise<"saved" | "queued"> {
  const entry: PendingTransaction = { clientId: newClientId(), createdAt: new Date().toISOString(), payload, accountName };
  if (navigator.onLine === false) {
    store([...stored(), entry]);
    return "queued";
  }
  sending.add(entry.clientId);
  try {
    store([...stored(), entry]);
    await upload(entry, SAVE_TIMEOUT_MS);
    removePending(entry.clientId);
    return "saved";
  } catch (cause) {
    if (isTemporary(cause)) return "queued";
    removePending(entry.clientId);
    throw cause;
  } finally {
    sending.delete(entry.clientId);
    changed();
  }
}

let running: Promise<number> | null = null;

async function uploadAll() {
  let saved = 0;
  for (const { clientId } of stored()) {
    const entry = stored().find((item) => item.clientId === clientId);
    if (!entry || entry.error || sending.has(clientId)) continue;
    try {
      await upload(entry, UPLOAD_TIMEOUT_MS);
      removePending(clientId);
      saved += 1;
    } catch (cause) {
      if (isTemporary(cause)) break;
      store(stored().map((item) => item.clientId === clientId
        ? { ...item, error: cause instanceof Error ? cause.message : "無法上傳", duplicate: cause instanceof ApiError && cause.status === 409 }
        : item));
    }
  }
  return saved;
}

/** Upload everything that is waiting, oldest first. Returns how many the server took. */
export function uploadPending(): Promise<number> {
  running ??= uploadAll().finally(() => { running = null; });
  return running;
}

/** Runs while logged in: uploads at start, when the network or the app comes back, and every 30 seconds. */
export function usePendingUpload() {
  const client = useQueryClient();
  const waiting = usePendingTransactions().some((item) => !item.error);
  useEffect(() => {
    if (!waiting) return;
    const run = () => {
      if (navigator.onLine === false || document.visibilityState === "hidden") return;
      void uploadPending().then((saved) => { if (saved) void invalidateFinanceData(client); });
    };
    run();
    const timer = window.setInterval(run, RETRY_INTERVAL_MS);
    window.addEventListener("online", run);
    window.addEventListener(CHANGED, run);
    document.addEventListener("visibilitychange", run);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", run);
      window.removeEventListener(CHANGED, run);
      document.removeEventListener("visibilitychange", run);
    };
  }, [client, waiting]);
}
