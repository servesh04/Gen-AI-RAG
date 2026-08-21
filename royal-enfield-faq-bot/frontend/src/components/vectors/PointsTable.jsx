import CategoryBadge from "../common/CategoryBadge.jsx";
import SourceTypeBadge from "../common/SourceTypeBadge.jsx";
import "./PointsTable.css";

/**
 * Plain data-table view of every plotted point. Serves as the
 * contrast-WARN relief for the lighter categorical hues (aqua/yellow/
 * magenta fall under 3:1 on this light surface per the dataviz
 * validator) and as a fully keyboard/screen-reader-reachable alternative
 * to the scatter plot.
 */
export default function PointsTable({ points, colorMap }) {
  return (
    <div className="points-table__wrap">
      <table className="points-table">
        <thead>
          <tr>
            <th>Question</th>
            <th>Category</th>
            <th>Source</th>
            <th>x</th>
            <th>y</th>
          </tr>
        </thead>
        <tbody>
          {points.map((point) => (
            <tr key={point.id}>
              <td>{point.question}</td>
              <td>
                <CategoryBadge category={point.category} color={colorMap.get(point.category)} />
              </td>
              <td>
                <SourceTypeBadge sourceType={point.source_type} source={point.source} />
              </td>
              <td className="points-table__num">{point.x.toFixed(3)}</td>
              <td className="points-table__num">{point.y.toFixed(3)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
