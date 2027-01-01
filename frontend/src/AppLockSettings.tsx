import { Eye, EyeOff, LockKeyhole } from "lucide-react";
import {
  AUTO_LOCK_CHOICES,
  type AutoLockSeconds,
  triggerManualLock,
  useAppLockSettings,
} from "./appLock";
import { Button, Card, InfoRow, Select } from "./ui";

export default function AppLockSettings({
  authRequired,
  notify,
}: {
  authRequired: boolean;
  notify: (text: string, tone?: "success" | "warning" | "error") => void;
}) {
  const {
    autoLockSeconds,
    privacyShield,
    updateAutoLockSeconds,
    updatePrivacyShield,
  } = useAppLockSettings();

  return (
    <Card className="settings-detail-card mb-6 p-6">
      <div className="-my-3 divide-y divide-slate-100 [&>*]:py-3">
        {authRequired && (
          <InfoRow title="離開後自動上鎖">
            <Select
              aria-label="離開後自動上鎖"
              className="h-11 w-32"
              value={String(autoLockSeconds)}
              onChange={(event) => {
                const next = Number(event.target.value) as AutoLockSeconds;
                updateAutoLockSeconds(next);
                const label = AUTO_LOCK_CHOICES.find((choice) => choice.value === next)?.label ?? "關閉";
                notify(next < 0 ? "已關閉自動上鎖" : `已設為離開後「${label}」自動上鎖`);
              }}
            >
              {AUTO_LOCK_CHOICES.map((choice) => (
                <option key={choice.value} value={String(choice.value)}>
                  {choice.label}
                </option>
              ))}
            </Select>
          </InfoRow>
        )}

        <InfoRow title="切背景模糊防窺">
          <Button
            type="button"
            variant={privacyShield ? "secondary" : "ghost"}
            aria-pressed={privacyShield}
            icon={privacyShield ? <EyeOff size={18} /> : <Eye size={18} />}
            label={privacyShield ? "關閉切背景模糊防窺" : "開啟切背景模糊防窺"}
            onClick={() => {
              const next = !privacyShield;
              updatePrivacyShield(next);
              notify(next ? "已開啟切背景模糊防窺" : "已關閉切背景模糊防窺");
            }}
          />
        </InfoRow>

        {authRequired && (
          <InfoRow title="立即上鎖">
            <Button
              type="button"
              variant="ghost"
              icon={<LockKeyhole size={18} />}
              label="立即上鎖"
              onClick={triggerManualLock}
            />
          </InfoRow>
        )}
      </div>
    </Card>
  );
}
