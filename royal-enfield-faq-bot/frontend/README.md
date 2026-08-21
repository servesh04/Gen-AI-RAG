# Royal Enfield FAQ Assistant — Frontend

A React + Vite single-page app for the Royal Enfield FAQ RAG chatbot. Replaces the
previous static HTML/CSS/JS frontend with a component-based app: a chat assistant, a
hybrid-search explorer, and a vector-store visualizer, all talking to the FastAPI
backend defined in [`../API_CONTRACT.md`](../API_CONTRACT.md).

The default (and only) theme is **light** — Royal Enfield's maroon/brass/charcoal
palette adapted onto a cream surface so the brand colors stay legible.

## Running it

```bash
npm install
npm run dev
```

Opens the dev server at `http://localhost:5173` (Vite's default port). The backend is
expected at `http://localhost:8000` — start it separately (see the repo root / `../backend`).

Other scripts:

```bash
npm run build    # production build to dist/
npm run preview  # serve the production build locally
npm run lint      # oxlint
```

## Pointing at a different backend

Copy `.env.example` to `.env` (or `.env.local`) and set `VITE_API_BASE_URL`:

```
VITE_API_BASE_URL=http://localhost:8000
```

If unset, the app falls back to `http://localhost:8000`. Vite only exposes env vars
prefixed with `VITE_` to client code — see `src/api/client.js`.

## Pages

- **Chat** — the RAG assistant. Ask a question, optionally scoped to one FAQ category;
  each answer shows the retrieved sources with their category and relevance score. A
  session id persists across turns (and reloads) via `localStorage`. Includes an empty
  state with example questions spanning warranty, booking, EMI, service intervals,
  mileage, and support.
- **Search Explorer** — a transparent look at the hybrid keyword+vector retrieval
  `/api/search` runs internally for chat: type a query, optionally filter by category,
  and see the ranked FAQ chunks with their vector/keyword/combined scores as
  comparative bars.
- **Vector Explorer** — an interactive 2D scatter plot of every indexed FAQ chunk
  (`/api/vectors`'s PCA projection), colored by category with a legend you can click to
  isolate a category, hover/keyboard-focus tooltips with the full question text, and a
  table-view toggle for a fully text-based alternative.

## Project structure

```
src/
  api/client.js        fetch wrapper for every backend endpoint (health, categories,
                        chat, search, vectors) + centralized error handling
  hooks/                useSessionId, useCategories, useBackendStatus
  lib/                  palette.js (chart color roles), scale.js (axis/tick math)
  components/
    layout/             Header + nav
    common/              CategoryBadge, CategorySelect, ErrorBanner, LoadingDots
    chat/                message bubbles, composer, empty state
    search/              score bar chart, result rows
    vectors/             scatter plot, category legend, table-view fallback
  pages/                ChatPage, SearchExplorerPage, VectorExplorerPage
  styles/tokens.css     theme tokens (light, Royal Enfield palette)
```

## Notes

- No heavy UI framework — plain CSS with custom properties for theming, no charting
  library (the two charts are hand-built SVG/CSS components).
- Chart data colors were chosen and validated with Anthropic's `dataviz` skill
  (fixed categorical hue order, checked for lightness/chroma/CVD-safety/contrast
  against this app's actual chart surface) rather than picked by eye — see the
  comments in `src/lib/palette.js` for the specifics and one disclosed trade-off
  (categories beyond the palette's validated slot count fall back to a neutral gray,
  mitigated with text labels and a click-to-isolate legend so identity never depends
  on color alone).
- Every page degrades gracefully when the backend is unreachable — a "backend
  offline" banner instead of a crash, driven by `GET /api/health` polling.
