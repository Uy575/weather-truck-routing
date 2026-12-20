import WbCloudyIcon from '@mui/icons-material/WbCloudy';
import Box from '@mui/material/Box';
import CircularProgress from '@mui/material/CircularProgress';
import Paper from '@mui/material/Paper';
import Typography from '@mui/material/Typography';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';

import { fetchHeatmap } from '../api/client';
import type { HeatLayer, PlanResponse } from '../api/types';
import { ForecastControls, type Journey } from './ForecastControls';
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

const floating = {
  position: 'absolute',
  zIndex: 3,
  left: '50%',
  border: 1,
  borderColor: 'divider',
  borderRadius: 3,
  bgcolor: 'rgba(22, 27, 34, 0.94)',
} as const;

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

  // The selected route's progress over time, so the panel can say where the truck is.
  const journey = useMemo<Journey | null>(() => {
    const route = plan?.routes.find((item) => item.id === selectedId);
    if (!plan || !route) return null;
    const departure = new Date(plan.departure).getTime();
    return {
      routeName: route.name,
      durationHours: route.duration_seconds / 3600,
      distanceMiles: route.distance_miles,
      progress: route.checkpoints.map((checkpoint) => ({
        hours: (new Date(checkpoint.eta).getTime() - departure) / 3_600_000,
        mile: checkpoint.mile,
      })),
    };
  }, [plan, selectedId]);

  const status = heatmap.isError ? 'error' : heatmap.data ? 'ready' : 'loading';

  return (
    <Box sx={{ position: 'relative', height: '100%' }}>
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
        <Paper
          role="status"
          elevation={8}
          sx={{
            ...floating,
            top: 20,
            transform: 'translateX(-50%)',
            display: 'flex',
            alignItems: 'center',
            gap: 1.5,
            maxWidth: 'calc(100% - 32px)',
            px: 2,
            py: 1.5,
          }}
        >
          <CircularProgress size={20} />
          <Typography variant="body2">
            Finding routes and checking the forecast along each one…
          </Typography>
        </Paper>
      )}

      {!plan && !planning && (
        <Paper
          elevation={8}
          sx={{
            ...floating,
            top: '50%',
            transform: 'translate(-50%, -50%)',
            width: 'min(440px, calc(100% - 32px))',
            p: 3,
            textAlign: 'center',
          }}
        >
          <WbCloudyIcon color="primary" sx={{ fontSize: 30 }} />
          <Typography variant="h2" sx={{ my: 1, fontSize: 18, textWrap: 'balance' }}>
            Compare routes by the weather you will actually drive through
          </Typography>
          <Typography variant="body2" color="text.secondary">
            Enter a trip to see three route options, the forecast at each checkpoint for the time
            the truck arrives there, and a 48-hour weather heatmap along the corridor.
          </Typography>
        </Paper>
      )}

      {plan && (
        <ForecastControls
          departure={plan.departure}
          journey={journey}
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
    </Box>
  );
}
