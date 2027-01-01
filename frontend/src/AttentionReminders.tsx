import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { api } from "./api";
import { ChevronRight, CircleAlert, RotateCcw } from "lucide-react";
import { Button, Card, SectionTitle } from "./ui";

interface Reminder { id: string; label: string; action: string; href: string; tone: "info" | "warning" }
export default function AttentionReminders({ owner }: { owner: string }) {
  const reminders = useQuery({ queryKey: ["attention", owner], queryFn: () => api<Reminder[]>(`/attention?owner=${owner}`) });
  if (reminders.isError) return <div role="alert" className="mb-5 flex items-center gap-2 text-amber-700"><CircleAlert size={18} aria-hidden="true" /><span className="sr-only">提醒暫時無法更新；下方財務資料仍可查看。</span><Button variant="ghost" icon={<RotateCcw size={18} />} label="重試提醒" onClick={() => reminders.refetch()} /></div>;
  if (!reminders.data?.length) return null;
  return <Card className="mb-3 px-4 py-1 sm:px-5"><SectionTitle className="pt-2.5">待處理事項</SectionTitle><ul className="divide-y divide-slate-100">{reminders.data.map((item) => <li key={item.id} className="flex items-center justify-between gap-2"><p className={`py-2 text-sm leading-5 ${item.tone === "warning" ? "text-amber-700" : "text-slate-600"}`}>{item.label}</p><Link aria-label={item.action} className="-mr-2 grid size-11 shrink-0 place-items-center rounded-full text-accent hover:bg-accent-soft focus-visible:outline focus-visible:outline-2" to={item.href}><ChevronRight size={20} aria-hidden="true" /></Link></li>)}</ul></Card>;
}
