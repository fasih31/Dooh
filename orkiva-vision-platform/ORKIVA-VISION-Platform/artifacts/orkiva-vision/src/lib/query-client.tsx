import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { setAuthTokenGetter, setBaseUrl } from "@workspace/api-client-react";
import { apiOrigin } from "@/lib/api-url";
import { onSessionChange } from "@/lib/session-cache";
import { getStoredSessionToken } from "@/lib/workspace-context";

/**
 * The query library for the few places that use it (the screens page and the signed-in app). It comes with
 * them, so the rest of the website doesn't download it.
 */
// The generated client's hooks need this provider, so its address and sign-in are set here too.
setBaseUrl(apiOrigin || null);
setAuthTokenGetter(getStoredSessionToken);
// Reads are already repeated while the server starts (lib/wake-retry), so a second round of retries would only add minutes.
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
onSessionChange(() => client.clear());

export function Queries({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
}
