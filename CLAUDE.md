# finance-home

- Deploy the site only with `npm run deploy` (in `frontend`), never with a hand-typed `netlify deploy`. The script also checks that the scheduled functions are live. A hand-typed deploy dropped them on 2026-12-10 and the hourly update stopped for 13 days.
- After a deploy, the check must end with three `OK` lines. If one says `FAIL`, the hourly update is off: fix it before reporting the deploy as done.
