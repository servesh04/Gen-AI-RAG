import "./ErrorBanner.css";

/**
 * Friendly, non-crashing banner for backend-offline / request-failure
 * states. `kind` "network" gets a slightly different message than a
 * generic API error, since "start the backend" is actionable advice.
 */
export default function ErrorBanner({ title, message, kind = "http" }) {
  return (
    <div className="error-banner" role="alert">
      <span className="error-banner__icon" aria-hidden="true">
        {kind === "network" ? "⌁" : "!"}
      </span>
      <div>
        <p className="error-banner__title">{title}</p>
        {message && <p className="error-banner__message">{message}</p>}
      </div>
    </div>
  );
}
