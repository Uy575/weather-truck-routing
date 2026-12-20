import { useQuery } from '@tanstack/react-query';
import { CloudSun, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';

import { fetchHeatmap } from '../api/client';
import type { HeatLayer, PlanResponse } from '../api/types';
import { ForecastControls } from './ForecastControls';
import { MapView, type CheckpointFocus } from './MapView';

interface Props {
  plan: PlanResponse | null;
  /** Identifies the plan request, so each new plan gets its own heatmap. */
  planKey: number;
  planning: boolean;
  selectedId: string | null;
  onSelect: (routeId: string) => void;
  focus: CheckpointFocus | null;
}

const FORECAST_HOURS = 48;

/**
 * The map plus everything driven by the forecast slider. Slider state lives
 * here, not in App, so scrubbing or playing re-renders only this subtree and
 * never the form or the route list.
 */
export function MapPanel({ plan, planKey, planning, selectedId, onSelect, focus }: Props) {
  const [hour, setHour] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [layer, setLayer] = useState<HeatLayer>('risk');
  const [heatVisible, setHeatVisible] = useState(true);

  const heatmap = useQuery({
    queryKey: ['heatmap', planKey],
    queryFn: ({ signal }) => fetchHeatmap(plan!.routes, plan!.departure, plan!.load_lbs, signal),
    enabled: plan !== null,
    staleTime: Infinity,
  });

  // A new plan starts again from the departure time.
  useEffect(() => {
    setHour(0);
    setPlaying(false);
  }, [planKey]);

  const handlePlaying = useCallback((next: boolean) => {
    setPlaying(next);
    if (!next) setHour((current) => Math.round(current)); // rest on a whole forecast hour
  }, []);

  const status = heatmap.isError ? 'error' : heatmap.data ? 'ready' : 'loading';

  return (
    <div className="stage">
      <MapView
        plan={plan}
        heatmap={plan ? (heatmap.data ?? null) : null}
        selectedId={selectedId}
        onSelect={onSelect}
        hour={hour}
        layer={layer}
        heatVisible={heatVisible}
        focus={focus}
      />

      {planning && (
        <div className="stage__overlay" role="status">
          <Loader2 className="spin" size={22} aria-hidden="true" />
          Finding routes and checking the forecast along each one…
        </div>
      )}

      {!plan && !planning && (
        <div className="stage__empty">
          <CloudSun size={28} aria-hidden="true" />
          <h2>Compare routes by the weather you will actually drive through</h2>
          <p>
            Enter a trip to see three route options, the forecast at each checkpoint for the time
            the truck arrives there, and a 48-hour weather heatmap along the corridor.
          </p>
        </div>
      )}

      {plan && (
        <ForecastControls
          departure={plan.departure}
          maxHours={heatmap.data?.hours ?? FORECAST_HOURS}
          hour={hour}
          onHourChange={setHour}
          playing={playing}
          onPlayingChange={handlePlaying}
          layer={layer}
          onLayerChange={setLayer}
          visible={heatVisible}
          onVisibleChange={setHeatVisible}
          status={status}
          onRetry={() => heatmap.refetch()}
        />
      )}
    </div>
  );
}
