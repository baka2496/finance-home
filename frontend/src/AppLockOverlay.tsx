import { type FormEvent, useEffect, useState } from "react";
import { ArrowRight, LockKeyhole, LogOut, RefreshCw, ScanFace } from "lucide-react";
import { api, setAuthToken } from "./api";
import { Appear } from "./motion";
import {
  askPasskeyQuestion,
  forgetPasskeyHere,
  isStale,
  logInWithPasskey,
  type PasskeyQuestion,
  passkeysSupported,
  usedPasskeyHere,
  wasCancelled,
} from "./passkey";
import { AppLogo, Button, Input } from "./ui";

export function PrivacyShieldOverlay() {
  return (
    <Appear
      motion="fade"
      data-privacy-shield="true"
      aria-label="已啟用防窺遮罩"
      className="fixed inset-0 z-50 grid place-items-center bg-canvas/90 backdrop-blur-2xl"
    >
      <div className="flex flex-col items-center gap-4">
        <AppLogo className="size-20 rounded-3xl shadow-lg" />
        <LockKeyhole className="text-slate-400" size={24} aria-hidden="true" />
      </div>
    </Appear>
  );
}

export function AppLockScreen({
  onUnlock,
  onLogOut,
}: {
  onUnlock: () => void;
  onLogOut: () => void;
}) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);
  // Pre-fetch challenge so iOS Safari opens Face ID straight from the user's tap.
  const [question, setQuestion] = useState<PasskeyQuestion | null>(null);
  const [faceFirst] = useState(() => passkeysSupported() && usedPasskeyHere());
  const [faceKnown, setFaceKnown] = useState(faceFirst);
  const [facePending, setFacePending] = useState(false);

  useEffect(() => {
    if (!passkeysSupported()) return;
    const controller = new AbortController();
    let asked = 0;
    const ask = () => {
      if (document.visibilityState === "hidden" || Date.now() - asked < 4 * 60_000) return;
      asked = Date.now();
      askPasskeyQuestion(controller.signal)
        .then((next) => {
          setQuestion(next);
          setFaceKnown(Boolean(next));
          if (!next) forgetPasskeyHere();
        })
        .catch(() => {
          asked = 0;
        });
    };
    ask();
    const timer = window.setInterval(ask, 30_000);
    document.addEventListener("visibilitychange", ask);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, []);

  async function submitFace() {
    setFacePending(true);
    setError("");
    try {
      const current = question && !isStale(question) ? question : await askPasskeyQuestion();
      if (!current) throw new Error("還沒有啟用 Face ID，請改用密碼解鎖");
      setAuthToken(await logInWithPasskey(current));
      onUnlock();
    } catch (cause) {
      if (wasCancelled(cause)) return;
      setQuestion(null);
      askPasskeyQuestion().then(setQuestion).catch(() => undefined);
      setError(
        cause instanceof Error && !(cause instanceof DOMException)
          ? cause.message
          : "這台裝置無法使用 Face ID，請改用密碼解鎖",
      );
    } finally {
      setFacePending(false);
    }
  }

  async function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError("");
    try {
      const result = await api<{ token: string; session_expires_at: string | null }>("/auth/login", {
        method: "POST",
        body: JSON.stringify({ password }),
      });
      setAuthToken(result.token);
      setPassword("");
      onUnlock();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "密碼不正確，請再試一次");
    } finally {
      setPending(false);
    }
  }

  return (
    <Appear
      motion="fade"
      role="dialog"
      aria-modal="true"
      aria-label="解鎖財務居"
      data-app-lock-screen="true"
      className="safe-screen-pad fixed inset-0 z-50 grid min-h-screen place-items-center overflow-y-auto bg-canvas px-4"
    >
      <div className="relative w-full max-w-md rounded-3xl border border-white/70 bg-card/95 p-7 shadow-2xl backdrop-blur sm:p-9">
        <AppLogo className="mx-auto size-24 rounded-3xl shadow-lg" />
        <h1 className="sr-only">解鎖財務居</h1>
        {faceKnown && (
          <Button
            className="mx-auto mt-7 flex size-20"
            disabled={facePending || pending}
            busy={facePending}
            icon={<ScanFace size={40} strokeWidth={1.6} />}
            label="用 Face ID 解鎖"
            onClick={() => void submitFace()}
          />
        )}
        <form className="mt-7 space-y-4" onSubmit={submitPassword}>
          <input
            type="text"
            name="username"
            autoComplete="username"
            value="財務居"
            readOnly
            tabIndex={-1}
            aria-hidden="true"
            className="sr-only"
          />
          <label className="block space-y-2">
            <span className="sr-only">解鎖密碼</span>
            <div className="relative">
              <LockKeyhole className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={17} />
              <Input
                className="pl-10"
                name="password"
                type="password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                placeholder="••••••"
                autoComplete="current-password"
                autoFocus={!faceFirst}
                required
              />
            </div>
          </label>
          {error && (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-600">
              {error}
            </p>
          )}
          <div className="flex items-center justify-center gap-3">
            <Button
              className="size-14"
              type="submit"
              variant={faceKnown ? "secondary" : "primary"}
              disabled={pending || facePending}
              busy={pending}
              icon={pending ? <RefreshCw size={22} className="animate-spin" /> : <ArrowRight size={24} />}
              label={pending ? "解鎖中…" : "用密碼解鎖"}
            />
            <Button
              className="size-14"
              type="button"
              variant="ghost"
              disabled={pending || facePending}
              icon={<LogOut size={20} />}
              label="登出"
              onClick={onLogOut}
            />
          </div>
        </form>
      </div>
    </Appear>
  );
}
