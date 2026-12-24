import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CircleCheck, Laptop, ScanFace, Smartphone, Trash2, X } from "lucide-react";
import { api } from "./api";
import { Appear } from "./motion";
import { deviceCanRegister, deviceName, forgetPasskeyHere, type PasskeyDevice, passkeyHere, type PasskeyList, registerPasskey, rememberPasskeyHere, wasCancelled } from "./passkey";
import { Button, Card } from "./ui";

const KEY = ["passkeys"];

/** null when there is nothing to show: no login needed, or no device set up and this one cannot be. */
export function usePasskeys(enabled = true) {
  const list = useQuery({ queryKey: KEY, queryFn: () => api<PasskeyList>("/auth/passkeys"), enabled });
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

function useAddPasskey(items: PasskeyDevice[], notify: (text: string, tone?: "success" | "error") => void) {
  const client = useQueryClient();
  return useMutation({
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
}

const PROMPT_OFF = "finance:passkey-prompt-off";

/**
 * One tap on the home page. A login lasts 30 days, so an iPhone rarely shows the login
 * page, and nobody finds the switch three levels down in the settings (2026-12-23).
 */
export function PasskeyPrompt() {
  const [wanted, setWanted] = useState(() =>
    /iPhone|iPad/.test(deviceName()) && passkeyHere() === null && !localStorage.getItem(PROMPT_OFF));
  const passkeys = usePasskeys(wanted);
  const [said, setSaid] = useState<{ text: string; tone: "success" | "error" } | null>(null);
  const close = () => { localStorage.setItem(PROMPT_OFF, "1"); setWanted(false); };
  const add = useAddPasskey(passkeys?.items ?? [], (text, tone = "success") => {
    if (tone === "success") localStorage.setItem(PROMPT_OFF, "1");
    setSaid({ text, tone });
  });
  if (!wanted || !passkeys?.canRegister) return null;
  const done = said?.tone === "success";
  return (
    <Appear motion="grow" className="mb-5">
    <Card className="flex items-center gap-2 p-4">
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-ink">{done ? <span role="status">{said.text}</span> : "用 Face ID 登入"}</p>
        {said?.tone === "error" && <p role="alert" className="mt-0.5 text-sm text-red-600">{said.text}</p>}
      </div>
      {done ? <CircleCheck size={24} className="mx-2.5 shrink-0 text-emerald-700" aria-hidden="true" /> : (
        <>
          <Button variant="ghost" icon={<X size={18} />} label="不用 Face ID" disabled={add.isPending} onClick={close} />
          <Button icon={<ScanFace size={22} />} label="啟用 Face ID 登入" busy={add.isPending} disabled={add.isPending} onClick={() => { setSaid(null); add.mutate(); }} />
        </>
      )}
    </Card>
    </Appear>
  );
}

export default function PasskeySettings({ items, canRegister, notify }: {
  items: PasskeyDevice[];
  canRegister: boolean;
  notify: (text: string, tone?: "success" | "warning" | "error") => void;
}) {
  const client = useQueryClient();
  const add = useAddPasskey(items, notify);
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
          <Appear as="li" motion="row" key={item.id} className="flex items-center gap-3 py-3">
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
          </Appear>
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
