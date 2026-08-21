import CategoryBadge from "../common/CategoryBadge.jsx";
import SourceTypeBadge from "../common/SourceTypeBadge.jsx";
import ScoreBars from "./ScoreBars.jsx";
import "./ResultRow.css";

export default function ResultRow({ result, color, rank }) {
  return (
    <li className="result-row">
      <div className="result-row__rank" aria-hidden="true">
        {rank}
      </div>
      <div className="result-row__body">
        <p className="result-row__question">{result.question}</p>
        {result.answer && <p className="result-row__answer">{result.answer}</p>}
        <div className="result-row__badges">
          <SourceTypeBadge sourceType={result.source_type} source={result.source} />
          <CategoryBadge category={result.category} color={color} />
        </div>
      </div>
      <ScoreBars
        scores={{
          vector_score: result.vector_score,
          keyword_score: result.keyword_score,
          combined_score: result.combined_score,
        }}
      />
    </li>
  );
}
