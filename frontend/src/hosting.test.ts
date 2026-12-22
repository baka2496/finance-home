// @vitest-environment node
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const root = join(__dirname, "..", "..");
const functionsDir = join(root, "frontend", "netlify", "functions");

describe("scheduled work runs on Netlify, not GitHub Actions", () => {
  // 2026-11-29: GitHub's scheduled workflows never fired on their own, so the
  // user asked to run the hourly sync and the keep-awake ping on Netlify.
  it("Netlify carries the sync functions and the keep-awake ping", () => {
    const functions = readdirSync(functionsDir).map((name) => name.replace(/\.m?[jt]s$/, ""));
    expect(functions.sort()).toEqual(["finance-keep-warm", "finance-sync", "finance-sync-worker"]);
  });

  it("the hourly sync and keep-awake schedules are set on Netlify", () => {
    expect(readFileSync(join(functionsDir, "finance-sync.mts"), "utf8")).toMatch(/schedule:\s*"@hourly"|schedule:\s*"\d+ \* \* \* \*"/);
    const keepWarm = readFileSync(join(functionsDir, "finance-keep-warm.mts"), "utf8");
    expect(keepWarm).toContain('schedule: "*/10 0-16,23 * * *"');
    // 18 waking hours a day stays under Render's 750 free hours a month.
    expect(18 * 31).toBeLessThan(750);
  });

  it("no GitHub workflow runs on a schedule (the Oracle VM may)", () => {
    const dir = join(root, ".github", "workflows");
    const workflows = existsSync(dir) ? readdirSync(dir) : [];
    for (const name of workflows) {
      expect(readFileSync(join(dir, name), "utf8"), name).not.toMatch(/^\s*schedule:/m);
    }
  });
});

describe("the Oracle VM backend", () => {
  // 2026-11-29: Binance kept banning syncs for days because Render's free plan
  // shares outbound IP addresses with other customers. The backend moves to an
  // Oracle Always Free VM with its own address.
  const dir = join(root, "deploy", "oracle");
  const read = (name: string) => readFileSync(join(dir, name), "utf8");

  it("keeps every secret out of Git and the env file private", () => {
    for (const name of readdirSync(dir)) {
      expect(read(name), name).not.toMatch(/FINANCE_(DB_URL|APP_PASSWORD|CREDENTIAL_SECRET|AUTOMATION_TOKEN|GOOGLE_CLIENT_SECRET)=[^\s'"$]/);
    }
    const envTool = read("finance-home-env");
    expect(envTool).toContain('chmod 600 "$ENV_FILE"');
    expect(envTool).toContain("read -r -s");
    expect(read("finance-home.service")).toContain("EnvironmentFile=/etc/finance-home/env");
  });

  it("only deploys a main commit whose CI passed, and rolls back on a failed health check", () => {
    const update = read("finance-home-update");
    expect(update).toContain("check-runs");
    expect(update).toMatch(/conclusion[^\n]*null[^\n]*failure/);
    expect(update).toContain("rolling back");
    expect(read("finance-home-update.timer")).toContain("OnUnitActiveSec=5min");
  });

  it("starts the hourly update itself at minute 7 with one request id per hour", () => {
    expect(read("finance-home-hourly-sync.timer")).toContain("OnCalendar=*-*-* *:07:00");
    const sync = read("finance-home-hourly-sync");
    expect(sync).toContain('request_id="oracle-hourly:$(date -u +%Y-%m-%dT%H)"');
    expect(sync).not.toMatch(/echo[^\n]*\$token/);
  });

  it("only listens on localhost behind HTTPS", () => {
    expect(read("finance-home.service")).toContain("--host 127.0.0.1");
    expect(read("Caddyfile")).toContain("reverse_proxy 127.0.0.1:8000");
  });
});

describe("the backend on the home PC (Tailscale Funnel)", () => {
  // 2026-11-30: Oracle kept answering "Out of capacity", so the backend runs on
  // the user's PC and Tailscale Funnel publishes it; Binance sees the home IP.
  const dir = join(root, "deploy", "local");
  const read = (name: string) => readFileSync(join(dir, name), "utf8");

  it("stores settings encrypted outside the repository and never in Git", () => {
    for (const name of readdirSync(dir)) {
      expect(read(name), name).not.toMatch(/FINANCE_(DB_URL|APP_PASSWORD|CREDENTIAL_SECRET|AUTOMATION_TOKEN|AUTH_SECRET|GOOGLE_CLIENT_SECRET)\s*=\s*\S/);
    }
    const envTool = read("finance-home-env.ps1");
    expect(envTool).toContain("-AsSecureString");
    expect(envTool).toContain("Export-Clixml");
    expect(envTool).toContain("$env:LOCALAPPDATA");
  });

  it("listens only on localhost and survives uvicorn's stderr logging", () => {
    const runner = read("run-backend.ps1");
    expect(runner).toContain("--host 127.0.0.1");
    // Windows PowerShell 5.1 kills "& python" on stderr output under Stop.
    expect(runner).toContain("Start-Process");
    expect(runner).not.toMatch(/^\s*&\s*\$Python/m);
  });

  it("publishes only HTTPS 443 through Funnel and starts at logon", () => {
    const install = read("install.ps1");
    expect(install).toContain("funnel --bg --https=443 http://127.0.0.1:8000");
    expect(install).toContain("-AtLogOn");
  });

  it("restarts the backend by itself, even when the watcher was closed", () => {
    // 2026-12-22: the site was down for hours. The watcher ran in a hidden
    // PowerShell window, died with that window, and nobody restarted uvicorn.
    const install = read("install.ps1");
    const code = install.split(/\r?\n/).filter((line) => !line.trim().startsWith("#")).join("\n");
    expect(code).toContain("conhost.exe");
    expect(code).toContain("--headless powershell.exe");
    expect(code).not.toContain("-WindowStyle Hidden");
    expect(code).toMatch(/-RepetitionInterval \(New-TimeSpan -Minutes 5\)/);
    expect(code).toContain("-MultipleInstances IgnoreNew");
    // The default (7, below normal) starved the start and the backend on a busy PC.
    expect(code).toContain("-Priority 4 ");

    const runner = read("run-backend.ps1");
    expect(runner).toMatch(/while \(\$true\)[\s\S]*WaitForExit\(\)/);
    // Slow on a busy PC, so a normal start must not need this lookup.
    expect(runner).toMatch(/-notcontains 8000\) \{ return \}\s*Get-NetTCPConnection/);
    // A failed start is logged and tried again; it must not end the watcher.
    expect(runner).toMatch(/while \(\$true\) \{\s*try \{[\s\S]*\} catch \{[\s\S]*Start-Sleep -Seconds 10\s*\}\s*$/);
    // 2026-12-23: stopping the task left the old watcher alive next to the new one,
    // and once a backend that was still starting, which blocked the new one's logs.
    // The old watcher goes first, or it restarts the backend it sees disappear.
    expect(runner).toMatch(
      /Stop-SavedProcess \$WatcherFile "watcher"\s*Save-Process \(Get-Process -Id \$PID\) \$WatcherFile\s*Stop-SavedProcess \$BackendFile "backend"[\s\S]*while \(\$true\)/,
    );
    expect(runner).toMatch(/while \(\$true\) \{\s*try \{\s*Clear-Port/);
    expect(runner).toMatch(/Save-Process \$process \$BackendFile\s*\$process\.WaitForExit\(\)/);
    // Keep the stopped run's log, or the reason it stopped is lost.
    expect(runner).toContain('Move-Item -Force $log "$log.previous"');
  });
});

describe("the Oracle VM grabber", () => {
  // 2026-11-30: Oracle Singapore kept answering "Out of capacity" for the free
  // shapes, so a scheduled script retries. It must never ask for a paid shape.
  const script = readFileSync(join(root, "deploy", "oracle", "grab_instance.py"), "utf8");

  it("only requests Always Free shapes within the free limits", () => {
    const shapes = [...script.matchAll(/"shape": "([^"]+)"/g)].map((match) => match[1]);
    expect(shapes.sort()).toEqual(["VM.Standard.A1.Flex", "VM.Standard.E2.1.Micro"]);
    const ocpus = Number(/"ocpus": (\d+)/.exec(script)?.[1]);
    const memory = Number(/"memory_gb": (\d+)/.exec(script)?.[1]);
    expect(ocpus).toBeLessThanOrEqual(4);
    expect(memory).toBeLessThanOrEqual(24);
  });

  it("reads credentials from ~/.oci and stops its schedule once the VM exists", () => {
    expect(script).toContain("oci.config.from_file()");
    expect(script).not.toMatch(/ocid1\.(user|tenancy)\.oc1\.\.[a-z0-9]{20,}/);
    expect(script).not.toMatch(/fingerprint\s*=/);
    expect(script).toContain('"/DISABLE"');
  });
});
