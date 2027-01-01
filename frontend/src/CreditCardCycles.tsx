import { Link } from "react-router-dom";
import { CalendarCheck, ChevronDown, CreditCard, ReceiptText, RotateCcw, Settings2 } from "lucide-react";
import { Badge, Button, Card, Fact, SectionTitle, money } from "./ui";

interface Bill {
  id?: number;
  amount_due: number;
  remaining_due?: number;
  payments_total?: number;
  due_date: string;
  status: string;
  last_error?: string | null;
  period_start?: string | null;
  period_end?: string | null;
}

interface CycleAmount {
  amount: number;
  payments_total?: number;
  transaction_count: number;
  period_start?: string | null;
  period_end?: string | null;
}

export interface Cycle {
  rule_id: number;
  rule_name: string;
  card_account_id: number;
  payment_account_id?: number;
  currency: string;
  closing_day?: number | null;
  cycle_boundary_known: boolean;
  payment_due_day: number;
  current_cycle?: CycleAmount | null;
  unbilled: CycleAmount;
  next_cycle: CycleAmount;
  current_bill?: Bill | null;
  last_paid_bill?: Bill | null;
}

function billStatus(bill: Bill) {
  if (bill.status === "pending") {
    if ((bill.remaining_due ?? bill.amount_due) <= 0) return <Badge tone="green">已記錄繳款</Badge>;
    return <Badge tone="blue">{bill.payments_total ? "部分已記錄" : "待記錄繳款"}</Badge>;
  }
  if (bill.status === "insufficient_funds") return <Badge tone="amber">記帳餘額不足</Badge>;
  return <Badge tone="amber">需要確認</Badge>;
}

type CreditCardCyclesProps = {
  accountIds: number[];
  cycles?: Cycle[];
  isLoading?: boolean;
  isError?: boolean;
  onRetry?: () => void;
};

export default function CreditCardCycles({
  accountIds,
  cycles = [],
  isLoading = false,
  isError = false,
  onRetry,
}: CreditCardCyclesProps) {
  const visible = cycles.filter((cycle) => accountIds.includes(cycle.card_account_id));
  if (!accountIds.length) return null;
  // Nothing set up yet: no empty card with two lonely icons (setup lives in Settings).
  if (!isLoading && !isError && !visible.length) return null;

  // The cards above already hold their place while the periods load.
  if (isLoading && !visible.length) return <p role="status" className="sr-only">正在載入帳期…</p>;

  return (
    <Card className="mt-3 scroll-mt-24 px-4 py-1 sm:px-5" id="card-cycles">
      <SectionTitle className="pt-2.5">信用卡帳期與繳款</SectionTitle>
      <p className="sr-only">本期應繳以正式帳單為準；未收到帳單也可以記錄實際繳款。</p>
      {isError && (
        <div role="alert" className="flex min-h-11 items-center justify-between text-sm text-amber-700">
          <CreditCard size={18} aria-hidden="true" /><span className="sr-only">帳期暫時無法更新</span>
          {onRetry && <Button variant="ghost" icon={<RotateCcw size={18} />} label="重試" onClick={onRetry} />}
        </div>
      )}
      <div className="divide-y divide-slate-100">
        {visible.map((cycle) => {
          const recorded = (cycle.current_bill?.payments_total || 0) + (cycle.unbilled.payments_total || 0);
          const bill = cycle.current_bill;
          return (
            <details className="group scroll-mt-24" id={`card-cycle-${cycle.card_account_id}`} key={cycle.rule_id}>
              <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 text-sm font-semibold [&::-webkit-details-marker]:hidden">
                <CreditCard size={17} aria-hidden="true" className="shrink-0 text-slate-400" />
                <span className="min-w-0 truncate">{cycle.rule_name}</span>
                <span className="ml-auto flex shrink-0 items-center gap-1 text-xs font-normal tabular-nums text-slate-500"><CalendarCheck size={13} aria-hidden="true" /><span className="sr-only">每月 </span>{cycle.payment_due_day}<span className="sr-only"> 日繳款</span></span>
                <ChevronDown size={16} aria-hidden="true" className="shrink-0 text-slate-400 transition group-open:rotate-180" />
              </summary>
              <dl className="divide-y divide-slate-100 border-t border-slate-100">
                <Fact label="結帳日">
                  {cycle.cycle_boundary_known ? `每月 ${cycle.closing_day} 日` : <span className="font-normal text-amber-700">未確認</span>}
                </Fact>
                <Fact
                  label={cycle.cycle_boundary_known ? "未出帳欠款" : "待核對欠款"}
                  note={<>
                    <span>{cycle.unbilled.transaction_count} 筆{cycle.cycle_boundary_known && cycle.unbilled.period_start ? ` · ${cycle.unbilled.period_start} 起` : ""}</span>
                    {Boolean(cycle.unbilled.payments_total) && <> · <span>已沖抵 {money(cycle.unbilled.payments_total || 0, cycle.currency)}</span></>}
                  </>}
                >
                  <span>{money(cycle.unbilled.amount, cycle.currency)}</span>
                </Fact>
                <Fact
                  label={bill ? "本期剩餘應繳" : cycle.last_paid_bill ? "最近帳單" : "正式帳單"}
                  note={bill ? <>
                    <span>繳款日 {bill.due_date}</span>
                    {bill.period_start && bill.period_end && <span className="block">{bill.period_start}～{bill.period_end}</span>}
                    {bill.last_error && <span className="block text-amber-700">{bill.last_error}</span>}
                  </> : cycle.last_paid_bill && `期限 ${cycle.last_paid_bill.due_date}`}
                >
                  {bill && <span className="mr-2 inline-block">{billStatus(bill)}</span>}
                  <span>
                    {bill
                      ? money(bill.remaining_due ?? bill.amount_due, cycle.currency)
                      : cycle.last_paid_bill ? "已繳清" : "等待正式帳單"}
                  </span>
                </Fact>
                <Fact label="已記錄繳款" note={recorded > 0 && "財務居已記帳，請以銀行紀錄為準"}>
                  <span>
                    {recorded > 0
                      ? money(recorded, cycle.currency)
                      : cycle.last_paid_bill ? money(cycle.last_paid_bill.amount_due, cycle.currency) : "尚無紀錄"}
                  </span>
                </Fact>
              </dl>
              <div className="-mr-2 flex justify-end border-t border-slate-100 py-0.5">
                <Link
                  to={`/transactions?account=${cycle.card_account_id}&month=all&search=&unclassified=0&excluded=0&page=1`}
                  aria-label="查看這張卡的消費"
                  className="grid size-11 place-items-center rounded-full text-accent hover:bg-accent-soft"
                >
                  <ReceiptText size={19} aria-hidden="true" />
                </Link>
                <Link to="/settings#email" aria-label="管理自動記帳" className="grid size-11 place-items-center rounded-full text-accent hover:bg-accent-soft">
                  <Settings2 size={19} aria-hidden="true" />
                </Link>
              </div>
            </details>
          );
        })}
      </div>
    </Card>
  );
}
