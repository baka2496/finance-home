import { FormEvent, type SetStateAction, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowRightLeft,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  FileSpreadsheet,
  ReceiptText,
  Link2,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Upload,
  Download,
  Eye,
  EyeOff,
  FilterX,
  CalendarDays,
  CalendarRange,
  RotateCcw,
  Pencil,
  ArchiveX,
} from "lucide-react";
import { api } from "../api";
import TransactionCategory from "../TransactionCategory";
import TransactionCorrection from "../TransactionCorrection";
import BatchClassification from "../BatchClassification";
import { COMMON_CURRENCIES } from "../currencies";
import { useTransactionScroll } from "../useTransactionScroll";
import { ExpenseIcon, IncomeIcon, RepayIcon } from "../flowIcons";
import { CategoryBadge, useCategoryColors, useCategoryIcons } from "../categoryIcons";
import { type NewTransaction, recordTransaction } from "../offlineQueue";
import { type AccountChoice, accountsFor, readOfflineReference } from "../offlineReference";
import { transactionFromForm } from "../transactionForm";
import QuickTransactionForm, { clearQuickDraft, readRememberedTransactionAccount, rememberTransactionAccount } from "../QuickTransactionForm";
import { invalidateFinanceData } from "../appQueries";
import { readTransactionFilters, saveTransactionFilters, transactionFilterParams, transactionSourceLabel, type TransactionFilters } from "../transactionFilters";
import { taipeiDateInputValue, taipeiMonthInputValue } from "../date";
import { Appear, Swap } from "../motion";
import { useOwnerFilter } from "../ownerFilter";
import type { Account, Category, CsvInspection, Transaction, TransactionPage } from "../types";
import {
  Badge,
  Button,
  Card,
  DateInput,
  Dialog,
  EmptyState,
  Field,
  FormActions,
  FormOptions,
  Input,
  MonthInput,
  PageHeader,
  Select,
  Skeleton,
  money,
} from "../ui";

interface TransferSuggestion {
  from: { id: number; account: string; date: string; description: string; amount: number };
  to: { id: number; account: string; date: string; description: string; amount: number };
}

interface PendingCsvBalance {
  account_id: number;
  account_name: string;
  currency: string;
  count: number;
  balance_change: number;
  current_balance: number;
  balance_after: number;
}

const currentMonth = taipeiMonthInputValue();
const monthLabel = (value: string) => {
  const [year, month] = value.split("-");
  return year && month ? `${year}年${Number(month)}月` : value;
};
const kindLabels: Record<string, string> = {
  income: "收入",
  expense: "支出",
  transfer: "轉帳",
  investment: "投資",
  debt_principal: "貸款本金",
  interest: "利息",
};

type ManualScenario = "income" | "expense" | "transfer" | "loan_payment";

export function categoriesForTransactionKind(categories: Category[], kind: string) {
  if (kind === "income") return categories.filter((category) => category.kind === "income");
  if (kind === "expense") return categories.filter((category) => category.kind === "expense");
  return [];
}

function normalizedAccountMatchText(value: string) {
  return value
    .toLowerCase()
    .replace(/\.[^.]+$/, "")
    .replace(/[\s_\-./\\()（）年月]/g, "");
}

function guessImportAccountId(fileName: string, accounts: Account[], selectedAccountId: string) {
  if (selectedAccountId && accounts.some((account) => String(account.id) === selectedAccountId)) {
    return selectedAccountId;
  }

  const fileText = normalizedAccountMatchText(fileName);
  const ranked = accounts
    .map((account) => {
      const name = normalizedAccountMatchText(account.name);
      const institution = normalizedAccountMatchText(account.institution || "");
      let score = 0;

      if (name.length >= 2 && (fileText.includes(name) || name.includes(fileText))) score += 120;
      if (institution.length >= 2 && fileText.includes(institution)) score += 60;
      if (/信用卡|card/.test(fileText) && account.account_type === "credit_card") score += 35;

      return { id: String(account.id), score };
    })
    .sort((left, right) => right.score - left.score);

  if (!ranked[0] || ranked[0].score < 35 || ranked[0].score === ranked[1]?.score) return "";
  return ranked[0].id;
}

/** What a row shows on its left: the category's own icon, so 餐飲 looks like a fork and knife, not an arrow. */
function TransactionBadge({ transaction, icons, colorOf }: { transaction: Transaction; icons: Map<string, string>; colorOf: (name: string, income?: boolean) => string }) {
  if (transaction.transaction_kind === "transfer") {
    return <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-blue-50 text-blue-600" aria-hidden="true" data-category-icon="transfer"><ArrowRightLeft size={18} /></span>;
  }
  const name = transaction.category_name || "未分類";
  return <CategoryBadge name={name} icon={icons.get(name)} tint={colorOf(name, transaction.base_amount > 0)} />;
}

export default function TransactionsPage() {
  const client = useQueryClient();
  const categoryIcons = useCategoryIcons();
  const categoryColorOf = useCategoryColors();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const [filters, setFilters] = useState(() => readTransactionFilters(searchParams));
  const lastFilterUrl = useRef(searchParams.toString());
  useEffect(() => {
    const url = searchParams.toString();
    if (url !== lastFilterUrl.current) {
      lastFilterUrl.current = url;
      const next = readTransactionFilters(searchParams);
      setFilters(previous => JSON.stringify(previous) === JSON.stringify(next) ? previous : next);
      return;
    }
    const next = transactionFilterParams(filters, searchParams);
    if (next.toString() !== url) {
      lastFilterUrl.current = next.toString();
      setSearchParams(next, { replace: true });
    }
  }, [filters, searchParams, setSearchParams]);
  const { month, account: accountFilter, search, onlyUnclassified, showTransfers, page, excluded } = filters;
  function updateFilter<K extends keyof TransactionFilters>(key: K, next: SetStateAction<TransactionFilters[K]>) {
    setFilters((previous) => ({ ...previous, page: 1, [key]: typeof next === "function" ? (next as (value: TransactionFilters[K]) => TransactionFilters[K])(previous[key]) : next }));
  }
  const setMonth = (value: string) => updateFilter("month", value);
  const setAccountFilter = (value: string) => updateFilter("account", value);
  const setSearch = (value: string) => updateFilter("search", value);
  const setOnlyUnclassified = (value: SetStateAction<boolean>) => updateFilter("onlyUnclassified", value);
  const setShowTransfers = (value: SetStateAction<boolean>) => updateFilter("showTransfers", value);
  function shiftMonth(delta: number) {
    const [year, value] = (month || currentMonth).split("-").map(Number);
    const shifted = new Date(year, value - 1 + delta, 1);
    setMonth(`${shifted.getFullYear()}-${String(shifted.getMonth() + 1).padStart(2, "0")}`);
  }
  const [searchQuery, setSearchQuery] = useState(search);
  useEffect(() => { saveTransactionFilters(filters); }, [filters]);
  useEffect(() => { const timer = setTimeout(() => setSearchQuery(search), 250); return () => clearTimeout(timer); }, [search]);
  const [ownerFilter] = useOwnerFilter();
  const [manualOpen, setManualOpen] = useState(false);
  const [manualScenario, setManualScenario] = useState<ManualScenario | null>(null);
  const [loanPaymentAccountId, setLoanPaymentAccountId] = useState("");
  const [loanAccountId, setLoanAccountId] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [transferOpen, setTransferOpen] = useState(false);
  const [accountTransferOpen, setAccountTransferOpen] = useState(false);
  const [transferFromAccountId, setTransferFromAccountId] = useState("");
  const [transferToAccountId, setTransferToAccountId] = useState("");
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<CsvInspection | null>(null);
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [importResult, setImportResult] = useState<Record<string, unknown> | null>(null);
  const [advancedMappingOpen, setAdvancedMappingOpen] = useState(false);
  const [classificationMessage, setClassificationMessage] = useState("");
  const [correcting, setCorrecting] = useState<Transaction | null>(null);
  const [batchMode, setBatchMode] = useState(false);
  const [advancedFiltersOpen, setAdvancedFiltersOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const listScrollBeforeSave = useRef<number | null>(null);
  useEffect(() => { setSelectedIds([]); }, [month, accountFilter, ownerFilter, searchQuery, page, excluded]);
  useEffect(() => {
    setLoanPaymentAccountId("");
    setLoanAccountId("");
    setTransferFromAccountId("");
    setTransferToAccountId("");
  }, [ownerFilter]);
  const toggleSelected = (id: number) => setSelectedIds((ids) => ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id]);


  useEffect(() => {
    const quickAction = searchParams.get("quick");
    if (!quickAction) return;

    if (quickAction === "expense" || quickAction === "income") {
      setManualScenario(quickAction);
      setLoanAccountId("");

      setManualOpen(true);
    } else if (quickAction === "transfer") {

      setAccountTransferOpen(true);
    } else if (quickAction === "import") {
      setImportOpen(true);
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("quick");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  const accounts = useQuery({
    queryKey: ["accounts", ownerFilter],
    queryFn: () => api<Account[]>(`/accounts?owner=${ownerFilter}`),
  });
  const categories = useQuery({ queryKey: ["categories"], queryFn: () => api<Category[]>("/categories") });
  // The names kept on this phone let the record form open before (or without) an answer from the server.
  const savedReference = useMemo(() => accounts.data && categories.data ? null : readOfflineReference(), [accounts.data, categories.data]);
  const quickAccounts: AccountChoice[] | undefined = accounts.data ?? (savedReference ? accountsFor(ownerFilter, savedReference.accounts) : undefined);
  const filterAccounts = useQuery({
    queryKey: ["accounts", ownerFilter, "including-archived"],
    queryFn: () => api<Account[]>(`/accounts?owner=${ownerFilter}&include_archived=true`),
  });
  const transactions = useQuery({
    queryKey: ["transactions", "page", month, accountFilter, ownerFilter, searchQuery, showTransfers, onlyUnclassified, page, excluded],
    queryFn: () =>
      api<TransactionPage>(
        `/transactions/page?month=${month}&owner=${ownerFilter}&search=${encodeURIComponent(searchQuery)}&page=${page}&show_transfers=${showTransfers}&only_unclassified=${onlyUnclassified}&excluded=${excluded}${accountFilter ? `&account_id=${accountFilter}` : ""}`,
      ),
  });
  const pendingCsvBalances = useQuery({
    queryKey: ["pending-csv-balances", ownerFilter],
    queryFn: () =>
      api<PendingCsvBalance[]>(`/transactions/import-balance/pending?owner=${ownerFilter}`),
  });
  const suggestions = useQuery({
    queryKey: ["transfer-suggestions"],
    queryFn: () => api<TransferSuggestion[]>("/transfers/suggestions"),
    enabled: transferOpen,
  });
  const transferFromAccount = useMemo(
    () => accounts.data?.find((account) => String(account.id) === transferFromAccountId),
    [accounts.data, transferFromAccountId],
  );
  const transferToAccount = useMemo(
    () => accounts.data?.find((account) => String(account.id) === transferToAccountId),
    [accounts.data, transferToAccountId],
  );
  const accountFilterOptions = useMemo(
    () =>
      (filterAccounts.data || []).filter(
        (account) => ownerFilter === "all" || account.owner === ownerFilter,
      ),
    [filterAccounts.data, ownerFilter],
  );
  useEffect(() => {
    if (!accountFilter || !filterAccounts.data) return;
    if (!accountFilterOptions.some((account) => String(account.id) === accountFilter)) {
      setAccountFilter("");
    }
  }, [accountFilter, accountFilterOptions, filterAccounts.data]);
  const paymentAccountOptions = useMemo(
    () => (accounts.data || []).filter((account) => account.nature === "asset"),
    [accounts.data],
  );
  const loanAccountOptions = useMemo(
    () => (accounts.data || []).filter((account) => account.nature === "liability" && account.account_type === "loan"),
    [accounts.data],
  );
  useEffect(() => {
    if (!manualOpen || manualScenario !== "loan_payment") return;
    if (!loanPaymentAccountId && paymentAccountOptions.length) {
      const recent = readRememberedTransactionAccount(ownerFilter, "loan_payment:payment");
      setLoanPaymentAccountId(String(paymentAccountOptions.find((account) => String(account.id) === recent)?.id || paymentAccountOptions[0].id));
    }
    if (!loanAccountId && loanAccountOptions.length) {
      const recent = readRememberedTransactionAccount(ownerFilter, "loan_payment:loan");
      setLoanAccountId(String(loanAccountOptions.find((account) => String(account.id) === recent)?.id || loanAccountOptions[0].id));
    }
  }, [loanAccountId, loanAccountOptions, loanPaymentAccountId, manualOpen, manualScenario, ownerFilter, paymentAccountOptions]);
  useEffect(() => {
    if (!accountTransferOpen || !accounts.data?.length) return;
    const recentFrom = readRememberedTransactionAccount(ownerFilter, "transfer:from");
    const nextFrom = transferFromAccountId || String(accounts.data.find((account) => String(account.id) === recentFrom)?.id || accounts.data[0].id);
    if (!transferFromAccountId) setTransferFromAccountId(nextFrom);
    if (!transferToAccountId) {
      const recentTo = readRememberedTransactionAccount(ownerFilter, "transfer:to");
      const target = accounts.data.find((account) => String(account.id) === recentTo && String(account.id) !== nextFrom)
        || accounts.data.find((account) => String(account.id) !== nextFrom);
      if (target) setTransferToAccountId(String(target.id));
    }
  }, [accountTransferOpen, accounts.data, ownerFilter, transferFromAccountId, transferToAccountId]);

  const filteredTransactions = transactions.data?.items || [];
  const listScope = JSON.stringify([ownerFilter, month, accountFilter, searchQuery, page, onlyUnclassified, showTransfers, excluded]);
  useTransactionScroll(listScope, Boolean(transactions.data));
  const importMappingReady = Boolean(
    mapping.date && mapping.description && (mapping.amount || mapping.debit || mapping.credit),
  );
  const selectedImportAccount = useMemo(
    () => accounts.data?.find((account) => String(account.id) === String(mapping.account_id)),
    [accounts.data, mapping.account_id],
  );
  const unclassifiedCount = excluded ? 0 : transactions.data?.unclassified_count || 0;
  const transferCount = transactions.data?.transfer_count || 0;
  const activeAdvancedFilterCount = Number(Boolean(onlyUnclassified)) + Number(Boolean(showTransfers)) + Number(Boolean(excluded));

  function captureListScroll() {
    listScrollBeforeSave.current = window.scrollY;
  }

  function restoreListScroll() {
    const top = listScrollBeforeSave.current;
    listScrollBeforeSave.current = null;
    if (top === null) return;
    const restore = () => window.scrollTo({ top, behavior: "instant" });
    if (typeof window.requestAnimationFrame === "function") window.requestAnimationFrame(restore);
    else window.setTimeout(restore, 0);
  }

  const createTransaction = useMutation({
    // Without a network the entry stays on this phone and is uploaded later (see offlineQueue).
    networkMode: "always",
    mutationFn: (payload: NewTransaction) =>
      recordTransaction(payload, quickAccounts?.find((account) => account.id === payload.account_id)?.name || ""),
    onMutate: captureListScroll,
    onSuccess: (result, payload) => {
      rememberTransactionAccount(ownerFilter, payload.transaction_kind, payload.account_id);
      clearQuickDraft(ownerFilter, payload.transaction_kind);
      if (result === "saved") invalidateFinanceData(client, ["transactions","accounts","dashboard"]);
      setManualOpen(false);
      setManualScenario(null);
      setLoanAccountId("");
      restoreListScroll();
    },
  });

  function onCategorySaved(previous: Transaction) {
    if (onlyUnclassified && previous.category_name === "未分類") {
      const remaining = Math.max(0, unclassifiedCount - 1);
      if (!remaining) setOnlyUnclassified(false);
      setClassificationMessage(remaining ? `已完成一筆分類，還有 ${remaining} 筆待處理。` : "分類完成，已返回完整交易清單。");
    }
  }

  const reclassifyTransactions = useMutation({
    mutationFn: () =>
      api<{ updated: number; remaining: number }>(
        `/transactions/reclassify?owner=${ownerFilter}&month=${month}&search=${encodeURIComponent(searchQuery)}${accountFilter ? `&account_id=${accountFilter}` : ""}`,
        { method: "POST" },
      ),
    onSuccess: (result) => {
      const needsManualClassification = !result.updated && unclassifiedCount > 0;
      if (needsManualClassification) setOnlyUnclassified(true);
      setClassificationMessage(
        result.updated
          ? `已自動分類 ${result.updated} 筆交易。`
          : needsManualClassification
            ? "這筆交易無法自動判斷，已替你顯示出來，請手動選擇分類。"
            : "目前沒有能自動辨識的未分類交易。",
      );
      invalidateFinanceData(client, ["transactions","dashboard"]);
    },
  });

  const deleteTransaction = useMutation({
    mutationFn: (id: number) => api(`/transactions/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      invalidateFinanceData(client, ["transactions","accounts","dashboard"]);
    },
  });

  const inspectMutation = useMutation({
    mutationFn: async (file: File) => {
      const body = new FormData();
      body.append("file", file);
      return api<CsvInspection>("/transactions/import/inspect", { method: "POST", body });
    },
    onSuccess: (data, file) => {
      setInspection(data);
      const guessed: Record<string, string> = {};
      for (const column of data.columns) {
        const normalized = column.toLowerCase();
        if (!guessed.date && /日期|date|交易日/.test(normalized)) guessed.date = column;
        if (!guessed.description && /摘要|說明|description|memo|交易內容/.test(normalized)) guessed.description = column;
        if (!guessed.amount && /金額|amount/.test(normalized) && !/收入|支出|借|貸/.test(normalized)) guessed.amount = column;
        if (!guessed.debit && /支出|debit|提款|借方/.test(normalized)) guessed.debit = column;
        if (!guessed.credit && /收入|credit|存入|貸方/.test(normalized)) guessed.credit = column;
        if (!guessed.currency && /幣別|currency/.test(normalized)) guessed.currency = column;
        if (!guessed.balance && /餘額|balance/.test(normalized)) guessed.balance = column;
      }
      const guessedAccountId = guessImportAccountId(file.name, accounts.data || [], accountFilter);
      if (guessedAccountId) guessed.account_id = guessedAccountId;
      setAdvancedMappingOpen(
        !guessed.date || !guessed.description || (!guessed.amount && !guessed.debit && !guessed.credit),
      );
      setMapping(guessed);
    },
  });

  const importMutation = useMutation({
    mutationFn: async () => {
      if (!csvFile) throw new Error("請選擇 CSV 檔案");
      const body = new FormData();
      body.append("file", csvFile);
      body.append("account_id", String(mapping.account_id));
      body.append("mapping_json", JSON.stringify(mapping));
      body.append("commit", "true");
      body.append("adjust_balance", "true");
      return api<Record<string, unknown>>("/transactions/import", { method: "POST", body });
    },
    onSuccess: (result) => {
      setImportResult(result);
      invalidateFinanceData(client, ["transactions","dashboard","accounts"]);
    },
  });

  const applyPendingCsvBalance = useMutation({
    mutationFn: (accountId: number) =>
      api<PendingCsvBalance>(`/transactions/import-balance/apply/${accountId}`, {
        method: "POST",
      }),
    onSuccess: () => {
      invalidateFinanceData(client, ["pending-csv-balances","accounts","dashboard"]);
    },
  });

  const confirmTransfer = useMutation({
    mutationFn: (suggestion: TransferSuggestion) =>
      api("/transfers", {
        method: "POST",
        body: JSON.stringify({
          from_transaction_id: suggestion.from.id,
          to_transaction_id: suggestion.to.id,
        }),
      }),
    onSuccess: () => {
      invalidateFinanceData(client, ["transactions","accounts","dashboard","transfer-suggestions","credit-card-cycles","credit-card-bills","spending-analysis"]);
    },
  });

  const createAccountTransfer = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api("/account-transfers", { method: "POST", body: JSON.stringify(payload) }),
    onMutate: captureListScroll,
    onSuccess: (_result, payload) => {
      rememberTransactionAccount(ownerFilter, "transfer:from", Number(payload.from_account_id));
      rememberTransactionAccount(ownerFilter, "transfer:to", Number(payload.to_account_id));
      invalidateFinanceData(client, ["transactions","accounts","dashboard","credit-card-cycles","credit-card-bills","spending-analysis"]);
      setAccountTransferOpen(false);
      setTransferFromAccountId("");
      setTransferToAccountId("");
      restoreListScroll();
    },
  });

  const createLoanPayment = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api("/loan-payments", { method: "POST", body: JSON.stringify(payload) }),
    onMutate: captureListScroll,
    onSuccess: (_result, payload) => {
      rememberTransactionAccount(ownerFilter, "loan_payment:payment", Number(payload.payment_account_id));
      rememberTransactionAccount(ownerFilter, "loan_payment:loan", Number(payload.loan_account_id));
      invalidateFinanceData(client, ["transactions","accounts","dashboard","credit-card-cycles","credit-card-bills","spending-analysis"]);
      setManualOpen(false);
      setLoanPaymentAccountId("");
      setLoanAccountId("");
      setManualScenario(null);
      restoreListScroll();
    },
  });

  function openManualDialog() {
    setManualScenario("expense");
    setLoanPaymentAccountId("");
    setLoanAccountId("");
    createTransaction.reset();
    createLoanPayment.reset();

    setManualOpen(true);
  }

  function closeManualDialog() {
    setManualOpen(false);
    setManualScenario(null);
    setLoanPaymentAccountId("");
    setLoanAccountId("");
    createTransaction.reset();
    createLoanPayment.reset();

  }

  function chooseManualScenario(scenario: ManualScenario) {
    if (scenario === "transfer") {
      if (accountTransferOpen) return;
      closeManualDialog();

      setAccountTransferOpen(true);
      return;
    }

    if (accountTransferOpen) {
      closeAccountTransferDialog();
      createTransaction.reset();
      createLoanPayment.reset();
      setManualOpen(true);
    }
    setManualScenario(scenario);
    setLoanPaymentAccountId("");
    setLoanAccountId("");
  }

  function closeAccountTransferDialog() {
    setAccountTransferOpen(false);

    setTransferFromAccountId("");
    setTransferToAccountId("");
    createAccountTransfer.reset();
  }

  function submitManual(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    if (form.get("transaction_kind") === "loan_payment") {
      if (!loanAccountOptions.length || !form.get("loan_account_id")) return;
      createLoanPayment.mutate({
        payment_account_id: Number(form.get("account_id")),
        loan_account_id: Number(form.get("loan_account_id")),
        payment_date: form.get("transaction_date"),
        principal: Number(form.get("principal") || 0),
        interest: Number(form.get("interest") || 0),
        description: form.get("description") || null,
        note: form.get("note") || null,
      });
      return;
    }
    createTransaction.mutate(transactionFromForm(form));
  }

  function submitAccountTransfer(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    createAccountTransfer.mutate({
      from_account_id: Number(form.get("from_account_id")),
      to_account_id: Number(form.get("to_account_id")),
      transfer_date: form.get("transfer_date"),
      amount: Number(form.get("amount")),
      to_amount: form.get("to_amount") ? Number(form.get("to_amount")) : null,
      description: form.get("description") || null,
      note: form.get("note") || null,
    });
  }

  function resetImport() {
    setCsvFile(null);
    setInspection(null);
    setMapping({});
    setImportResult(null);
    setAdvancedMappingOpen(false);
    inspectMutation.reset();
    importMutation.reset();
  }

  return (
    <>
      <PageHeader
        eyebrow="收支"
        title="交易與現金流"
        action={
          <div className="flex gap-2">
            <Button variant="secondary" icon={<Upload size={19} />} label="匯入 CSV" onClick={() => setImportOpen(true)} />
            {/* Phones already have the round + at the bottom right. */}
            <Button icon={<Plus size={20} />} label="新增交易" className="max-lg:hidden" onClick={openManualDialog} />
          </div>
        }
      />

      {pendingCsvBalances.data?.map((pending) => (
        <Appear
          motion="row"
          key={pending.account_id}
          className="mb-5 flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-4 text-amber-900 sm:flex-row sm:items-center sm:justify-between"
        >
          <div className="min-w-0">
            <p className="font-semibold">{pending.account_name} · {pending.count}</p>
            <p className="mt-1 text-sm tabular-nums text-amber-700">{money(pending.current_balance)} → {money(pending.balance_after)}</p>
            <p className="sr-only">{pending.account_name}有 {pending.count} 筆匯入明細尚未反映在餘額，同步後不會重複套用。</p>
          </div>
          <Button
            variant="secondary"
            icon={<RefreshCw size={18} className={applyPendingCsvBalance.isPending ? "animate-spin" : ""} />}
            label={applyPendingCsvBalance.isPending ? "同步中…" : "同步帳戶餘額"}
            onClick={() => applyPendingCsvBalance.mutate(pending.account_id)}
            disabled={applyPendingCsvBalance.isPending}
          />
        </Appear>
      ))}

      {applyPendingCsvBalance.isError && (
        <p className="mb-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700">
          {(applyPendingCsvBalance.error as Error).message}
        </p>
      )}

      <Card className="mb-5 p-4">
        <div className="grid min-w-0 grid-flow-row-dense grid-cols-[minmax(0,1fr)_auto] gap-2.5 sm:grid-flow-row sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <div className="relative min-w-0">
            <Search className="absolute left-3 top-3.5 text-slate-400" size={16} />
            <Input
              className="pl-9"
              aria-label="搜尋摘要、分類或帳戶"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <div className="col-span-2 flex min-w-0 items-center gap-1 sm:col-span-1">
            <Button variant="ghost" aria-label="上一個月" className="shrink-0 px-2" onClick={() => shiftMonth(-1)}><ChevronLeft size={16} /></Button>
            <MonthInput value={month} onChange={(event) => setMonth(event.target.value)} aria-label="查看月份" />
            <Button variant="ghost" aria-label="下一個月" className="shrink-0 px-2" onClick={() => shiftMonth(1)}><ChevronRight size={16} /></Button>
          </div>
          <Select className="col-span-2 sm:col-span-1" value={accountFilter} onChange={(event) => setAccountFilter(event.target.value)}>
            <option value="">全部帳戶</option>
            {accountFilterOptions.map((account) => (
              <option key={account.id} value={account.id}>
                {account.name}（{account.owner_label}{account.archived ? " · 已封存" : ""}）
              </option>
            ))}
          </Select>
          <Button
            variant={advancedFiltersOpen || activeAdvancedFilterCount ? "secondary" : "ghost"}
            icon={<SlidersHorizontal size={19} />}
            label={`更多篩選${activeAdvancedFilterCount > 0 ? `（${activeAdvancedFilterCount}）` : ""}`}
            badge={activeAdvancedFilterCount || undefined}
            className="col-start-2 row-start-1 justify-self-end sm:col-start-auto sm:row-start-auto"
            onClick={() => setAdvancedFiltersOpen((value) => !value)}
            aria-expanded={advancedFiltersOpen}
          />
        </div>
        {advancedFiltersOpen && <Appear motion="grow" className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
          <Button variant={month === currentMonth ? "secondary" : "ghost"} icon={<CalendarDays size={19} />} label="本月" aria-pressed={month === currentMonth} onClick={() => setMonth(currentMonth)} />
          <Button variant={!month ? "secondary" : "ghost"} icon={<CalendarRange size={19} />} label="所有月份" aria-pressed={!month} onClick={() => setMonth("")} />
          <Button variant={excluded ? "secondary" : "ghost"} icon={<ArchiveX size={19} />} label={excluded ? "返回一般交易" : "查看已排除"} aria-pressed={excluded} onClick={() => setFilters((value) => ({ ...value, excluded: !excluded, onlyUnclassified: false, page: 1 }))} />
          {transferCount > 0 && <Button variant={showTransfers ? "secondary" : "ghost"} icon={<ArrowRightLeft size={19} />} label={showTransfers ? "隱藏帳戶互轉" : `顯示帳戶互轉（${transferCount}）`} badge={showTransfers ? undefined : transferCount} aria-pressed={showTransfers} onClick={() => setShowTransfers((current) => !current)} />}
          {unclassifiedCount > 0 && <Button variant="ghost" icon={<Sparkles size={19} className={reclassifyTransactions.isPending ? "animate-pulse" : ""} />} label={reclassifyTransactions.isPending ? "整理中…" : `自動整理 ${unclassifiedCount} 筆未分類`} badge={unclassifiedCount} disabled={reclassifyTransactions.isPending} onClick={() => { setClassificationMessage(""); reclassifyTransactions.mutate(); }} />}
          <Button variant="ghost" icon={<Link2 size={19} />} label="尋找帳戶間轉帳" disabled={excluded} onClick={() => setTransferOpen(true)} />
          {(search || accountFilter || onlyUnclassified) && <Button variant="ghost" icon={<FilterX size={19} />} label="清除篩選" onClick={() => setFilters((value) => ({ ...value, search: "", account: "", onlyUnclassified: false, page: 1 }))} />}
        </Appear>}
        {(transactions.isFetching || search !== searchQuery) && (
          <Appear
            motion="grow"
            className="mt-3 flex items-center gap-2 rounded-xl bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-700"
            role="status"
            aria-live="polite"
          >
            <RefreshCw className="animate-spin" size={15} aria-hidden="true" />
            <span className="sr-only">正在載入 {month ? monthLabel(month) : "所有月份"}的交易…</span>
          </Appear>
        )}
      </Card>

      {/* One short row: how many, then the 待分類 / batch-tag / page buttons beside it (2026-12-19: no lonely rows). */}
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <p className="mr-auto flex items-center gap-1.5 text-sm text-slate-500" aria-live="polite">
          {excluded ? <ArchiveX size={15} aria-label="已排除 · 不列入統計" /> : <ReceiptText size={15} aria-hidden="true" />}
          {transactions.isPending ? (
            <span className="sr-only">正在載入交易…</span>
          ) : (
            <><span className="sr-only">共</span><strong className="text-slate-800 tabular-nums">{transactions.data?.total || 0}</strong><span className="sr-only">筆交易</span></>
          )}
        </p>
        {unclassifiedCount > 0 && (
          <Button
           
            variant={onlyUnclassified ? "secondary" : "ghost"}
            icon={<CircleAlert size={19} className="text-amber-600" />}
            label={onlyUnclassified ? "顯示全部交易" : `只看未分類（${unclassifiedCount}）`}
            badge={unclassifiedCount}
            aria-pressed={onlyUnclassified}
            onClick={() => setOnlyUnclassified((current) => !current)}
          />
        )}
        {!excluded && <div className={`${batchMode ? "order-last w-full" : ""} [&>section]:mb-0`}>
            <BatchClassification rows={filteredTransactions} categories={categories.data || []} selected={selectedIds} onSelect={setSelectedIds} active={batchMode} onToggle={() => { setBatchMode(!batchMode); setSelectedIds([]); }} onSaved={() => { if (onlyUnclassified) { setOnlyUnclassified(false); setClassificationMessage("批次分類完成，已返回交易清單。"); } }} />
        </div>}
        {(transactions.data?.total || 0) > 50 && (
          <nav aria-label="交易分頁" className="ml-auto flex items-center gap-2">
            <Button variant="ghost" className="px-2" aria-label="上一頁" disabled={transactions.isFetching || (transactions.data?.page || 1) <= 1} onClick={() => updateFilter("page", (transactions.data?.page || 1) - 1)}><ChevronLeft size={16} /></Button>
            <span className="whitespace-nowrap text-xs tabular-nums text-slate-500">第 {transactions.data?.page || 1} / {Math.ceil((transactions.data?.total || 0) / 50)} 頁</span>
            <Button variant="ghost" className="px-2" aria-label="下一頁" disabled={transactions.isFetching || (transactions.data?.page || 1) * 50 >= (transactions.data?.total || 0)} onClick={() => updateFilter("page", (transactions.data?.page || 1) + 1)}><ChevronRight size={16} /></Button>
          </nav>
        )}
      </div>
      {(classificationMessage || reclassifyTransactions.isError) && (
        <Appear motion="grow" className={`mb-5 rounded-xl px-4 py-3 text-sm ${
          reclassifyTransactions.isError
            ? "bg-red-50 text-red-700"
            : "bg-emerald-50 text-emerald-700"
        }`}>
          {reclassifyTransactions.isError
            ? (reclassifyTransactions.error as Error).message
            : classificationMessage}
        </Appear>
      )}

      <Card className="overflow-hidden" aria-busy={transactions.isFetching}>
        {transactions.isError && transactions.data && <p role="alert" className="flex items-center gap-2 p-4 text-amber-700"><CircleAlert size={18} aria-hidden="true" /><span className="sr-only">更新失敗，保留上次載入的交易。</span><Button variant="ghost" icon={<RotateCcw size={18} />} label="重試" onClick={() => transactions.refetch()} /></p>}
        <Swap id={`${listScope} ${transactions.status}`}>
        {transactions.isError && !transactions.data ? (
          <EmptyState
            icon={<CircleAlert size={25} />}
            title="交易資料載入失敗"
            description={(transactions.error as Error).message || "目前無法取得這個月份的交易，請稍後再試。"}
            action={<Button icon={<RotateCcw size={19} />} label="重新載入" onClick={() => transactions.refetch()} />}
          />
        ) : transactions.isPending ? (
          <div className="space-y-1 p-4" role="status" aria-live="polite">
            <span className="sr-only">正在載入 {month ? monthLabel(month) : "所有月份"}的交易</span>
            {[0, 1, 2, 3].map((row) => (
              <div key={row} className="flex items-center gap-3 rounded-xl px-1 py-3">
                <Skeleton className="size-10 shrink-0 rounded-xl" />
                <div className="min-w-0 flex-1 space-y-2">
                  <Skeleton className="h-4 w-1/2" />
                  <Skeleton className="h-3 w-1/3" />
                </div>
                <Skeleton className="h-5 w-20 shrink-0" />
              </div>
            ))}
          </div>
        ) : !filteredTransactions.length ? (
          <EmptyState
            icon={<ArrowRightLeft size={25} />}
            title={
              excluded ? "這個範圍沒有已排除交易" : search.trim() || accountFilter ? "找不到符合條件的交易" : onlyUnclassified
                ? "這個月份沒有未分類交易"
                : !showTransfers && transferCount > 0 && !search.trim()
                    ? "帳戶互轉已隱藏"
                    : "這個月份沒有交易"
            }
            description={
              excluded ? "已排除的交易會保留在此，隨時可以查看與復原。" : search.trim() || accountFilter ? "可以清除搜尋與帳戶篩選，或改查所有月份。" : onlyUnclassified
                ? "目前顯示範圍內的交易都已完成分類。"
                : !showTransfers && transferCount > 0 && !search.trim()
                    ? "自己的帳戶之間移動資金不算收入或支出，因此預設不顯示。"
                : "你可以手動新增交易，或匯入銀行與信用卡提供的 CSV 明細。"
            }
            action={
              excluded ? <Button icon={<Undo2 size={19} />} label="返回一般交易" onClick={() => updateFilter("excluded", false)} /> : search.trim() || accountFilter ? <Button icon={<FilterX size={19} />} label="清除篩選" onClick={() => setFilters((value) => ({ ...value, search: "", account: "", page: 1 }))} /> : onlyUnclassified
                ? <Button icon={<Eye size={19} />} label="顯示全部交易" onClick={() => setOnlyUnclassified(false)} />
                : !showTransfers && transferCount > 0 && !search.trim()
                    ? <Button variant="secondary" icon={<ArrowRightLeft size={19} />} label="查看帳戶互轉" onClick={() => setShowTransfers(true)} />
                : <div className="flex gap-3"><Button icon={<Plus size={20} />} label="新增第一筆交易" onClick={openManualDialog} /><Button variant="secondary" icon={<Upload size={19} />} label="匯入交易" onClick={() => setImportOpen(true)} /></div>
            }
          />
        ) : (
          <>
          <div className="divide-y divide-slate-100 md:hidden">
            {filteredTransactions.map((transaction) => (
              <details key={transaction.id} className="group px-4 py-3">
                <summary className="cursor-pointer list-none">
                  <div className="flex items-center gap-3">
                    <TransactionBadge transaction={transaction} icons={categoryIcons} colorOf={categoryColorOf} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-3">
                        <p className="min-w-0 truncate font-semibold text-slate-800">{transaction.description}</p>
                        <p className={`shrink-0 font-bold tabular-nums ${transaction.base_amount >= 0 ? "text-emerald-700" : "text-slate-800"}`}>
                          {money(transaction.base_amount)}
                        </p>
                      </div>
                      <div className="mt-0.5 flex items-center justify-between gap-3 text-xs text-slate-400">
                        <span className="min-w-0 truncate"><span className="sr-only">{transaction.category_name || "未分類"} · </span>{transaction.account_name} · <span className="tabular-nums">{transaction.transaction_date.slice(5).replace("-", "/")}</span><span className="sr-only"> · {kindLabels[transaction.transaction_kind] || transaction.transaction_kind}</span></span>
                        <ChevronDown size={16} aria-label="查看細項" className="shrink-0 transition group-open:rotate-180" />
                      </div>
                    </div>
                  </div>
                </summary>
                {batchMode && !excluded && transaction.can_correct && <label className="mb-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={selectedIds.includes(transaction.id)} onChange={() => toggleSelected(transaction.id)} />選取 {transaction.description}</label>}
                <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                  <div className="grid grid-cols-2 gap-3 text-sm">
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-400">來源</p>
                      <p className="mt-1 font-medium text-slate-700">{transactionSourceLabel(transaction.source)}</p>
                    </div>
                    <div className="rounded-xl bg-slate-50 p-3">
                      <p className="text-xs text-slate-400">類型</p>
                      <div className="mt-1">
                        <Badge tone={transaction.transaction_kind === "transfer" ? "blue" : transaction.base_amount >= 0 ? "green" : "slate"}>
                          {kindLabels[transaction.transaction_kind] || transaction.transaction_kind}
                        </Badge>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs text-slate-500">分類</p>
                    <TransactionCategory transaction={transaction} categories={categories.data || []} onSaved={onCategorySaved} />
                  </div>
                  {transaction.currency !== "TWD" && (
                    <p className="rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-500">
                      原幣金額：{money(Math.abs(transaction.amount), transaction.currency)}
                      {transaction.fx_estimated ? " · 使用估算匯率" : ""}
                    </p>
                  )}
                  {transaction.can_correct && <div className="flex justify-end"><Button variant="secondary" icon={transaction.excluded ? <Undo2 size={18} /> : <Pencil size={18} />} label={transaction.excluded ? "查看／復原" : "更正／排除"} onClick={() => setCorrecting(transaction)} /></div>}
                </div>
              </details>
            ))}
          </div>
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full min-w-[680px] table-fixed">
              <colgroup>
                {batchMode && !excluded && <col className="w-12" />}
                <col />
                <col className="w-[23%]" />
                <col className="w-[17%]" />
                <col className="w-[18%]" />
                <col className="w-16" />
              </colgroup>
              <thead>
                <tr className="border-b border-slate-100 bg-slate-50/80 text-left text-xs font-semibold uppercase tracking-wider text-slate-400">
                  {batchMode && !excluded && <th className="px-3 py-4">選取</th>}
                  <th className="px-5 py-4">日期與摘要</th>
                  <th className="px-4 py-4">帳戶</th>
                  <th className="px-4 py-4">分類</th>
                  <th className="px-5 py-4 text-right">金額</th>
                  <th className="px-3 py-4 text-right"><span className="sr-only">操作</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransactions.map((transaction) => (
                  <tr key={transaction.id} className="group hover:bg-slate-50/60">
                    {batchMode && !excluded && <td className="px-3">{transaction.can_correct && <input type="checkbox" aria-label={`選取 ${transaction.description}`} checked={selectedIds.includes(transaction.id)} onChange={() => toggleSelected(transaction.id)} />}</td>}
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <TransactionBadge transaction={transaction} icons={categoryIcons} colorOf={categoryColorOf} />
                        <div className="min-w-0">
                          <p title={transaction.description} className="truncate text-sm font-semibold text-slate-800">{transaction.description}</p>
                          <p className="mt-1 flex flex-wrap items-center gap-x-1 text-xs text-slate-500">
                            {transaction.transaction_date} · {transactionSourceLabel(transaction.source)}
                            <span>· {kindLabels[transaction.transaction_kind] || transaction.transaction_kind}</span>
                            {transaction.fx_estimated ? " · 估算匯率" : ""}
                          </p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-sm text-slate-500"><span title={transaction.account_name} className="block truncate">{transaction.account_name}</span></td>
                    <td className="px-4 py-3">
                      <TransactionCategory transaction={transaction} categories={categories.data || []} onSaved={onCategorySaved} />
                    </td>
                    <td className={`whitespace-nowrap px-5 py-3 text-right text-sm font-semibold tabular-nums ${transaction.base_amount >= 0 ? "text-emerald-700" : "text-slate-800"}`}>
                      {money(transaction.base_amount)}
                      {transaction.currency !== "TWD" && (
                        <div className="mt-1 text-xs font-normal text-slate-400">
                          {money(Math.abs(transaction.amount), transaction.currency)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-3 text-right">
                      {transaction.can_correct && <Button variant="ghost" icon={transaction.excluded ? <Undo2 size={17} /> : <Pencil size={17} />} label={`${transaction.excluded ? "查看／復原" : "更正／排除"}：${transaction.description}`} className="size-9" onClick={() => setCorrecting(transaction)} />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          </>
        )}
        </Swap>
      </Card>

      {correcting && <TransactionCorrection transaction={correcting} onClose={() => setCorrecting(null)} onSaved={(message) => { setCorrecting(null); setClassificationMessage(message); }} />}
      <Dialog
        open={manualOpen}
        onClose={closeManualDialog}
        title="新增交易"
        description="記錄一筆收入、支出或帳戶轉帳。"
        hideTitle
      >
        <div className="mb-4 grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1" role="group" aria-label="交易類型">
          <KindChoices active={manualScenario} disabled={createTransaction.isPending || createLoanPayment.isPending} onChoose={chooseManualScenario} />
        </div>
        <Swap id={manualScenario ?? ""} resize>
        {manualScenario === "income" || manualScenario === "expense" ? (
          quickAccounts ? (
            <QuickTransactionForm key={`${ownerFilter}-${manualScenario}`} kind={manualScenario} accounts={quickAccounts} categories={categories.data || savedReference?.categories || []} owner={ownerFilter} pending={createTransaction.isPending} error={createTransaction.error?.message} onSubmit={submitManual} onCancel={closeManualDialog} />
          ) : accounts.isLoading ? <p role="status" className="sr-only">正在載入帳戶…</p> : <div role="alert" className="flex items-center gap-2 text-red-700"><CircleAlert size={18} aria-label="無法載入帳戶" /><Button variant="ghost" icon={<RotateCcw size={18} />} label="重試" onClick={() => accounts.refetch()} /></div>
        ) : (
          <form className="space-y-5" onSubmit={submitManual}>
            <input type="hidden" name="transaction_kind" value="loan_payment" />
            <div className="space-y-3">
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="付款帳戶">
                  <Select name="account_id" aria-label="付款帳戶" value={loanPaymentAccountId} onChange={(event) => setLoanPaymentAccountId(event.target.value)} required>
                    <option value="">選擇帳戶</option>
                    {paymentAccountOptions.map((account) => (
                      <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                    ))}
                  </Select>
                </Field>
              </div>
            </div>

            <div className="space-y-3">
              <Field label="摘要">
                <Input
                  name="description"
                  placeholder="例如：學貸還款"
                  required
                />
              </Field>
            </div>

            <div className="space-y-3">
              <div className="grid gap-4">
                {accounts.isLoading ? (
                  <div className="rounded-2xl bg-slate-50 p-4 text-sm text-slate-500">正在載入貸款帳戶…</div>
                ) : loanAccountOptions.length > 0 ? (
                  <Field label="貸款帳戶">
                    <Select
                      name="loan_account_id"
                      aria-label="貸款帳戶"
                      value={loanAccountId}
                      onChange={(event) => setLoanAccountId(event.target.value)}
                      required
                    >
                      <option value="">選擇貸款帳戶</option>
                      {loanAccountOptions.map((account) => (
                        <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                      ))}
                    </Select>
                  </Field>
                ) : (
                  <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4">
                    <div className="flex items-start gap-3">
                      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-white text-amber-600">
                        <RepayIcon size={20} />
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className="sr-only">目前沒有可選的貸款帳戶。先建立貸款帳戶，才能分開記錄本金與利息。</p>
                        <Button
                          type="button"
                          variant="secondary"
                          icon={<Plus size={20} />}
                          label="建立貸款帳戶"
                          onClick={() => navigate("/accounts?quick=loan")}
                        />
                      </div>
                    </div>
                  </div>
                )}
              </div>
              {loanAccountOptions.length > 0 && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label="本金">
                      <Input name="principal" type="number" inputMode="decimal" min="0" step="any" placeholder="0" required />
                    </Field>
                    <Field label="利息">
                      <Input name="interest" type="number" inputMode="decimal" min="0" step="any" placeholder="0" required />
                    </Field>
                  </div>
                  <p className="sr-only">系統會把本金用來降低貸款負債，利息列為支出；付款帳戶會扣除本金加利息。</p>
                </>
              )}
            </div>

            <FormOptions title={`更多選項（${taipeiDateInputValue()}）`}>
              <Field label="日期">
                <DateInput name="transaction_date" defaultValue={taipeiDateInputValue()} required />
              </Field>
              <Field label="備註"><Input name="note" maxLength={1000} placeholder="選填" /></Field>
            </FormOptions>

            {createLoanPayment.isError && (
              <p className="text-sm text-red-600">
                {(createLoanPayment.error as Error).message}
              </p>
            )}

            <FormActions onCancel={closeManualDialog} label="儲存還款" pending={createLoanPayment.isPending} disabled={loanAccountOptions.length === 0} />
          </form>
        )}
        </Swap>
      </Dialog>

      <Dialog
        open={accountTransferOpen}
        onClose={closeAccountTransferDialog}
        title="帳戶轉帳"
        description="帳戶間移動資金，不列入收入或支出。"
      >
        <div className="mb-4 grid grid-cols-4 gap-1 rounded-2xl bg-slate-100 p-1" role="group" aria-label="交易類型">
          <KindChoices active="transfer" disabled={createAccountTransfer.isPending} onChoose={chooseManualScenario} />
        </div>
        <form className="space-y-5" onSubmit={submitAccountTransfer}>

          <div className="space-y-3">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="轉出帳戶">
              <Select
                name="from_account_id"
                aria-label="轉出帳戶"
                value={transferFromAccountId}
                onChange={(event) => setTransferFromAccountId(event.target.value)}
                required
              >
                <option value="">選擇轉出帳戶</option>
                {accounts.data?.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}（{account.owner_label}，{money(account.total_twd)}）
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="轉入帳戶">
              <Select
                name="to_account_id"
                aria-label="轉入帳戶"
                value={transferToAccountId}
                onChange={(event) => setTransferToAccountId(event.target.value)}
                required
              >
                <option value="">選擇轉入帳戶</option>
                {accounts.data?.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}（{account.owner_label}，{money(account.total_twd)}）
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          {transferFromAccountId && transferFromAccountId === transferToAccountId && (
            <p role="alert" className="flex items-center gap-2 text-sm text-red-600"><CircleAlert size={16} aria-hidden="true" />{"≠"}<span className="sr-only">轉出與轉入帳戶不能相同。</span></p>
          )}
          </div>


          <div className="space-y-3">
          <div className="grid gap-4">
            <Field label={`轉出金額${transferFromAccount ? `（${transferFromAccount.currency}）` : ""}`}>
              <Input name="amount" type="number" inputMode="decimal" min="0" step="any" placeholder="0" required />
            </Field>
          </div>
          {transferFromAccount &&
            transferToAccount &&
            transferFromAccount.currency !== transferToAccount.currency && (
              <Field
                label={`轉入金額（${transferToAccount.currency}，選填）`}
                hint="不同幣別時，不填會用目前匯率估算；實際換匯金額不同時可手動填。"
              >
              <Input name="to_amount" type="number" inputMode="decimal" min="0" step="any" placeholder="≈" />
            </Field>
          )}
          </div>


          <FormOptions title={`更多選項（${taipeiDateInputValue()}）`}>
            <Field label="轉帳日期">
              <DateInput name="transfer_date" defaultValue={taipeiDateInputValue()} required />
            </Field>
            <Field label="說明"><Input name="description" placeholder="例如：轉到交易所" /></Field>
            <Field label="備註"><Input name="note" maxLength={1000} placeholder="選填" /></Field>
          </FormOptions>
          {createAccountTransfer.isError && (
            <p className="text-sm text-red-600">{(createAccountTransfer.error as Error).message}</p>
          )}

          <FormActions onCancel={closeAccountTransferDialog} label="建立轉帳" pending={createAccountTransfer.isPending} disabled={!transferFromAccountId || !transferToAccountId || transferFromAccountId === transferToAccountId} />
        </form>
      </Dialog>

      <Dialog
        open={importOpen}
        onClose={() => {
          setImportOpen(false);
          resetImport();
        }}
        title="匯入交易 CSV"
        description="選擇帳戶即可匯入，日期、摘要與金額會自動辨識。"
        size="lg"
      >
        <Swap id={!inspection ? "file" : importResult ? "result" : "check"} resize>
        {!inspection ? (
          <div>
            <label data-press className="flex min-h-64 cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-slate-200 bg-slate-50/60 p-8 text-center hover:border-emerald-400 hover:bg-emerald-50/40">
              <div className="rounded-2xl bg-white p-4 text-emerald-700 shadow-sm">
                <FileSpreadsheet size={28} />
              </div>
              <span className="sr-only">選擇銀行或信用卡 CSV</span>
              <a
                href="/transaction-template.csv"
                download
                aria-label="下載標準 CSV 範本"
                className="mt-5 grid size-11 place-items-center rounded-full text-emerald-700 hover:bg-emerald-50"
                onClick={(event) => event.stopPropagation()}
              >
                <Download size={20} aria-hidden="true" />
              </a>
              <input
                type="file"
                accept=".csv,text/csv"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) {
                    setCsvFile(file);
                    inspectMutation.mutate(file);
                  }
                }}
              />
            </label>
            {inspectMutation.isPending && <p role="status" className="mt-4 flex justify-center text-slate-500"><RefreshCw size={18} className="animate-spin" aria-label="正在讀取欄位…" /></p>}
            {inspectMutation.isError && <p className="mt-4 text-center text-sm text-red-600">{(inspectMutation.error as Error).message}</p>}
          </div>
        ) : importResult ? (
          <div className="py-8 text-center">
            <div className="mx-auto grid size-16 place-items-center rounded-full bg-emerald-100 text-emerald-700">
              <Check size={30} />
            </div>
            <h3 className="mt-5 font-display text-xl font-semibold tracking-tight text-slate-800">匯入完成</h3>
            <p className="mt-2 text-sm text-slate-500">
              新增 {String(importResult.imported)} 筆，略過 {String(importResult.duplicates)} 筆重複資料。
            </p>
            {String(importResult.balance_source) === "statement" && (
              <div className="mx-auto mt-5 max-w-md rounded-2xl bg-emerald-50 px-4 py-3 text-left">
                <p className="text-sm font-semibold text-emerald-900">
                  {String(importResult.account_nature) === "liability" ? "信用卡負債已依帳單更新" : "帳戶餘額已依對帳單更新"}
                </p>
                <p className="mt-1 text-sm text-emerald-700">
                  {String(importResult.account_name)}目前為 {String(importResult.currency)} {Number(importResult.balance_after || 0).toLocaleString()}。
                </p>
              </div>
            )}
            {String(importResult.balance_source) === "transactions" && (
              <div className="mx-auto mt-5 max-w-md rounded-2xl bg-emerald-50 px-4 py-3 text-left">
                <p className="text-sm font-semibold text-emerald-900">
                  {String(importResult.account_nature) === "liability" ? "信用卡負債已同步" : "帳戶餘額已同步"}
                </p>
                <p className="mt-1 text-sm text-emerald-700">
                  已套用 {String(importResult.balance_applied_transactions)} 筆新明細，目前為 {String(importResult.currency)} {Number(importResult.balance_after || 0).toLocaleString()}。
                </p>
              </div>
            )}
            {String(importResult.balance_source) === "historical_statement" && (
              <div className="mx-auto mt-5 max-w-md rounded-2xl bg-slate-100 px-4 py-3 text-left">
                <p className="text-sm font-semibold text-ink">已保留這份歷史對帳單</p>
                <p className="mt-1 text-sm text-ink">檔案日期早於現有餘額快照，因此不會覆蓋目前帳戶餘額。</p>
              </div>
            )}
            <Button
              className="mx-auto mt-6 size-12"
              icon={<Check size={22} />}
              label="完成"
              onClick={() => {
                setImportOpen(false);
                resetImport();
              }}
            />
          </div>
        ) : (
          <div className="space-y-6">
            <div className="flex items-center justify-between rounded-xl bg-slate-50 px-4 py-3 text-sm">
              <div className="min-w-0">
                <p className="truncate font-medium text-slate-700">{csvFile?.name}</p>
                <p className="mt-1 text-xs text-slate-400">{inspection.total_rows} 筆交易 · {inspection.encoding}</p>
              </div>
              <Button variant="ghost" icon={<RefreshCw size={18} />} label="更換檔案" onClick={resetImport} />
            </div>

            <div className={`rounded-2xl border p-4 ${
              importMappingReady
                ? "border-emerald-200 bg-emerald-50/70"
                : "border-amber-200 bg-amber-50/70"
            }`}>
              <div className="flex items-start gap-3">
                <span className={`mt-0.5 grid size-8 shrink-0 place-items-center rounded-full ${
                  importMappingReady ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                }`}>
                  <Check size={17} />
                </span>
                <div>
                  <p className={`font-semibold ${importMappingReady ? "text-emerald-900" : "text-amber-900"}`}>
                    {importMappingReady ? "欄位已自動辨識" : "有欄位無法辨識"}
                  </p>
                  <p className={`mt-1 text-sm leading-6 ${importMappingReady ? "text-emerald-700" : "text-amber-700"}`}>
                    {importMappingReady
                      ? "日期、摘要與金額都已準備完成，不需要另外設定。"
                      : "請展開下方的進階欄位設定，補上缺少的欄位。"}
                  </p>
                </div>
              </div>
            </div>

            <Field label="要匯入哪個帳戶？">
              <Select
                value={mapping.account_id || ""}
                onChange={(event) => setMapping({ ...mapping, account_id: event.target.value })}
              >
                <option value="">請選擇帳戶</option>
                {accounts.data?.map((account) => (
                  <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                ))}
              </Select>
            </Field>

            <div className="rounded-2xl border border-slate-200 bg-slate-100 px-4 py-3">
              <p className="text-sm font-semibold text-ink">
                {selectedImportAccount?.nature === "liability" ? "信用卡負債會一起更新" : "帳戶餘額會一起更新"}
              </p>
              <p className="mt-1 text-sm leading-6 text-ink">
                {selectedImportAccount?.nature === "liability"
                  ? "刷卡消費會增加信用卡負債，不會直接扣除銀行存款；實際繳卡費時再用帳戶互轉記錄。"
                  : "系統只套用尚未反映過的明細；同一份檔案再次匯入不會重複扣款。若 CSV 有餘額欄位，會以最新檔案餘額為準。"}
              </p>
            </div>

            <div>
              <p className="mb-2 text-sm font-semibold text-slate-700">內容預覽</p>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200">
                {inspection.sample.slice(0, 3).map((row, index) => {
                  const amount = mapping.amount
                    ? row[mapping.amount]
                    : row[mapping.debit] || row[mapping.credit] || "—";
                  return (
                    <div key={index} className="flex items-center gap-3 px-4 py-3 text-sm">
                      <span className="shrink-0 text-slate-400">{row[mapping.date] || "—"}</span>
                      <span className="min-w-0 flex-1 truncate font-medium text-slate-700">
                        {row[mapping.description] || "—"}
                      </span>
                      <span className="shrink-0 font-semibold text-slate-700">{amount}</span>
                    </div>
                  );
                })}
              </div>
              {inspection.total_rows > 3 && (
                <p className="mt-2 text-center text-xs text-slate-400">另外還有 {inspection.total_rows - 3} 筆</p>
              )}
            </div>

            <details
              className="group rounded-2xl border border-slate-200 bg-white"
              open={advancedMappingOpen}
              onToggle={(event) => setAdvancedMappingOpen(event.currentTarget.open)}
            >
              <summary aria-label="進階欄位設定" className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-slate-600">
                <SlidersHorizontal size={18} aria-hidden="true" />
                <ChevronDown className="transition group-open:rotate-180" size={17} />
              </summary>
              <div className="grid gap-4 border-t border-slate-100 p-4 sm:grid-cols-2">
                <MappingSelect label="日期欄位 *" value={mapping.date} columns={inspection.columns} onChange={(value) => setMapping({ ...mapping, date: value })} />
                <MappingSelect label="摘要欄位 *" value={mapping.description} columns={inspection.columns} onChange={(value) => setMapping({ ...mapping, description: value })} />
                <MappingSelect label="單一金額欄位" value={mapping.amount} columns={inspection.columns} onChange={(value) => setMapping({ ...mapping, amount: value })} />
                <MappingSelect label="支出／借方欄位" value={mapping.debit} columns={inspection.columns} onChange={(value) => setMapping({ ...mapping, debit: value })} />
                <MappingSelect label="收入／貸方欄位" value={mapping.credit} columns={inspection.columns} onChange={(value) => setMapping({ ...mapping, credit: value })} />
                <MappingSelect label="幣別欄位" value={mapping.currency} columns={inspection.columns} onChange={(value) => setMapping({ ...mapping, currency: value })} />
                <MappingSelect label="餘額欄位" value={mapping.balance} columns={inspection.columns} onChange={(value) => setMapping({ ...mapping, balance: value })} />
              </div>
            </details>
            {importMutation.isError && <p className="text-sm text-red-600">{(importMutation.error as Error).message}</p>}
            <div className="flex justify-end">
              <Button
                className="size-12"
                icon={importMutation.isPending ? <RefreshCw size={22} className="animate-spin" /> : <Check size={22} />}
                label={importMutation.isPending ? "匯入中…" : `匯入 ${inspection.total_rows} 筆資料`}
                badge={importMutation.isPending ? undefined : inspection.total_rows}
                onClick={() => importMutation.mutate()}
                disabled={!mapping.account_id || !importMappingReady || importMutation.isPending}
              />
            </div>
          </div>
        )}
        </Swap>
      </Dialog>

      <Dialog open={transferOpen} onClose={() => setTransferOpen(false)} title="帳戶間轉帳建議" description="相隔三天內、換算金額相反的不同帳戶交易。配對後不列入收支。" size="lg">
        {!suggestions.data?.length ? (
          <EmptyState icon={<Link2 size={24} />} title="目前沒有轉帳建議" description="系統找不到可自動配對的交易，你仍可以在交易類型中手動標記轉帳。" />
        ) : (
          <div className="space-y-3">
            {suggestions.data.map((suggestion) => (
              <Appear motion="row" key={`${suggestion.from.id}-${suggestion.to.id}`} className="rounded-2xl border border-slate-200 p-4">
                <div className="grid items-center gap-3 sm:grid-cols-[1fr_auto_1fr]">
                  {[suggestion.from, suggestion.to].map((item, index) => (
                    <div key={item.id} className={index ? "sm:text-right" : ""}>
                      <p className="text-sm font-semibold text-slate-800">{item.account}</p>
                      <p className="mt-1 text-xs text-slate-400">{item.date} · {item.description}</p>
                      <p className={`mt-2 text-sm font-bold ${item.amount >= 0 ? "text-emerald-700" : "text-slate-700"}`}>{money(item.amount)}</p>
                    </div>
                  )).reduce((result: React.ReactNode[], item, index) => {
                    if (index) result.push(<ArrowRightLeft key="arrow" className="mx-auto text-slate-300" size={20} />);
                    result.push(item);
                    return result;
                  }, [])}
                </div>
                <div className="mt-4 flex justify-end">
                  <Button variant="secondary" icon={<Check size={19} />} label="確認為轉帳" onClick={() => confirmTransfer.mutate(suggestion)} disabled={confirmTransfer.isPending} />
                </div>
              </Appear>
            ))}
          </div>
        )}
      </Dialog>
    </>
  );
}

function MappingSelect({
  label,
  value,
  columns,
  onChange,
}: {
  label: string;
  value?: string;
  columns: string[];
  onChange: (value: string) => void;
}) {
  return (
    <Field label={label}>
      <Select value={value || ""} onChange={(event) => onChange(event.target.value)}>
        <option value="">不使用</option>
        {columns.map((column) => <option key={column}>{column}</option>)}
      </Select>
    </Field>
  );
}

// Each type keeps its own colour, so it can be told apart without reading: red −, green +, blue ⇄, amber 🤲.
const KIND_CHOICES = [
  { kind: "expense", label: "支出", Icon: ExpenseIcon, tone: "text-red-600" },
  { kind: "income", label: "收入", Icon: IncomeIcon, tone: "text-emerald-600" },
  { kind: "transfer", label: "轉帳", Icon: ArrowRightLeft, tone: "text-blue-600" },
  { kind: "loan_payment", label: "還款", Icon: RepayIcon, tone: "text-amber-600" },
] as const;

/** 支出 / 收入 / 轉帳 / 還款 as four icons; the words are only the accessible names. */
function KindChoices({ active, disabled, onChoose }: { active: ManualScenario | null; disabled: boolean; onChoose: (kind: ManualScenario) => void }) {
  return <>{KIND_CHOICES.map(({ kind, label, Icon, tone }) => (
    <Button key={kind} variant="ghost" icon={<Icon size={22} strokeWidth={2.5} />} label={label} aria-pressed={active === kind} disabled={disabled}
      className={`h-12 w-full rounded-xl ${tone} ${active === kind ? "bg-white shadow-sm ring-1 ring-slate-200" : "opacity-40 hover:opacity-70 dark:opacity-60 dark:hover:opacity-80"}`}
      onClick={() => onChoose(kind)} />
  ))}</>;
}
