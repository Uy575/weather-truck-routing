// The API contract. Mirrors the dicts built in backend/trips/services.

export type RiskSlug = 'low' | 'moderate' | 'high' | 'severe' | 'no_travel';
export type Condition = 'wind' | 'rain' | 'snow';
export type HeatLayer = 'risk' | Condition;
export type IntervalMiles = 10 | 25 | 50;
export type LonLat = [number, number];

export interface Place {
  label: string;
  lat: number;
  lon: number;
}

export interface PlanRequest {
  origin: Place;
  destination: Place;
  departure: string; // ISO 8601 with offset
  load_lbs: number;
  interval_miles: IntervalMiles;
}

export interface Checkpoint {
  index: number;
  mile: number;
  lon: number;
  lat: number;
  eta: string;
  /** null when the forecast does not reach this checkpoint's ETA. */
  level: RiskSlug | null;
  drivers: Condition[];
  wind_mph: number | null;
  gust_mph: number | null;
  rain_in_per_hr: number | null;
  snow_in_per_hr: number | null;
  wind_level: RiskSlug | null;
  rain_level: RiskSlug | null;
  snow_level: RiskSlug | null;
}

export interface RouteSegment {
  level: RiskSlug | null;
  start_mile: number;
  end_mile: number;
  coordinates: LonLat[];
}

export interface RouteSummary {
  miles_by_level: Record<RiskSlug, number>;
  unknown_miles: number;
  average_risk: number;
  worst_level: RiskSlug | null;
}

export interface RouteOption {
  id: string;
  name: string;
  rank: number;
  tags: string[];
  distance_miles: number;
  duration_seconds: number;
  arrival: string;
  summary: RouteSummary;
  checkpoints: Checkpoint[];
  segments: RouteSegment[];
  geometry: LonLat[];
  /** Seconds from departure at each geometry point. */
  times: number[];
}

export interface PlanResponse {
  departure: string;
  load_lbs: number;
  interval_miles: IntervalMiles;
  recommended_route_id: string;
  recommendation_reason: string;
  routes: RouteOption[];
}

export interface HeatPoint extends Record<HeatLayer, (number | null)[]> {
  lon: number;
  lat: number;
}

export interface HeatmapResponse {
  start: string;
  hours: number;
  lon_step_deg: number;
  points: HeatPoint[];
}
