import type { Checkpoint, RiskSlug, RouteOption } from '../api/types';
import { formatDayTime } from '../lib/format';
import { riskColor, riskLabel } from '../lib/risk';

interface Props {
  route: RouteOption;
  onFocusCheckpoint: (checkpoint: Checkpoint) => void;
}

function Value({
  value,
  digits,
  level,
}: {
  value: number | null;
  digits: number;
  level: RiskSlug | null;
}) {
  if (value === null) return <span className="muted">–</span>;
  // Colour marks a reading above Low; the Risk column always names the level in words.
  const elevated = level !== null && level !== 'low';
  return <span style={elevated ? { color: riskColor(level) } : undefined}>{value.toFixed(digits)}</span>;
}

export function CheckpointTable({ route, onFocusCheckpoint }: Props) {
  return (
    <section className="checkpoints" aria-labelledby="checkpoints-title">
      <h2 id="checkpoints-title">
        {route.name} checkpoints <span className="muted">({route.checkpoints.length})</span>
      </h2>
      <div className="checkpoints__scroll">
        <table>
          <thead>
            <tr>
              <th scope="col">Mile</th>
              <th scope="col">ETA</th>
              <th scope="col" className="num">
                Wind <small>mph</small>
              </th>
              <th scope="col" className="num">
                Rain <small>in/h</small>
              </th>
              <th scope="col" className="num">
                Snow <small>in/h</small>
              </th>
              <th scope="col">Risk</th>
            </tr>
          </thead>
          <tbody>
            {route.checkpoints.map((checkpoint) => (
              <tr key={checkpoint.index}>
                <td className="num">
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => onFocusCheckpoint(checkpoint)}
                    aria-label={`Show mile ${Math.round(checkpoint.mile)} on the map`}
                  >
                    {Math.round(checkpoint.mile)}
                  </button>
                </td>
                <td>{formatDayTime(checkpoint.eta)}</td>
                <td className="num">
                  <Value value={checkpoint.wind_mph} digits={0} level={checkpoint.wind_level} />
                </td>
                <td className="num">
                  <Value value={checkpoint.rain_in_per_hr} digits={2} level={checkpoint.rain_level} />
                </td>
                <td className="num">
                  <Value value={checkpoint.snow_in_per_hr} digits={2} level={checkpoint.snow_level} />
                </td>
                <td>
                  <span className="risk-chip">
                    <span
                      className="risk-dot"
                      style={{ background: riskColor(checkpoint.level) }}
                      aria-hidden="true"
                    />
                    {riskLabel(checkpoint.level)}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
