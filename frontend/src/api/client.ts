import type {
  HeatmapResponse,
  LonLat,
  Place,
  PlanRequest,
  PlanResponse,
  RouteOption,
} from './types';

const BASE_URL = process.env.API_BASE_URL ?? '';

/** An API failure with a message that can be shown to the user as-is. */
export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Field name -> message, for 400 validation responses. */
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function firstMessage(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) return value.map(firstMessage).find(Boolean) ?? null;
  if (value && typeof value === 'object') {
    return Object.values(value).map(firstMessage).find(Boolean) ?? null;
  }
  return null;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${BASE_URL}${path}`, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...init?.headers },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error;
    throw new ApiError('Cannot reach the server. Check your connection and try again.', 0);
  }

  const body: unknown = await response.json().catch(() => null);
  if (response.ok) return body as T;

  const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {};
  if (typeof record.detail === 'string') throw new ApiError(record.detail, response.status);

  const fields: Record<string, string> = {};
  for (const [name, value] of Object.entries(record)) {
    const message = firstMessage(value);
    if (message) fields[name] = message;
  }
  const summary =
    fields.non_field_errors ??
    (Object.keys(fields).length
      ? 'Please fix the highlighted fields.'
      : 'Something went wrong. Please try again.');
  throw new ApiError(summary, response.status, fields);
}

export function searchPlaces(query: string, signal?: AbortSignal): Promise<Place[]> {
  return request<{ results: Place[] }>(`/api/geocode/?q=${encodeURIComponent(query)}`, {
    signal,
  }).then((data) => data.results);
}

export function planTrip(body: PlanRequest): Promise<PlanResponse> {
  return request<PlanResponse>('/api/plan/', { method: 'POST', body: JSON.stringify(body) });
}

const MAX_LINE_POINTS = 150;

/** The heatmap only needs the rough shape of each route, so send a thinned line. */
function thin(line: LonLat[]): LonLat[] {
  const stride = Math.max(1, Math.ceil(line.length / MAX_LINE_POINTS));
  const thinned = line.filter((_, index) => index % stride === 0);
  const last = line[line.length - 1];
  if (thinned[thinned.length - 1] !== last) thinned.push(last);
  return thinned;
}

export function fetchHeatmap(
  routes: RouteOption[],
  departure: string,
  loadLbs: number,
  signal?: AbortSignal,
): Promise<HeatmapResponse> {
  return request<HeatmapResponse>('/api/heatmap/', {
    method: 'POST',
    signal,
    body: JSON.stringify({
      lines: routes.map((route) => thin(route.geometry)),
      departure,
      load_lbs: loadLbs,
    }),
  });
}
