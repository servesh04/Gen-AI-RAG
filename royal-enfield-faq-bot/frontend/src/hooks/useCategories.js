import { useEffect, useState } from "react";
import { getCategories, ApiError } from "../api/client";

/**
 * Loads GET /api/categories once. Used to populate the category filter
 * dropdowns on the Chat and Search Explorer pages. A failure here is
 * non-fatal — callers should degrade to "no category filter available"
 * rather than blocking the rest of the page.
 */
export function useCategories() {
  const [categories, setCategories] = useState([]);
  const [status, setStatus] = useState("loading"); // "loading" | "ready" | "error"
  const [error, setError] = useState(null);

  useEffect(() => {
    let alive = true;

    getCategories()
      .then((data) => {
        if (!alive) return;
        setCategories(Array.isArray(data?.categories) ? data.categories : []);
        setStatus("ready");
      })
      .catch((err) => {
        if (!alive) return;
        setError(err instanceof ApiError ? err.message : "Failed to load categories.");
        setStatus("error");
      });

    return () => {
      alive = false;
    };
  }, []);

  return { categories, status, error };
}
