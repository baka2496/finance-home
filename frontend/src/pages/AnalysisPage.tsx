import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { type FormEvent, useState } from "react";
import {
  AlertTriangle,
  Check,
  RotateCcw,
  CalendarDays,
  CheckCircle2,
  CircleHelp,
  Gauge,
  EyeOff,
  Lightbulb,
  Pencil,
  PieChart as PieChartIcon,
  Plus,
  Repeat2,
  ShieldCheck,
  ShoppingBag,
  Trash2,
  TrendingUp,
  Undo2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  Cell,
  CartesianGrid,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api";
import { invalidateFinanceData } from "../appQueries";
import { taipeiMonthInputValue } from "../date";
import { Appear, Swap } from "../motion";
import { ownerFilterLabels, useOwnerFilter } from "../ownerFilter";
import type { Account, Category, Dashboard, HealthScore, IgnoredRecurringExpense, RecurringExpenseDefinition, SpendingAnalysis } from "../types";
import { Amount, Badge, Button, Card, ChartLegend, Dialog, EmptyState, Field, FormOptions, Input, MonthInput, PageHeader, Select, Skeleton, money, number } from "../ui";
import { useChartTheme } from "../chartTheme";
import { useCategoryColors } from "../categoryIcons";

const recurringPresets = ["房貸", "車貸", "信貸", "學貸", "房租", "保險", "健身房月費", "手機費", "網路費", "訂閱服務"];
const recurringOwnerOptions = [
  { value: "me", label: "我" },
  { value: "partner", label: "小居" },
];

interface RecurringDraft {
  name: string;
  match_name: string;
  amount: string;
  due_day: string;
  account_id: string;
  category_id: string;
  owner: string;
  note: string;
}

function emptyRecurringDraft(ownerFilter: string): RecurringDraft {
  return {
    name: "",
    match_name: "",
    amount: "",
    due_day: "",
    account_id: "",
    category_id: "",
    owner: ownerFilter === "all" ? "me" : ownerFilter,
    note: "",
  };
}

function displayMonth(value: string) {
  const [year, month] = value.split("-");
  return `${year}年${Number(month)}月`;
}

function componentValue(key: string, value: number | null) {
  if (value === null) return "尚無資料";
  if (key === "emergency") return value >= 12 ? "12 個月以上" : `${number(value, 1)} 個月`;
  return `${number(value, 1)}%`;
}

function indicatorState(key: string, value: number | null) {
  if (value === null) {
    return {
      label: "資料不足",
      iconClass: "bg-slate-100 text-slate-400",
      badgeTone: "amber" as const,
      message: "補上近三個月的收支資料後會自動估算。",
    };
  }
  if (key === "savings") {
    return value >= 20
      ? { label: "穩定", iconClass: "bg-emerald-50 text-emerald-700", badgeTone: "green" as const, message: "儲蓄率已達 20% 以上。" }
      : { label: "需留意", iconClass: "bg-amber-50 text-amber-700", badgeTone: "amber" as const, message: "可先從最高的非必要支出開始調整。" };
  }
  if (key === "debt") {
    return value <= 20
      ? { label: "穩定", iconClass: "bg-emerald-50 text-emerald-700", badgeTone: "green" as const, message: "每月還款壓力目前在理想範圍。" }
      : { label: "需留意", iconClass: "bg-amber-50 text-amber-700", badgeTone: "amber" as const, message: "建議先降低每月還款壓力，再考慮新增負債。" };
  }
  return value >= 6
    ? { label: "充足", iconClass: "bg-emerald-50 text-emerald-700", badgeTone: "green" as const, message: "已超過 6 個月必要支出的建議水位。" }
    : { label: "需留意", iconClass: "bg-amber-50 text-amber-700", badgeTone: "amber" as const, message: "建議先累積到至少 3 個月的必要支出。" };
}

export default function AnalysisPage() {
  const chartTheme = useChartTheme();
  // Same colour per category as the transaction list and the record form.
  const categoryColorOf = useCategoryColors();
  const client = useQueryClient();
  const [ownerFilter] = useOwnerFilter();
  const [selectedMonth, setSelectedMonth] = useState(taipeiMonthInputValue);
  const [spendingTooltipHost, setSpendingTooltipHost] = useState<HTMLDivElement | null>(null);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [ignoredRecurringOpen, setIgnoredRecurringOpen] = useState(false);
  const [editingRecurringId, setEditingRecurringId] = useState<number | null>(null);
  const [recurringDraft, setRecurringDraft] = useState<RecurringDraft>(() => emptyRecurringDraft("me"));
  const health = useQuery({
    queryKey: ["health", ownerFilter],
    queryFn: () => api<HealthScore>(`/analysis/health?owner=${ownerFilter}`),
  });
  const dashboard = useQuery({
    queryKey: ["dashboard", ownerFilter],
    queryFn: () => api<Dashboard>(`/dashboard?owner=${ownerFilter}`),
  });
  const spending = useQuery({
    queryKey: ["spending-analysis", selectedMonth, ownerFilter],
    queryFn: () => api<SpendingAnalysis>(`/analysis/spending?month=${selectedMonth}&owner=${ownerFilter}`),
  });
  const accounts = useQuery({
    queryKey: ["accounts", "all"],
    queryFn: () => api<Account[]>("/accounts?owner=all"),
  });
  const categories = useQuery({
    queryKey: ["categories"],
    queryFn: () => api<Category[]>("/categories"),
  });
  const ignoredRecurring = useQuery({
    queryKey: ["ignored-recurring-expenses", ownerFilter],
    queryFn: () => api<IgnoredRecurringExpense[]>(`/recurring-expenses/ignored?owner=${ownerFilter}`),
  });
  const recurringDefinitions = useQuery({
    queryKey: ["recurring-expenses", ownerFilter, "including-inactive"],
    queryFn: () => api<RecurringExpenseDefinition[]>(`/recurring-expenses?owner=${ownerFilter}&include_inactive=true`),
  });
  const resumeRecurring = useMutation({
    mutationFn: (id: number) => api(`/recurring-expenses/${id}`, { method: "PATCH", body: JSON.stringify({ active: true }) }),
    onSuccess: () => invalidateFinanceData(client),
  });

  const saveRecurring = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      api(
        editingRecurringId
          ? `/recurring-expenses/${editingRecurringId}`
          : "/recurring-expenses",
        {
          method: editingRecurringId ? "PATCH" : "POST",
          body: JSON.stringify(payload),
        },
      ),
    onSuccess: () => {
      invalidateFinanceData(client, ["spending-analysis"]);
      setRecurringOpen(false);
      setEditingRecurringId(null);
      setRecurringDraft(emptyRecurringDraft(ownerFilter));
    },
  });

  const deleteRecurring = useMutation({
    mutationFn: (id: number) => api(`/recurring-expenses/${id}`, { method: "DELETE" }),
    onSuccess: () => invalidateFinanceData(client, ["spending-analysis"]),
  });

  const ignoreDetectedRecurring = useMutation({
    mutationFn: (item: SpendingAnalysis["recurring_expenses"][number]) =>
      api("/recurring-expenses/ignore-detected", {
        method: "POST",
        body: JSON.stringify({ account_id: item.account_id, name: item.name }),
      }),
    onSuccess: () => {
      invalidateFinanceData(client, ["spending-analysis","ignored-recurring-expenses"]);
    },
  });

  const restoreIgnoredRecurring = useMutation({
    mutationFn: (id: number) => api(`/recurring-expenses/ignored/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      invalidateFinanceData(client, ["spending-analysis","ignored-recurring-expenses"]);
    },
  });

  function openNewRecurring() {
    setEditingRecurringId(null);
    setRecurringDraft(emptyRecurringDraft(ownerFilter));
    saveRecurring.reset();
    setRecurringOpen(true);
  }

  function openEditRecurring(item: SpendingAnalysis["recurring_expenses"][number]) {
    setEditingRecurringId(item.source === "custom" ? item.id : null);
    setRecurringDraft({
      name: item.name,
      match_name: item.source === "detected" ? item.name : item.match_name || "",
      amount: String(item.average_amount),
      due_day: item.due_day ? String(item.due_day) : "",
      account_id: item.account_id ? String(item.account_id) : "",
      category_id: item.category_id ? String(item.category_id) : String(categories.data?.find((category) => category.name === item.category_name)?.id || ""),
      owner: item.owner || accounts.data?.find((account) => account.id === item.account_id)?.owner || "me",
      note: item.note || "",
    });
    saveRecurring.reset();
    setRecurringOpen(true);
  }

  function submitRecurring(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    saveRecurring.mutate({
      name: recurringDraft.name.trim(),
      match_name: recurringDraft.match_name || null,
      amount: Number(recurringDraft.amount),
      due_day: recurringDraft.due_day ? Number(recurringDraft.due_day) : null,
      account_id: recurringDraft.account_id ? Number(recurringDraft.account_id) : null,
      category_id: recurringDraft.category_id ? Number(recurringDraft.category_id) : null,
      owner: recurringDraft.owner,
      note: recurringDraft.note.trim() || null,
      active: true,
    });
  }

  const data = health.data;
  const recommendations = makeRecommendations(data);
  const componentsByKey = Object.fromEntries(
    (data?.components || []).map((component) => [component.key, component]),
  );
  const compactIndicators = [
    { key: "savings", label: "儲蓄率" },
    { key: "debt", label: "負債支出比" },
    { key: "emergency", label: "緊急預備金" },
  ].map((item) => {
    const component = componentsByKey[item.key];
    return { ...item, component, state: indicatorState(item.key, component?.value ?? null) };
  });
  const validIndicatorCount = compactIndicators.filter((item) => item.component?.value !== null && item.component?.value !== undefined).length;
  const totalExpense = spending.data?.month_expense || 0;
  const categoryExpenses = spending.data?.category_expenses || [];
  const recurringExpenses = spending.data?.recurring_expenses || [];
  const monthLabel = displayMonth(selectedMonth);
  const primaryLoading = health.isLoading || dashboard.isLoading;
  const primaryError = (health.isError && !health.data) || (dashboard.isError && !dashboard.data);

  return (
    <>
      <PageHeader
        eyebrow="分析"
        title="財務健康分析"
      />

      {!primaryError && (health.isError || dashboard.isError) && <p role="alert" className="mb-4 flex items-center gap-2 text-amber-800"><AlertTriangle size={18} aria-hidden="true" /><span className="sr-only">更新失敗，目前保留上次的分析。</span><Button variant="ghost" icon={<RotateCcw size={18} />} label="重試" onClick={() => { health.refetch(); dashboard.refetch(); }} /></p>}
      {spending.isError && spending.data && <p role="alert" className="mb-4 flex items-center gap-2 text-amber-800"><AlertTriangle size={18} aria-hidden="true" /><span className="sr-only">消費資料更新失敗，目前保留上次結果。</span><Button variant="ghost" icon={<RotateCcw size={18} />} label="重試" onClick={() => spending.refetch()} /></p>}
      {(deleteRecurring.isError || ignoreDetectedRecurring.isError) && <p role="alert" className="mb-4 text-red-700">固定花費尚未移除，請重試。{deleteRecurring.error?.message || ignoreDetectedRecurring.error?.message}</p>}
      {primaryError ? (
        <Card>
          <EmptyState
            icon={<AlertTriangle size={24} />}
            title="財務分析載入失敗"
            description="資料仍安全保留，請檢查連線後重新載入。"
            action={<Button icon={<RotateCcw size={19} />} label="重新載入" onClick={() => { health.refetch(); dashboard.refetch(); }} />}
          />
        </Card>
      ) : primaryLoading || !data ? (
        <div className="space-y-6" aria-label="正在載入財務分析" aria-busy="true">
          <Card className="p-6">
            <div className="flex items-center justify-between"><Skeleton className="h-5 w-28" /><Skeleton className="h-7 w-24 rounded-full" /></div>
            <div className="mt-4 grid gap-2.5 md:grid-cols-3 md:gap-6">
              {[1, 2, 3].map((item) => <Skeleton key={item} className="h-16 rounded-2xl md:h-48" />)}
            </div>
          </Card>
          <Card className="p-6">
            <div className="flex items-center justify-between"><Skeleton className="h-5 w-36" /><Skeleton className="h-11 w-44" /></div>
            <Skeleton className="mt-6 h-64 rounded-2xl" />
          </Card>
        </div>
      ) : (
        <>
          <Card className="p-5 sm:p-6">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-slate-400"><Gauge size={20} aria-hidden="true" /><span className="sr-only">財務提醒</span></h2>
              <Badge tone={validIndicatorCount === 3 ? "green" : "amber"}>{validIndicatorCount}/3<span className="sr-only"> 指標有資料</span></Badge>
            </div>

            <div className="mt-4 grid gap-2.5 md:grid-cols-3 md:gap-6">
              {compactIndicators.map((item) => {
                const value = item.component?.value ?? null;
                const isMissing = value === null;
                const needsAttention = !isMissing && item.state.label === "需留意";
                return (
                  <div key={item.key} className="flex items-center gap-3 rounded-2xl bg-slate-50 px-4 py-3 md:block md:p-5">
                    <div className="flex items-start justify-between gap-3">
                      <div className={`grid size-10 shrink-0 place-items-center rounded-xl ${item.state.iconClass}`}>
                        {isMissing ? <CircleHelp size={18} /> : needsAttention ? <AlertTriangle size={18} /> : <CheckCircle2 size={18} />}
                      </div>
                      <span className="sr-only">{item.state.label}</span>
                    </div>
                    <div className="min-w-0 flex-1 md:mt-4">
                      <p className="text-xs text-slate-500">{item.label}</p>
                      <p className="font-display text-2xl font-semibold tracking-tight text-ink md:mt-1 md:text-3xl">{componentValue(item.key, value)}</p>
                    </div>
                    {(needsAttention || isMissing) && (
                      <p className="sr-only">{item.state.message}</p>
                    )}
                  </div>
                );
              })}
            </div>
          </Card>

          <Card className="mt-6 p-5 sm:p-6">
            <div className="flex items-center gap-3 sm:justify-between">
              <div className="flex shrink-0 items-center gap-3">
                <div className="rounded-xl bg-accent-soft p-2.5 text-accent"><PieChartIcon size={18} /></div>
                <div className="sr-only">
                  <h2>本月消費分布</h2>
                  <p>{monthLabel} · {ownerFilterLabels[ownerFilter]}</p>
                </div>
              </div>
              <div className="flex min-w-0 flex-1 items-center gap-2 sm:flex-none sm:items-end">
                <label className="block min-w-0 flex-1 sm:flex-none">
                  <span className="sr-only">查看月份</span>
                  <MonthInput
                    className="w-full sm:w-44"
                    value={selectedMonth}
                    onChange={(event) => setSelectedMonth(event.target.value || taipeiMonthInputValue())}
                  />
                </label>
                {/* On phones the donut's centre already shows this total. */}
                <div className="hidden rounded-xl bg-slate-50 px-4 py-2.5 sm:block sm:min-w-32 sm:text-right">
                  <p className="text-xs text-slate-500">當月總支出</p>
                  {spending.isPending
                    ? <Skeleton className="mt-1 h-6 w-24 sm:ml-auto" />
                    : <p className="mt-0.5 font-display text-xl font-semibold tracking-tight text-slate-800">{spending.data ? <Amount value={money(totalExpense)} /> : "—"}</p>}
                </div>
              </div>
            </div>

            <Swap id={`${selectedMonth} ${spending.status}`}>
            {spending.isError && !spending.data ? (
              <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50 p-5 text-center">
                <AlertTriangle size={22} className="mx-auto text-amber-700" aria-hidden="true" />
                <p className="sr-only">這個月份的消費資料載入失敗。目前不會顯示 TWD 0，以免誤以為沒有消費。</p>
                <Button className="mx-auto mt-4" variant="secondary" icon={<RotateCcw size={19} />} label="重新載入" onClick={() => spending.refetch()} />
              </div>
            ) : spending.isPending ? (
              <div className="mt-6 grid gap-7 lg:grid-cols-[320px_1fr] lg:items-center" aria-busy="true">
                <Skeleton className="mx-auto h-60 w-60 rounded-full" />
                <div className="space-y-4">{[1, 2, 3, 4].map((item) => <Skeleton key={item} className="h-9" />)}</div>
              </div>
            ) : categoryExpenses.length ? (
              <div className="mt-4 grid gap-3 lg:mt-6 lg:grid-cols-[320px_1fr] lg:items-center lg:gap-7">
                <div className="mx-auto w-full max-w-[320px] [&_*]:outline-none">
                  <div className="relative h-[224px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart accessibilityLayer={false}>
                        <Pie
                          data={categoryExpenses}
                          dataKey="value"
                          nameKey="name"
                          cx="50%"
                          cy="50%"
                          innerRadius={70}
                          outerRadius={105}
                          paddingAngle={2}
                          cornerRadius={6}
                          isAnimationActive={false}
                          stroke="transparent"
                        >
                          {categoryExpenses.map((item, index) => (
                            <Cell key={item.name} fill={categoryColorOf(item.name)} />
                          ))}
                        </Pie>
                        {spendingTooltipHost && (
                          <Tooltip
                            portal={spendingTooltipHost}
                            isAnimationActive={false}
                            wrapperStyle={{ width: "100%", whiteSpace: "normal", pointerEvents: "none" }}
                            contentStyle={{ borderRadius: 8, borderColor: chartTheme.grid, backgroundColor: "#fafaf8", whiteSpace: "normal", overflowWrap: "anywhere" }}
                            itemStyle={{ overflowWrap: "anywhere" }}
                            formatter={(value) => money(Number(value))}
                          />
                        )}
                      </PieChart>
                    </ResponsiveContainer>
                    <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                      <p className="text-xs text-slate-500">總消費</p>
                      <p className="font-display text-xl font-semibold tracking-tight text-slate-800"><Amount value={money(totalExpense)} /></p>
                    </div>
                  </div>
                  {/* Room for the tap-to-see tooltip, kept small so the list follows the donut closely. */}
                  <div ref={setSpendingTooltipHost} className="relative min-h-10" />
                </div>

                <div className="space-y-4">
                  {categoryExpenses.map((item, index) => {
                    const percentage = totalExpense ? (item.value / totalExpense) * 100 : 0;
                    return (
                      <div key={item.name}>
                        <div className="mb-2 flex items-center gap-3">
                          <span className="w-5 text-xs font-semibold text-slate-400">{index + 1}</span>
                          <span className="size-2.5 shrink-0 rounded-full" style={{ backgroundColor: categoryColorOf(item.name) }} />
                          <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-700">{item.name}</span>
                          <span className="text-sm font-bold text-slate-800">{money(item.value)}</span>
                          <span className="w-14 text-right text-xs font-semibold text-slate-400">{number(percentage, 1)}%</span>
                        </div>
                        <div className="ml-8 h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full transition-[width]"
                            style={{ width: `${Math.min(100, percentage)}%`, backgroundColor: categoryColorOf(item.name) }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : (
              <EmptyState
                icon={<ShoppingBag size={24} />}
                title="這個月份還沒有消費"
                description="選擇其他月份，或新增、匯入支出後查看餐飲、購物、交通等分類。"
              />
            )}
            </Swap>
          </Card>

          <Card className="mt-6 p-5 sm:p-6">
            {/* One row: icon, monthly total, then the two buttons (2026-12-19: no loose button row). */}
            <div className="flex items-center gap-2.5">
              <div className="shrink-0 rounded-xl bg-accent-soft p-2.5 text-accent"><Repeat2 size={18} /></div>
              <h2 className="sr-only">每月固定花費</h2>
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs text-slate-500"><span aria-hidden="true">每月固定花費</span><span className="sr-only">預估每月固定支出</span></p>
                <p className="truncate font-display text-xl font-semibold tracking-tight text-slate-800">{spending.data ? <Amount value={money(spending.data.estimated_recurring_total || 0)} /> : "—"}</p>
              </div>
              <Button variant="secondary" icon={<EyeOff size={19} />} label={`已忽略／停用${ignoredRecurring.data?.length ? ` ${ignoredRecurring.data.length}` : ""}`} badge={ignoredRecurring.data?.length || undefined} onClick={() => setIgnoredRecurringOpen(true)} />
              <Button variant="secondary" icon={<Plus size={20} />} label="自訂固定花費" onClick={openNewRecurring} />
            </div>

            {spending.isError && !spending.data ? (
              <div className="mt-5 rounded-2xl bg-slate-50 p-5 text-center text-sm text-slate-500">固定花費暫時無法載入，請先重新載入上方的消費資料。</div>
            ) : spending.isPending ? (
              <div className="mt-5 h-36 animate-pulse rounded-2xl bg-slate-100" />
            ) : recurringExpenses.length ? (
              <div className="mt-5 grid min-w-0 gap-3 [grid-template-columns:repeat(auto-fit,minmax(min(100%,36rem),1fr))]">
                {recurringExpenses.map((item) => (
                  <Appear
                    motion="row"
                    key={`${item.source}-${item.id || `${item.account_name}-${item.name}`}`}
                    className="min-w-0 overflow-hidden rounded-2xl border border-slate-200/80 p-4 sm:p-5"
                  >
                    <div className="flex min-w-0 flex-col gap-3 sm:flex-row sm:items-start">
                      <div className="flex min-w-0 items-start gap-3 sm:flex-1">
                        <div className="grid size-10 shrink-0 place-items-center rounded-xl bg-slate-100 text-ink">
                          <CalendarDays size={18} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex min-w-0 flex-wrap items-center gap-2 sm:flex-nowrap">
                            <p
                              className="w-full min-w-0 break-words font-semibold text-slate-800 [overflow-wrap:anywhere] sm:w-auto sm:flex-1 sm:truncate"
                              title={item.name}
                            >
                              {item.name}
                            </p>
                            <span className="shrink-0 whitespace-nowrap"><Badge>{item.category_name}</Badge></span>
                            <span className="shrink-0 whitespace-nowrap">
                              <Badge tone={item.source === "custom" ? "blue" : "slate"}>
                                {item.confirmed ? "已確認" : item.source === "custom" ? "自行新增" : "待確認"}
                              </Badge>
                            </span>
                            <span className="shrink-0 whitespace-nowrap">
                              <Badge tone={item.status === "recorded" ? "green" : "amber"}>
                                {item.status === "recorded" ? "本月已發生" : "本月未出現"}
                              </Badge>
                            </span>
                          </div>
                          <p className="mt-1 break-words text-xs text-slate-400 [overflow-wrap:anywhere]">
                            {item.account_name}
                            {item.source === "custom"
                              ? item.due_day
                                ? ` · 每月 ${item.due_day} 日`
                                : " · 未指定扣款日"
                              : ` · 近六個月出現 ${item.months_detected} 個月`}
                          </p>
                        </div>
                      </div>
                      <div className="flex min-w-0 items-center justify-between gap-3 border-t border-slate-100 pt-3 sm:block sm:shrink-0 sm:border-0 sm:pt-0 sm:text-right">
                        <div className="flex flex-wrap items-center gap-2">
                          <div>
                            <p className="whitespace-nowrap font-bold text-slate-800">
                              {money(item.status === "recorded" ? item.current_month_amount : item.average_amount)}
                            </p>
                            <p className="mt-1 text-xs text-slate-400">
                              {item.status === "recorded" ? "當月金額" : "過去平均"}
                            </p>
                          </div>
                        </div>
                        {item.source === "custom" && item.id ? (
                          <div className="flex justify-end gap-1 sm:mt-2">
                            <button
                              type="button"
                              className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                              aria-label={`編輯${item.name}`}
                              onClick={() => openEditRecurring(item)}
                            >
                              <Pencil size={14} />
                            </button>
                            <button
                              type="button"
                              className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label={`停用${item.name}`}
                              onClick={() => {
                                if (window.confirm(`停用「${item.name}」固定花費？不會刪除交易，之後可以恢復。`)) {
                                  deleteRecurring.mutate(item.id as number);
                                }
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ) : item.source === "detected" && item.account_id ? (
                          <div className="flex justify-end sm:mt-2">
                            <Button variant="ghost" icon={<Pencil size={16} />} label={`確認／改名 ${item.name}`} className="size-9" onClick={() => openEditRecurring(item)} />
                            <button
                              type="button"
                              className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600"
                              aria-label={`移除自動辨識固定花費 ${item.name}`}
                              disabled={ignoreDetectedRecurring.isPending}
                              onClick={() => {
                                if (window.confirm(`不再把「${item.name}」辨識為固定花費嗎？原始交易不會被刪除。`)) {
                                  ignoreDetectedRecurring.mutate(item);
                                }
                              }}
                            >
                              <Trash2 size={14} />
                            </button>
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </Appear>
                ))}
              </div>
            ) : (
              // Nothing yet: the row above already shows TWD 0 and its own + (no second big icon and + here).
              <p className="sr-only">還沒有辨識到固定花費。可以自行建立房貸、車貸、信貸、月費與訂閱；交易重複出現後也會自動辨識。</p>
            )}
            <p className="sr-only">固定花費僅供每月預估，不會直接扣款。確認後會持續保留；實際消費匯入時標示「當月已發生」。停用或忽略不會刪除交易。</p>
          </Card>

          <Dialog
            open={ignoredRecurringOpen}
            onClose={() => setIgnoredRecurringOpen(false)}
            title="已忽略或停用的固定花費"
            description="已確認項目恢復後會持續顯示；自動辨識項目恢復後會重新依交易判斷。"
          >
            {recurringDefinitions.data?.filter((item) => !item.active).map((item) => (
              <Appear motion="row" key={item.id} className="mb-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 p-3"><span className="flex items-center gap-2">{item.name}<EyeOff size={14} className="text-slate-400" aria-label="已停用" /></span><Button variant="secondary" icon={<Undo2 size={19} />} label={`恢復固定花費 ${item.name}`} disabled={resumeRecurring.isPending} onClick={() => resumeRecurring.mutate(item.id)} /></Appear>
            ))}
            {recurringDefinitions.isError && <p role="alert" className="flex items-center gap-2 text-red-700"><AlertTriangle size={18} aria-label="停用項目載入失敗" /><Button variant="ghost" icon={<RotateCcw size={18} />} label="重試" onClick={() => recurringDefinitions.refetch()} /></p>}
            {restoreIgnoredRecurring.isError && <p role="alert" className="text-sm text-red-700">{restoreIgnoredRecurring.error.message}</p>}
            {resumeRecurring.isError && <p role="alert" className="text-sm text-red-600">{resumeRecurring.error.message}</p>}
            {ignoredRecurring.isPending ? (
              <div className="space-y-3">
                <Skeleton className="h-20 w-full rounded-2xl" />
                <Skeleton className="h-20 w-full rounded-2xl" />
              </div>
            ) : ignoredRecurring.isError ? (
              <EmptyState
                icon={<AlertTriangle size={24} />}
                title="無法載入已忽略項目"
                description="請檢查連線後重新載入。"
                action={<Button icon={<RotateCcw size={19} />} label="重新載入" onClick={() => ignoredRecurring.refetch()} />}
              />
            ) : ignoredRecurring.data?.length ? (
              <div className="space-y-3">
                {ignoredRecurring.data.map((item) => (
                  <Appear motion="row" key={item.id} className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-800">{item.name}</p>
                      <p className="mt-1 text-xs text-slate-400">{item.account_name} · {item.owner_label}</p>
                    </div>
                    <Button
                      variant="secondary"
                      icon={<Undo2 size={19} />}
                      label={`恢復辨識 ${item.name}`}
                      disabled={restoreIgnoredRecurring.isPending}
                      onClick={() => restoreIgnoredRecurring.mutate(item.id)}
                    />
                  </Appear>
                ))}
              </div>
            ) : recurringDefinitions.data?.some((item) => !item.active) ? null : (
              <EmptyState
                icon={<EyeOff size={24} />}
                title="沒有已忽略項目"
                description="你移除的自動辨識固定花費會集中顯示在這裡。"
              />
            )}
          </Dialog>

          <Dialog
            open={recurringOpen}
            onClose={() => setRecurringOpen(false)}
            title={editingRecurringId ? "編輯固定花費" : recurringDraft.match_name ? "確認固定花費" : "新增固定花費"}
            description="設定每月通常會發生的支出；這裡不會直接建立交易或扣款。"
          >
            <form className="space-y-5" onSubmit={submitRecurring}>
              <Field label="名稱" hint={recurringDraft.match_name ? `原始商家：${recurringDraft.match_name}；改名後仍會比對原始交易。` : undefined}>
                <Input list="recurring-name-presets" value={recurringDraft.name} onChange={(event) => setRecurringDraft((draft) => ({ ...draft, name: event.target.value }))} placeholder="例如：房租、手機費" required />
                <datalist id="recurring-name-presets">{recurringPresets.map((preset) => <option key={preset} value={preset} />)}</datalist>
              </Field>

                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="每月金額（TWD）">
                    <Input
                      type="number"
                      inputMode="decimal"
                      min="1"
                      step="any"
                      value={recurringDraft.amount}
                      onChange={(event) => setRecurringDraft((draft) => ({ ...draft, amount: event.target.value }))}
                      placeholder="例如：12000"
                      required
                    />
                  </Field>
                  <Field label="每月扣款日" hint="日期不固定可以留空。">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min="1"
                      max="31"
                      value={recurringDraft.due_day}
                      onChange={(event) => setRecurringDraft((draft) => ({ ...draft, due_day: event.target.value }))}
                      placeholder="例如：5"
                    />
                  </Field>
                </div>


              <FormOptions title="其他設定（帳戶、分類、備註）">
                <div className="grid gap-4 sm:grid-cols-2">
                  <Field label="所有人">
                    <Select
                      value={recurringDraft.owner}
                      onChange={(event) => setRecurringDraft((draft) => ({ ...draft, owner: event.target.value }))}
                    >
                      {recurringOwnerOptions.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                    </Select>
                  </Field>
                  <Field label="付款或貸款帳戶" hint="還沒建立帳戶也可以留空。">
                    <Select
                      value={recurringDraft.account_id}
                      onChange={(event) => setRecurringDraft((draft) => ({ ...draft, account_id: event.target.value }))}
                    >
                      <option value="">不指定帳戶</option>
                      {accounts.data?.map((account) => (
                        <option key={account.id} value={account.id}>{account.name}（{account.owner_label}）</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="支出分類">
                    <Select
                      value={recurringDraft.category_id}
                      onChange={(event) => setRecurringDraft((draft) => ({ ...draft, category_id: event.target.value }))}
                    >
                      <option value="">不指定分類</option>
                      {categories.data?.filter((category) => category.kind === "expense").map((category) => (
                        <option key={category.id} value={category.id}>{category.name}</option>
                      ))}
                    </Select>
                  </Field>
                  <Field label="備註">
                    <Input
                      value={recurringDraft.note}
                      onChange={(event) => setRecurringDraft((draft) => ({ ...draft, note: event.target.value }))}
                      placeholder="例如：剩餘 24 期"
                    />
                  </Field>
                </div>
              </FormOptions>

              {saveRecurring.isError && <p className="text-sm text-red-600">{(saveRecurring.error as Error).message}</p>}
              <div className="mobile-safe-actions sticky bottom-0 -mx-4 flex justify-end gap-2 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:p-0">
                <Button type="submit" icon={<Check size={22} />} className="size-12" busy={saveRecurring.isPending} disabled={saveRecurring.isPending}
                  label={saveRecurring.isPending ? "儲存中…" : editingRecurringId ? "儲存修改" : recurringDraft.match_name ? "確認並持續追蹤" : "建立固定花費"} />
              </div>
            </form>
          </Dialog>

          <div className="mt-6 grid gap-6 xl:grid-cols-[1.25fr_.75fr]">
            <Card className="p-6">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-accent-soft p-2.5 text-accent"><TrendingUp size={18} /></div>
                <h2 className="sr-only">現金流趨勢</h2>
                <ChartLegend className="ml-auto" items={[{ name: "收入", color: chartTheme.ink }, { name: "支出", color: chartTheme.muted }]} />
              </div>
              <div className="mt-5 h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dashboard.data?.cashflow_trend || []} accessibilityLayer={false}>
                    <CartesianGrid vertical={false} stroke={chartTheme.grid} strokeDasharray="4 4" />
                    <XAxis dataKey="month" tickLine={false} axisLine={false} />
                    <YAxis width={70} tickLine={false} axisLine={false} tickFormatter={(value) => `${value / 1000}k`} />
                    <Tooltip formatter={(value) => money(Number(value))} cursor={{ fill: "rgba(17, 17, 17, .05)" }} />
                    <Bar dataKey="income" name="收入" fill={chartTheme.ink} radius={[5, 5, 0, 0]} maxBarSize={34} />
                    <Bar dataKey="expense" name="支出" fill={chartTheme.muted} radius={[5, 5, 0, 0]} maxBarSize={34} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>

            <Card className="p-6">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-amber-50 p-2.5 text-amber-600"><Lightbulb size={18} /></div>
                <h2 className="sr-only">本月建議</h2>
              </div>
              {recommendations.length ? (
                <div className="mt-5 space-y-3">
                  {recommendations.map((item, index) => (
                    <div key={index} className="rounded-xl border border-slate-100 bg-slate-50/70 p-4">
                      <div className="flex items-start gap-3">
                        <span className="grid size-6 shrink-0 place-items-center rounded-full bg-white text-xs font-bold text-emerald-700 shadow-sm">{index + 1}</span>
                        <p className="text-sm leading-6 text-slate-600">{item}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <EmptyState icon={<ShieldCheck size={24} />} title="目前狀況穩定" description="繼續定期更新帳戶與交易資料。" />
              )}
            </Card>
          </div>

          <section className="sr-only">
            <div>
              <div>
                <h2>指標說明</h2>
                <p>
                  儲蓄率＝（近 90 天平均月收入－平均月支出）÷平均月收入；緊急預備金＝流動資產÷平均必要支出；
                  負債支出比＝近 90 天平均每月還款÷平均月收入。這些數字只用於提醒，不會再合併成容易誤解的總分。
                </p>
              </div>
            </div>
          </section>
        </>
      )}
    </>
  );
}

export function makeRecommendations(health?: HealthScore) {
  if (!health) return [];
  const result: string[] = [];
  const byKey = Object.fromEntries(health.components.map((item) => [item.key, item]));
  const savings = byKey.savings?.value;
  const emergency = byKey.emergency?.value;
  const debt = byKey.debt?.value;
  if (typeof savings === "number" && savings < 20) {
    result.push(`目前儲蓄率約 ${number(savings, 1)}%，可先從最高的非必要支出分類開始調整。`);
  }
  if (typeof emergency === "number" && emergency < 3) {
    result.push(`緊急預備金約可支撐 ${number(emergency, 1)} 個月，建議先以 3 個月必要支出為短期目標。`);
  }
  if (typeof debt === "number" && debt > 30) {
    result.push(`負債支出比為 ${number(debt, 1)}%，新增負債前應先降低每月還款壓力。`);
  }
  const hasIncomeBasedIndicator = typeof savings === "number" || typeof debt === "number";
  if (!hasIncomeBasedIndicator) {
    result.push("補上最近三個月的收入交易，才能計算儲蓄率與負債支出比。");
  }
  return result.slice(0, 3);
}
