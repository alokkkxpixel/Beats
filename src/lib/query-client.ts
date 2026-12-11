import { QueryClient } from "@tanstack/react-query";

/**
 * Beats is online-first: catalogue data is never persisted to disk. Every app
 * launch and every pull-to-refresh goes back to YouTube Music, so stream proxy
 * tokens, home shelves and search results can never go stale.
 */
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // Keep an in-memory cache only; it disappears when the app process dies.
      gcTime: 1000 * 60 * 5,
      staleTime: 0,
      refetchOnMount: "always",
      refetchOnWindowFocus: true,
      refetchOnReconnect: true,
      retry: 2,
    },
    mutations: {
      retry: 0,
    },
  },
});

export default queryClient;
