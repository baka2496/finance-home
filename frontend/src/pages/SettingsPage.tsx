import { FormEvent, ReactNode, useEffect, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLocation } from "react-router-dom";
import {
  AlertCircle,
  ChevronRight,
  FileLock2,
  PauseCircle,
  ReceiptText,
  Bitcoin,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronUp,
  Plus,
  RotateCcw,
  Unplug,
  X,
  CircleAlert,
  ChevronDown,
  Database,
  Download,
  ImageUp,
  Mail,
  KeyRound,
  Moon,
  Pencil,
  RefreshCw,
  ScanFace,
  Search,
  Shapes,
  ShieldCheck,
  Sun,
  Trash2,
  Upload,
} from "lucide-react";
import { api, apiBlob } from "../api";
import AppLockSettings from "../AppLockSettings";
import { autoLockStatusLabel, useAppLockSettings } from "../appLock";
import CategoryIconSettings from "../CategoryIconSettings";
import PasskeySettings, { usePasskeys } from "../PasskeySettings";
import { invalidateFinanceData } from "../appQueries";
import { automationTimestamp, describeAutomationStatus, type AutomationStatus } from "../automationStatus";
import { taipeiDateInputValue } from "../date";
import { Appear, useFold, withScreenFade } from "../motion";
import { type AppTheme, getStoredTheme, saveTheme } from "../theme";
import type { Account, Category } from "../types";
import {
  Badge,
  Button,
  Card,
  cn,
  FormStep,
  Field,
  InfoRow,
  Input,
  PageHeader,
  Select,
  money,
} from "../ui";

interface Rule {
  id: number;
  keyword: string;
  category_id: number;
  category_name: string;
  transaction_kind: string;
  priority: number;
  enabled: boolean;
  is_default: boolean;
  account_name?: string;
}

interface FxRate {
  currency: string;
  rate_date: string;
  rate_to_twd: number;
  source: string;
}

const FX_SOURCE_LABELS: Record<string, string> = { CBC: "央行", TAIFEX: "期交所", manual: "手動" };

const slashDate = (value: string) => value.replaceAll("-", "/");

interface BinanceConnection {
  account_id: number;
  account_name: string;
  owner: "me" | "partner";
  owner_label: string;
  connected: boolean;
  last_sync_at?: string;
  last_cost_sync_at?: string;
  backoff_until?: string;
}

interface ExchangeSyncResult {
  connected: number;
  updated: number;
  skipped: number;
  results: Array<{ account_name: string; skipped?: boolean; warnings?: string[] }>;
  errors: string[];
}

/** The row is the section's title, so the content must not say it (or show its icon) again. */
function MobileSettingsSection({
  id,
  icon,
  title,
  status,
  warning = false,
  children,
}: {
  id: string;
  icon: ReactNode;
  title: string;
  status?: string;
  warning?: boolean;
  children: ReactNode;
}) {
  const location = useLocation();
  const [open, setOpen] = useState(() => location.hash === `#${id}`);
  const contentRef = useRef<HTMLDivElement>(null);
  useFold(contentRef, open);
  useEffect(() => {
    if (location.hash !== `#${id}`) return;
    setOpen(true);
    const timer = setTimeout(() => document.getElementById(`settings-${id}`)?.scrollIntoView({ block: "start" }), 0);
    return () => clearTimeout(timer);
  }, [location.hash, id]);
  return (
    <section id={`settings-${id}`} className={cn("settings-mobile-section", open && "is-open")}>
      <h2>
        <button
          type="button"
          className="settings-mobile-section-summary"
          aria-expanded={open}
          aria-controls={`settings-${id}-content`}
          onClick={() => setOpen((value) => !value)}
        >
          <span className="settings-mobile-section-icon">{icon}</span>
          <span className="min-w-0 flex-1">
            <span className="font-bold text-ink">{title}</span>
          </span>
          {status && <span className={cn("settings-mobile-section-status shrink-0", warning ? "is-warning text-amber-700" : "text-emerald-700")}>{warning ? <AlertCircle size={17} aria-hidden="true" /> : <CheckCircle2 size={17} aria-hidden="true" />}<span className="sr-only">{status}</span></span>}
          <ChevronDown className="settings-mobile-section-chevron shrink-0 text-slate-400" size={18} />
        </button>
      </h2>
      <div
        ref={contentRef}
        id={`settings-${id}-content`}
        className={cn("settings-mobile-section-content", open ? "block" : "hidden")}
      >
        {children}
      </div>
    </section>
  );
}

interface GmailStatus {
  configured: boolean;
  connected: boolean;
  reconnect_required?: boolean;
  email?: string;
  last_sync_at?: string;
  last_error?: string;
  active_rules: number;
  paused_rules?: number;
  latest_transaction_date?: string;
  issues?: { id: number; rule_id: number | null; subject: string; message_date?: string; reason: string; action: "password" | "retry" }[];
  pending_bills: number;
  last_result?: EmailSyncResult;
}

interface EmailSyncResult {
  messages_scanned: number;
  matched: number;
  transactions_recognized?: number;
  transactions_imported: number;
  bills_found: number;
  payments_created: number;
  already_processed?: number;
  no_finance_data?: number;
  retries_attempted?: number;
  retries_recovered?: number;
  ignored: number;
  errors: string[];
}

interface EmailCardRule {
  id: number;
  name: string;
  owner: "me" | "partner";
  card_account_id: number;
  card_account_name: string;
  payment_account_id: number;
  payment_account_name: string;
  sender_pattern?: string;
  subject_pattern?: string;
  card_last4?: string;
  lookback_days: number;
  closing_day?: number | null;
  payment_due_day: number;
  auto_pay: boolean;
  active: boolean;
  paused_reason?: string;
  statement_password_configured: boolean;
}

interface GmailCardCandidate {
  key: string;
  institution: string;
  account_name: string;
  sender_pattern: string;
  matched_messages: number;
  latest_message_at?: string;
  sample_sender?: string;
  sample_subject?: string;
}

interface GmailCardDiscovery {
  lookback_days: number;
  messages_scanned: number;
  metadata_only: boolean;
  candidates: GmailCardCandidate[];
}

interface GmailQuickSetupResult {
  account_created: boolean;
  rule: EmailCardRule;
  sync_result: EmailSyncResult;
}

interface EmailScreenshotAnalysis {
  detected: boolean;
  candidate_key?: string;
  institution?: string;
  account_name?: string;
  sender_pattern?: string;
  card_last4?: string;
  subject_hint?: string;
  confidence: "high" | "medium" | "unknown";
  evidence: string[];
}

const SUPPORTED_CARD_PROVIDERS = [
  { key: "cathay", label: "國泰世華銀行信用卡" },
  { key: "ctbc", label: "中國信託銀行信用卡" },
  { key: "esun", label: "玉山銀行信用卡" },
  { key: "taishin", label: "台新銀行信用卡" },
  { key: "fubon", label: "台北富邦銀行信用卡" },
  { key: "sinopac", label: "永豐銀行信用卡" },
] as const;

interface CreditCardBill {
  id: number;
  rule_name: string;
  card_account_name: string;
  payment_account_name: string;
  statement_date?: string;
  period_start?: string;
  period_end?: string;
  due_date: string;
  amount_due: number;
  currency: string;
  status: "pending" | "paid" | "insufficient_funds" | "needs_review" | "duplicate";
  last_error?: string;
}

interface CardCycleAmount {
  amount: number;
  period_start?: string;
  period_end?: string;
  transaction_count: number;
}

function utcDate(value?: string) {
  if (!value) return null;
  const date = new Date(/[zZ]|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Costs are refreshed once a day at most, so two days behind the holdings means it is failing. */
function costIsOld(item: { last_sync_at?: string | null; last_cost_sync_at?: string | null }) {
  const cost = utcDate(item.last_cost_sync_at || undefined)?.getTime() || 0;
  return (utcDate(item.last_sync_at || undefined)?.getTime() || 0) - cost > 2 * 24 * 60 * 60 * 1000;
}

/** "12/24 22:56": when something last happened. */
function shortTime(value: Date | string | null | undefined) {
  const date = typeof value === "string" ? utcDate(value) : value;
  return date
    ? date.toLocaleString("zh-TW", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    : "";
}

export function friendlyExchangeMessage(message?: string) {
  if (!message) return "";
  if (/幣安限流暫停中|幣安暫時限制同步/.test(message)) return message;
  if (/所有錢包的資產明細/.test(message)) {
    return "目前讀不到 Binance 所有錢包的資產明細；已保留上次持倉，請稍後重試。";
  }
  if (/無法讀取合約持倉/.test(message)) {
    return "目前讀不到 Binance 合約持倉；已保留上次資料，請檢查 API 金鑰的合約唯讀權限。";
  }
  if (/無法讀取資金與合約等錢包總額/.test(message)) {
    return "目前讀不到 Binance 錢包總額；本次先沿用可取得的資產資料。";
  }
  const bannedUntil = message.match(/banned until\s+(\d{10,13})/i)?.[1];
  if (/way too much request|request weight|ip banned/i.test(message)) {
    const timestamp = bannedUntil ? Number(bannedUntil) : 0;
    const retryAt = timestamp ? new Date(timestamp < 10_000_000_000 ? timestamp * 1000 : timestamp) : null;
    const retryLabel = retryAt && !Number.isNaN(retryAt.getTime())
      ? retryAt.toLocaleString("zh-TW", { hour12: false })
      : "稍後";
    return `幣安請求過於頻繁，已暫停同步至 ${retryLabel}；系統會自動重試。`;
  }
  if (/signature.*not valid/i.test(message)) return "連線驗證失敗，請重新複製幣安顯示的完整安全密鑰。";
  if (/restricted location|eligibility/i.test(message)) return "目前無法連線幣安，系統會保留上次成功更新的資料。";
  if (/invalid api-key|api-key format|permissions/i.test(message)) return "連線金鑰無效或缺少讀取權限，請回到幣安檢查設定。";
  return "同步遇到問題，系統會稍後重試。";
}

function friendlySettingsMessage(message?: string, fallback = "目前無法完成操作，請稍後再試。") {
  if (!message) return fallback;
  if (/invalid_grant|expired|revoked|Gmail.*授權.*(過期|失效)|重新連接 Gmail/i.test(message)) {
    return "Gmail 授權已到期，請重新連接 Gmail。";
  }
  if (/401|403|unauthor|forbidden|登入|login|session|token/i.test(message)) {
    return "登入狀態已失效，請重新登入後再試。";
  }
  if (/network|failed to fetch|timeout|timed out|連線/i.test(message)) {
    return "目前連線不穩定，請確認網路後再試。";
  }
  return fallback;
}

export default function SettingsPage({ authRequired = import.meta.env.VITE_AUTH_REQUIRED === "true" }: { authRequired?: boolean }) {
  const client = useQueryClient();
  const lockSettings = useAppLockSettings();
  const restoreInput = useRef<HTMLInputElement>(null);
  const emailScreenshotInput = useRef<HTMLInputElement>(null);
  const passkeys = usePasskeys();
  const [message, storeMessage] = useState("");
  const [backupPending, setBackupPending] = useState(false);
  const [syncSeconds, setSyncSeconds] = useState(0);
  const [messageTone, setMessageTone] = useState<"success" | "warning" | "error">("success");
  function setMessage(text: string, tone: "success" | "warning" | "error" = "success") { storeMessage(text); setMessageTone(tone); }
  function showError(text: string) { setMessage(text, "error"); }
  const [exchangeSettingsOpen, setExchangeSettingsOpen] = useState(false);
  const [emailSettingsOpen, setEmailSettingsOpen] = useState(false);
  const [editingEmailRule, setEditingEmailRule] = useState<EmailCardRule | null>(null);
  const [manualEmailSetupOpen, setManualEmailSetupOpen] = useState(false);
  const [gmailCandidates, setGmailCandidates] = useState<GmailCardCandidate[]>([]);
  const [selectedGmailCandidate, setSelectedGmailCandidate] = useState("");
  const [quickPaymentAccountId, setQuickPaymentAccountId] = useState("");
  const [emailScreenshotName, setEmailScreenshotName] = useState("");
  const [emailScreenshotProgress, setEmailScreenshotProgress] = useState(0);
  const [emailScreenshotBusy, setEmailScreenshotBusy] = useState(false);
  const [emailScreenshotAnalysis, setEmailScreenshotAnalysis] = useState<EmailScreenshotAnalysis | null>(null);
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());
  const [lastBackupAt, setLastBackupAt] = useState(() => localStorage.getItem("finance:lastBackupAt") || "");
  const [ruleSearch, setRuleSearch] = useState("");
  const [ruleKindFilter, setRuleKindFilter] = useState("all");
  const [editingRuleId, setEditingRuleId] = useState<number | null>(null);
  const [ruleKeyword, setRuleKeyword] = useState("");
  const [ruleCategoryId, setRuleCategoryId] = useState("");
  const [ruleTransactionKind, setRuleTransactionKind] = useState("expense");

  const rules = useQuery({ queryKey: ["rules"], queryFn: () => api<Rule[]>("/rules") });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
  const fxRates = useQuery({ queryKey: ["fx"], queryFn: () => api<FxRate[]>("/fx") });
  const usdRate = fxRates.data?.find((rate) => rate.currency === "USD");
  const fxStatus = fxRates.isError ? "載入失敗" : fxRates.isPending ? "載入中" : usdRate ? slashDate(usdRate.rate_date) : "尚未更新";
  const binanceConnections = useQuery({
    queryKey: ["binance-connections"],
    queryFn: () => api<BinanceConnection[]>("/exchanges/binance"),
  });
  const automationStatus = useQuery({
    queryKey: ["automation-status"],
    queryFn: () => api<AutomationStatus>("/automation/status"),
    refetchInterval: 60_000,
  });
  const [syncStatusNow, setSyncStatusNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => setSyncStatusNow(Date.now()), 60_000);
    return () => clearInterval(timer);
  }, []);
  const automationSync = describeAutomationStatus(automationStatus.data, syncStatusNow, automationStatus.isError);
  const automationCompletedAt = automationTimestamp(automationStatus.data?.last_run_at);
  const accounts = useQuery({
    queryKey: ["accounts", "settings"],
    queryFn: () => api<Account[]>("/accounts"),
  });
  const gmail = useQuery({
    queryKey: ["gmail-status"],
    queryFn: () => api<GmailStatus>("/email/gmail/status"),
    refetchInterval: 60_000,
  });
  const emailRules = useQuery({
    queryKey: ["email-card-rules"],
    queryFn: () => api<EmailCardRule[]>("/email/card-rules"),
  });
  const cardBills = useQuery({
    queryKey: ["credit-card-bills"],
    queryFn: () => api<CreditCardBill[]>("/email/card-bills"),
  });
  const cardAccounts = (accounts.data || []).filter(
    (account) => account.account_type === "credit_card" && account.nature === "liability",
  );
  const settingsQueries: [string, { isError: boolean; refetch: () => unknown }][] = [
    ["自動分類", rules], ["分類選項", categories], ["交易所連線", binanceConnections],
    ["背景同步", automationStatus], ["帳戶", accounts], ["信用卡規則", emailRules],
    ["信用卡帳單", cardBills], ["匯率", fxRates],
  ];
  const failedQueries = settingsQueries.filter(([, query]) => query.isError);
  const paymentAccounts = (accounts.data || []).filter((account) => account.nature === "asset");
  const blockedConnections = (binanceConnections.data || []).filter((item) => {
    const until = utcDate(item.backoff_until);
    return Boolean(until && until.getTime() > Date.now());
  });
  const nextRetryAt = blockedConnections
    .map((item) => utcDate(item.backoff_until))
    .filter((item): item is Date => Boolean(item))
    .sort((left, right) => left.getTime() - right.getTime())[0];
  const filteredRules = (rules.data || []).filter((rule) => {
    const query = ruleSearch.trim().toLocaleLowerCase("zh-TW");
    return !rule.is_default
      && (!query || rule.keyword.toLocaleLowerCase("zh-TW").includes(query) || rule.category_name.toLocaleLowerCase("zh-TW").includes(query))
      && (ruleKindFilter === "all" || rule.transaction_kind === ruleKindFilter);
  });
  const ruleGroups = [
    { key: "custom", label: "我的自動分類", items: filteredRules },
  ].filter((group) => group.items.length > 0);

  const refreshFx = useMutation({
    mutationFn: () => api<{ latest_date: string; errors?: string[] }>("/fx/refresh", { method: "POST" }),
    onSuccess: (result) => {
      invalidateFinanceData(client, ["fx"]);
      const done = `匯率已更新到 ${slashDate(result.latest_date)}`;
      if (result.errors?.length) setMessage(`${done}；${result.errors.join("、")}。`, "warning");
      else setMessage(`${done}。`);
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });
  const connectBinance = useMutation({
    mutationFn: (payload: { account_id: number; api_key: string; api_secret: string }) =>
      api<{ warnings?: string[] }>("/exchanges/binance/connect", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (result) => {
      invalidateFinanceData(client, ["binance-connections","accounts","positions","dashboard","automation-status"]);
      setExchangeSettingsOpen(false);
      const warnings = [...new Set((result.warnings || []).map(friendlyExchangeMessage))];
      setMessage(
        warnings.length
          ? `幣安已連接；${warnings.join("、")}`
          : "幣安已連接，交易所餘額與持倉已同步。",
        warnings.length ? "warning" : "success",
      );
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });
  const syncBinance = useMutation({
    mutationFn: (accountId?: number) =>
      api<ExchangeSyncResult>(
        `/exchanges/sync${accountId ? `?account_id=${accountId}` : ""}`,
        { method: "POST" },
      ),
    onSuccess: (result) => {
      invalidateFinanceData(client, ["binance-connections","accounts","positions","dashboard"]);
      const warnings = [...new Set(
        result.results.flatMap((item) => item.warnings || []).map(friendlyExchangeMessage),
      )];
      const errors = result.errors.map(friendlyExchangeMessage);
      setMessage(
        errors.length
          ? `同步未完成：${errors.join("、")}`
          : warnings.length
            ? `交易所已同步；${warnings.join("、")}`
            : result.updated
              ? `交易所同步完成，更新 ${result.updated} 個帳戶。`
              : "距離上次完整同步未滿一小時，已保留最新資料；行情仍會每 15 分鐘更新。",
        errors.length || warnings.length ? "warning" : "success",
      );
    },
    onError: (error) => showError(`同步未完成：${friendlyExchangeMessage((error as Error).message)}`),
  });
  const disconnectBinance = useMutation({
    mutationFn: (accountId: number) => api(`/exchanges/binance/${accountId}`, { method: "DELETE" }),
    onSuccess: () => {
      invalidateFinanceData(client, ["binance-connections"]);
      setMessage("已停止交易所自動同步；既有持倉資料會保留。");
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });
  const authorizeGmail = useMutation({
    mutationFn: () => api<{ authorization_url: string }>("/email/gmail/authorize", { method: "POST" }),
    onSuccess: ({ authorization_url }) => window.location.assign(authorization_url),
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "目前無法連接 Gmail，請稍後再試。")),
  });
  const disconnectGmail = useMutation({
    mutationFn: () => api("/email/gmail", { method: "DELETE" }),
    onSuccess: () => {
      invalidateFinanceData(client, ["gmail-status"]);
      setMessage("已停止 Gmail 同步；既有交易與帳單紀錄會保留。");
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });
  const syncGmail = useMutation({
    mutationFn: () => api<EmailSyncResult>("/email/gmail/sync", { method: "POST" }),
    onSuccess: (result) => {
      invalidateFinanceData(client, ["gmail-status","credit-card-bills","credit-card-cycles","transactions","accounts","dashboard"]);
      setMessage(
        `郵件同步完成：掃描 ${result.messages_scanned} 封、辨識 ${result.transactions_recognized ?? 0} 筆、新增 ${result.transactions_imported} 筆消費${result.errors.length ? `；${result.errors.length} 封處理失敗` : ""}。`,
        result.errors.length ? "warning" : "success",
      );
    },
    onError: (error) => {
      invalidateFinanceData(client, ["gmail-status"]);
      showError(friendlySettingsMessage((error as Error).message, "郵件同步暫時未完成，系統會在下一次自動更新時重試。"));
    },
  });
  const discoverGmailCards = useMutation({
    mutationFn: () => api<GmailCardDiscovery>("/email/gmail/discover", { method: "POST" }),
    onSuccess: (result) => {
      setGmailCandidates(result.candidates);
      setSelectedGmailCandidate(result.candidates[0]?.key || "");
      if (result.candidates.length) {
        setMessage(`已從郵件標頭找到 ${result.candidates.length} 家信用卡；請確認扣款帳戶。`);
      } else {
        setMessage("近六個月沒有找到支援的信用卡郵件，可以改用郵件截圖快速建立。");
      }
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "目前無法自動尋找信用卡郵件，請稍後再試或上傳郵件截圖。")),
  });
  const quickSetupGmailCard = useMutation({
    mutationFn: (payload: { candidate_key: string; payment_account_id: number; card_last4?: string }) =>
      api<GmailQuickSetupResult>("/email/gmail/quick-setup", {
        method: "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: (result) => {
      invalidateFinanceData(client, ["email-card-rules","gmail-status","credit-card-bills","credit-card-cycles","transactions","accounts","dashboard"]);
      setEmailSettingsOpen(false);
      setManualEmailSetupOpen(false);
      setEditingEmailRule(null);
      setEmailScreenshotAnalysis(null);
      setEmailScreenshotName("");
      setEmailScreenshotProgress(0);
      const imported = result.sync_result.transactions_imported || 0;
      const syncWarning = result.sync_result.errors?.length
        ? "；設定已完成，首次同步尚未成功，系統稍後會自動重試"
        : `，首次同步新增 ${imported} 筆消費`;
      setMessage(
        `${result.rule.name}已完成自動設定${result.account_created ? "，並建立信用卡帳戶" : ""}${syncWarning}。`,
        result.sync_result.errors?.length ? "warning" : "success",
      );
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "目前無法完成信用卡自動記帳設定，請稍後再試。")),
  });
  const saveEmailRule = useMutation({
    mutationFn: ({ ruleId, payload }: { ruleId?: number; payload: Record<string, unknown> }) =>
      api<EmailCardRule>(ruleId ? `/email/card-rules/${ruleId}` : "/email/card-rules", {
        method: ruleId ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      invalidateFinanceData(client, ["email-card-rules","gmail-status","credit-card-cycles"]);
      setEmailSettingsOpen(false);
      setEditingEmailRule(null);
      setMessage("信用卡自動記帳設定已儲存；可以立即同步測試。");
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "目前無法儲存信用卡設定，請檢查必填欄位後再試。")),
  });
  const deactivateEmailRule = useMutation({
    mutationFn: (id: number) => api(`/email/card-rules/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      invalidateFinanceData(client, ["email-card-rules","gmail-status","credit-card-cycles"]);
      setMessage("已停止這張信用卡的郵件自動記帳。");
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });
  const saveRule = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api(editingRuleId ? `/rules/${editingRuleId}` : "/rules", {
        method: editingRuleId ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      }),
    onSuccess: () => {
      invalidateFinanceData(client, ["rules"]);
      setMessage(editingRuleId ? "分類規則已更新。" : "分類規則已儲存。");
      resetRuleForm();
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });
  const deleteRule = useMutation({
    mutationFn: (id: number) => api(`/rules/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateFinanceData(client, ["rules"]),
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });
  const restore = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append("file", file);
      return api<{ ok: boolean }>("/backup/restore", { method: "POST", body });
    },
    onSuccess: () => {
      client.invalidateQueries();
      setMessage("備份已還原，現有財務資料已由備份內容取代。");
    },
    onError: (error) => showError(friendlySettingsMessage((error as Error).message, "操作尚未完成，輸入內容已保留，請稍後再試。")),
  });


  const emailBusy = syncGmail.isPending || quickSetupGmailCard.isPending || discoverGmailCards.isPending;
  useEffect(() => {
    setSyncSeconds(0);
    if (!emailBusy) return;
    const started = Date.now();
    const timer = setInterval(() => setSyncSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => clearInterval(timer);
  }, [emailBusy]);

  async function downloadBackup() {
    setBackupPending(true);
    try {
    const blob = await apiBlob("/backup/export");
    const href = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = href;
    link.download = `finance-backup-${taipeiDateInputValue()}.json`;
    link.click();
    URL.revokeObjectURL(href);
    const backupTime = new Date().toLocaleString("zh-TW", { hour12: false });
    localStorage.setItem("finance:lastBackupAt", backupTime);
    setLastBackupAt(backupTime);
    setMessage("備份檔已下載。");
    } catch (error) { showError(friendlySettingsMessage((error as Error).message, "備份下載失敗，請稍後重試。")); }
    finally { setBackupPending(false); }
  }

  function submitBinance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    connectBinance.mutate({
      account_id: Number(form.get("account_id")),
      api_key: String(form.get("api_key") || ""),
      api_secret: String(form.get("api_secret") || ""),
    });
  }

  function submitRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    saveRule.mutate({
      keyword: ruleKeyword.trim(),
      category_id: Number(ruleCategoryId),
      transaction_kind: ruleTransactionKind,
      priority: 100,
    });
  }

  function resetRuleForm() {
    setEditingRuleId(null);
    setRuleKeyword("");
    setRuleCategoryId("");
    setRuleTransactionKind("expense");
  }

  function editRule(rule: Rule) {
    setEditingRuleId(rule.id);
    setRuleKeyword(rule.keyword);
    setRuleCategoryId(String(rule.category_id));
    setRuleTransactionKind(rule.transaction_kind);
  }

  function changeTheme(nextTheme: AppTheme) {
    if (nextTheme === theme) return;
    withScreenFade(() => {
      setTheme(nextTheme);
      saveTheme(nextTheme);
    });
  }

  function submitEmailRule(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const cardAccountId = Number(form.get("card_account_id"));
    const cardAccount = cardAccounts.find((account) => account.id === cardAccountId);
    saveEmailRule.mutate({
      ruleId: editingEmailRule?.id,
      payload: {
        name: String(form.get("name") || "").trim(),
        owner: cardAccount?.owner || "me",
        card_account_id: cardAccountId,
        payment_account_id: Number(form.get("payment_account_id")),
        sender_pattern: String(form.get("sender_pattern") || "").trim() || null,
        subject_pattern: String(form.get("subject_pattern") || "").trim() || null,
        card_last4: String(form.get("card_last4") || "").trim() || null,
        lookback_days: Number(form.get("lookback_days") || 30),
        closing_day: String(form.get("closing_day") || "").trim() ? Number(form.get("closing_day")) : null,
        payment_due_day: Number(form.get("payment_due_day") || 23),
        auto_pay: form.get("auto_pay") === "on",
        ...(String(form.get("statement_password") || "")
          ? { statement_password: String(form.get("statement_password")) }
          : {}),
      },
    });
  }

  function startEditingEmailRule(rule: EmailCardRule) {
    setEditingEmailRule(rule);
    setManualEmailSetupOpen(true);
    setEmailSettingsOpen(true);
  }

  function startCreatingEmailRule() {
    setEditingEmailRule(null);
    setManualEmailSetupOpen(false);
    setEmailSettingsOpen(true);
  }

  async function readEmailScreenshot(file: File) {
    if (!file.type.startsWith("image/")) {
      showError("請選擇 PNG、JPG 或手機截圖圖片。");
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      showError("圖片超過 15 MB，請先裁切到郵件寄件者與主旨所在區域再上傳。");
      return;
    }

    setEmailScreenshotBusy(true);
    setEmailScreenshotName(file.name);
    setEmailScreenshotAnalysis(null);
    setEmailScreenshotProgress(1);
    setMessage("");
    let worker: Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>> | null = null;
    try {
      const { createWorker, OEM } = await import("tesseract.js");
      worker = await createWorker(["eng", "chi_tra"], OEM.LSTM_ONLY, {
        logger: ({ progress }) => setEmailScreenshotProgress(Math.max(1, Math.round(progress * 90))),
      });
      const result = await worker.recognize(file, { rotateAuto: true });
      const extractedText = result.data.text.trim();
      if (extractedText.length < 5) throw new Error("圖片中的文字太少，請上傳包含寄件者、主旨與銀行名稱的完整郵件截圖。");
      setEmailScreenshotProgress(94);
      const analysis = await api<EmailScreenshotAnalysis>("/email/gmail/screenshot/analyze", {
        method: "POST",
        body: JSON.stringify({ extracted_text: extractedText }),
      });
      setEmailScreenshotAnalysis(analysis);
      setSelectedGmailCandidate(analysis.candidate_key || "");
      setEmailScreenshotProgress(100);
      setMessage(
        analysis.detected
          ? `已從截圖辨識為${analysis.account_name}，確認扣款帳戶後即可建立。`
          : "已讀取截圖，但無法確定銀行；請從清單確認，或換一張有顯示寄件者的截圖。",
      );
    } catch (error) {
      setEmailScreenshotProgress(0);
      showError(`截圖辨識失敗：${(error as Error).message}`);
    } finally {
      await worker?.terminate();
      setEmailScreenshotBusy(false);
      if (emailScreenshotInput.current) emailScreenshotInput.current.value = "";
    }
  }

  useEffect(() => {
    if (quickPaymentAccountId || !paymentAccounts.length) return;
    const preferred = paymentAccounts.find((account) => account.name.includes("生活費"))
      || paymentAccounts.find((account) => account.is_liquid)
      || paymentAccounts[0];
    setQuickPaymentAccountId(String(preferred.id));
  }, [accounts.data, paymentAccounts, quickPaymentAccountId]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const gmailResult = params.get("gmail");
    if (!gmailResult) return;
    setMessage(
      gmailResult === "connected"
        ? "Gmail 已安全連接，正在補抓尚未匯入的信用卡郵件。"
        : "Gmail 連接沒有完成，請再試一次。",
    );
    if (gmailResult === "connected") {
      setEmailSettingsOpen(true);
      syncGmail.mutate();
    }
    window.history.replaceState({}, "", window.location.pathname);
    invalidateFinanceData(client, ["gmail-status"]);
  }, [client]);

  const exchangeSettingsButton = (
    <Button variant={exchangeSettingsOpen ? "secondary" : "ghost"} icon={exchangeSettingsOpen ? <ChevronUp size={19} /> : <KeyRound size={19} />} label={exchangeSettingsOpen ? "收起" : "連接帳戶"} aria-expanded={exchangeSettingsOpen} onClick={() => setExchangeSettingsOpen((value) => !value)} />
  );

  return (
    <>
      <div className="settings-page-header">
        <PageHeader
          eyebrow="偏好與自動化"
          title="設定"
        />
      </div>

      {failedQueries.length > 0 && <div role="alert" className="mb-3 rounded-xl bg-amber-50 px-4 py-2.5 text-sm text-amber-900"><span className="flex items-center gap-2"><AlertCircle size={18} aria-hidden="true" />{failedQueries.map(([name]) => name).join("、")}<span className="sr-only">部分設定暫時無法更新。這不代表設定被刪除；已有內容會保留。</span><Button variant="ghost" icon={<RotateCcw size={18} />} label="重新載入設定" onClick={() => failedQueries.forEach(([, query]) => query.refetch())} /></span></div>}
      {message && (
        <Appear motion="grow" role={messageTone === "error" ? "alert" : "status"} className={cn("mobile-sticky-banner sticky top-20 z-30 mb-6 flex items-center justify-between rounded-xl border px-4 py-3 text-sm shadow-sm lg:top-4", messageTone === "error" ? "border-red-200 bg-red-50 text-red-800" : messageTone === "warning" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-emerald-200 bg-emerald-50 text-emerald-800")}>
          <span className="flex items-center gap-2">{messageTone === "success" ? <Check size={16} /> : <CircleAlert size={16} />} {message}</span>
          <button aria-label="關閉提示" onClick={() => setMessage("")}>×</button>
        </Appear>
      )}

      <p className="sr-only">常用設定</p>

      <MobileSettingsSection
        id="appearance"
        icon={theme === "dark" ? <Moon size={18} /> : <Sun size={18} />}
        title="外觀模式"
        status={theme === "dark" ? "深色" : "淺色"}
      >
      <Card className="settings-detail-card mb-6 p-6">
          <div className="grid grid-cols-2 gap-2 rounded-2xl bg-slate-50 p-1.5 sm:max-w-xs" role="group" aria-label="外觀模式">
            <button
              type="button"
              aria-pressed={theme === "light"}
              className={cn(
                "flex h-11 min-w-16 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition",
                theme === "light"
                  ? "bg-white text-ink shadow-sm ring-1 ring-slate-200"
                  : "text-slate-500 hover:bg-white/70 hover:text-slate-800",
              )}
              aria-label="淺色"
              onClick={() => changeTheme("light")}
            >
              <Sun size={19} aria-hidden="true" />
            </button>
            <button
              type="button"
              aria-pressed={theme === "dark"}
              className={cn(
                "flex h-11 min-w-16 items-center justify-center gap-2 rounded-xl px-4 text-sm font-semibold transition",
                theme === "dark"
                  ? "bg-accent text-white shadow-sm"
                  : "text-slate-500 hover:bg-white/70 hover:text-slate-800",
              )}
              aria-label="深色"
              onClick={() => changeTheme("dark")}
            >
              <Moon size={19} aria-hidden="true" />
            </button>
          </div>
      </Card>
      </MobileSettingsSection>

      {passkeys && (
        <MobileSettingsSection
          id="passkey"
          icon={<ScanFace size={18} />}
          title="Face ID 登入"
          status={passkeys.items.length ? "已啟用" : undefined}
        >
          <PasskeySettings {...passkeys} notify={setMessage} />
        </MobileSettingsSection>
      )}

      <MobileSettingsSection
        id="app-lock"
        icon={<ShieldCheck size={18} />}
        title="自動上鎖與防窺"
        status={
          authRequired
            ? autoLockStatusLabel(lockSettings.autoLockSeconds)
            : lockSettings.privacyShield
              ? "防窺開啟"
              : "關閉"
        }
      >
        <AppLockSettings authRequired={authRequired} notify={setMessage} />
      </MobileSettingsSection>

      <div className="settings-primary-grid grid items-start gap-x-6 xl:grid-cols-[1.05fr_.95fr]">
        <MobileSettingsSection
          id="backup"
          icon={<Database size={18} />}
          title="資料備份"
          status={lastBackupAt ? "已備份" : "尚未備份"}
        >
        <Card className="settings-detail-card p-6">
          <p className="sr-only">匯出帳戶、交易、投資與分類；連線密碼不會匯出。</p>
          <InfoRow title={lastBackupAt ? "上次匯出" : "尚未匯出"} note={lastBackupAt || undefined}>
              <Button icon={<Download size={20} className={backupPending ? "animate-pulse" : ""} />} label={backupPending ? "正在準備備份…" : "匯出備份"} onClick={downloadBackup} disabled={backupPending} />
              <Button
                variant="secondary"
                icon={<Upload size={20} />}
                label="還原備份"
                onClick={() => {
                  if (window.confirm("還原會取代目前財務資料。請先確認已匯出最新備份。")) restoreInput.current?.click();
                }}
              />
              <input
                ref={restoreInput}
                type="file"
                accept=".json,application/json"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) restore.mutate(file);
                  event.target.value = "";
                }}
              />
          </InfoRow>
          {restore.isError && (
            <p className="mt-4 text-sm text-red-600">
              {friendlySettingsMessage((restore.error as Error).message, "無法還原這份備份，請確認檔案是否由財務居匯出。")}
            </p>
          )}
        </Card>
        </MobileSettingsSection>

        <MobileSettingsSection
          id="market"
          icon={<RefreshCw size={18} />}
          title="匯率"
          status={fxStatus}
        >
        <Card className="settings-detail-card p-6">
          <InfoRow
            title={usdRate ? `1 美元 = ${usdRate.rate_to_twd.toFixed(3)} 台幣` : fxStatus}
            note={usdRate && `${slashDate(usdRate.rate_date)} · ${FX_SOURCE_LABELS[usdRate.source] ?? usdRate.source}`}
          >
            <Button variant="secondary" icon={<RefreshCw size={19} className={refreshFx.isPending ? "animate-spin" : ""} />} label="更新匯率" onClick={() => refreshFx.mutate()} disabled={refreshFx.isPending} />
          </InfoRow>
        </Card>
        </MobileSettingsSection>
      </div>

      <MobileSettingsSection
        id="exchange"
        icon={<Bitcoin size={18} />}
        title="交易所同步"
        status={binanceConnections.isError ? "載入失敗" : binanceConnections.isPending ? "載入中" : binanceConnections.data?.some((item) => item.connected) ? automationSync.needsAttention ? automationSync.label : "已連接" : "未連接"}
        warning={binanceConnections.isError || Boolean(binanceConnections.data?.some((item) => item.connected) && automationSync.needsAttention)}
      >
      <Card className="settings-detail-card mt-6 p-6">
        <div className="divide-y divide-slate-100">
          {binanceConnections.data?.filter((item) => item.connected).map((item, index) => (
            <InfoRow
              key={item.account_id}
              className="py-2 first:pt-0 last:pb-0"
              title={item.account_name}
              note={<>
                {item.owner_label} · {item.last_sync_at ? `上次同步 ${shortTime(item.last_sync_at)}` : "尚未同步"}
                {/* Costs are read less often; only worth a word when they fell behind. */}
                {item.last_sync_at && costIsOld(item) && <span className="text-amber-700"> · 成本{item.last_cost_sync_at ? `停在 ${shortTime(item.last_cost_sync_at)}` : "尚未更新"}</span>}
              </>}
            >
              <Button
                variant="secondary"
                icon={<RefreshCw size={18} className={syncBinance.isPending ? "animate-spin" : ""} />}
                label={(utcDate(item.backoff_until)?.getTime() || 0) > Date.now() ? "立即同步（幣安暫時限制請求，請等待系統自動重試）" : "立即同步"}
                onClick={() => syncBinance.mutate(item.account_id)}
                disabled={syncBinance.isPending || (utcDate(item.backoff_until)?.getTime() || 0) > Date.now()}
              />
              {index === 0 && exchangeSettingsButton}
              <Button
                variant="ghost"
                icon={<Unplug size={18} />}
                label="停止同步"
                className="text-red-600 hover:bg-red-50"
                onClick={() => {
                  if (window.confirm("停止同步後會保留目前帳戶與持倉資料，確定要停止嗎？")) disconnectBinance.mutate(item.account_id);
                }}
                disabled={disconnectBinance.isPending}
              />
            </InfoRow>
          ))}
          {!binanceConnections.data?.some((item) => item.connected) && (
            <InfoRow title={binanceConnections.isError ? "無法確認連線狀態" : binanceConnections.isPending ? "載入中" : "尚未連接"}>{exchangeSettingsButton}</InfoRow>
          )}
        </div>
        {binanceConnections.data?.some((item) => item.connected) && (automationSync.needsAttention || automationStatus.data?.last_error || nextRetryAt) && (
          <div className="mt-2 space-y-1.5 text-xs leading-5 text-amber-700">
            {automationSync.needsAttention && (
              <p className="flex flex-wrap items-center gap-2"><Badge tone={automationSync.tone}>{automationSync.label}</Badge>{automationCompletedAt !== null && `最近完成 ${shortTime(new Date(automationCompletedAt))}`}<span className="sr-only">{automationSync.description}</span></p>
            )}
            {automationStatus.data?.last_error && <p>{friendlyExchangeMessage(automationStatus.data.last_error)}</p>}
            {nextRetryAt && <p>幣安暫時限制請求，{shortTime(nextRetryAt)} 後自動重試</p>}
          </div>
        )}

        {exchangeSettingsOpen && (
          <Appear motion="grow" className="mt-3">
          <form className="space-y-3" onSubmit={submitBinance}>
            <div className="grid gap-3 lg:grid-cols-3">
              <FormStep number={1} title="同步到哪個帳戶？">
                <Select name="account_id" required>
                  <option value="">選擇交易所帳戶</option>
                  {binanceConnections.data?.map((item) => (
                    <option key={item.account_id} value={item.account_id}>
                      {item.account_name}（{item.owner_label}）{item.connected ? "－已連接" : ""}
                    </option>
                  ))}
                </Select>
              </FormStep>
              <FormStep number={2} title="貼上唯讀金鑰" tone="blue">
                <Input name="api_key" type="password" autoComplete="off" placeholder="從幣安複製第一組金鑰" required />
              </FormStep>
              <FormStep number={3} title="貼上安全密鑰" tone="purple">
                <Input name="api_secret" type="password" autoComplete="off" placeholder="從幣安複製安全密鑰" required />
              </FormStep>
            </div>
            <div className="flex items-center justify-between gap-3">
              <p className="text-xs leading-5 text-amber-700">只用唯讀金鑰，並關閉交易與提領權限。</p>
              <Button type="submit" icon={<Check size={22} />} className="size-12" busy={connectBinance.isPending} label={connectBinance.isPending ? "驗證並同步中…" : "安全連接並同步"} disabled={connectBinance.isPending || !binanceConnections.data?.length} />
            </div>
            {connectBinance.isError && (
              <p className="text-sm text-red-600">
                {friendlySettingsMessage((connectBinance.error as Error).message, "目前無法連接投資帳戶，請確認唯讀金鑰後再試。")}
              </p>
            )}
            {!binanceConnections.data?.length && (
              <p className="text-sm text-amber-700">請先到帳戶頁新增「加密貨幣交易所」帳戶。</p>
            )}
          </form>
          </Appear>
        )}
      </Card>
      </MobileSettingsSection>

      <MobileSettingsSection
        id="email"
        icon={<Mail size={18} />}
        title="信用卡自動記帳"
        status={gmail.isError ? "載入失敗" : gmail.data?.reconnect_required ? "需要重新連接" : gmail.data?.paused_rules ? "帳戶已封存" : gmail.data?.issues?.length ? "有郵件待處理" : gmail.data?.connected ? automationSync.needsAttention ? automationSync.label : "已連接" : "未連接"}
        warning={gmail.isError || Boolean(gmail.data?.reconnect_required || gmail.data?.paused_rules || gmail.data?.issues?.length || (gmail.data?.connected && automationSync.needsAttention))}
      >
      <Card className="settings-detail-card mt-6 p-6">
        <InfoRow
          title={gmail.isError ? "無法確認連線狀態" : gmail.isPending ? "載入中" : gmail.data?.connected || gmail.data?.reconnect_required ? gmail.data.email || "Gmail" : "尚未連接 Gmail"}
          note={gmail.data?.reconnect_required
            ? "授權已到期，重新連接後會自動補抓漏掉的郵件"
            : gmail.data?.connected
              ? [
                gmail.data.last_sync_at ? `上次同步 ${shortTime(gmail.data.last_sync_at)}` : "尚未同步",
                gmail.data.latest_transaction_date && `最新消費 ${slashDate(gmail.data.latest_transaction_date.slice(5)).replace(/^0/, "").replace("/0", "/")}`,
              ].filter(Boolean).join(" · ")
              : undefined}
          warning={gmail.data?.reconnect_required}
        >
            {gmail.data?.connected && !gmail.data.reconnect_required ? (
              <>
                <Button
                  variant="secondary"
                  icon={<RefreshCw size={19} className={syncGmail.isPending ? "animate-spin" : ""} />}
                  label={syncGmail.isPending ? "同步中…" : "立即同步"}
                  onClick={() => syncGmail.mutate()}
                  disabled={syncGmail.isPending || !emailRules.data?.some((rule) => rule.active && !rule.paused_reason)}
                />
                <Button
                  variant={emailSettingsOpen ? "secondary" : "ghost"}
                  icon={emailSettingsOpen ? <ChevronUp size={19} /> : <Plus size={20} />}
                  label={emailSettingsOpen ? "收起設定" : "新增信用卡"}
                  aria-expanded={emailSettingsOpen}
                  onClick={() => {
                    if (emailSettingsOpen) {
                      setEmailSettingsOpen(false);
                      setEditingEmailRule(null);
                      setManualEmailSetupOpen(false);
                    } else {
                      startCreatingEmailRule();
                    }
                  }}
                />
              </>
            ) : (
              <Button
                icon={<Mail size={20} />}
                label={authorizeGmail.isPending ? "正在前往 Google…" : gmail.data?.reconnect_required ? "重新連接 Gmail" : "連接 Gmail"}
                busy={authorizeGmail.isPending}
                onClick={() => authorizeGmail.mutate()}
                disabled={authorizeGmail.isPending || !gmail.data?.configured}
              />
            )}
            {gmail.data?.connected && (
              <Button
                variant="ghost"
                icon={<Unplug size={18} />}
                label="停止 Gmail 連接"
                className="text-red-600 hover:bg-red-50"
                onClick={() => {
                  if (window.confirm("停止 Gmail 連接嗎？既有交易、自動分類與帳單會保留。")) disconnectGmail.mutate();
                }}
                disabled={disconnectGmail.isPending}
              />
            )}
        </InfoRow>

        {gmail.isError && <div role="alert" className="mt-2 flex items-center gap-2 text-sm text-red-700"><AlertCircle size={18} aria-label="無法確認 Gmail 狀態，請重新載入。" /><Button variant="ghost" icon={<RotateCcw size={18} />} label="重試" onClick={() => gmail.refetch()} /></div>}
        {!gmail.isLoading && !gmail.isError && !gmail.data?.configured && (
          <p className="mt-2 text-xs text-amber-700">目前無法連接 Gmail，請稍後再試。</p>
        )}
        {emailBusy && <p role="status" aria-live="polite" className="mt-2 text-xs text-slate-500">正在讀取郵件… {syncSeconds} 秒</p>}
        {gmail.data?.connected && automationSync.needsAttention && (
          <p className="mt-2 text-xs text-amber-700"><Badge tone={automationSync.tone}>{automationSync.label}</Badge><span className="sr-only">{automationSync.description}</span></p>
        )}
        {gmail.data?.last_error && !gmail.data.reconnect_required && <p className="mt-2 text-xs leading-5 text-amber-700">最近一次同步遇到問題，下次更新時會自動重試。</p>}
        {!!gmail.data?.issues?.length && <details className="group mt-2 border-t border-slate-100">
          <summary aria-label={`需要處理的郵件（${gmail.data.issues.length}，最多顯示最近 20 封）`} className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold text-amber-800"><AlertCircle size={18} aria-hidden="true" /><Mail size={17} aria-hidden="true" />{gmail.data.issues.length}<ChevronDown size={16} aria-hidden="true" className="ml-auto text-slate-400 transition group-open:rotate-180" /></summary>
          <div className="divide-y divide-slate-100 pb-2">{gmail.data.issues.map((issue) => (
            <InfoRow key={issue.id} className="py-1.5" title={issue.subject} note={[issue.message_date?.slice(0, 10), issue.reason].filter(Boolean).join(" · ")}>
              {issue.action === "password" ? <Button variant="ghost" icon={<KeyRound size={18} />} label="補上帳單密碼" onClick={() => { const rule = emailRules.data?.find((item) => item.id === issue.rule_id); if (rule) startEditingEmailRule(rule); }} /> : <Button variant="ghost" icon={<RefreshCw size={18} />} label="重新同步" disabled={syncGmail.isPending} onClick={() => syncGmail.mutate()} />}
            </InfoRow>
          ))}</div>
        </details>}

        {gmail.data?.connected && emailSettingsOpen && !editingEmailRule && !manualEmailSetupOpen && (
          <Appear motion="grow" className="mt-2 border-t border-slate-100 pt-2">
            <InfoRow className="py-1" title="用郵件截圖新增"><span className="sr-only">截圖只在這台裝置辨識文字，不會上傳圖片。</span>
              <input
                ref={emailScreenshotInput}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/heic,image/heif"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void readEmailScreenshot(file);
                }}
              />
              <Button
                type="button"
                icon={<ImageUp size={20} className={emailScreenshotBusy ? "animate-pulse" : ""} />}
                label={emailScreenshotBusy ? "正在讀取截圖…" : "選擇郵件截圖"}
                onClick={() => emailScreenshotInput.current?.click()}
                disabled={emailScreenshotBusy || quickSetupGmailCard.isPending}
              />
            </InfoRow>

            {emailScreenshotBusy && (
              <div className="py-2">
                <div className="flex items-center justify-between gap-3 text-sm text-slate-600">
                  <span>{emailScreenshotName || "郵件截圖"}</span>
                  <span className="font-semibold text-ink">{emailScreenshotProgress}%</span>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100">
                  <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${emailScreenshotProgress}%` }} />
                </div>
              </div>
            )}

            {!emailScreenshotBusy && emailScreenshotAnalysis && (
              <div className="grid gap-3 py-2 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-slate-700">辨識到哪張信用卡？</span>
                  <Select
                    value={selectedGmailCandidate}
                    onChange={(event) => setSelectedGmailCandidate(event.target.value)}
                  >
                    <option value="">請確認銀行</option>
                    {SUPPORTED_CARD_PROVIDERS.map((provider) => (
                      <option key={provider.key} value={provider.key}>{provider.label}</option>
                    ))}
                  </Select>
                  <span className={cn("mt-2 block truncate text-xs", emailScreenshotAnalysis.detected ? "text-emerald-700" : "text-amber-700")}>
                    {emailScreenshotAnalysis.detected
                      ? `${emailScreenshotAnalysis.confidence === "high" ? "高可信度" : "請再確認"}${emailScreenshotAnalysis.card_last4 ? ` · 卡號末四碼 ${emailScreenshotAnalysis.card_last4}` : ""}`
                      : "圖片未顯示清楚的銀行名稱，請手動確認"}
                  </span>
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-slate-700">帳單從哪個帳戶扣款？</span>
                  <Select
                    value={quickPaymentAccountId}
                    onChange={(event) => setQuickPaymentAccountId(event.target.value)}
                  >
                    <option value="">選擇扣款帳戶</option>
                    {paymentAccounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                    ))}
                  </Select>
                </label>
                <Button
                  type="button"
                  icon={<Check size={22} />}
                  className="size-12"
                  busy={quickSetupGmailCard.isPending}
                  label={quickSetupGmailCard.isPending ? "建立並同步中…" : "確認並建立"}
                  disabled={quickSetupGmailCard.isPending || !selectedGmailCandidate || !quickPaymentAccountId}
                  onClick={() => quickSetupGmailCard.mutate({
                    candidate_key: selectedGmailCandidate,
                    payment_account_id: Number(quickPaymentAccountId),
                    ...(emailScreenshotAnalysis.card_last4 ? { card_last4: emailScreenshotAnalysis.card_last4 } : {}),
                  })}
                />
              </div>
            )}

            <InfoRow className="py-1" title="從 Gmail 尋找">
              <Button
                type="button"
                variant="secondary"
                icon={<Search size={20} className={discoverGmailCards.isPending ? "animate-pulse" : ""} />}
                label={discoverGmailCards.isPending ? "正在安全偵測…" : gmailCandidates.length ? "重新偵測 Gmail" : "自動偵測 Gmail"}
                onClick={() => discoverGmailCards.mutate()}
                disabled={discoverGmailCards.isPending}
              />
            </InfoRow>

            {!discoverGmailCards.isPending && gmailCandidates.length > 0 && !emailScreenshotAnalysis && (
              <div className="grid gap-3 py-2 lg:grid-cols-[1fr_1fr_auto] lg:items-end">
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-slate-700">偵測到的信用卡</span>
                  <Select value={selectedGmailCandidate} onChange={(event) => setSelectedGmailCandidate(event.target.value)}>
                    {gmailCandidates.map((candidate) => (
                      <option key={candidate.key} value={candidate.key}>{candidate.account_name}（找到 {candidate.matched_messages} 封）</option>
                    ))}
                  </Select>
                  <span className="mt-2 block truncate text-xs text-slate-400">
                    {gmailCandidates.find((item) => item.key === selectedGmailCandidate)?.sample_subject || "已確認銀行寄件者"}
                  </span>
                </label>
                <label className="block">
                  <span className="mb-2 block text-sm font-semibold text-slate-700">帳單從哪個帳戶扣款？</span>
                  <Select value={quickPaymentAccountId} onChange={(event) => setQuickPaymentAccountId(event.target.value)}>
                    <option value="">選擇扣款帳戶</option>
                    {paymentAccounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                    ))}
                  </Select>
                </label>
                <Button
                  type="button"
                  icon={<Check size={22} />}
                  className="size-12"
                  busy={quickSetupGmailCard.isPending}
                  label={quickSetupGmailCard.isPending ? "建立並同步中…" : "確認並開始同步"}
                  disabled={quickSetupGmailCard.isPending || !selectedGmailCandidate || !quickPaymentAccountId}
                  onClick={() => quickSetupGmailCard.mutate({
                    candidate_key: selectedGmailCandidate,
                    payment_account_id: Number(quickPaymentAccountId),
                  })}
                />
              </div>
            )}

            {!discoverGmailCards.isPending && discoverGmailCards.isSuccess && !gmailCandidates.length && (
              <p className="text-xs text-amber-700">沒有找到信用卡通知，可以改用郵件截圖。</p>
            )}
          </Appear>
        )}

        {gmail.data?.connected && emailSettingsOpen && (editingEmailRule || manualEmailSetupOpen) && (
          <Appear motion="grow" key={editingEmailRule?.id || "new-email-rule"} className="mt-2 border-t border-slate-100 pt-2">
          <form className="space-y-4" onSubmit={submitEmailRule}>
            {editingEmailRule && (
              <div className="flex items-center justify-between text-sm font-semibold text-slate-800">
                <span>編輯「{editingEmailRule.name}」</span>
                <button
                  type="button"
                  aria-label="取消"
                  className="grid size-9 place-items-center rounded-full font-semibold"
                  onClick={startCreatingEmailRule}
                >
                  <X size={18} aria-hidden="true" />
                </button>
              </div>
            )}
            <input type="hidden" name="sender_pattern" value={editingEmailRule?.sender_pattern || ""} />
            <input type="hidden" name="subject_pattern" value={editingEmailRule?.subject_pattern || ""} />
            <input type="hidden" name="card_last4" value={editingEmailRule?.card_last4 || ""} />
            <input type="hidden" name="lookback_days" value={editingEmailRule?.lookback_days || 90} />
            <div className="grid gap-3 lg:grid-cols-2">
              <FormStep number={1} title="信用卡">
                <div className="space-y-3">
                  <Input name="name" defaultValue={editingEmailRule?.name || ""} placeholder="例如：國泰信用卡" required />
                  <Select name="card_account_id" defaultValue={editingEmailRule ? String(editingEmailRule.card_account_id) : ""} required>
                    <option value="">選擇信用卡帳戶</option>
                    {cardAccounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                    ))}
                  </Select>
                </div>
              </FormStep>
              <FormStep number={2} title="繳款設定" tone="blue">
                <div className="space-y-3">
                  <Select name="payment_account_id" defaultValue={editingEmailRule ? String(editingEmailRule.payment_account_id) : ""} required>
                    <option value="">選擇扣款帳戶</option>
                    {paymentAccounts.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                    ))}
                  </Select>
                  <div className="grid grid-cols-2 gap-3">
                  <Field label="每月結帳日">
                    <Input name="closing_day" type="number" min={1} max={31} defaultValue={editingEmailRule?.closing_day || ""} placeholder="可留白" />
                  </Field>
                  <Field label="每月繳款日">
                  <Input
                    name="payment_due_day"
                    type="number"
                    min={1}
                    max={31}
                    defaultValue={editingEmailRule?.payment_due_day || 23}
                    placeholder="每月繳款日"
                  />
                  </Field>
                  </div>
                  <label className="flex items-center gap-3 text-sm text-slate-600">
                    <input name="auto_pay" type="checkbox" defaultChecked={editingEmailRule?.auto_pay ?? true} />
                    <span>繳款日自動記錄扣款</span>
                  </label>
                  <details>
                    <summary aria-label="電子帳單需要密碼？" className="flex min-h-9 cursor-pointer list-none items-center gap-1 text-slate-500"><FileLock2 size={18} aria-hidden="true" /></summary>
                    <Input name="statement_password" type="password" autoComplete="off" className="mt-3" placeholder="輸入電子帳單 PDF 密碼" />
                  </details>
                </div>
              </FormStep>
            </div>
            <div className="flex justify-end">
              <Button type="submit" icon={<Check size={22} />} className="size-12" busy={saveEmailRule.isPending} label={saveEmailRule.isPending ? "儲存中…" : editingEmailRule ? "儲存變更" : "開始自動記帳"} disabled={saveEmailRule.isPending || !cardAccounts.length || !paymentAccounts.length} />
            </div>
            {!cardAccounts.length && (
              <p className="text-sm text-amber-700">請先到帳戶頁建立一個「信用卡」負債帳戶。</p>
            )}
          </form>
          </Appear>
        )}

        {emailRules.data?.some((rule) => rule.active) && (
          <div className="mt-2 divide-y divide-slate-100 border-t border-slate-100">
            {emailRules.data.filter((rule) => rule.active).map((rule) => (
              <InfoRow
                key={rule.id}
                className="py-1.5"
                title={<>{rule.name}{rule.paused_reason ? <PauseCircle size={14} aria-label="已暫停" className="ml-1.5 inline text-amber-700" /> : !rule.auto_pay && <Download size={14} aria-label="只匯入" className="ml-1.5 inline text-slate-500" />}</>}
                note={rule.paused_reason || `${rule.closing_day ? `${rule.closing_day} 日結帳` : "結帳日未確認"} · ${rule.payment_due_day || 23} 日繳款 · ${rule.payment_account_name}`}
                warning={Boolean(rule.paused_reason)}
              >
                {rule.paused_reason && <Link to="/accounts" aria-label="前往帳戶" className="grid size-10 place-items-center rounded-full text-amber-700 hover:bg-amber-50"><ChevronRight size={18} aria-hidden="true" /></Link>}
                <Button variant="ghost" icon={<Pencil size={18} />} label={`編輯設定 ${rule.name || ""}`.trim()} onClick={() => startEditingEmailRule(rule)} />
                <Button
                  variant="ghost"
                  icon={<Unplug size={18} />}
                  label={`停止自動記帳 ${rule.name}`}
                  className="text-red-600 hover:bg-red-50"
                  onClick={() => {
                    if (window.confirm(`停止「${rule.name}」的郵件同步嗎？既有資料會保留。`)) deactivateEmailRule.mutate(rule.id);
                  }}
                />
              </InfoRow>
            ))}
          </div>
        )}

        {cardBills.data?.length ? (
          <details className="group border-t border-slate-100">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm font-semibold text-slate-700">
              <span className="flex items-center gap-2"><ReceiptText size={18} aria-hidden="true" /><span className="sr-only">最近信用卡帳單</span>{cardBills.data.length}</span>
              <ChevronDown size={16} className="shrink-0 text-slate-400 transition group-open:rotate-180" />
            </summary>
            <div className="divide-y divide-slate-100 border-t border-slate-100">
              {cardBills.data.slice(0, 6).map((bill) => (
                <InfoRow
                  key={bill.id}
                  className="py-1.5"
                  title={`${bill.rule_name} · ${money(bill.amount_due, bill.currency)}`}
                  note={bill.last_error ? "還沒辨識完成，稍後會自動重試" : `繳款日 ${bill.due_date} · ${bill.payment_account_name}`}
                  warning={Boolean(bill.last_error)}
                >
                  <Badge tone={bill.status === "paid" ? "green" : bill.status === "pending" ? "blue" : bill.status === "duplicate" ? "slate" : "amber"}>
                    {bill.status === "paid"
                      ? "已記錄扣款"
                      : bill.status === "pending"
                        ? "等待繳款日"
                        : bill.status === "insufficient_funds"
                          ? "餘額不足"
                          : bill.status === "duplicate"
                            ? "已合併"
                            : "需要確認"}
                  </Badge>
                </InfoRow>
              ))}
            </div>
          </details>
        ) : null}

      </Card>
      </MobileSettingsSection>

      <p className="sr-only">其他設定</p>

      <MobileSettingsSection
        id="categories"
        icon={<BookOpen size={18} />}
        title="自動分類"
        status={rules.isError ? "載入失敗" : rules.isPending ? "載入中" : `${rules.data?.filter((rule) => !rule.is_default).length || 0} 項`}
      >
      <Card className="settings-detail-card mt-6 overflow-hidden">
        <div className="px-6 py-5">
          <form className="space-y-2.5" onSubmit={submitRule}>
            <Input value={ruleKeyword} onChange={(event) => setRuleKeyword(event.target.value)} aria-label="店家關鍵字" placeholder="店名，例如：星巴克" required />
            <div className="flex items-center gap-2">
              <div className="w-24 shrink-0">
                <Select value={ruleTransactionKind} onChange={(event) => { setRuleTransactionKind(event.target.value); setRuleCategoryId(""); }} aria-label="交易類型">
                  <option value="expense">支出</option>
                  <option value="income">收入</option>
                </Select>
              </div>
              <div className="min-w-0 flex-1">
                <Select value={ruleCategoryId} onChange={(event) => setRuleCategoryId(event.target.value)} aria-label="分類" required>
                  <option value="">選擇分類</option>
                  {categories.data?.filter((category) => category.kind === ruleTransactionKind).map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}
                </Select>
              </div>
              {editingRuleId && <Button type="button" variant="ghost" icon={<X size={19} />} label="取消修改" onClick={resetRuleForm} />}
              <Button type="submit" icon={editingRuleId ? <Check size={20} /> : <Plus size={20} />} busy={saveRule.isPending} label={editingRuleId ? "儲存修改" : "新增自動分類"} disabled={saveRule.isPending || !ruleKeyword.trim() || !ruleCategoryId} />
            </div>
            {saveRule.isError && (
              <p className="text-sm text-red-600">
                {friendlySettingsMessage((saveRule.error as Error).message, "目前無法儲存自動分類，請稍後再試。")}
              </p>
            )}
          </form>
        </div>
        {rules.data?.some((rule) => !rule.is_default) && <div className="grid grid-cols-[1fr_7.5rem] gap-2 border-t border-slate-100 px-6 py-3">
          <label className="relative block">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={16} />
            <Input className="pl-9" value={ruleSearch} onChange={(event) => setRuleSearch(event.target.value)} placeholder="搜尋店名或分類" aria-label="搜尋自動分類" />
          </label>
          <Select value={ruleKindFilter} onChange={(event) => setRuleKindFilter(event.target.value)} aria-label="依交易類型篩選">
            <option value="all">全部類型</option>
            <option value="expense">支出</option>
            <option value="income">收入</option>
          </Select>
        </div>}
        <div className="max-h-96 overflow-auto">
          {ruleGroups.length ? ruleGroups.map((group) => (
            <section key={group.key} aria-label={group.label} className="divide-y divide-slate-100 border-t border-slate-100">
                {group.items.map((rule) => (
                  <Appear motion="row" key={rule.id} className="px-6 py-1.5">
                    <InfoRow
                      title={`${rule.keyword} → ${rule.category_name}`}
                      note={`${rule.transaction_kind === "income" ? "收入" : "支出"}${rule.account_name ? ` · 只用於 ${rule.account_name}` : ""}`}
                    >
                      <Button variant="ghost" className="size-10" icon={<Pencil size={16} />} label={`編輯規則 ${rule.keyword}`} onClick={() => editRule(rule)} />
                      <Button variant="ghost" className="size-10 hover:bg-red-50 hover:text-red-600" icon={<Trash2 size={16} />} label={`刪除規則 ${rule.keyword}`} onClick={() => deleteRule.mutate(rule.id)} />
                    </InfoRow>
                  </Appear>
                ))}
            </section>
          )) : rules.data?.some((rule) => !rule.is_default) && (
            <p className="border-t border-slate-100 px-6 py-3 text-sm text-slate-400">找不到符合條件的自動分類。</p>
          )}
        </div>
      </Card>
      </MobileSettingsSection>

      <MobileSettingsSection
        id="category-icons"
        icon={<Shapes size={18} />}
        title="分類圖示"
        status={categories.isError ? "載入失敗" : categories.isPending ? "載入中" : `${categories.data?.length || 0} 個分類`}
      >
        <CategoryIconSettings categories={categories.data || []} />
      </MobileSettingsSection>
    </>
  );
}
