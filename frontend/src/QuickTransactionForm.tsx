import { type FormEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link } from "react-router-dom";
import { Check, CircleAlert, Eraser, Plus, WalletCards } from "lucide-react";
import type { Category } from "./types";
import type { AccountChoice } from "./offlineReference";
import { currencyOptions } from "./currencies";
import { taipeiDateInputValue } from "./date";
import { CategoryBadge, categoryColors } from "./categoryIcons";
import { useChartTheme } from "./chartTheme";
import { Button, DateInput, FormOptions, Input, Select } from "./ui";

const recentKey = (owner: string, kind: string) => `finance.recent-transaction-account.v2.${owner}.${kind}`;
const legacyRecentKey = (owner: string) => `finance.recent-transaction-account.${owner}`;
const draftKey = (owner: string, kind: string) => `finance.quick-draft.${owner}.${kind}`;
export function clearQuickDraft(owner: string, kind: string) {
  try { sessionStorage.removeItem(draftKey(owner, kind)); } catch { /* unavailable */ }
}
/** The type (expense/income) of an entry someone started typing but has not saved, if any. */
export function unfinishedDraftKind(owner: string) {
  try {
    return (["expense", "income"] as const).find((kind) => JSON.parse(sessionStorage.getItem(draftKey(owner, kind)) || "{}").amount);
  } catch { return undefined; }
}
export function readRememberedTransactionAccount(owner: string, kind: string) {
  try { return localStorage.getItem(recentKey(owner, kind)) || localStorage.getItem(legacyRecentKey(owner)) || ""; }
  catch { return ""; }
}
export function rememberTransactionAccount(owner: string, kind: string, accountId: number) {
  if (!Number.isFinite(accountId) || accountId <= 0) return;
  try { localStorage.setItem(recentKey(owner, kind), String(accountId)); } catch { /* unavailable storage */ }
}

/** What gets saved as the description when the person typed none: the category, else 支出/收入. */
export function quickDescription(typed: string, categoryName: string | undefined, kind: "income" | "expense") {
  return typed.trim() || categoryName || (kind === "expense" ? "支出" : "收入");
}

const emptyDraft = () => ({ amount: "", description: "", transaction_date: taipeiDateInputValue(), category_id: "", note: "" });

/**
 * 3-second record (2026-12-19): type the amount, tap a category icon, done.
 * Tapping a category saves at once; ✓ saves with the category marked before, or lets the system pick one.
 * Account, date and note default to the last-used account and today; no words on screen.
 */
export default function QuickTransactionForm({ kind, accounts, categories, owner, pending, error, onSubmit, onCancel }: {
  kind: "income" | "expense"; accounts: AccountChoice[]; categories: Category[]; owner: string;
  pending: boolean; error?: string; onSubmit: (event: FormEvent<HTMLFormElement>) => void; onCancel: () => void;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [draft, setDraft] = useState(() => {
    try { return { ...emptyDraft(), ...JSON.parse(sessionStorage.getItem(draftKey(owner, kind)) || "{}") }; }
    catch { return emptyDraft(); }
  });
  const [accountId, setAccountId] = useState(() => {
    const recent = readRememberedTransactionAccount(owner, kind);
    return String(accounts.find((account) => String(account.id) === draft.accountId)?.id || accounts.find((account) => String(account.id) === recent)?.id || accounts[0]?.id || "");
  });
  const account = accounts.find((item) => String(item.id) === accountId);
  const [currency, setCurrency] = useState(draft.currency || account?.currency || "TWD");
  const theme = useChartTheme(); // before the early return below: hooks must run on every render
  useEffect(() => {
    try { sessionStorage.setItem(draftKey(owner, kind), JSON.stringify({ ...draft, accountId, currency })); } catch { /* unavailable */ }
  }, [draft, accountId, currency, owner, kind]);
  if (!accounts.length) return <div className="grid place-items-center py-10">
    <Link to="/accounts?quick=create" onClick={onCancel} aria-label="建立帳戶" className="grid size-16 place-items-center rounded-full bg-forest text-white shadow-sm"><Plus size={28} aria-hidden="true" /></Link>
  </div>;

  const kindCategories = categories.filter((category) => category.kind === kind);
  const chosenCategory = kindCategories.find((category) => String(category.id) === String(draft.category_id));
  const amountLabel = kind === "expense" ? "花費金額" : "收到金額";
  const accountLabel = kind === "expense" ? "付款帳戶" : "入帳帳戶";
  const colorOf = categoryColors(categories, theme.categoryTiles, theme.income);

  function saveWithCategory(categoryId: string) {
    flushSync(() => setDraft((current: typeof draft) => ({ ...current, category_id: categoryId })));
    formRef.current?.requestSubmit();
  }
  /** With an amount the tap saves. Without one it marks the category and asks for the amount; ✓ then saves both. */
  function tapCategory(categoryId: string) {
    if (draft.amount) return saveWithCategory(categoryId);
    setDraft({ ...draft, category_id: String(draft.category_id) === categoryId ? "" : categoryId });
    formRef.current?.querySelector<HTMLInputElement>('input[name="amount"]')?.focus();
  }

  return <form ref={formRef} onSubmit={onSubmit} className="space-y-4 pb-4" aria-label={kind === "expense" ? "快速記錄支出" : "快速記錄收入"}>
    <input type="hidden" name="transaction_kind" value={kind} />
    <input type="hidden" name="category_id" value={draft.category_id} />
    <input type="hidden" name="description" value={quickDescription(draft.description, chosenCategory?.name, kind)} />
    <div className="flex items-center gap-2 rounded-3xl bg-slate-50 px-4 py-3">
      {/* Same colours as the type buttons (red out, green in); the classes follow dark mode. */}
      <span aria-hidden="true" className={`font-display text-3xl font-semibold ${kind === "expense" ? "text-red-600" : "text-emerald-600"}`}>{kind === "expense" ? "−" : "+"}</span>
      <Input name="amount" aria-label={amountLabel} type="number" min="0.01" step="any" inputMode="decimal" placeholder="0" value={draft.amount} onChange={(event) => setDraft({ ...draft, amount: event.target.value })} required autoFocus className="h-16 border-0 bg-transparent px-1 font-display text-4xl font-semibold tracking-tight shadow-none focus:ring-0" />
      <Select name="currency" aria-label="幣別" value={currency} onChange={(event) => setCurrency(event.target.value)} className="h-10 w-[5.5rem] shrink-0 text-xs">{currencyOptions(currency).map((value) => <option key={value}>{value}</option>)}</Select>
    </div>
    <div className="flex items-center gap-2">
      <WalletCards size={18} aria-hidden="true" className="shrink-0 text-slate-400" />
      <Select name="account_id" value={accountId} required onChange={(event) => {
        setAccountId(event.target.value);
        setCurrency(accounts.find((item) => String(item.id) === event.target.value)?.currency || "TWD");
      }} aria-label={accountLabel}><option value="" aria-label="選擇帳戶">—</option>{accounts.map((item) => <option key={item.id} value={item.id}>{item.name}（{item.owner_label}）</option>)}</Select>
    </div>
    <div role="group" aria-label="分類" className="grid grid-cols-4 gap-3 sm:grid-cols-5">
      <button type="button" aria-label={kind === "expense" ? "儲存支出" : "儲存收入"} data-quick-save="auto" disabled={pending || !accountId} onClick={() => saveWithCategory(String(draft.category_id || ""))}
        className="grid aspect-square place-items-center rounded-2xl bg-forest text-white shadow-sm transition active:scale-95 disabled:opacity-50">
        {/* ✓ = "just save it"; the universal confirm mark instead of a sparkle. */}
        <Check size={28} strokeWidth={2.75} aria-hidden="true" className={pending ? "animate-pulse" : ""} />
      </button>
      {kindCategories.map((category) => (
        <button key={category.id} type="button" aria-label={category.name} data-quick-save={category.id} aria-pressed={category === chosenCategory} disabled={pending || !accountId} onClick={() => tapCategory(String(category.id))}
          className={`grid aspect-square place-items-center rounded-2xl transition active:scale-95 disabled:opacity-50 ${category === chosenCategory ? "bg-accent-soft ring-2 ring-accent" : "bg-white ring-1 ring-slate-200/80 hover:ring-slate-300"}`}>
          <CategoryBadge name={category.name} icon={category.icon} tint={colorOf(category.name, kind === "income")} />
        </button>
      ))}
    </div>
    <FormOptions title={`日期、摘要與備註（${draft.transaction_date}）`}>
      <DateInput name="transaction_date" aria-label="日期" value={draft.transaction_date} onChange={(event) => setDraft({ ...draft, transaction_date: event.target.value })} required />
      <Input aria-label="摘要" maxLength={300} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder="✎" />
      <Input name="note" aria-label="備註" maxLength={1000} value={draft.note} onChange={(event) => setDraft({ ...draft, note: event.target.value })} placeholder="…" />
      {currency !== "TWD" && <Input name="fx_rate" aria-label={`1 ${currency} 可換多少 TWD（選填）`} type="number" min="0.00000001" step="any" placeholder={`1 ${currency} = ? TWD`} />}
    </FormOptions>
    {(draft.amount || draft.description || draft.note) && <div className="flex justify-end">
      <Button variant="ghost" icon={<Eraser size={18} />} label="清空草稿" disabled={pending} onClick={() => setDraft(emptyDraft())} />
    </div>}
    {error && <p role="alert" className="flex items-center gap-2 text-sm text-red-700"><CircleAlert size={16} aria-hidden="true" /><span className="sr-only">尚未儲存：</span>{error}</p>}
  </form>;
}
