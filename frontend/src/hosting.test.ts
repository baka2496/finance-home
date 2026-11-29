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
