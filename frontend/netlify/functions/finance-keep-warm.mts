import { keepBackendWarm } from "../lib/sync-runtime.mts";

// Every 10 minutes from 07:00 to 00:59 Taiwan time (UTC 23:00-16:59), so the
// app opens straight away instead of waiting for the backend to wake up.
// Overnight it is left to sleep to stay inside Render's free monthly hours.
export default async () => {
  await keepBackendWarm(Netlify.env.get("FINANCE_AUTOMATION_URL"));
};

export const config = {
  schedule: "*/10 0-16,23 * * *",
};
