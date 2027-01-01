import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import App from "./App";
import { ApiError } from "./api";
import { APP_QUERY_GC_TIME, APP_QUERY_STALE_TIME } from "./appQueries";
import { installMotion } from "./motion";
import { applyTheme, getStoredTheme } from "./theme";
import "./index.css";
import "./styles.colors.css";
import "./styles.css";

applyTheme(getStoredTheme());
installMotion();

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: APP_QUERY_STALE_TIME,
      gcTime: APP_QUERY_GC_TIME,
      retry: (failureCount, error) =>
        !(error instanceof ApiError && error.status === 401) && failureCount < 1,
      refetchOnWindowFocus: false,
    },
    // Without a network, say so at once. The default would leave the button spinning until it returns.
    mutations: { networkMode: "always" },
  },
});

// Keeps the app itself on the phone, so it opens and records without a network (see sw.template.js).
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  window.addEventListener("load", () => { void navigator.serviceWorker.register("/sw.js").catch(() => undefined); });
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
