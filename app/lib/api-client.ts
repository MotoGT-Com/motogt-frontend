import { accessTokenCookie } from "./auth-middleware";
import { client } from "./client/client.gen";
import { getCurrentLanguageId } from "./constants";
import { config } from "../config";

// Default parameters as specified in BACKEND_INTEGRATION_TASKS.md
export const defaultParams = {
  storeId: config.defaultStoreId,
  get languageId() {
    // Dynamic languageId based on current i18n language
    return getCurrentLanguageId();
  },
};

// Configure client base URL
// IMPORTANT: Server-side (loaders) need full URL, client-side uses proxy in dev
const apiBaseUrl = config.apiBaseUrl;

if (typeof window === "undefined") {
  // Server-side (SSR/loaders): Always use full API URL
  const currentConfig = client.getConfig();
  client.setConfig({
    ...currentConfig,
    baseUrl: apiBaseUrl,
  });
} else if (import.meta.env.DEV) {
  // Client-side in development: Use empty baseUrl so requests go to /api/* which the Vite proxy will forward
  // The API endpoints already include /api in their paths (e.g., /api/products/public)
  const currentConfig = client.getConfig();
  client.setConfig({
    ...currentConfig,
    baseUrl: "",
  });
} else {
  // Client-side in production: Use full API URL
  const currentConfig = client.getConfig();
  if (!currentConfig.baseUrl || currentConfig.baseUrl === "") {
    client.setConfig({
      ...currentConfig,
      baseUrl: apiBaseUrl,
    });
  }
}

/**
 * The access token lives five minutes. Cart calls without one are answered as a
 * guest (200, empty cart), so waiting for a 401 is not enough: once this page has
 * been signed in, get a new token before sending.
 */
let wasSignedIn = false;
let pendingRefresh: Promise<string | null> | null = null;

function refreshAccessToken(): Promise<string | null> {
  pendingRefresh ??= fetch("/refresh-token", { method: "POST" })
    .then(async (response) => {
      if (response.status === 401) wasSignedIn = false;
      return response.ok ? ((await response.json()).accessToken as string) : null;
    })
    .catch(() => null)
    .finally(() => {
      pendingRefresh = null;
    });
  return pendingRefresh;
}

client.interceptors.request.use(async (request) => {
  if (typeof window !== "undefined") {
    let accessToken = await accessTokenCookie.parse(document.cookie);
    if (accessToken) wasSignedIn = true;
    else if (wasSignedIn) accessToken = await refreshAccessToken();
    if (accessToken) {
      request.headers.set("Authorization", `Bearer ${accessToken}`);
    }
  }
  // Include cookies (guest_session, etc.) in all requests.
  // Request.credentials is read-only, so we must create a new Request.
  return new Request(request, { credentials: "include" });
});
