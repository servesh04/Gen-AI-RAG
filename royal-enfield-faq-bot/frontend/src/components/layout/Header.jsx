import "./Header.css";

const STATUS_COPY = {
  checking: { label: "Checking…", className: "is-checking" },
  online: { label: "Connected", className: "is-online" },
  offline: { label: "Offline", className: "is-offline" },
};

function BrandMark() {
  return (
    <svg viewBox="0 0 64 64" width="34" height="34" aria-hidden="true">
      <circle cx="32" cy="32" r="28" fill="#211b14" stroke="#c9a24b" strokeWidth="3" />
      <circle cx="32" cy="32" r="10" fill="none" stroke="#931f30" strokeWidth="5" />
      <line x1="32" y1="4" x2="32" y2="16" stroke="#c9a24b" strokeWidth="2.5" />
      <line x1="32" y1="48" x2="32" y2="60" stroke="#c9a24b" strokeWidth="2.5" />
      <line x1="4" y1="32" x2="16" y2="32" stroke="#c9a24b" strokeWidth="2.5" />
      <line x1="48" y1="32" x2="60" y2="32" stroke="#c9a24b" strokeWidth="2.5" />
    </svg>
  );
}

export default function Header({ pages, activePage, onNavigate, backendStatus }) {
  const status = STATUS_COPY[backendStatus] ?? STATUS_COPY.checking;

  return (
    <header className="app-header">
      <div className="app-header__brand">
        <BrandMark />
        <div>
          <h1 className="app-header__title">Royal Enfield FAQ Assistant</h1>
          <p className="app-header__tagline">Made Like a Gun. Answered Like a Friend.</p>
        </div>
      </div>

      <nav className="app-header__nav" aria-label="Main">
        {Object.entries(pages).map(([key, page]) => (
          <button
            key={key}
            type="button"
            className={`app-header__nav-item${activePage === key ? " is-active" : ""}`}
            aria-current={activePage === key ? "page" : undefined}
            onClick={() => onNavigate(key)}
          >
            {page.label}
          </button>
        ))}
      </nav>

      <div
        className={`app-header__status ${status.className}`}
        title={
          backendStatus === "online"
            ? "Backend is reachable"
            : backendStatus === "offline"
              ? "Could not reach the backend"
              : "Checking backend connection…"
        }
      >
        <span className="app-header__status-dot" aria-hidden="true" />
        {status.label}
      </div>
    </header>
  );
}
