# Finance Home（隱私優先個人財務管理儀表板）

![React](https://img.shields.io/badge/React-TypeScript-61DAFB?logo=react&logoColor=black)
![FastAPI](https://img.shields.io/badge/FastAPI-Python_3.11-009688?logo=fastapi&logoColor=white)
![Privacy First](https://img.shields.io/badge/Privacy-Local_First-10B981)
![CI](https://img.shields.io/badge/CI-Backend_%2B_Frontend_Tests-3B82F6)

> **把銀行帳戶、信用卡、台股、美股、加密貨幣與負債整合到同一個清爽介面，預設全部資料只留在你自己電腦裡，同時支援市場自動報價、Gmail 信用卡帳單唯讀同步與獨立的匿名展示模式。**

![Finance Home 系統架構總覽](docs/architecture.png)

## 這個專案在做什麼？

<table>
  <tr>
    <td width="220" align="center">
      <picture>
        <source media="(prefers-color-scheme: dark)" srcset="frontend/public/finance-home-fg-icon-dark-1024.png" />
        <img src="frontend/public/finance-home-fg-icon-512.png" width="180" alt="Finance Home 的 Fg 絲帶 icon" />
      </picture><br/>
      <sub>Finance Home 單人理財儀表板</sub>
    </td>
    <td>
      <ul>
        <li><strong>全方位資產追蹤</strong>：在同一個儀表板管理銀行帳戶、信用卡、收支交易、投資組合、加密貨幣與負債，並保留每日資產淨值快照。</li>
        <li><strong>自動更新市場報價與匯率</strong>：串接證交所／櫃買中心（台股）、Alpha Vantage（美股）、CoinGecko（加密貨幣）與中央銀行匯率資料；央行尚未公布的日子先用期交所的每日匯率。</li>
        <li><strong>Gmail 信用卡帳單唯讀同步（選用）</strong>：僅讀取你設定規則符合的刷卡通知與電子帳單，自動對帳並防重複匯入；絕不登入網銀、不發起實際扣款。</li>
        <li><strong>隱私與展示資料庫完全隔離</strong>：日常使用 <code>data/finance.db</code>，對外簡報或展示可一鍵切換匿名假資料 <code>data/demo.db</code>（<code>run-demo.ps1</code>）。</li>
        <li><strong>彈性部署選項</strong>：預設跑在自己電腦最安心；需要手機在外檢視時，可搭配 Netlify Scheduled Functions、Oracle Always Free VM 或本機 Tailscale Funnel，雲端版採 Fail-Closed 強制密碼登入保護。</li>
      </ul>
    </td>
  </tr>
</table>

## 雲端自動同步流程

```mermaid
flowchart LR
    CRON["Netlify 排程
每小時觸發"] --> WORKER["背景 Worker
自動重試 429 / 5xx"]
    WORKER -->|"Bearer Token + Request ID 防重"| API["FastAPI 後端
(本機 Tailscale / Oracle VM / Render)"]
    API --> MKT["台股 / 美股 / 幣價 / 匯率 API"]
    API --> GMAIL["Gmail API (唯讀)
信用卡通知與帳單"]
    API --> DB[("SQLite / 雲端 DB
每日資產快照")]
```

---

### English Overview

Finance Home is a privacy-first personal finance dashboard designed for single-user use. It brings bank accounts, credit cards, investments, cryptocurrency, and liabilities into one place while keeping data on the local computer by default.

## First-time setup

The easiest option on Windows is to double-click `setup.cmd`. You can also run the setup script from PowerShell:

```powershell
powershell.exe -ExecutionPolicy Bypass -File .\setup.ps1
```

When setup is complete, double-click `run.cmd` to start the personal database, or run:

```powershell
powershell.exe -ExecutionPolicy Bypass -File .\run.ps1
```

Open <http://127.0.0.1:8000> in a browser.

For a portfolio demonstration without personal data, start the application with its anonymous demo dataset:

```powershell
powershell.exe -ExecutionPolicy Bypass -File .\run-demo.ps1
```

Personal and demo modes use `data/finance.db` and `data/demo.db`, respectively. The two databases are isolated from each other.

## Development

Start the backend:

```powershell
.\backend\.venv\Scripts\python.exe -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8000 --reload
```

Open a second PowerShell window and start the frontend:

```powershell
cd frontend
npm.cmd run dev
```

The development interface is available at <http://127.0.0.1:5173>. Requests under `/api` are automatically proxied to FastAPI.

## Data sources

- Taiwan-listed stocks: Taiwan Stock Exchange OpenAPI
- Taiwan OTC stocks: Taipei Exchange OpenAPI
- U.S. stocks: Alpha Vantage daily closing prices (a free API key is required)
- Cryptocurrency: CoinGecko Simple Price API
- Exchange rates: Central Bank of the Republic of China statistical database

Market data and the financial health score are provided for personal financial management only and do not constitute investment advice.

## Scheduled cloud updates

The production setup uses a Netlify Scheduled Function once per hour. It dispatches an authenticated background function on the same Netlify site, which waits for the Render backend to wake up and requests synchronization. The background worker retries temporary connection failures, HTTP 429, and HTTP 502/503/504 with bounded backoff, honoring `Retry-After`. Every retry carries the same request ID; the backend persists acceptance under a unique database key before enqueueing a run, preventing duplicate acceptance if an HTTP response is lost. This allows connected Binance accounts, credit-card email imports, available market prices, exchange rates, and daily asset snapshots to be updated even when the website is not open.

Set the same `FINANCE_AUTOMATION_TOKEN` in both Render and Netlify. The following variables are required in Netlify:

```text
FINANCE_AUTOMATION_URL=https://finance-home-api-sg.onrender.com
FINANCE_AUTOMATION_TOKEN=use-a-long-random-secret
```

Secrets must be stored in platform environment variables with the Functions scope. Never place them in `netlify.toml` or commit them to Git. Both `finance-sync` and `finance-sync-worker` must be included in a production deploy. A queued worker or an accepted backend request is not proof that imports completed: verify the backend's completion timestamp and results. The Settings page reports delayed synchronization when the hourly job has not completed for more than two hours, rather than treating a configured token as proof of a working schedule. After six hours the overview says so too (自動更新已停 N 小時).

Deploy the site from the `frontend` folder with `npm run deploy`. It builds, uploads the site together with the functions, and then checks on the live site that all three functions are there. Do not type `netlify deploy` by hand: on 2026-12-10 a hand-typed command left the functions out and the hourly update stopped for 13 days. `netlify.toml` now names its folders from the repository root, so such a command includes them as well, but only `npm run deploy` checks the result (`npm run verify:deploy` runs the check alone).

If the worker continues to receive HTTP 429 and no request reaches the Render application's access log, use the worker's response request IDs and timestamps to investigate the hosting provider's ingress limits. Do not change credentials, disable authentication, or assume that longer retries have fixed a persistent platform block. Existing manual synchronization remains available in Settings.

A third scheduled function, `finance-keep-warm`, calls the backend's public `/api/health` every 10 minutes from 07:00 to 00:59 Taiwan time so the Render free plan does not put the backend to sleep while the app is in use. It sends no token. All scheduled work stays on Netlify: GitHub's scheduled workflows did not fire reliably for this repository, so `.github/workflows` holds CI only.

## Oracle Cloud backend (Binance-safe)

Binance bans by IP address, and Render's free plan shares outbound addresses with other customers, so Binance syncs from Render were repeatedly blocked for days. `deploy/oracle/` runs the same backend on an Oracle Cloud Always Free VM (home region Singapore, Ubuntu 24.04) with its own public IP. It never sleeps, so no keep-awake ping is needed.

1. On the VM, as `ubuntu`: `curl -fsSL https://raw.githubusercontent.com/baka2496/finance-home/main/deploy/oracle/setup.sh | bash`. It prints the HTTPS API address (`<ip>.sslip.io`, certificate from Let's Encrypt via Caddy).
2. `sudo finance-home-env` asks for each setting (secrets are typed hidden) and writes `/etc/finance-home/env` (mode 600). `FINANCE_CREDENTIAL_SECRET` and `FINANCE_DB_URL` must be the same values as on Render, or stored Binance keys cannot be decrypted.
3. Point Netlify's `VITE_API_BASE_URL` and `FINANCE_AUTOMATION_URL` at the new address, add `<address>/api/email/gmail/callback` to the Google OAuth client, and redeploy the site.

`finance-home-update.timer` deploys `main` every 5 minutes, but only a commit whose GitHub CI passed, and rolls back if the health check fails. `finance-home-hourly-sync.timer` starts the hourly update at minute 7 on the VM itself. Open TCP 80 and 443 in the VCN security list as well; the script opens them in the VM's iptables.

## Home PC backend & Cloudflare Workers frontend (current)

Since 2026-11-30 the backend runs on the owner's Windows PC while no Oracle VM is available. Binance sees the home IP. Tailscale Funnel publishes `127.0.0.1:8000` at `https://laptop-q0qe2uht.tail987823.ts.net` (HTTPS 443 only). Since 2027-01-01 the frontend SPA and hourly sync cron (`7 * * * *`) run on **Cloudflare Workers** (`https://caiwuju-finance-home.baka9881.workers.dev`, configured in `wrangler.jsonc` and `frontend/cloudflare/worker.ts`), with no 10-minute Render keep-warm ping needed because the home PC backend does not sleep. The site is offline whenever the PC is off or asleep.

1. `deploy\local\finance-home-env.ps1` asks for each setting (secrets typed hidden) and saves them DPAPI-encrypted in `%LOCALAPPDATA%\FinanceHome\env.xml`. Render has no `FINANCE_CREDENTIAL_SECRET`, so `FINANCE_AUTH_SECRET` must be Render's value, or stored Binance keys cannot be decrypted. An empty `FINANCE_AUTOMATION_TOKEN` creates a new one; sync it to Cloudflare via `powershell -ExecutionPolicy Bypass -File deploy\cloudflare\sync-secrets.ps1`.
2. `deploy\local\install.ps1` registers the `FinanceHome Backend` task (runs `run-backend.ps1`, which restarts uvicorn if it stops; it starts at logon, and again within 5 minutes if the script itself was closed) and turns on Funnel. Run it again after `install.ps1` changes. Logs are in `%LOCALAPPDATA%\FinanceHome`; `*.log.previous` is the run before the current one.
3. Deploy the frontend and hourly cron from `frontend` with `npm run deploy` (which builds with `VITE_DEPLOYMENT=cloud`, `VITE_AUTH_REQUIRED=true`, and the backend URL from `wrangler.jsonc`, deploys via Wrangler, and runs `verify-cloudflare-deploy.mjs`). Legacy Netlify scripts remain under `npm run deploy:netlify` and `npm run verify:deploy:netlify`.

## Cloud login protection

Hosted deployments are fail-closed. The Render service sets `FINANCE_REQUIRE_AUTH=true`, so the backend refuses to start unless both `FINANCE_APP_PASSWORD` and a separate, stable `FINANCE_AUTH_SECRET` are configured. All `/api/*` financial endpoints require a valid bearer token; only health checks, login/status, the two Face ID login steps (`/api/auth/passkey/*`), the separately authenticated automation endpoint, and the state-validated Gmail OAuth callback are public. The frontend `/privacy` and `/terms` pages also remain public.

Netlify sets `VITE_DEPLOYMENT=cloud` and rejects the build unless `VITE_AUTH_REQUIRED=true`. Configure `VITE_API_BASE_URL` with the Render service URL in Netlify. The running interface also checks `/api/auth/status` before showing any financial page, reports whether data is local or cloud-hosted, and shows the current session expiry. Local development remains password-free unless `FINANCE_REQUIRE_AUTH=true` or `FINANCE_APP_PASSWORD` is set.

### Face ID login

Log in with the password once, then tap the Face ID card on the home page (iPhone and iPad), or open 設定 → Face ID 登入 on any device and switch it on. This uses passkeys (WebAuthn): the face check happens on the device, and the server stores only a public key in the `passkeys` table, which cannot be used to log in. The password keeps working. A passkey belongs to one website address: the page's origin must be listed in `FINANCE_ALLOWED_ORIGINS`, and after a change of address every device has to be switched on again. Removing a device in the settings blocks its passkey immediately, but does not end sessions that are already open.

## Gmail credit-card synchronization

The Settings page can connect to Gmail with read-only permission to process credit-card purchase notifications and electronic statements. Only messages matching the sender, subject, and last four card digits configured by the user are processed. Gmail message IDs and transaction fingerprints prevent duplicates. Original messages and attachments are not stored; PDF passwords and Google refresh tokens are encrypted in the backend.

After a payment due date, Finance Home records a transfer from the selected payment account to the credit-card account and updates both balances. It never signs in to online banking or initiates a real bank payment. Automation stops and requests confirmation when the payment account has insufficient funds, the statement uses a different currency, or the credit-card balance appears inconsistent.

### Google Cloud configuration

1. Enable the Gmail API, configure the OAuth consent screen, and add your Gmail account as a test user.
2. Create an OAuth client for a web application.
3. Use `http://127.0.0.1:8000/api/email/gmail/callback` as the local redirect URI. For cloud deployment, use the same path on the Render backend.
4. Configure `FINANCE_GOOGLE_CLIENT_ID`, `FINANCE_GOOGLE_CLIENT_SECRET`, `FINANCE_GOOGLE_REDIRECT_URI`, `FINANCE_FRONTEND_URL`, and a stable `FINANCE_CREDENTIAL_SECRET` in the backend environment.
5. In Finance Home, open **Settings → Credit-card email automation**, connect Gmail, and create a matching rule.

The Gmail `gmail.readonly` scope is restricted. Making the application available to other users may require Google OAuth verification and a security assessment. For personal use, the account can remain an OAuth test user.

## Privacy and security

- Personal databases, environment files, credentials, and generated logs are excluded from Git.
- Gmail access is read-only and user-configured.
- Financial data remains local unless cloud deployment is explicitly configured.
- On Postgres, every start turns on row level security for each of the app's tables, so a host's own public web API (such as Supabase's) cannot read or change them. There are deliberately no policies: the app owns the tables and is not affected.
- Anonymous demo mode is the recommended option for presentations and grading.

No open-source license is currently granted. The source code is publicly viewable for portfolio and evaluation purposes; all rights are reserved unless stated otherwise.
