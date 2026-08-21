import "./LoadingDots.css";

export default function LoadingDots({ label = "Loading" }) {
  return (
    <span className="loading-dots" role="status" aria-label={label}>
      <span className="loading-dots__dot" />
      <span className="loading-dots__dot" />
      <span className="loading-dots__dot" />
    </span>
  );
}
