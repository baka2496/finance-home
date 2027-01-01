# finance-home

- Primary hosting (since 2027-01-01): **Cloudflare Workers** (`caiwuju-finance-home.baka9881.workers.dev`, configured in `wrangler.jsonc`). Deploy the site only with `npm run deploy` (in `frontend`), which builds the cloud bundle, uploads static assets + the hourly sync cron (`7 * * * *`, without the obsolete Render 10-minute keep-warm ping), and runs `node scripts/verify-cloudflare-deploy.mjs`.
- After a deploy, every check line from `verify-cloudflare-deploy.mjs` must say `OK` (homepage security headers, SPA fallback, new version is live, `/sw.js`, and baked-in cloud API URL). It waits up to 90 seconds for the new version to reach the site, so a `FAIL` is real: do not explain it away as a slow rollout.
- Legacy Netlify commands remain available as `npm run deploy:netlify` / `npm run verify:deploy:netlify`; if ever deploying to Netlify, never type `netlify deploy` by hand and confirm all three Netlify function lines say `OK`.
