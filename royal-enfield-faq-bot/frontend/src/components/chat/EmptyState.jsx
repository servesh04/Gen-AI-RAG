import "./EmptyState.css";

const EXAMPLE_QUESTIONS = [
  { emoji: "🛡️", text: "What is the standard warranty period on a new Royal Enfield?" },
  { emoji: "📝", text: "How can I book a Royal Enfield motorcycle and what documents do I need?" },
  { emoji: "💳", text: "Does Royal Enfield offer EMI or financing options?" },
  { emoji: "🔧", text: "How often should I service my Royal Enfield?" },
  { emoji: "⛽", text: "What is the average fuel efficiency of a Royal Enfield Classic 350?" },
  { emoji: "📞", text: "How do I contact Royal Enfield customer care?" },
];

export default function EmptyState({ onExampleClick }) {
  return (
    <div className="chat-empty">
      <div className="chat-empty__icon" aria-hidden="true">
        <svg viewBox="0 0 64 64" width="46" height="46">
          <path
            d="M12 16h40a4 4 0 0 1 4 4v20a4 4 0 0 1-4 4H30l-10 10V44H12a4 4 0 0 1-4-4V20a4 4 0 0 1 4-4z"
            fill="none"
            stroke="#c9a24b"
            strokeWidth="3"
            strokeLinejoin="round"
          />
          <circle cx="22" cy="30" r="2.5" fill="#931f30" />
          <circle cx="32" cy="30" r="2.5" fill="#931f30" />
          <circle cx="42" cy="30" r="2.5" fill="#931f30" />
        </svg>
      </div>
      <h2>Ask me anything about your Royal Enfield</h2>
      <p>
        I can help with models, booking, pricing, financing, warranty, service, spare
        parts, ownership and more — grounded in the official Royal Enfield FAQ.
      </p>
      <div className="chat-empty__grid">
        {EXAMPLE_QUESTIONS.map((example) => (
          <button
            key={example.text}
            type="button"
            className="chat-empty__chip"
            onClick={() => onExampleClick(example.text)}
          >
            <span aria-hidden="true">{example.emoji}</span> {example.text}
          </button>
        ))}
      </div>
    </div>
  );
}
