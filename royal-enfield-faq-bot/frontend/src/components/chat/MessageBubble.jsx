import CategoryBadge from "../common/CategoryBadge.jsx";
import SourceTypeBadge from "../common/SourceTypeBadge.jsx";
import "./MessageBubble.css";

function SourceItem({ source, color }) {
  const question =
    source && typeof source.question === "string" ? source.question : "Untitled FAQ entry";
  const score = source && typeof source.score === "number" ? source.score : null;

  return (
    <li className="source-item">
      <span className="source-item__question">{question}</span>
      <span className="source-item__meta">
        <SourceTypeBadge sourceType={source?.source_type} source={source?.source} />
        <CategoryBadge category={source?.category} color={color} />
        <span className="source-item__score">{score !== null ? score.toFixed(2) : "—"}</span>
      </span>
    </li>
  );
}

export default function MessageBubble({ message, categoryColorMap }) {
  const { role, text, sources } = message;

  if (role === "user") {
    return (
      <div className="chat-message chat-message--user">
        <div className="chat-bubble chat-bubble--user">
          <p>{text}</p>
        </div>
      </div>
    );
  }

  if (role === "error") {
    return (
      <div className="chat-message chat-message--assistant">
        <div className="chat-bubble chat-bubble--error">
          <p>{text}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="chat-message chat-message--assistant">
      <div className="chat-bubble chat-bubble--assistant">
        <p>{text}</p>
        {Array.isArray(sources) && sources.length > 0 && (
          <div className="sources-block">
            <p className="sources-block__label">Sources ({sources.length})</p>
            <ul className="source-item-list">
              {sources.map((source, index) => (
                <SourceItem
                  key={`${source?.question ?? "source"}-${index}`}
                  source={source}
                  color={categoryColorMap?.get(source?.category)}
                />
              ))}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}
