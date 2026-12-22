import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Laptop, ScanFace, Smartphone, Trash2 } from "lucide-react";
import { api } from "./api";
import { deviceCanRegister, forgetPasskeyHere, type PasskeyDevice, passkeyHere, type PasskeyList, registerPasskey, rememberPasskeyHere, wasCancelled } from "./passkey";
import { Button, Card } from "./ui";

const KEY = ["passkeys"];

/** null when there is nothing to show: no login needed, or no device set up and this one cannot be. */
export function usePasskeys() {
  const list = useQuery({ queryKey: KEY, queryFn: () => api<PasskeyList>("/auth/passkeys") });
  const [canRegister, setCanRegister] = useState(false);
  useEffect(() => {
    let current = true;
    void deviceCanRegister().then((value) => { if (current) setCanRegister(value); });
    return () => { current = false; };
  }, []);
  if (!list.data?.supported || (!list.data.items.length && !canRegister)) return null;
  return { items: list.data.items, canRegister };
}

const day = (value: string) => new Date(`${value}Z`).toLocaleDateString("zh-TW", { timeZone: "Asia/Taipei" });

export default function PasskeySettings({ items, canRegister, notify }: {
  items: PasskeyDevice[];
  canRegister: boolean;
  notify: (text: string, tone?: "success" | "warning" | "error") => void;
}) {
  const client = useQueryClient();
  const add = useMutation({
    mutationFn: registerPasskey,
    onSuccess: (added) => {
      // The device only says "already have one", not which; with a single one there is no doubt.
      if (!added && items.length === 1) rememberPasskeyHere(items[0].id);
      notify(added ? "Face ID 登入已啟用" : "這台裝置已經啟用過了");
      return client.invalidateQueries({ queryKey: KEY });
    },
    onError: (cause) => {
      if (!wasCancelled(cause)) notify(cause instanceof Error && !(cause instanceof DOMException) ? cause.message : "這台裝置無法啟用 Face ID", "error");
    },
  });
  const remove = useMutation({
    mutationFn: (id: number) => api(`/auth/passkeys/${id}`, { method: "DELETE" }),
    onSuccess: (_, id) => {
      if (id === passkeyHere()) forgetPasskeyHere();
      notify("已移除，那台裝置之後要用密碼登入");
      return client.invalidateQueries({ queryKey: KEY });
    },
    onError: (cause) => notify((cause as Error).message, "error"),
  });

  const here = passkeyHere();
  return (
    <Card className="settings-detail-card mb-6 p-6">
      <ul className="-my-3 divide-y divide-slate-100">
        {items.map((item) => (
          <li key={item.id} className="flex items-center gap-3 py-3">
            <span className="rounded-xl bg-accent-soft p-2.5 text-accent">
              {/Mac|Windows/.test(item.name) ? <Laptop size={20} aria-hidden="true" /> : <Smartphone size={20} aria-hidden="true" />}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-semibold text-ink">{item.name}{item.id === here && "（這台）"}</span>
              <span className="block text-sm tabular-nums text-slate-500">
                {item.last_used_at ? `上次登入 ${day(item.last_used_at)}` : `啟用 ${day(item.created_at)}`}
              </span>
            </span>
            <Button
              variant="ghost"
              icon={<Trash2 size={18} />}
              label={`移除 ${item.name} 的 Face ID 登入`}
              disabled={remove.isPending}
              onClick={() => {
                if (window.confirm(`移除「${item.name}」的 Face ID 登入嗎？之後要用密碼登入。`)) remove.mutate(item.id);
              }}
            />
          </li>
        ))}
        {canRegister && !items.some((item) => item.id === here) && (
          <li className="flex items-center justify-between gap-3 py-3">
            <span className="font-semibold text-ink">這台裝置</span>
            <Button
              icon={<ScanFace size={22} />}
              label="啟用 Face ID 登入"
              busy={add.isPending}
              disabled={add.isPending}
              onClick={() => add.mutate()}
            />
          </li>
        )}
      </ul>
    </Card>
  );
}
