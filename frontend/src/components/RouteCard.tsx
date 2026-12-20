import { Award, Ban, Clock, Navigation } from 'lucide-react';

import type { RouteOption } from '../api/types';
import { formatDayTime, formatDuration, formatMiles } from '../lib/format';
import { RISK_COLOR, RISK_LABEL, RISK_ORDER, UNKNOWN_COLOR, UNKNOWN_LABEL, riskLabel } from '../lib/risk';

interface Props {
  route: RouteOption;
  recommended: boolean;
  selected: boolean;
  onSelect: (id: string) => void;
}

export function RouteCard({ route, recommended, selected, onSelect }: Props) {
  const { summary } = route;
  const bars = [
    ...RISK_ORDER.map((level) => ({
      key: level as string,
      label: RISK_LABEL[level],
      color: RISK_COLOR[level],
      miles: summary.miles_by_level[level],
    })),
    { key: 'unknown', label: UNKNOWN_LABEL, color: UNKNOWN_COLOR, miles: summary.unknown_miles },
  ].filter((bar) => bar.miles > 0);
  const noTravel = summary.miles_by_level.no_travel > 0;

  return (
    <li>
      <button
        type="button"
        className={`route-card${selected ? ' is-selected' : ''}`}
        aria-pressed={selected}
        onClick={() => onSelect(route.id)}
      >
        <span className="route-card__head">
          <span className="route-card__rank" aria-label={`Rank ${route.rank}`}>
            {route.rank}
          </span>
          <span className="route-card__name">{route.name}</span>
          {recommended && (
            <span className="badge badge--recommended">
              <Award size={13} aria-hidden="true" />
              Recommended
            </span>
          )}
          {route.tags.map((tag) => (
            <span key={tag} className="badge">
              {tag}
            </span>
          ))}
        </span>

        <span className="route-card__stats">
          <span>
            <Clock size={14} aria-hidden="true" />
            <strong>{formatDuration(route.duration_seconds)}</strong>
          </span>
          <span>
            <Navigation size={14} aria-hidden="true" />
            {formatMiles(route.distance_miles)}
          </span>
          <span className="route-card__arrival">Arrive {formatDayTime(route.arrival)}</span>
        </span>

        {/* The bar is decorative: the same numbers follow as text. */}
        <span className="risk-bar" aria-hidden="true">
          {bars.map((bar) => (
            <span key={bar.key} style={{ flexGrow: bar.miles, background: bar.color }} />
          ))}
        </span>

        <span className="route-card__miles">
          {bars.map((bar) => (
            <span key={bar.key} className="risk-chip">
              <span className="risk-dot" style={{ background: bar.color }} aria-hidden="true" />
              {bar.label} <b>{formatMiles(bar.miles)}</b>
            </span>
          ))}
        </span>

        <span className="route-card__foot">
          <span>
            Average risk <b>{summary.average_risk.toFixed(2)}</b>
            <span className="muted"> / 4</span>
          </span>
          <span>
            Worst <b>{riskLabel(summary.worst_level)}</b>
          </span>
        </span>

        {noTravel && (
          <span className="route-card__warning">
            <Ban size={14} aria-hidden="true" />
            Includes No Travel conditions: do not drive this route as planned.
          </span>
        )}
      </button>
    </li>
  );
}
