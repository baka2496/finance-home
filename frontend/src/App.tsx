import { type ChangeEvent, type FormEvent, lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  ArrowLeftRight,
  ArrowRight,
  BarChart3,
  UserRound,
  Clock,
  HardDrive,
  Camera,
  ChevronLeft,
  Cloud,
  LayoutDashboard,
  LockKeyhole,
  LogOut,
  Menu,
  Moon,
  PieChart,
  Plus,
  RefreshCw,
  ScanFace,
  Settings,
  Sun,
  WalletCards,
  X,
} from "lucide-react";
import { NavLink, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { useIsFetching, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  api,
  ApiError,
  CLOUD_AUTH_EXPECTED,
  clearAuthToken,
  getAuthToken,
  resolveAuthGate,
  savedLoginStillValid,
  setAuthToken,
  type AuthStatus,
} from "./api";
import { invalidateFinanceData, prefetchPrimaryData, prefetchSecondaryData, preloadPageModules } from "./appQueries";
import { useAppLock } from "./appLock";
import { AppLockScreen, PrivacyShieldOverlay } from "./AppLockOverlay";
import { ownerFilterOptions, useOwnerFilter } from "./ownerFilter";
import { pendingTransactions, usePendingTransactions, usePendingUpload } from "./offlineQueue";
import { clearOfflineReference, readOfflineReference, saveOfflineReference } from "./offlineReference";
import { Appear } from "./motion";
import OfflineScreen from "./OfflineScreen";
import {
  askPasskeyQuestion,
  forgetPasskeyHere,
  isStale,
  logInWithPasskey,
  type PasskeyQuestion,
  passkeysSupported,
  usedPasskeyHere,
  wasCancelled,
} from "./passkey";
import PendingUploads from "./PendingUploads";
import { unfinishedDraftKind } from "./QuickTransactionForm";
import type { Account, Category } from "./types";
import { type AppTheme, getStoredTheme, saveTheme } from "./theme";
import { AppLogo, Button, cn, Input, PageActionSlotsContext, Select } from "./ui";
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const AccountsPage = lazy(() => import("./pages/AccountsPage"));
const TransactionsPage = lazy(() => import("./pages/TransactionsPage"));
const InvestmentsPage = lazy(() => import("./pages/InvestmentsPage"));
const AnalysisPage = lazy(() => import("./pages/AnalysisPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));

const primaryNavigation = [
  { to: "/", label: "總覽", icon: LayoutDashboard },
  { to: "/accounts", label: "帳戶", icon: WalletCards },
  { to: "/transactions", label: "交易", icon: ArrowLeftRight },
  { to: "/investments", label: "投資", icon: PieChart },
];

const secondaryNavigation = [
  { to: "/analysis", label: "財務分析", icon: BarChart3 },
  { to: "/settings", label: "設定", icon: Settings },
];

const globalOwnerPaths = new Set(["/", "/accounts", "/transactions", "/investments", "/analysis"]);
const PROFILE_AVATAR_STORAGE_KEY = "finance.profile-avatar";
const AUTH_CHECK_SLOW_MS = 10_000;
const AUTH_CHECK_TIMEOUT_MS = 90_000;
/** No answer after this: offer recording on the phone while the check goes on. */
const OFFLINE_RECORD_MS = 6_000;
const AUTH_CHECK_RETRY_DELAYS_MS = [2_000, 4_000, 8_000, 15_000];
const AUTH_RECOVERY_INTERVAL_MS = 15_000;

function readProfileAvatar() {
  try {
    return localStorage.getItem(PROFILE_AVATAR_STORAGE_KEY) || "";
  } catch {
    return "";
  }
}

function formatSessionExpiration(value: string | null) {
  if (!value) return "未提供";
  const expiration = new Date(value);
  if (Number.isNaN(expiration.getTime())) return "到期時間無法讀取";
  return new Intl.DateTimeFormat("zh-TW", {
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(expiration);
}

function resizeProfileAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    if (!file.type.startsWith("image/")) {
      reject(new Error("請選擇圖片檔"));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("照片讀取失敗"));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("照片格式無法使用"));
      image.onload = () => {
        const maxSize = 512;
        const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.width * scale));
        canvas.height = Math.max(1, Math.round(image.height * scale));
        const context = canvas.getContext("2d");
        if (!context) {
          reject(new Error("照片處理失敗"));
          return;
        }
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL("image/jpeg", 0.86));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

/** The top bar on a computer names pages that have no owner menu there. Phones show the page's own big title. */
function CurrentPageName() {
  const location = useLocation();
  const item = [...primaryNavigation, ...secondaryNavigation].find(({ to }) => to === "/" ? location.pathname === "/" : location.pathname.startsWith(to));
  if (!item) return null;
  return <p className="text-lg font-bold text-ink" aria-hidden="true">{item.label}</p>;
}

function useShowGlobalOwnerFilter() {
  const location = useLocation();
  return globalOwnerPaths.has(location.pathname);
}

function GlobalOwnerSelect({ compact = false }: { compact?: boolean }) {
  const [ownerFilter, setOwnerFilter] = useOwnerFilter();

  return (
    <label className={cn("flex items-center gap-2", compact ? "text-xs" : "text-sm")}>
      <span className="sr-only">目前查看</span>
      <Select
        className={cn(compact ? "h-11 w-20 gap-1" : "h-11 w-32")}
        value={ownerFilter}
        onChange={(event) => setOwnerFilter(event.target.value)}
      >
        {ownerFilterOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </Select>
    </label>
  );
}

function GlobalOwnerBar({ actionsRef }: { actionsRef: (element: HTMLDivElement | null) => void }) {
  const show = useShowGlobalOwnerFilter();

  return (
    <div className="sticky top-0 z-20 hidden h-16 items-center justify-between gap-3 border-b border-slate-200/80 bg-canvas/90 px-10 backdrop-blur lg:flex">
      {show ? <GlobalOwnerSelect /> : <CurrentPageName />}
      {show && <p className="sr-only">會套用到總覽、帳戶、交易、投資持倉與財務分析。</p>}
      <div ref={actionsRef} className="flex items-center gap-2" data-page-actions-slot="desktop" />
    </div>
  );
}

/** The four main pages and + within thumb's reach. Analysis and Settings stay in the ☰ menu. */
function MobileTabBar() {
  const navigate = useNavigate();
  const [home, accounts, transactions, investments] = primaryNavigation;
  return (
    <div className="mobile-tab-bar lg:hidden">
      <nav className="mobile-tab-bar-pages" aria-label="主要頁面">
        {[home, transactions, investments, accounts].map((item) => (
          <NavLink key={item.to} to={item.to} end={item.to === "/"}>
            <item.icon size={22} aria-hidden="true" />
            <span>{item.label}</span>
          </NavLink>
        ))}
      </nav>
      <button
        type="button"
        aria-label="新增交易"
        className="grid size-[58px] place-items-center rounded-full bg-accent text-white shadow-lg transition active:scale-95"
        onClick={() => navigate("/transactions?quick=expense")}
      >
        <Plus size={26} />
      </button>
    </div>
  );
}

function Sidebar({
  compact,
  mobileOpen,
  session,
  onToggle,
  onMobileClose,
  onLockNow,
}: {
  compact: boolean;
  mobileOpen: boolean;
  session: AuthStatus;
  onToggle: () => void;
  onMobileClose: () => void;
  onLockNow: () => void;
}) {
  const [avatar, setAvatar] = useState(readProfileAvatar);
  const [avatarError, setAvatarError] = useState("");
  const avatarInputRef = useRef<HTMLInputElement>(null);

  async function handleAvatarChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    try {
      const nextAvatar = await resizeProfileAvatar(file);
      localStorage.setItem(PROFILE_AVATAR_STORAGE_KEY, nextAvatar);
      setAvatar(nextAvatar);
      setAvatarError("");
    } catch (error) {
      setAvatarError(error instanceof Error ? error.message : "照片無法使用");
    }
  }

  return (
    <>
      {mobileOpen && (
        <Appear
          as="button"
          motion="fade"
          type="button"
          data-no-press
          aria-label="關閉選單"
          className="fixed inset-0 z-30 bg-slate-950/30 backdrop-blur-sm lg:hidden"
          onClick={onMobileClose}
        />
      )}
      <aside
        className={cn(
          "app-sidebar fixed inset-y-0 left-0 z-40 flex flex-col border-r border-slate-200/70 bg-card/85 text-ink backdrop-blur-xl transition-all duration-300",
          compact ? "lg:w-[86px]" : "lg:w-[250px]",
          mobileOpen ? "visible w-[270px] translate-x-0" : "invisible w-[270px] -translate-x-full lg:visible lg:translate-x-0",
        )}
      >
        <div className="flex h-16 items-center gap-3 px-6 lg:h-24">
          <AppLogo className="size-11 shrink-0 rounded-[14px]" />
          {!compact && (
            <div className="min-w-0">
              <div className="text-lg font-bold tracking-wide">財務居</div>
            </div>
          )}
          <button
            className="ml-auto rounded-lg p-2 text-slate-400 hover:bg-slate-100 lg:hidden"
            aria-label="關閉導覽選單"
            onClick={onMobileClose}
          >
            <X size={19} />
          </button>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-3">
          {primaryNavigation.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              onClick={onMobileClose}
              className={({ isActive }) =>
                cn(
                  "group flex h-12 items-center gap-3 rounded-xl px-4 text-sm font-medium transition",
                  isActive
                    ? "bg-accent-soft font-semibold text-accent"
                    : "text-slate-600 hover:bg-slate-100 hover:text-ink",
                  compact && "lg:justify-center lg:px-0",
                )
              }
            >
              <Icon size={19} className="shrink-0" />
              {!compact && <span className="whitespace-nowrap">{label}</span>}
            </NavLink>
          ))}
          <div className="my-3 border-t border-slate-200/70" />
          {secondaryNavigation.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              onClick={onMobileClose}
              className={({ isActive }) =>
                cn(
                  "group flex h-11 items-center gap-3 rounded-xl px-4 text-sm font-medium transition",
                  isActive
                    ? "bg-accent-soft font-semibold text-accent"
                    : "text-slate-600 hover:bg-slate-100 hover:text-ink",
                  compact && "lg:justify-center lg:px-0",
                )
              }
            >
              <Icon size={18} className="shrink-0" />
              {!compact && <span className="whitespace-nowrap">{label}</span>}
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-slate-200/70 p-3">
          <div className={cn("rounded-2xl bg-slate-50 p-3", compact && "lg:hidden")}>
            <input
              ref={avatarInputRef}
              type="file"
              accept="image/*"
              className="sr-only"
              onChange={handleAvatarChange}
              aria-label="選擇大頭照"
            />
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="group relative grid size-11 shrink-0 place-items-center overflow-hidden rounded-full bg-accent-soft text-sm font-bold text-accent ring-2 ring-white transition hover:ring-accent/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                onClick={() => avatarInputRef.current?.click()}
                aria-label="更換大頭照"
                title="更換大頭照"
              >
                {avatar ? <img src={avatar} alt="我的大頭照" className="size-full object-cover" /> : <UserRound size={20} aria-hidden="true" />}
                <span className="absolute inset-0 grid place-items-center bg-slate-950/45 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                  <Camera size={16} />
                </span>
              </button>
              <div className="min-w-0 text-slate-500">
                <p className="flex items-center gap-1.5">
                  {session.data_location === "cloud" ? <Cloud size={16} aria-hidden="true" /> : <HardDrive size={16} aria-hidden="true" />}
                  <span className="sr-only">{session.data_location === "cloud" ? "雲端財務資料" : "本機財務資料"}，{session.required ? "登入狀態：已登入" : session.data_location === "cloud" ? "儲存在雲端" : "儲存在這台電腦"}</span>
                </p>
                {session.required && (
                  <p className="mt-1 flex items-center gap-1 truncate text-xs tabular-nums text-slate-400">
                    <Clock size={12} aria-hidden="true" /><span className="sr-only">工作階段至 </span>{formatSessionExpiration(session.session_expires_at)}
                  </p>
                )}
              </div>
            </div>
            {avatarError && <p role="alert" className="mt-2 text-xs text-amber-700">{avatarError}</p>}
            {session.required && (
              <div className="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  className="flex flex-1 items-center justify-center rounded-full border border-slate-200 py-2 text-slate-600 hover:bg-slate-100"
                  onClick={() => {
                    onMobileClose();
                    onLockNow();
                  }}
                  aria-label="立即上鎖"
                >
                  <LockKeyhole size={17} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  className="flex flex-1 items-center justify-center rounded-full border border-slate-200 py-2 text-slate-600 hover:bg-slate-100"
                  onClick={logOut}
                  aria-label="登出"
                >
                  <LogOut size={17} aria-hidden="true" />
                </button>
              </div>
            )}
          </div>
          <button
            className="mt-2 hidden h-10 w-full items-center justify-center rounded-xl text-slate-400 transition hover:bg-slate-100 hover:text-ink lg:flex"
            onClick={onToggle}
            aria-label="切換側邊欄"
          >
            <ChevronLeft className={cn("transition", compact && "rotate-180")} size={18} />
          </button>
        </div>
      </aside>
    </>
  );
}

/** Leaves nothing readable on this phone, except entries that are not uploaded yet: those must not get lost. */
function logOut() {
  const waiting = pendingTransactions().length;
  if (waiting && !window.confirm(`還有 ${waiting} 筆沒上傳。登出後會留在這支手機，下次登入再上傳。確定登出？`)) return;
  clearOfflineReference();
  clearAuthToken();
}

/** Recording is possible without the server: the account names are here and the login has not run out. */
function canRecordOffline() {
  return Boolean(readOfflineReference()) && (getAuthToken() ? savedLoginStillValid() : !CLOUD_AUTH_EXPECTED);
}

/** Keeps the names the record form needs on this phone. */
function useSavedReference() {
  const accounts = useQuery({ queryKey: ["accounts", "all"], queryFn: () => api<Account[]>("/accounts?owner=all") });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
  useEffect(() => {
    if (Array.isArray(accounts.data) && Array.isArray(categories.data)) saveOfflineReference(accounts.data, categories.data);
  }, [accounts.data, categories.data]);
}

function LoginScreen() {
  const waiting = usePendingTransactions().length;
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  const [serverStatus, setServerStatus] = useState<"waking" | "ready" | "error">("waking");
  // Asked for in advance: iPhones only open Face ID straight from the tap.
  const [question, setQuestion] = useState<PasskeyQuestion | null>(null);
  const [faceFirst] = useState(() => passkeysSupported() && usedPasskeyHere());
  const [faceKnown, setFaceKnown] = useState(faceFirst);
  const [facePending, setFacePending] = useState(false);
  const [theme, setTheme] = useState<AppTheme>(() => getStoredTheme());

  function toggleTheme() {
    const next: AppTheme = theme === "dark" ? "light" : "dark";
    setTheme(next);
    saveTheme(next);
  }

  useEffect(() => {
    if (!passkeysSupported()) return;
    const controller = new AbortController();
    let asked = 0;
    const ask = () => {
      if (document.visibilityState === "hidden" || Date.now() - asked < 4 * 60_000) return;
      asked = Date.now();
      askPasskeyQuestion(controller.signal).then((next) => {
        setQuestion(next);
        setFaceKnown(Boolean(next));
        if (!next) forgetPasskeyHere();
      }).catch(() => { asked = 0; });
    };
    ask();
    const timer = setInterval(ask, 30_000);
    document.addEventListener("visibilitychange", ask);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, []);

  async function submitFace() {
    setFacePending(true);
    setError("");
    try {
      const current = question && !isStale(question) ? question : await askPasskeyQuestion();
      if (!current) throw new Error("還沒有啟用 Face ID，請先用密碼登入");
      setAuthToken(await logInWithPasskey(current));
    } catch (cause) {
      if (wasCancelled(cause)) return;
      // An iPhone and an iPad can share one passkey; logging in on one uses up the
      // question waiting on the other. So a refused question is never tried again.
      setQuestion(null);
      askPasskeyQuestion().then(setQuestion).catch(() => undefined);
      setError(cause instanceof Error && !(cause instanceof DOMException) ? cause.message : "這台裝置無法使用 Face ID，請改用密碼");
    } finally {
      setFacePending(false);
    }
  }

  useEffect(() => {
    const controller = new AbortController();

    void api<{ status: string }>("/health", { signal: controller.signal })
      .then(() => setServerStatus("ready"))
      .catch((cause) => {
        if (cause instanceof DOMException && cause.name === "AbortError") return;
        setServerStatus("error");
      });

    return () => controller.abort();
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await api<{ token: string; session_expires_at: string | null }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setAuthToken(result.token);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "無法登入");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="safe-screen-pad relative grid min-h-screen place-items-center overflow-hidden bg-canvas px-4">
      <div className="absolute inset-0 bg-[url('/finance-home-cover.webp')] bg-cover bg-center opacity-25" />
      <div className="absolute inset-0 bg-gradient-to-b from-canvas/30 via-canvas/65 to-canvas" />
      <div className="relative w-full max-w-md rounded-3xl border border-white/70 bg-card/90 p-7 shadow-2xl backdrop-blur sm:p-9">
        <button
          type="button"
          aria-label={theme === "dark" ? "切換淺色" : "切換深色"}
          title={theme === "dark" ? "切換淺色" : "切換深色"}
          aria-pressed={theme === "dark"}
          onClick={toggleTheme}
          className="absolute right-4 top-4 grid size-10 place-items-center rounded-full border border-slate-200/80 bg-canvas/80 text-ink transition hover:bg-slate-100"
        >
          {theme === "dark" ? <Sun size={18} aria-hidden="true" /> : <Moon size={18} aria-hidden="true" />}
        </button>
        <AppLogo className="mx-auto size-24 rounded-3xl shadow-lg" />
        <div className="mt-5 text-center">
          <h1 className="sr-only">登入財務居</h1>
        </div>
        <div
          aria-live="polite"
          data-server-status={serverStatus}
          className={cn(
            "mx-auto mt-5 flex w-fit items-center gap-2 rounded-full px-3 py-2 text-sm",
            serverStatus === "ready"
              ? "bg-emerald-50 text-emerald-700"
              : serverStatus === "error"
                ? "bg-amber-50 text-amber-700"
                : "bg-slate-100 text-ink",
          )}
        >
          <span
            className={cn(
              "size-2 shrink-0 rounded-full",
              serverStatus === "ready"
                ? "bg-emerald-500"
                : serverStatus === "error"
                  ? "bg-amber-500"
                  : "animate-pulse bg-accent",
            )}
          />
          <Cloud size={17} aria-hidden="true" />
          <span className="sr-only">
            {serverStatus === "ready"
              ? "伺服器已就緒"
              : serverStatus === "error"
                ? "連線較慢"
                : "正在連線"}
          </span>
        </div>
        {waiting > 0 && <p className="mt-3 text-center text-sm text-slate-500">待上傳 {waiting}<span className="sr-only"> 筆，登入後會自動上傳</span></p>}
        {faceKnown && (
          <Button className="mx-auto mt-7 flex size-20" disabled={facePending || pending} busy={facePending}
            icon={<ScanFace size={40} strokeWidth={1.6} />} label="用 Face ID 登入" onClick={() => void submitFace()} />
        )}
        <form className="mt-7 space-y-4" onSubmit={submit}>
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="財務居"
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
          />
          <label className="block space-y-2">
            <span className="sr-only">登入密碼</span>
            <div className="relative">
              <LockKeyhole className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
              <Input
                className="pl-10"
                name="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••"
                autoComplete="current-password"
                autoFocus={!faceFirst}
                required
              />
            </div>
          </label>
          {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">{error}</p>}
          <Button className="mx-auto flex size-14" type="submit" variant={faceKnown ? "secondary" : "primary"} disabled={pending || facePending} busy={pending}
            icon={pending ? <RefreshCw size={22} className="animate-spin" /> : <ArrowRight size={24} />}
            label={pending
              ? serverStatus === "waking"
                ? "伺服器啟動中…"
                : "登入中…"
              : "登入雲端財務居"} />
        </form>
      </div>
    </div>
  );
}

function AuthCheckingScreen({ slow = false }: { slow?: boolean }) {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4">
      <div role="status" aria-live="polite" className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-card px-5 py-4 text-sm text-slate-600">
        <RefreshCw className="animate-spin text-forest" size={18} />
        <span className="sr-only">{slow ? "雲端連線較慢，正在繼續確認…" : "正在確認登入狀態…"}</span>
      </div>
    </div>
  );
}

function AuthUnavailableScreen({ configurationError = false }: { configurationError?: boolean }) {
  return (
    <div className="grid min-h-screen place-items-center bg-canvas px-4">
      <div className="max-w-md rounded-3xl border border-amber-200 bg-card p-7 text-center">
        <LockKeyhole className="mx-auto text-amber-600" size={28} />
        <h1 className="mt-4 font-display text-xl font-semibold tracking-tight text-ink">
          {configurationError ? "登入保護設定不一致" : "暫時無法確認登入狀態"}
        </h1>
        <p className="mt-2 text-sm leading-6 text-slate-500">
          {configurationError
            ? "為了保護財務資料，系統已停止顯示內容。請完成雲端前後端的登入設定後再試。"
            : "目前尚未連上雲端，系統會自動重新檢查。恢復連線後將自動繼續。"}
        </p>
        <Button className="mx-auto mt-5" icon={<RefreshCw size={20} />} label="重新檢查" onClick={() => window.dispatchEvent(new Event("finance:auth-changed"))} />
      </div>
    </div>
  );
}

function PublicInfoPage({ kind }: { kind: "privacy" | "terms" }) {
  const privacy = kind === "privacy";

  return (
    <div className="safe-screen-pad min-h-screen bg-canvas px-4 text-slate-700 sm:px-6">
      <main className="mx-auto max-w-3xl rounded-3xl border border-slate-200 bg-card p-6 sm:p-10">
        <div className="flex items-center gap-3 border-b border-slate-100 pb-6">
          <AppLogo className="size-12 rounded-2xl" />
          <div>
            <p className="text-lg font-bold text-forest">財務居</p>
            <p className="text-sm text-slate-400">Personal Finance</p>
          </div>
        </div>
        <h1 className="mt-8 font-display text-3xl font-semibold tracking-tight text-ink">
          {privacy ? "隱私權政策" : "服務條款"}
        </h1>
        <p className="mt-2 text-sm text-slate-400">最後更新：2026 年 9 月 4 日</p>

        {privacy ? (
          <div className="mt-8 space-y-6 text-sm leading-7">
            <section>
              <h2 className="text-lg font-semibold text-ink">我們會處理哪些資料</h2>
              <p className="mt-2">
                財務居只在你主動使用功能時處理帳戶、交易、投資與固定支出資料。若你連接 Gmail，系統僅依你設定的寄件者或主旨讀取符合條件的郵件，用來辨識信用卡消費與帳單；不會讀取其他郵件內容。
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-ink">資料用途與保存</h2>
              <p className="mt-2">
                資料只用於提供個人財務記錄、提醒與統計，不會販售或提供給廣告商。Gmail 授權憑證與財務資料會受到存取控制保護；你可以隨時在設定中停止 Gmail 連接，或刪除相關記錄。
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-ink">你的選擇</h2>
              <p className="mt-2">
                你可以修改自動辨識規則、停止同步、匯出或刪除資料。財務居不會登入銀行，也不會代你從銀行或信用卡帳戶發起扣款。
              </p>
            </section>
            <p className="border-t border-slate-100 pt-5 text-slate-500">
              隱私問題請聯絡：b0968935235@gmail.com
            </p>
          </div>
        ) : (
          <div className="mt-8 space-y-6 text-sm leading-7">
            <section>
              <h2 className="text-lg font-semibold text-ink">服務內容</h2>
              <p className="mt-2">
                財務居提供個人記帳、帳戶餘額快照、投資持倉與信用卡郵件辨識工具。所有數字僅供個人整理與參考，不構成投資、會計或法律建議。
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-ink">Gmail 連接</h2>
              <p className="mt-2">
                Gmail 連接採唯讀權限，依你設定的規則處理郵件。你可隨時停止連接；服務不會登入銀行、不會替你付款，也不會自動從銀行或信用卡帳戶扣款。
              </p>
            </section>
            <section>
              <h2 className="text-lg font-semibold text-ink">使用責任與變更</h2>
              <p className="mt-2">
                請確認輸入的帳戶、交易與規則正確，並自行保管登入資訊。服務內容可能為維護安全或修正錯誤而調整；重大變更會在服務中提示。
              </p>
            </section>
            <p className="border-t border-slate-100 pt-5 text-slate-500">
              條款問題請聯絡：b0968935235@gmail.com
            </p>
          </div>
        )}
      </main>
    </div>
  );
}

function GlobalQueryProgress() {
  const activeFetches = useIsFetching({ type: "active", predicate: (query) => query.state.data === undefined && !["activity", "gmail-status", "automation-status"].includes(String(query.queryKey[0])) });

  if (!activeFetches) return null;

  return (
    <div
      className="global-query-progress"
      role="progressbar"
      aria-label="正在載入最新資料"
    >
      <div className="global-query-progress-bar" />
      <span className="sr-only">正在載入最新資料…</span>
    </div>
  );
}

/** Each page comes in with a short rise and fade. Keyed by path only: filters in the address do not replay it. */
function Pages({ authRequired }: { authRequired: boolean }) {
  const { pathname } = useLocation();
  return (
    <div key={pathname} className="motion-page">
      <Routes>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/accounts" element={<AccountsPage />} />
        <Route path="/transactions" element={<TransactionsPage />} />
        <Route path="/investments" element={<InvestmentsPage />} />
        <Route path="/analysis" element={<AnalysisPage />} />
        <Route path="/settings" element={<SettingsPage authRequired={authRequired} />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </div>
  );
}

function FinanceApp({ session }: { session: AuthStatus }) {
  const [compact, setCompact] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [mobileActions, setMobileActions] = useState<HTMLDivElement | null>(null);
  const [desktopActions, setDesktopActions] = useState<HTMLDivElement | null>(null);
  const [ownerFilter] = useOwnerFilter();
  const { locked, shielded, lockNow, unlock } = useAppLock(session.required);
  useSavedReference();
  usePendingUpload();
  const queryClient = useQueryClient();
  const lastRevision = useRef<string | undefined>(undefined);
  const activity = useQuery({ queryKey: ["activity"], queryFn: () => api<{ revision: string }>("/activity"), refetchInterval: 60_000, refetchOnWindowFocus: true });
  useEffect(() => {
    if (!activity.data) return;
    if (lastRevision.current !== undefined && lastRevision.current !== activity.data.revision) {
      void invalidateFinanceData(queryClient, ["gmail-status", "automation-status", "email-card-rules"]);
    }
    lastRevision.current = activity.data.revision;
  }, [activity.data, queryClient]);
  const showGlobalOwnerFilter = useShowGlobalOwnerFilter();

  useEffect(() => {
    const moduleTimer = window.setTimeout(() => {
      void preloadPageModules();
    }, 100);
    const primaryTimer = window.setTimeout(() => {
      void prefetchPrimaryData(queryClient, ownerFilter);
    }, 250);
    const secondaryTimer = window.setTimeout(() => {
      void prefetchSecondaryData(queryClient, ownerFilter);
    }, 1_500);

    return () => {
      window.clearTimeout(moduleTimer);
      window.clearTimeout(primaryTimer);
      window.clearTimeout(secondaryTimer);
    };
  }, [ownerFilter, queryClient]);

  useEffect(() => {
    const refreshPrices = () => {
      void api<{ updated: number }>("/market/refresh", { method: "POST" })
        .then((result) => {
          if (!result.updated) return;
          void invalidateFinanceData(queryClient);
        })
        .catch(() => undefined);
    };
    const marketTimer = window.setTimeout(refreshPrices, 800);
    const marketInterval = window.setInterval(refreshPrices, 15 * 60 * 1_000);
    return () => {
      window.clearTimeout(marketTimer);
      window.clearInterval(marketInterval);
    };
  }, [queryClient]);

  return (
    <>
      <div
        aria-hidden={locked || shielded || undefined}
        className={cn("min-h-screen bg-canvas", (locked || shielded) && "pointer-events-none select-none blur-2xl")}
      >
        <GlobalQueryProgress />
        <Sidebar
          compact={compact}
          mobileOpen={mobileOpen}
          session={session}
          onToggle={() => setCompact((value) => !value)}
          onMobileClose={() => setMobileOpen(false)}
          onLockNow={lockNow}
        />
        <div className={cn("transition-all duration-300", compact ? "lg:pl-[86px]" : "lg:pl-[250px]")}>
          <div className="mobile-app-header sticky top-0 z-20 flex items-center gap-2 bg-canvas/90 px-4 backdrop-blur lg:hidden">
            <button
              className="-ml-2.5 grid size-11 shrink-0 place-items-center rounded-xl text-slate-700"
              onClick={() => setMobileOpen(true)}
              aria-label="開啟導覽選單"
            >
              <Menu size={20} />
            </button>
            <div className="ml-auto flex items-center gap-1.5">
              <div ref={setMobileActions} className="flex items-center gap-1.5" data-page-actions-slot="mobile" />
              {showGlobalOwnerFilter && <GlobalOwnerSelect compact />}
              {session.required && (
                <button
                  type="button"
                  className="grid size-11 shrink-0 place-items-center rounded-xl text-slate-600 hover:bg-slate-100 max-[349px]:hidden"
                  onClick={lockNow}
                  aria-label="立即上鎖"
                >
                  <LockKeyhole size={18} aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <GlobalOwnerBar actionsRef={setDesktopActions} />
          <main className="mx-auto min-h-screen max-w-[1600px] px-4 pb-28 pt-5 sm:px-7 lg:px-10 lg:py-8">
            <PendingUploads className="mb-4" />
            <PageActionSlotsContext.Provider value={{ mobile: mobileActions, desktop: desktopActions }}>
            <Suspense
              fallback={
                <div className="space-y-5">
                  <div className="h-20 animate-pulse rounded-2xl bg-slate-200/70" />
                  <div className="h-72 animate-pulse rounded-2xl bg-slate-200/70" />
                </div>
              }
            >
              <Pages authRequired={session.required} />
            </Suspense>
            </PageActionSlotsContext.Provider>
          </main>
        </div>
        <MobileTabBar />
      </div>
      {locked ? (
        <AppLockScreen onUnlock={unlock} onLogOut={logOut} />
      ) : shielded ? (
        <PrivacyShieldOverlay />
      ) : null}
    </>
  );
}

export default function App() {
  const queryClient = useQueryClient();
  const location = useLocation();
  const [authState, setAuthState] = useState<
    "checking" | "authenticated" | "anonymous" | "unavailable" | "configuration-error"
  >(() => CLOUD_AUTH_EXPECTED && !getAuthToken() ? "anonymous" : "checking");
  const [authStatus, setAuthStatus] = useState<AuthStatus | null>(null);
  const [authCheckSlow, setAuthCheckSlow] = useState(false);
  // Stays on while the connection is re-checked, so the record form is not torn down under someone's fingers.
  const [offline, setOffline] = useState(false);
  const [ownerFilter] = useOwnerFilter();
  const navigate = useNavigate();

  useEffect(() => {
    let stopActiveCheck: (() => void) | null = null;

    const syncAuth = () => {
      stopActiveCheck?.();
      setAuthCheckSlow(false);

      // In a cloud deployment, an absent token cannot access financial data.
      // Show the login form immediately while the server may be waking up.
      if (CLOUD_AUTH_EXPECTED && !getAuthToken()) {
        queryClient.clear();
        setAuthStatus(null);
        setAuthState("anonymous");
        return;
      }

      if (navigator.onLine === false) {
        setOffline(true);
        setAuthState("unavailable");
        return;
      }

      let stopped = false;
      let controller: AbortController | null = null;
      const timers = new Set<number>();
      const stop = () => {
        stopped = true;
        controller?.abort();
        timers.forEach((timer) => window.clearTimeout(timer));
        timers.clear();
        if (stopActiveCheck === stop) stopActiveCheck = null;
      };
      const schedule = (callback: () => void, delay: number) => {
        const timer = window.setTimeout(() => {
          timers.delete(timer);
          if (!stopped) callback();
        }, delay);
        timers.add(timer);
      };
      stopActiveCheck = stop;
      setAuthState("checking");
      // A cold cloud server may take longer than the initial status message.
      // Keep one request pending, and give retries the same overall deadline.
      schedule(() => setAuthCheckSlow(true), AUTH_CHECK_SLOW_MS);
      schedule(() => setOffline(true), OFFLINE_RECORD_MS);
      schedule(() => {
        stop();
        setAuthState("unavailable");
      }, AUTH_CHECK_TIMEOUT_MS);

      const check = (retries = 0) => {
        if (stopped) return;
        controller = new AbortController();
        void api<AuthStatus>("/auth/status", { signal: controller.signal })
          .then((result) => {
            if (stopped) return;
            const gate = resolveAuthGate(result, CLOUD_AUTH_EXPECTED);
            stop();
            setAuthStatus(result);
            if (gate !== "authenticated") queryClient.clear();
            setAuthState(gate);
          })
          .catch((cause) => {
            if (stopped) return;
            if (cause instanceof ApiError && cause.status === 401) {
              stop();
              clearAuthToken();
              queryClient.clear();
              setAuthStatus(null);
              setAuthState("anonymous");
              return;
            }
            const transient = cause instanceof TypeError || cause instanceof SyntaxError
              || (cause instanceof ApiError && [408, 500, 502, 503, 504].includes(cause.status));
            if (transient) {
              const retryIndex = Math.min(retries, AUTH_CHECK_RETRY_DELAYS_MS.length - 1);
              schedule(() => check(retries + 1), AUTH_CHECK_RETRY_DELAYS_MS[retryIndex]);
              return;
            }
            stop();
            setAuthState("unavailable");
          });
      };
      check();
    };

    window.addEventListener("finance:auth-changed", syncAuth);
    syncAuth();
    return () => {
      stopActiveCheck?.();
      window.removeEventListener("finance:auth-changed", syncAuth);
    };
  }, [queryClient]);

  useEffect(() => {
    if (authState !== "unavailable") return;
    let lastRecoveryAt = Number.NEGATIVE_INFINITY;
    const retryWhenVisible = () => {
      const now = performance.now();
      if (now - lastRecoveryAt < 1_000) return;
      if (navigator.onLine !== false && document.visibilityState !== "hidden") {
        lastRecoveryAt = now;
        window.dispatchEvent(new Event("finance:auth-changed"));
      }
    };
    const timer = window.setInterval(retryWhenVisible, AUTH_RECOVERY_INTERVAL_MS);
    window.addEventListener("online", retryWhenVisible);
    window.addEventListener("focus", retryWhenVisible);
    document.addEventListener("visibilitychange", retryWhenVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("online", retryWhenVisible);
      window.removeEventListener("focus", retryWhenVisible);
      document.removeEventListener("visibilitychange", retryWhenVisible);
    };
  }, [authState]);

  useEffect(() => {
    if (authState !== "authenticated" || !authStatus?.session_expires_at) return;
    const remaining = new Date(authStatus.session_expires_at).getTime() - Date.now();
    if (!Number.isFinite(remaining) || remaining <= 0) {
      clearAuthToken();
      return;
    }
    const timer = window.setTimeout(
      () => window.dispatchEvent(new Event("finance:auth-changed")),
      Math.min(remaining + 250, 2_000_000_000),
    );
    return () => window.clearTimeout(timer);
  }, [authState, authStatus?.session_expires_at]);

  useEffect(() => {
    if (!offline || authState === "checking" || authState === "unavailable") return;
    setOffline(false);
    // Back online halfway through an entry: open the record form again, the draft is still there.
    const kind = authState === "authenticated" ? unfinishedDraftKind(ownerFilter) : undefined;
    if (kind) navigate(`/transactions?quick=${kind}`);
  }, [authState, navigate, offline, ownerFilter]);

  if (location.pathname === "/privacy" || location.pathname === "/terms") {
    return <PublicInfoPage kind={location.pathname === "/privacy" ? "privacy" : "terms"} />;
  }

  if (offline && (authState === "checking" || authState === "unavailable") && canRecordOffline()) {
    return <OfflineScreen checking={authState === "checking"} />;
  }
  if (authState === "checking") return <AuthCheckingScreen slow={authCheckSlow} />;
  if (authState === "unavailable") return <AuthUnavailableScreen />;
  if (authState === "configuration-error") return <AuthUnavailableScreen configurationError />;
  if (authState === "anonymous") {
    return <LoginScreen />;
  }
  return authStatus ? <FinanceApp session={authStatus} /> : <AuthCheckingScreen />;
}
