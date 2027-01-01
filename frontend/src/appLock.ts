import { useCallback, useEffect, useRef, useState } from "react";

export const AUTO_LOCK_STORAGE_KEY = "finance:autoLockSeconds";
export const PRIVACY_SHIELD_STORAGE_KEY = "finance:privacyShield";
export const LOCK_SETTINGS_EVENT = "finance:lock-settings-changed";
export const MANUAL_LOCK_EVENT = "finance:manual-lock";

export const AUTO_LOCK_CHOICES = [
  { value: 0, label: "立即" },
  { value: 60, label: "1 分鐘" },
  { value: 300, label: "5 分鐘" },
  { value: -1, label: "關閉" },
] as const;

export type AutoLockSeconds = (typeof AUTO_LOCK_CHOICES)[number]["value"];

const VALID_SECONDS = new Set<number>(AUTO_LOCK_CHOICES.map((choice) => choice.value));

export function defaultAutoLockSeconds(_agent?: string, _touchPoints?: number): AutoLockSeconds {
  // 2027-01-02: users should not have to re-unlock every time they switch back to the app;
  // iPhone/iPad already protect the device with Face ID, and extra in-app locking remains
  // available in Settings -> 自動上鎖與防窺.
  return -1;
}

export function getAutoLockSeconds(): AutoLockSeconds {
  try {
    const raw = localStorage.getItem(AUTO_LOCK_STORAGE_KEY);
    if (raw !== null) {
      const parsed = Number(raw);
      if (VALID_SECONDS.has(parsed)) return parsed as AutoLockSeconds;
    }
  } catch {
    // Fall back to device default when storage is unavailable.
  }
  return defaultAutoLockSeconds();
}

export function setAutoLockSeconds(seconds: AutoLockSeconds) {
  try {
    localStorage.setItem(AUTO_LOCK_STORAGE_KEY, String(seconds));
  } catch {
    // Ignore storage quota / private mode failures.
  }
  window.dispatchEvent(new Event(LOCK_SETTINGS_EVENT));
}

export function getPrivacyShieldEnabled(): boolean {
  try {
    const raw = localStorage.getItem(PRIVACY_SHIELD_STORAGE_KEY);
    if (raw === "0" || raw === "false") return false;
    if (raw === "1" || raw === "true") return true;
  } catch {
    // Default to protected when storage cannot be read.
  }
  return true;
}

export function setPrivacyShieldEnabled(enabled: boolean) {
  try {
    localStorage.setItem(PRIVACY_SHIELD_STORAGE_KEY, enabled ? "1" : "0");
  } catch {
    // Ignore storage errors.
  }
  window.dispatchEvent(new Event(LOCK_SETTINGS_EVENT));
}

export function triggerManualLock() {
  window.dispatchEvent(new Event(MANUAL_LOCK_EVENT));
}

export function autoLockStatusLabel(seconds: AutoLockSeconds): string {
  return AUTO_LOCK_CHOICES.find((choice) => choice.value === seconds)?.label ?? "關閉";
}

export function shouldAutoLock(hiddenAt: number | null, now: number, autoLockSeconds: AutoLockSeconds): boolean {
  if (autoLockSeconds < 0 || hiddenAt === null) return false;
  return now - hiddenAt >= autoLockSeconds * 1_000;
}

export function useAppLockSettings() {
  const [autoLockSeconds, setSecondsState] = useState<AutoLockSeconds>(getAutoLockSeconds);
  const [privacyShield, setShieldState] = useState<boolean>(getPrivacyShieldEnabled);

  useEffect(() => {
    const sync = () => {
      setSecondsState(getAutoLockSeconds());
      setShieldState(getPrivacyShieldEnabled());
    };
    window.addEventListener(LOCK_SETTINGS_EVENT, sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener(LOCK_SETTINGS_EVENT, sync);
      window.removeEventListener("storage", sync);
    };
  }, []);

  return {
    autoLockSeconds,
    privacyShield,
    updateAutoLockSeconds: (next: AutoLockSeconds) => {
      setSecondsState(next);
      setAutoLockSeconds(next);
    },
    updatePrivacyShield: (next: boolean) => {
      setShieldState(next);
      setPrivacyShieldEnabled(next);
    },
  };
}

export function useAppLock(authRequired: boolean) {
  const { autoLockSeconds, privacyShield } = useAppLockSettings();
  const [locked, setLocked] = useState(false);
  const [shielded, setShielded] = useState(false);
  const hiddenAtRef = useRef<number | null>(null);

  const lockNow = useCallback(() => {
    if (!authRequired) return;
    hiddenAtRef.current = null;
    setShielded(false);
    setLocked(true);
  }, [authRequired]);

  const unlock = useCallback(() => {
    hiddenAtRef.current = null;
    setShielded(false);
    setLocked(false);
  }, []);

  useEffect(() => {
    if (!authRequired) {
      setLocked(false);
      hiddenAtRef.current = null;
    }
  }, [authRequired]);

  useEffect(() => {
    const handleManualLock = () => {
      if (authRequired) {
        hiddenAtRef.current = null;
        setShielded(false);
        setLocked(true);
      }
    };

    const handleHide = () => {
      if (hiddenAtRef.current === null) hiddenAtRef.current = Date.now();
      if (authRequired && autoLockSeconds === 0) {
        // Lock immediately before the OS captures an app-switcher snapshot.
        setLocked(true);
        setShielded(false);
        return;
      }
      if (privacyShield) setShielded(true);
    };

    const handleShow = () => {
      const hiddenAt = hiddenAtRef.current;
      hiddenAtRef.current = null;
      if (authRequired && shouldAutoLock(hiddenAt, Date.now(), autoLockSeconds)) {
        setLocked(true);
      }
      setShielded(false);
    };

    const handleVisibility = () => {
      if (document.visibilityState === "hidden") handleHide();
      else handleShow();
    };

    const handleBlur = () => {
      if (privacyShield && !locked) setShielded(true);
    };

    const handleFocus = () => {
      if (document.visibilityState !== "hidden") setShielded(false);
    };

    window.addEventListener(MANUAL_LOCK_EVENT, handleManualLock);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("pagehide", handleHide);
    window.addEventListener("pageshow", handleShow);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);
    return () => {
      window.removeEventListener(MANUAL_LOCK_EVENT, handleManualLock);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("pagehide", handleHide);
      window.removeEventListener("pageshow", handleShow);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, [authRequired, autoLockSeconds, locked, privacyShield]);

  return { locked, shielded: shielded && !locked, lockNow, unlock };
}
