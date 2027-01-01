import { type FormEvent, useState } from "react";
import { Check, CloudOff, CloudUpload, RefreshCw } from "lucide-react";
import { ExpenseIcon, IncomeIcon } from "./flowIcons";
import { type NewTransaction, recordTransaction, usePendingTransactions } from "./offlineQueue";
import { accountsFor, readOfflineReference } from "./offlineReference";
import { useOwnerFilter } from "./ownerFilter";
import PendingUploads from "./PendingUploads";
import QuickTransactionForm, { clearQuickDraft, rememberTransactionAccount } from "./QuickTransactionForm";
import { Swap } from "./motion";
import { transactionFromForm } from "./transactionForm";
import { AppLogo, Button, Card, money } from "./ui";

/** Shown instead of the app while the server cannot be reached: recording still works. */
export default function OfflineScreen({ checking }: { checking: boolean }) {
  const [reference] = useState(readOfflineReference);
  const [owner] = useOwnerFilter();
  const [kind, setKind] = useState<"expense" | "income">("expense");
  const [round, setRound] = useState(0);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [last, setLast] = useState<NewTransaction | null>(null);
  const waiting = usePendingTransactions().length;
  if (!reference) return null;
  const accounts = accountsFor(owner, reference.accounts);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const payload = transactionFromForm(new FormData(event.currentTarget));
    setPending(true);
    setError("");
    try {
      await recordTransaction(payload, accounts.find((account) => account.id === payload.account_id)?.name || "");
      rememberTransactionAccount(owner, kind, payload.account_id);
      clearQuickDraft(owner, kind);
      setLast(payload);
      setRound((value) => value + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "無法儲存");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="min-h-screen bg-canvas px-4 pb-10" style={{ paddingTop: "calc(1rem + env(safe-area-inset-top, 0px))" }} data-offline-screen>
      <main className="mx-auto max-w-md space-y-4">
        <div className="flex items-center gap-3">
          <AppLogo className="size-11 rounded-xl" />
          <h1 className="sr-only">離線記帳</h1>
          <p role="status" className="flex items-center gap-1.5 rounded-full bg-amber-50 px-3 py-2 text-sm font-medium text-amber-700">
            <CloudOff size={17} aria-hidden="true" />離線<span className="sr-only">，記下的帳會先存在這支手機，連線後自動上傳</span>
          </p>
          {waiting > 0 && <p className="flex items-center gap-1.5 text-sm font-medium tabular-nums text-slate-600"><CloudUpload size={17} aria-hidden="true" />待上傳 {waiting}</p>}
          <Button className="ml-auto" variant="secondary" icon={<RefreshCw size={20} className={checking ? "animate-spin" : ""} />} label="重新連線"
            onClick={() => window.dispatchEvent(new Event("finance:auth-changed"))} />
        </div>
        {last && (
          <p role="status" className="flex items-center gap-2 rounded-2xl bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-700">
            <Check size={18} aria-hidden="true" className="shrink-0" /><span className="truncate">{last.description}</span><span className="ml-auto shrink-0 tabular-nums">{money(last.amount, last.currency || "TWD")}</span><span className="sr-only">已存在這支手機</span>
          </p>
        )}
        <Card className="p-4">
          <div className="mb-4 grid grid-cols-2 gap-1 rounded-2xl bg-slate-100 p-1" role="group" aria-label="交易類型">
            {([["expense", "支出", ExpenseIcon, "text-red-600"], ["income", "收入", IncomeIcon, "text-emerald-600"]] as const).map(([value, label, Icon, tone]) => (
              <Button key={value} variant="ghost" icon={<Icon size={22} strokeWidth={2.5} />} label={label} aria-pressed={kind === value} disabled={pending}
                className={`h-12 w-full rounded-xl ${tone} ${kind === value ? "bg-white shadow-sm ring-1 ring-slate-200 dark:bg-slate-300/70" : "opacity-40 dark:opacity-60"}`} onClick={() => setKind(value)} />
            ))}
          </div>
          <Swap id={kind} resize>
          <QuickTransactionForm key={`${owner}-${kind}-${round}`} kind={kind} accounts={accounts} categories={reference.categories} owner={owner}
            pending={pending} error={error} onSubmit={submit} onCancel={() => undefined} />
          </Swap>
        </Card>
        <PendingUploads />
      </main>
    </div>
  );
}
