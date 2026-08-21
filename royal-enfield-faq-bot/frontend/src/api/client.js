// API client for the Royal Enfield FAQ RAG bot backend.
//
// Every path and JSON field name below is copied verbatim from
// API_CONTRACT.md (v2) — see that file for the authoritative shapes.

const DEFAULT_BASE_URL = "http://localhost:8000";

export const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL && import.meta.env.VITE_API_BASE_URL.trim()) ||
  DEFAULT_BASE_URL;

/**
 * Error raised by every client function on a non-2xx response or a
 * network failure. `kind` distinguishes the two so the UI can show a
 * "backend offline" state vs. a normal error message.
 */
export class ApiError extends Error {
  constructor(message, { kind = "http", status = null } = {}) {
    super(message);
    this.name = "ApiError";
    this.kind = kind; // "network" | "http"
    this.status = status;
  }
}

async function request(path, { method = "GET", body } = {}) {
  let response;
  try {
    response = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers: body !== undefined ? { "Content-Type": "application/json" } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    // Network failure: backend not running, CORS blocked, DNS failure, etc.
    throw new ApiError(
      `Could not reach the backend at ${API_BASE_URL}. Make sure the server is running and try again.`,
      { kind: "network" },
    );
  }

  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }

  if (!response.ok) {
    // Contract: all error responses are { "error": string }.
    const message =
      payload && typeof payload.error === "string"
        ? payload.error
        : `Unexpected error (HTTP ${response.status}).`;
    throw new ApiError(message, { kind: "http", status: response.status });
  }

  return payload;
}

/** GET /api/health -> { status: "ok" } */
export function getHealth() {
  return request("/api/health");
}

/** GET /api/categories -> { categories: string[] } */
export function getCategories() {
  return request("/api/categories");
}

/**
 * POST /api/chat { question, session_id?, category? }
 *   -> { answer, sources: [{ question, category, score }], session_id }
 */
export function sendChat({ question, session_id, category } = {}) {
  const body = { question };
  if (session_id) body.session_id = session_id;
  if (category) body.category = category;
  return request("/api/chat", { method: "POST", body });
}

/**
 * POST /api/search { query, category?, k? }
 *   -> { results: [{ question, answer, category, vector_score, keyword_score, combined_score }] }
 */
export function hybridSearch({ query, category, k } = {}) {
  const body = { query };
  if (category) body.category = category;
  if (k !== undefined && k !== null) body.k = k;
  return request("/api/search", { method: "POST", body });
}

/** GET /api/vectors -> { points: [{ id, question, category, x, y }], categories: string[] } */
export function getVectors() {
  return request("/api/vectors");
}

/**
 * GET /api/graph/structure
 *   -> { nodes: [{ id, label, kind }], edges: [{ from, to }] }
 */
export function getGraphStructure() {
  return request("/api/graph/structure");
}

/**
 * POST /api/graph/run { question, category?, k? }
 *   -> {
 *        nodes, edges,
 *        trace: [{ node_id, order, duration_ms, summary }],
 *        chunks: [{ question, answer, category, vector_score, keyword_score,
 *                   combined_score, source_type, source }],
 *        answer, total_duration_ms
 *      }
 */
export function runGraph({ question, category, k } = {}) {
  const body = { question };
  if (category) body.category = category;
  if (k !== undefined && k !== null) body.k = k;
  return request("/api/graph/run", { method: "POST", body });
}
