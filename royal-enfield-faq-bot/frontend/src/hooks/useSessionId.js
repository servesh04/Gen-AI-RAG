import { useCallback, useState } from "react";

const STORAGE_KEY = "re_faq_session_id";

function readStoredSessionId() {
  try {
    return window.localStorage.getItem(STORAGE_KEY) || null;
  } catch {
    // localStorage unavailable (privacy mode, etc.) — fall back to
    // an in-memory session id for the lifetime of the tab.
    return null;
  }
}

/**
 * Persists the /api/chat session_id across turns (and page reloads) via
 * localStorage, per API_CONTRACT.md's session_id round-trip.
 */
export function useSessionId() {
  const [sessionId, setSessionIdState] = useState(readStoredSessionId);

  const setSessionId = useCallback((id) => {
    setSessionIdState(id);
    try {
      window.localStorage.setItem(STORAGE_KEY, id);
    } catch {
      // Ignore — the session simply won't survive a reload.
    }
  }, []);

  const resetSessionId = useCallback(() => {
    setSessionIdState(null);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore.
    }
  }, []);

  return { sessionId, setSessionId, resetSessionId };
}
