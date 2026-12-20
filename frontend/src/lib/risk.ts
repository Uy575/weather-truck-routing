import type { Condition, RiskSlug } from '../api/types';

export const RISK_ORDER: RiskSlug[] = ['low', 'moderate', 'high', 'severe', 'no_travel'];

export const RISK_LABEL: Record<RiskSlug, string> = {
  low: 'Low',
  moderate: 'Moderate',
  high: 'High',
  severe: 'Severe',
  no_travel: 'No Travel',
};

/**
 * One colour per level, shared by the route lines, checkpoints, cards and
 * heatmap. Kept in TypeScript (not only CSS) because the map is drawn on a
 * canvas and cannot read the Material UI theme. map.css mirrors these values.
 */
export const RISK_COLOR: Record<RiskSlug, string> = {
  low: '#22c55e',
  moderate: '#eab308',
  high: '#f97316',
  severe: '#ef4444',
  no_travel: '#c026d3',
};

export const UNKNOWN_COLOR = '#64748b';
export const UNKNOWN_LABEL = 'No forecast';

export const CONDITION_LABEL: Record<Condition, string> = {
  wind: 'Wind',
  rain: 'Rain',
  snow: 'Snow',
};

export function riskLabel(level: RiskSlug | null): string {
  return level ? RISK_LABEL[level] : UNKNOWN_LABEL;
}

export function riskColor(level: RiskSlug | null): string {
  return level ? RISK_COLOR[level] : UNKNOWN_COLOR;
}
