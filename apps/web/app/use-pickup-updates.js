"use client";
import { useEffect } from "react";
import { api } from "@soko/client";

// Only poll visible views. Serialize reads so older responses cannot overwrite newer ones.
export function usePickupUpdates(path, query, set, enabled = true) {
  const serialized = JSON.stringify(query);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let running = false;
    async function refresh() {
      if (document.hidden || running) return;
      running = true;
      try {
        const { data } = await api.GET(path, {
          params: { query: JSON.parse(serialized) },
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!controller.signal.aborted) set(data ?? null);
      } catch {
        if (!controller.signal.aborted) set(null);
      } finally {
        running = false;
      }
    }
    const timer = setInterval(refresh, 5000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [path, serialized, set, enabled]);
}
