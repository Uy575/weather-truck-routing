import maplibregl, {
  type ExpressionSpecification,
  type GeoJSONSource,
  type LngLatLike,
  type Map as MapLibreMap,
  type Marker,
  type Popup,
} from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { memo, useEffect, useRef, useState } from 'react';

import type {
  Checkpoint,
  HeatLayer,
  HeatmapResponse,
  LonLat,
  PlanResponse,
  RouteOption,
} from '../api/types';
import { formatDuration, formatFullDayTime } from '../lib/format';
import {
  CONDITION_LABEL,
  RISK_COLOR,
  RISK_ORDER,
  UNKNOWN_COLOR,
  riskColor,
  riskLabel,
} from '../lib/risk';

export interface CheckpointFocus {
  routeId: string;
  checkpoint: Checkpoint;
  /** Changes on every request so focusing the same checkpoint twice still works. */
  nonce: number;
}

interface Props {
  plan: PlanResponse | null;
  heatmap: HeatmapResponse | null;
  selectedId: string | null;
  onSelect: (routeId: string) => void;
  hour: number;
  layer: HeatLayer;
  heatVisible: boolean;
  focus: CheckpointFocus | null;
}

const BASEMAP_STYLE = 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json';
const HEAT_LAYERS: HeatLayer[] = ['risk', 'wind', 'rain', 'snow'];
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const FIT_PADDING = { top: 70, bottom: 190, left: 60, right: 60 };

// Heatmap kernel maths. MapLibre draws each point as a Gaussian with
// sigma = radius / 3. With radius = 1.5 x grid spacing, neighbouring kernels
// overlap into a flat field, and this intensity makes that field's density
// equal the point weight, so density 0..1 maps straight onto risk 0..4.
const HEAT_RADIUS_IN_CELLS = 1.5;
const HEAT_INTENSITY = 1.6;
const TILE_SIZE = 512;

const LEVEL_COLOR: ExpressionSpecification = [
  'match',
  ['coalesce', ['get', 'level'], 'unknown'],
  ...RISK_ORDER.flatMap((level) => [level, RISK_COLOR[level]]),
  UNKNOWN_COLOR,
] as unknown as ExpressionSpecification;

// Colour stops sit at the middle of each risk band (band n covers density n/4 .. (n+1)/4).
const HEAT_COLOR: ExpressionSpecification = [
  'interpolate',
  ['linear'],
  ['heatmap-density'],
  0, 'rgba(34,197,94,0)',
  0.03, 'rgba(34,197,94,0.35)',
  0.125, 'rgba(34,197,94,0.8)',
  0.375, 'rgba(234,179,8,0.9)',
  0.625, 'rgba(249,115,22,0.95)',
  0.875, 'rgba(239,68,68,1)',
  1, 'rgba(192,38,211,1)',
];

const TRUCK_SVG =
  '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 18V6a2 2 0 0 0-2-2H4a2 2 0 0 0-2 2v11a1 1 0 0 0 1 1h2"/><path d="M15 18H9"/><path d="M19 18h2a1 1 0 0 0 1-1v-3.65a1 1 0 0 0-.22-.624l-3.48-4.35A1 1 0 0 0 17.52 8H14"/><circle cx="17" cy="18" r="2"/><circle cx="7" cy="18" r="2"/></svg>';

// --- Pure helpers --------------------------------------------------------------

function routeFeatures(routes: RouteOption[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: routes.flatMap((route) =>
      route.segments.map((segment) => ({
        type: 'Feature' as const,
        properties: { routeId: route.id, level: segment.level },
        geometry: { type: 'LineString' as const, coordinates: segment.coordinates },
      })),
    ),
  };
}

function checkpointFeatures(routes: RouteOption[]): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: routes.flatMap((route) =>
      route.checkpoints.map((checkpoint) => ({
        type: 'Feature' as const,
        properties: { routeId: route.id, index: checkpoint.index, level: checkpoint.level },
        geometry: { type: 'Point' as const, coordinates: [checkpoint.lon, checkpoint.lat] },
      })),
    ),
  };
}

/** One feature per grid point with a property per layer and hour, e.g. `wind_12`. */
function heatFeatures(heatmap: HeatmapResponse): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: heatmap.points.map((point) => {
      const properties: Record<string, number> = {};
      for (const layer of HEAT_LAYERS) {
        point[layer].forEach((value, hour) => {
          if (value !== null) properties[`${layer}_${hour}`] = value;
        });
      }
      return {
        type: 'Feature' as const,
        properties,
        geometry: { type: 'Point' as const, coordinates: [point.lon, point.lat] },
      };
    }),
  };
}

/** Weight 0..1 at a fractional hour, blended between the two surrounding forecast hours. */
function heatWeight(layer: HeatLayer, hour: number, maxHours: number): ExpressionSpecification {
  const before = Math.min(Math.floor(hour), maxHours);
  const after = Math.min(before + 1, maxHours);
  const blend = hour - before;
  const at = (h: number): ExpressionSpecification => ['coalesce', ['get', `${layer}_${h}`], 0];
  return ['/', ['+', ['*', 1 - blend, at(before)], ['*', blend, at(after)]], 4];
}

/** Position of the truck `seconds` after departure, by linear interpolation along the line. */
function positionAt(route: RouteOption, seconds: number): LonLat {
  const { times, geometry } = route;
  if (seconds <= 0) return geometry[0];
  if (seconds >= times[times.length - 1]) return geometry[geometry.length - 1];
  let low = 0;
  let high = times.length - 1;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= seconds) low = middle;
    else high = middle;
  }
  const span = times[high] - times[low];
  const t = span > 0 ? (seconds - times[low]) / span : 0;
  return [
    geometry[low][0] + (geometry[high][0] - geometry[low][0]) * t,
    geometry[low][1] + (geometry[high][1] - geometry[low][1]) * t,
  ];
}

/** Where to put a route's label: the point along it that is farthest from the other routes. */
function labelPosition(route: RouteOption, others: RouteOption[]): LonLat {
  const sample = (line: LonLat[], count: number) =>
    Array.from({ length: count }, (_, i) => line[Math.floor((i / (count - 1)) * (line.length - 1))]);
  const obstacles = others.flatMap((other) => sample(other.geometry, 80));
  let best = route.geometry[Math.floor(route.geometry.length / 2)];
  if (obstacles.length === 0) return best;
  let bestDistance = -1;
  for (let fraction = 0.2; fraction <= 0.8; fraction += 0.05) {
    const candidate = route.geometry[Math.floor(fraction * (route.geometry.length - 1))];
    let nearest = Infinity;
    for (const [lon, lat] of obstacles) {
      nearest = Math.min(nearest, (lon - candidate[0]) ** 2 + (lat - candidate[1]) ** 2);
    }
    if (nearest > bestDistance) {
      bestDistance = nearest;
      best = candidate;
    }
  }
  return best;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text; // textContent: API strings are never parsed as HTML
  return node;
}

function checkpointPopup(route: RouteOption, checkpoint: Checkpoint): HTMLElement {
  const root = element('div', 'popup');
  const head = element('div', 'popup__head');
  const dot = element('span', 'risk-dot');
  dot.style.background = riskColor(checkpoint.level);
  head.append(dot, element('strong', '', riskLabel(checkpoint.level)));
  root.append(head);
  root.append(
    element('div', 'popup__sub', `${route.name} · mile ${Math.round(checkpoint.mile)}`),
    element('div', 'popup__sub', `ETA ${formatFullDayTime(checkpoint.eta)}`),
  );

  if (checkpoint.level === null) {
    root.append(element('p', 'popup__note', 'The forecast does not reach this arrival time yet.'));
    return root;
  }

  const rows: [string, string, string | null][] = [
    [
      'Wind',
      `${checkpoint.wind_mph?.toFixed(0)} mph` +
        (checkpoint.gust_mph !== null ? ` (gusts ${checkpoint.gust_mph.toFixed(0)})` : ''),
      checkpoint.wind_level,
    ],
    ['Rain', `${checkpoint.rain_in_per_hr?.toFixed(2)} in/h`, checkpoint.rain_level],
    ['Snow', `${checkpoint.snow_in_per_hr?.toFixed(2)} in/h`, checkpoint.snow_level],
  ];
  const list = element('dl', 'popup__list');
  for (const [name, value, level] of rows) {
    const levelText = riskLabel(level as Checkpoint['level']);
    list.append(element('dt', '', name), element('dd', '', `${value} · ${levelText}`));
  }
  root.append(list);
  if (checkpoint.drivers.length > 0) {
    const names = checkpoint.drivers.map((driver) => CONDITION_LABEL[driver]).join(' and ');
    root.append(element('p', 'popup__note', `Level set by ${names.toLowerCase()}.`));
  }
  return root;
}

// --- Component -----------------------------------------------------------------

function MapViewInner({
  plan,
  heatmap,
  selectedId,
  onSelect,
  hour,
  layer,
  heatVisible,
  focus,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<Popup | null>(null);
  const markersRef = useRef<Marker[]>([]);
  const labelsRef = useRef<Map<string, HTMLElement>>(new Map());
  const truckRef = useRef<Marker | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);

  // Map event handlers are registered once, so they read the latest props through refs.
  const planRef = useRef(plan);
  planRef.current = plan;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const openPopup = (route: RouteOption, checkpoint: Checkpoint) => {
    const map = mapRef.current;
    if (!map) return;
    popupRef.current?.remove();
    popupRef.current = new maplibregl.Popup({ offset: 10, maxWidth: '260px' })
      .setLngLat([checkpoint.lon, checkpoint.lat])
      .setDOMContent(checkpointPopup(route, checkpoint))
      .addTo(map);
  };
  const openPopupRef = useRef(openPopup);
  openPopupRef.current = openPopup;

  // Create the map once.
  useEffect(() => {
    if (!containerRef.current) return;
    let map: MapLibreMap;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: BASEMAP_STYLE,
        center: [-98, 39.5],
        zoom: 3.4,
        maxZoom: 13,
        attributionControl: false,
      });
    } catch {
      setFailed(true); // WebGL unavailable
      return;
    }
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    // Top-left keeps the credits clear of the forecast panel at the bottom.
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'top-left');

    map.on('load', () => {
      // The heatmap goes under the basemap's labels so place names stay readable.
      const firstLabel = map.getStyle().layers.find((item) => item.type === 'symbol')?.id;

      map.addSource('heat', { type: 'geojson', data: EMPTY });
      map.addLayer(
        {
          id: 'heat',
          type: 'heatmap',
          source: 'heat',
          paint: {
            'heatmap-weight': 0,
            'heatmap-intensity': HEAT_INTENSITY,
            'heatmap-color': HEAT_COLOR,
            'heatmap-opacity': 0.6,
            'heatmap-radius': 30,
          },
        },
        firstLabel,
      );

      map.addSource('routes', { type: 'geojson', data: EMPTY });
      map.addLayer({
        id: 'route-casing',
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': '#0d1117', 'line-width': 7 },
      });
      map.addLayer({
        id: 'route-line',
        type: 'line',
        source: 'routes',
        layout: { 'line-cap': 'round', 'line-join': 'round' },
        paint: { 'line-color': LEVEL_COLOR, 'line-width': 4 },
      });
      // A wide invisible line makes routes easy to click or tap.
      map.addLayer({
        id: 'route-hit',
        type: 'line',
        source: 'routes',
        paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 22 },
      });

      map.addSource('checkpoints', { type: 'geojson', data: EMPTY });
      map.addLayer({
        id: 'checkpoints',
        type: 'circle',
        source: 'checkpoints',
        paint: {
          'circle-color': LEVEL_COLOR,
          'circle-stroke-color': '#0d1117',
          'circle-stroke-width': 1.5,
          'circle-radius': 4,
        },
      });

      map.on('click', 'route-hit', (event) => {
        const routeId = event.features?.[0]?.properties?.routeId;
        if (typeof routeId === 'string') onSelectRef.current(routeId);
      });
      map.on('click', 'checkpoints', (event) => {
        const properties = event.features?.[0]?.properties;
        const route = planRef.current?.routes.find((item) => item.id === properties?.routeId);
        const checkpoint = route?.checkpoints[Number(properties?.index)];
        if (route && checkpoint) {
          onSelectRef.current(route.id);
          openPopupRef.current(route, checkpoint);
        }
      });
      for (const layerId of ['route-hit', 'checkpoints']) {
        map.on('mouseenter', layerId, () => {
          map.getCanvas().style.cursor = 'pointer';
        });
        map.on('mouseleave', layerId, () => {
          map.getCanvas().style.cursor = '';
        });
      }
      setReady(true);
    });

    // Keep the canvas matched to its container (sidebar collapse, window resize, rotation).
    const observer = new ResizeObserver(() => map.resize());
    observer.observe(containerRef.current);

    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Draw a new plan: lines, checkpoints, end markers, labels, and frame it.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const routes = plan?.routes ?? [];

    (map.getSource('routes') as GeoJSONSource).setData(routeFeatures(routes));
    (map.getSource('checkpoints') as GeoJSONSource).setData(checkpointFeatures(routes));
    popupRef.current?.remove();
    markersRef.current.forEach((marker) => marker.remove());
    markersRef.current = [];
    labelsRef.current = new Map();
    truckRef.current?.remove();
    truckRef.current = null;
    if (routes.length === 0) return;

    const first = routes[0].geometry;
    const ends: [LonLat, string, string][] = [
      [first[0], 'map-end map-end--origin', 'Start'],
      [first[first.length - 1], 'map-end map-end--destination', 'End'],
    ];
    for (const [position, className, text] of ends) {
      const node = element('div', className, text);
      markersRef.current.push(
        new maplibregl.Marker({ element: node, anchor: 'bottom', offset: [0, -8] })
          .setLngLat(position as LngLatLike)
          .addTo(map),
      );
    }

    for (const route of routes) {
      const button = element('button', 'route-label');
      button.type = 'button';
      button.append(
        element('b', '', route.name.replace('Route ', '')),
        element('span', '', formatDuration(route.duration_seconds)),
      );
      button.setAttribute('aria-label', `Select ${route.name}`);
      button.addEventListener('click', (event) => {
        event.stopPropagation();
        onSelectRef.current(route.id);
      });
      labelsRef.current.set(route.id, button);
      const others = routes.filter((other) => other.id !== route.id);
      markersRef.current.push(
        new maplibregl.Marker({ element: button, anchor: 'center' })
          .setLngLat(labelPosition(route, others) as LngLatLike)
          .addTo(map),
      );
    }

    const truck = element('div', 'truck-marker');
    truck.innerHTML = TRUCK_SVG; // static markup defined in this file
    truckRef.current = new maplibregl.Marker({ element: truck, anchor: 'center' })
      .setLngLat(first[0] as LngLatLike)
      .addTo(map);

    const bounds = new maplibregl.LngLatBounds();
    for (const route of routes) for (const point of route.geometry) bounds.extend(point);
    const narrow = map.getContainer().clientWidth < 600;
    map.fitBounds(bounds, {
      padding: narrow ? { top: 50, bottom: 210, left: 30, right: 30 } : FIT_PADDING,
      duration: 800,
      maxZoom: 11,
    });
  }, [ready, plan]);

  // Emphasise the selected route.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const selected: ExpressionSpecification = ['==', ['get', 'routeId'], selectedId ?? ''];
    const pick = (on: number, off: number): ExpressionSpecification => ['case', selected, on, off];

    map.setLayoutProperty('route-casing', 'line-sort-key', pick(1, 0));
    map.setLayoutProperty('route-line', 'line-sort-key', pick(1, 0));
    map.setPaintProperty('route-casing', 'line-width', pick(9, 6));
    map.setPaintProperty('route-casing', 'line-opacity', pick(0.95, 0.6));
    map.setPaintProperty('route-line', 'line-width', pick(5.5, 3.2));
    map.setPaintProperty('route-line', 'line-opacity', pick(1, 0.45));
    map.setLayoutProperty('checkpoints', 'circle-sort-key', pick(1, 0));
    map.setPaintProperty('checkpoints', 'circle-opacity', pick(1, 0.5));
    map.setPaintProperty('checkpoints', 'circle-stroke-opacity', pick(1, 0.5));
    map.setPaintProperty('checkpoints', 'circle-radius', [
      'interpolate',
      ['linear'],
      ['zoom'],
      3, pick(2.4, 1.5),
      6, pick(4.6, 2.8),
      9, pick(6.5, 4),
    ]);
    labelsRef.current.forEach((node, routeId) => {
      node.classList.toggle('is-selected', routeId === selectedId);
      node.setAttribute('aria-pressed', String(routeId === selectedId));
    });
  }, [ready, plan, selectedId]);

  // Load heatmap data (once per plan; the slider never refetches).
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    (map.getSource('heat') as GeoJSONSource).setData(heatmap ? heatFeatures(heatmap) : EMPTY);
    if (heatmap) {
      // Radius in pixels that covers the same ground at every zoom level.
      const atZoomZero = (HEAT_RADIUS_IN_CELLS * heatmap.lon_step_deg * TILE_SIZE) / 360;
      map.setPaintProperty('heat', 'heatmap-radius', [
        'interpolate',
        ['exponential', 2],
        ['zoom'],
        0, atZoomZero,
        22, atZoomZero * 2 ** 22,
      ]);
    }
  }, [ready, heatmap]);

  // Slider and layer: only a paint property changes, so scrubbing stays smooth.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.setLayoutProperty('heat', 'visibility', heatVisible && heatmap ? 'visible' : 'none');
    if (heatmap) {
      map.setPaintProperty('heat', 'heatmap-weight', heatWeight(layer, hour, heatmap.hours));
    }
  }, [ready, heatmap, hour, layer, heatVisible]);

  // Truck position on the selected route at the slider time.
  useEffect(() => {
    const truck = truckRef.current;
    const route = plan?.routes.find((item) => item.id === selectedId);
    if (!ready || !truck || !route) return;
    const seconds = hour * 3600;
    truck.setLngLat(positionAt(route, seconds) as LngLatLike);
    const arrived = seconds >= route.duration_seconds;
    truck.getElement().classList.toggle('is-arrived', arrived);
    truck.getElement().title = arrived
      ? `${route.name}: arrived`
      : `${route.name}: truck position at this time`;
  }, [ready, plan, selectedId, hour]);

  // "Show on map" from the checkpoint table.
  useEffect(() => {
    const map = mapRef.current;
    const route = plan?.routes.find((item) => item.id === focus?.routeId);
    if (!ready || !map || !focus || !route) return;
    map.easeTo({
      center: [focus.checkpoint.lon, focus.checkpoint.lat],
      zoom: Math.max(map.getZoom(), 7),
      duration: 600,
    });
    openPopupRef.current(route, focus.checkpoint);
    // `plan` is read but not a dependency: a new plan must not replay an old focus.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, focus]);

  return (
    <div className="map">
      <div ref={containerRef} className="map__canvas" role="application" aria-label="Route map" />
      {failed && (
        <div className="map__fallback" role="alert">
          The map could not start because WebGL is unavailable in this browser. Route details are
          still listed in the panel.
        </div>
      )}
    </div>
  );
}

export const MapView = memo(MapViewInner);
