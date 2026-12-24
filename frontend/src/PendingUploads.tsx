import { CloudUpload, CopyPlus, RefreshCw, Trash2 } from "lucide-react";
import { Appear } from "./motion";
import { removePending, retryPending, usePendingTransactions } from "./offlineQueue";
import { Badge, Button, Card, money } from "./ui";

/** Entries that are only on this phone so far. Shown on every page until they are uploaded. */
export default function PendingUploads({ className }: { className?: string }) {
  const pending = usePendingTransactions();
  return pending.length ? <Appear motion="grow" className={className}><PendingCard pending={pending} /></Appear> : null;
}

function PendingCard({ pending }: { pending: ReturnType<typeof usePendingTransactions> }) {
  return (
    <Card aria-label="待上傳" className="p-4">
      <h2 className="flex items-center gap-2 text-sm font-medium text-slate-600">
        <CloudUpload size={18} aria-hidden="true" />待上傳<Badge tone="amber">{pending.length}<span className="sr-only"> 筆，已存在這支手機，連線後會自動上傳</span></Badge>
      </h2>
      <ul className="mt-2 max-h-72 divide-y divide-slate-100 overflow-y-auto">
        {pending.map((item) => (
          <Appear as="li" motion="row" key={item.clientId} className="flex items-center gap-2 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium text-slate-800">{item.payload.description}</p>
              <p className="truncate text-xs tabular-nums text-slate-500">{item.payload.transaction_date.slice(5).replace("-", "/")} · {item.accountName}</p>
              {item.error && <p role="alert" className="mt-0.5 text-xs text-red-700">{item.error}</p>}
            </div>
            <p className="shrink-0 text-sm font-semibold tabular-nums text-ink">{money(item.payload.amount, item.payload.currency || "TWD")}</p>
            {item.error && (item.duplicate
              ? <Button variant="secondary" icon={<CopyPlus size={18} />} label={`${item.payload.description} 是另一筆，仍要記錄`} onClick={() => retryPending(item.clientId, true)} />
              : <Button variant="secondary" icon={<RefreshCw size={18} />} label={`重新上傳 ${item.payload.description}`} onClick={() => retryPending(item.clientId)} />)}
            <Button variant="ghost" icon={<Trash2 size={18} />} label={`刪除待上傳的 ${item.payload.description}`} onClick={() => {
              if (window.confirm(`刪除「${item.payload.description}」？這筆還沒上傳，刪除後無法復原。`)) removePending(item.clientId);
            }} />
          </Appear>
        ))}
      </ul>
    </Card>
  );
}
