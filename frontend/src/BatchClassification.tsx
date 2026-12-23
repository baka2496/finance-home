import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { invalidateFinanceData } from "./appQueries";
import { Appear } from "./motion";
import type { Category, Transaction } from "./types";
import { CheckCheck, CheckSquare, Square, Tags, Undo2, X, Check, CircleAlert } from "lucide-react";
import { Button, Select } from "./ui";

interface UndoItem { id: number; category_id: number | null; expected_category_id: number }
export default function BatchClassification({ rows, categories, selected, onSelect, active, onToggle, onSaved }: {
  rows: Transaction[]; categories: Category[]; selected: number[]; onSelect: (ids: number[]) => void;
  active: boolean; onToggle: () => void; onSaved: () => void;
}) {
  const client = useQueryClient();
  const [category, setCategory] = useState("");
  const [undo, setUndo] = useState<UndoItem[]>([]);
  const eligible = rows.filter((row) => row.can_correct && !row.excluded);
  const chosen = eligible.filter((row) => selected.includes(row.id));
  const kind = chosen[0]?.amount > 0 ? "income" : "expense";
  const mixed = chosen.some((row) => (row.amount > 0 ? "income" : "expense") !== kind);
  const change = useMutation({
    mutationFn: () => api<{ updated: number; undo: UndoItem[] }>("/transactions/classify-batch", { method: "POST", body: JSON.stringify({ ids: chosen.map((row) => row.id), category_id: Number(category) }) }),
    onSuccess: async (result) => { setUndo(result.undo); onSelect([]); setCategory(""); await invalidateFinanceData(client); onSaved(); },
  });
  const revert = useMutation({
    mutationFn: () => api("/transactions/classify-batch/undo", { method: "POST", body: JSON.stringify({ items: undo }) }),
    onSuccess: async () => { setUndo([]); await invalidateFinanceData(client); },
  });
  const busy = change.isPending || revert.isPending;
  return <section className="mb-4 space-y-3" aria-label="批次分類">
    <div className="flex flex-wrap items-center gap-2">
      <Button variant={active ? "primary" : "secondary"} icon={active ? <X size={19} /> : <Tags size={19} />} label={active ? "結束選取" : "批次分類"} aria-pressed={active} disabled={busy} onClick={onToggle} />
      {active && <Button variant="ghost" icon={selected.length ? <Square size={19} /> : <CheckSquare size={19} />} label={selected.length ? "取消選取" : "選取本頁可分類交易"} disabled={busy} onClick={() => onSelect(selected.length ? [] : eligible.map((row) => row.id))} />}
      {Boolean(undo.length) && <Button variant="secondary" icon={<Undo2 size={19} />} label={revert.isPending ? "復原中…" : `復原上次 ${undo.length} 筆分類`} badge={undo.length} disabled={busy} onClick={() => revert.mutate()} />}
    </div>
    {active && <Appear motion="grow" className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
      <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-700 tabular-nums"><CheckCheck size={16} aria-hidden="true" />{chosen.length}<span className="sr-only">筆已選。只變更勾選的交易，不建立店家規則、不影響其他月份。</span></p>
      {mixed ? <p role="alert" className="flex items-center gap-2 text-sm text-amber-700"><CircleAlert size={16} aria-hidden="true" />+ / −<span className="sr-only">請將收入與支出分開分類。</span></p> : <div className="flex items-center gap-2">
        <Select aria-label="批次套用分類" value={category} disabled={busy} onChange={(event) => setCategory(event.target.value)}><option value="">—</option>{categories.filter((item) => item.kind === kind).map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</Select>
        <Button icon={<Check size={20} />} label={change.isPending ? "儲存中…" : `確認套用 ${chosen.length} 筆`} busy={change.isPending} disabled={busy || !chosen.length || !categories.some((item) => String(item.id) === category && item.kind === kind)} onClick={() => { revert.reset(); change.mutate(); }} />
      </div>}
    </Appear>}
    {(change.isError || revert.isError) && <p role="alert" className="text-sm text-red-700">{(change.error || revert.error)?.message}；選取內容已保留，請重試。</p>}
    {change.isSuccess && !revert.isSuccess && <p role="status" className="text-emerald-700"><Check size={18} aria-label="批次分類已儲存。" /></p>}
    {revert.isSuccess && <p role="status" className="text-emerald-700"><Undo2 size={18} aria-label="已復原上次批次分類。" /></p>}
  </section>;
}
