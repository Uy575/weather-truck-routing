import FlagIcon from '@mui/icons-material/Flag';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import PauseIcon from '@mui/icons-material/Pause';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import RefreshIcon from '@mui/icons-material/Refresh';
import VisibilityIcon from '@mui/icons-material/Visibility';
import VisibilityOffIcon from '@mui/icons-material/VisibilityOff';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import CircularProgress from '@mui/material/CircularProgress';
import Fab from '@mui/material/Fab';
import IconButton from '@mui/material/IconButton';
import Paper from '@mui/material/Paper';
import Slider from '@mui/material/Slider';
import Stack from '@mui/material/Stack';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { memo, useEffect, useMemo, useRef } from 'react';

import type { HeatLayer } from '../api/types';
import { formatDuration, formatFullDayTime, formatNumber } from '../lib/format';
import { RISK_COLOR, RISK_LABEL, RISK_ORDER } from '../lib/risk';
import { MONO } from '../theme';
import { RiskDot } from './RouteCard';

/** The selected route's progress over time, for relating the truck to the slider. */
export interface Journey {
  routeName: string;
  durationHours: number;
  distanceMiles: number;
  /** Checkpoints as (hours after departure, miles driven), in order. */
  progress: { hours: number; mile: number }[];
}

interface Props {
  departure: string;
  /** Null when no route is selected. */
  journey: Journey | null;
  maxHours: number;
  hour: number;
  onHourChange: (hour: number) => void;
  playing: boolean;
  onPlayingChange: (playing: boolean) => void;
  layer: HeatLayer;
  onLayerChange: (layer: HeatLayer) => void;
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
  status: 'loading' | 'ready' | 'error';
  onRetry: () => void;
}

const LAYERS: { value: HeatLayer; label: string }[] = [
  { value: 'risk', label: 'Overall' },
  { value: 'wind', label: 'Wind' },
  { value: 'rain', label: 'Rain' },
  { value: 'snow', label: 'Snow' },
];

const HOURS_PER_SECOND = 3;
const EMIT_INTERVAL_MS = 48;
const TICKS = [0, 12, 24, 36, 48];

// Style objects are defined once, outside the component. During playback this
// component renders ~20 times a second, and a new `sx` object on each render
// would make Material UI recompute its styles every time.
const PANEL_SX = {
  position: 'absolute',
  zIndex: 2,
  left: '50%',
  bottom: { xs: 12, md: 20 },
  transform: 'translateX(-50%)',
  width: { xs: 'calc(100% - 20px)', md: 'min(720px, calc(100% - 32px))' },
  px: 2,
  py: 1.5,
  border: 1,
  borderColor: 'divider',
  borderRadius: 3,
  bgcolor: 'rgba(22, 27, 34, 0.94)',
} as const;

const SLIDER_SX = {
  // During playback the value changes ~20 times a second; the default easing
  // on each change would make the thumb lag behind.
  '&.is-playing .MuiSlider-thumb, &.is-playing .MuiSlider-track': { transition: 'none' },
  '& .MuiSlider-markLabel': { fontSize: 11.5 },
  // Keep the end labels inside the panel instead of centred on the ends.
  '& .MuiSlider-markLabel[data-index="0"]': { transform: 'translateX(-10%)' },
  [`& .MuiSlider-markLabel[data-index="${TICKS.length - 1}"]`]: { transform: 'translateX(-90%)' },
} as const;

const TOGGLE_SX = {
  flex: { xs: 1, sm: 'none' },
  '& .MuiToggleButton-root': { py: 0.5, px: 1.25, flex: 1 },
} as const;

/** Miles driven `hour` hours after departure, interpolated between checkpoints. */
function mileAt(journey: Journey, hour: number): number {
  const { progress } = journey;
  if (hour <= 0 || progress.length === 0) return 0;
  if (hour >= journey.durationHours) return journey.distanceMiles;
  const next = progress.findIndex((point) => point.hours >= hour);
  if (next <= 0) return progress[0].mile;
  const before = progress[next - 1];
  const after = progress[next];
  const share = (hour - before.hours) / (after.hours - before.hours || 1);
  return before.mile + (after.mile - before.mile) * share;
}

const ARRIVAL_FLAG_SX = {
  position: 'absolute',
  top: -7,
  display: 'flex',
  color: 'text.primary',
  // The flag's pole, on its left edge, marks the exact arrival time.
  transform: 'translateX(-3px)',
} as const;

const LayerToggle = memo(function LayerToggle({
  layer,
  onLayerChange,
}: Pick<Props, 'layer' | 'onLayerChange'>) {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      color="primary"
      value={layer}
      onChange={(_event, next: HeatLayer | null) => next !== null && onLayerChange(next)}
      aria-label="Heatmap layer"
      sx={TOGGLE_SX}
    >
      {LAYERS.map((option) => (
        <ToggleButton key={option.value} value={option.value}>
          {option.label}
        </ToggleButton>
      ))}
    </ToggleButtonGroup>
  );
});

const HeatmapToggle = memo(function HeatmapToggle({
  visible,
  onVisibleChange,
}: Pick<Props, 'visible' | 'onVisibleChange'>) {
  const label = visible ? 'Hide weather heatmap' : 'Show weather heatmap';
  return (
    <Tooltip title={label}>
      <IconButton aria-label={label} aria-pressed={visible} onClick={() => onVisibleChange(!visible)}>
        {visible ? <VisibilityIcon /> : <VisibilityOffIcon />}
      </IconButton>
    </Tooltip>
  );
});

const Legend = memo(function Legend() {
  return (
    <Stack
      component="ul"
      direction="row"
      useFlexGap
      aria-label="Risk levels"
      sx={{ m: 0, p: 0, listStyle: 'none', flexWrap: 'wrap', columnGap: 1.5, rowGap: 0.5 }}
    >
      {RISK_ORDER.map((level) => (
        <Stack key={level} component="li" direction="row" spacing={0.75} sx={{ alignItems: 'center' }}>
          <RiskDot color={RISK_COLOR[level]} />
          <Typography variant="caption" color="text.secondary">
            {RISK_LABEL[level]}
          </Typography>
        </Stack>
      ))}
    </Stack>
  );
});

export function ForecastControls({
  departure,
  journey,
  maxHours,
  hour,
  onHourChange,
  playing,
  onPlayingChange,
  layer,
  onLayerChange,
  visible,
  onVisibleChange,
  status,
  onRetry,
}: Props) {
  const hourRef = useRef(hour);
  hourRef.current = hour;

  // Playback advances with real elapsed time, so it runs at the same speed on
  // any display and the heatmap blends smoothly between forecast hours.
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    let lastEmit = last;
    let current = hourRef.current;
    const tick = (now: number) => {
      current += ((now - last) / 1000) * HOURS_PER_SECOND;
      last = now;
      if (current >= maxHours) {
        onHourChange(maxHours);
        onPlayingChange(false);
        return;
      }
      // ~20 updates a second is smooth to the eye and keeps React and the map idle in between.
      if (now - lastEmit >= EMIT_INTERVAL_MS) {
        lastEmit = now;
        onHourChange(current);
      }
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, maxHours, onHourChange, onPlayingChange]);

  const timeAt = (value: number) =>
    formatFullDayTime(new Date(new Date(departure).getTime() + value * 3_600_000));
  const wholeHour = Math.round(hour);
  const marks = useMemo(
    () =>
      TICKS.filter((tick) => tick <= maxHours).map((tick) => ({
        value: tick,
        label: tick === 0 ? 'Start' : `+${tick} h`,
      })),
    [maxHours],
  );
  const ready = status === 'ready';

  // The slider covers the 48-hour forecast, which is usually longer than the
  // trip. Say where the truck is, and mark the arrival time on the slider, so
  // it is clear why the truck stops before the slider does.
  const arrived = journey !== null && hour >= journey.durationHours;
  const arrivalWithinForecast = journey !== null && journey.durationHours <= maxHours;
  const arrivalLabel = journey
    ? `${journey.routeName} arrives after ${formatDuration(journey.durationHours * 3600)}`
    : '';
  let journeyText = '';
  if (journey && arrived) {
    journeyText = `Truck on ${journey.routeName}: arrived after ${formatDuration(journey.durationHours * 3600)}. The forecast continues to +${maxHours} h.`;
  } else if (journey) {
    const mile = mileAt(journey, hour);
    const share = Math.round((mile / journey.distanceMiles) * 100);
    journeyText = `Truck on ${journey.routeName}: mile ${formatNumber(mile)} of ${formatNumber(journey.distanceMiles)} (${share}% of the trip)`;
  }

  const togglePlay = () => {
    if (!playing && hour >= maxHours) onHourChange(0);
    onPlayingChange(!playing);
  };

  return (
    <Paper
      component="section"
      aria-label="Weather forecast controls"
      elevation={8}
      sx={PANEL_SX}
    >
      <Stack
        direction="row"
        useFlexGap
        sx={{ alignItems: 'center', flexWrap: 'wrap', columnGap: 1.5, rowGap: 1 }}
      >
        <Stack
          direction="row"
          spacing={1.5}
          sx={{ alignItems: 'baseline', mr: 'auto', flexBasis: { xs: '100%', sm: 'auto' } }}
        >
          {/* Fixed width so the layout does not shift as the digits change during playback. */}
          <Typography sx={{ minWidth: 62, fontFamily: MONO, fontSize: 18, fontWeight: 600 }}>
            +{wholeHour} h
          </Typography>
          <Typography variant="body2" noWrap>
            {timeAt(hour)}
          </Typography>
        </Stack>

        <LayerToggle layer={layer} onLayerChange={onLayerChange} />
        <HeatmapToggle visible={visible} onVisibleChange={onVisibleChange} />
      </Stack>

      {journey && (
        <Stack direction="row" spacing={1} sx={{ alignItems: 'center', mt: 0.75, minHeight: 20 }}>
          <LocalShippingIcon sx={{ fontSize: 16, color: arrived ? 'text.secondary' : 'primary.main' }} />
          <Typography variant="caption" color="text.secondary" sx={{ fontVariantNumeric: 'tabular-nums' }}>
            {journeyText}
          </Typography>
        </Stack>
      )}

      <Stack direction="row" spacing={2} sx={{ alignItems: 'flex-start', mt: 1 }}>
        <Fab
          size="small"
          color="primary"
          onClick={togglePlay}
          disabled={!ready}
          aria-label={playing ? 'Pause forecast' : 'Play forecast'}
          sx={{ flex: 'none', boxShadow: 'none' }}
        >
          {playing ? <PauseIcon /> : <PlayArrowIcon />}
        </Fab>
        <Box sx={{ flex: 1, minWidth: 0, px: 1 }}>
          <Box sx={{ position: 'relative' }}>
            {journey && arrivalWithinForecast && (
              <Tooltip title={arrivalLabel}>
                <Box
                  role="img"
                  aria-label={arrivalLabel}
                  sx={ARRIVAL_FLAG_SX}
                  style={{ left: `${(journey.durationHours / maxHours) * 100}%` }}
                >
                  <FlagIcon sx={{ fontSize: 18 }} />
                </Box>
              </Tooltip>
            )}
            <Slider
              min={0}
              max={maxHours}
              step={1}
              value={hour}
              disabled={!ready}
              onChange={(_event, next) => {
                onPlayingChange(false);
                onHourChange(next as number);
              }}
              marks={marks}
              // The time is already shown in large type above; a bubble would cover the arrival flag.
              valueLabelDisplay="off"
              aria-label="Forecast time, hours after departure"
              getAriaValueText={(value) =>
                `${Math.round(value)} hours after departure, ${timeAt(value)}`
              }
              className={playing ? 'is-playing' : undefined}
              sx={SLIDER_SX}
            />
          </Box>
        </Box>
      </Stack>

      <Stack
        direction="row"
        sx={{ alignItems: 'center', justifyContent: 'space-between', gap: 1.5, minHeight: 24 }}
      >
        <Legend />
        <Stack direction="row" spacing={1} role="status" sx={{ alignItems: 'center', whiteSpace: 'nowrap' }}>
          {status === 'loading' && (
            <>
              <CircularProgress size={14} />
              <Typography variant="caption" color="text.secondary">
                Loading heatmap…
              </Typography>
            </>
          )}
          {status === 'error' && (
            <>
              <Typography variant="caption" color="text.secondary">
                Heatmap unavailable.
              </Typography>
              <Button size="small" startIcon={<RefreshIcon />} onClick={onRetry}>
                Retry
              </Button>
            </>
          )}
        </Stack>
      </Stack>
    </Paper>
  );
}
