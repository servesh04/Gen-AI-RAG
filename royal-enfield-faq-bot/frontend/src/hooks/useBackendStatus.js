import { useEffect, useState } from "react";
import { getHealth } from "../api/client";

/**
 * Polls GET /api/health to drive the header's connection pill and to let
 * pages show an intentional "backend offline" state instead of a raw
 * fetch failure.
 */
export function useBackendStatus(intervalMs = 15000) {
  const [status, setStatus] = useState("checking"); // "checking" | "online" | "offline"

  useEffect(() => {
    let alive = true;

    async function check() {
      try {
        const result = await getHealth();
        if (alive) setStatus(result?.status === "ok" ? "online" : "offline");
      } catch {
        if (alive) setStatus("offline");
      }
    }

    check();
    const id = setInterval(check, intervalMs);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [intervalMs]);

  return status;
}
