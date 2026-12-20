import { Eye, EyeOff, Loader2, Pause, Play, RotateCw } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';

import type { HeatLayer } from '../api/types';
import { formatFullDayTime } from '../lib/format';
import { RISK_COLOR, RISK_LABEL, RISK_ORDER } from '../lib/risk';

interface Props {
  departure: string;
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

export function ForecastControls({
  departure,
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
  const id = useId();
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

  const time = new Date(new Date(departure).getTime() + hour * 3_600_000);
  const wholeHour = Math.round(hour);
  const ready = status === 'ready';

  const togglePlay = () => {
    if (!playing && hour >= maxHours) onHourChange(0);
    onPlayingChange(!playing);
  };

  return (
    <section className="forecast" aria-label="Weather forecast controls">
      <div className="forecast__top">
        <div className="forecast__time" aria-live="off">
          <span className="forecast__offset">+{wholeHour} h</span>
          <span>{formatFullDayTime(time)}</span>
        </div>

        <div className="segmented segmented--small" role="radiogroup" aria-label="Heatmap layer">
          {LAYERS.map((option) => (
            <label key={option.value} className={option.value === layer ? 'is-selected' : undefined}>
              <input
                type="radio"
                name={`${id}-layer`}
                value={option.value}
                checked={option.value === layer}
                onChange={() => onLayerChange(option.value)}
              />
              {option.label}
            </label>
          ))}
        </div>

        <button
          type="button"
          className="icon-button"
          aria-pressed={visible}
          aria-label={visible ? 'Hide weather heatmap' : 'Show weather heatmap'}
          title={visible ? 'Hide weather heatmap' : 'Show weather heatmap'}
          onClick={() => onVisibleChange(!visible)}
        >
          {visible ? <Eye size={16} aria-hidden="true" /> : <EyeOff size={16} aria-hidden="true" />}
        </button>
      </div>

      <div className="forecast__slider">
        <button
          type="button"
          className="icon-button icon-button--solid"
          onClick={togglePlay}
          disabled={!ready}
          aria-label={playing ? 'Pause forecast' : 'Play forecast'}
          title={playing ? 'Pause forecast' : 'Play forecast'}
        >
          {playing ? <Pause size={16} aria-hidden="true" /> : <Play size={16} aria-hidden="true" />}
        </button>
        <div className="forecast__track">
          <input
            type="range"
            min={0}
            max={maxHours}
            step={playing ? 'any' : 1}
            value={hour}
            disabled={!ready}
            onChange={(event) => {
              onPlayingChange(false);
              onHourChange(Number(event.target.value));
            }}
            aria-label="Forecast time, hours after departure"
            aria-valuetext={`${wholeHour} hours after departure, ${formatFullDayTime(time)}`}
            style={{ '--progress': `${(hour / maxHours) * 100}%` } as React.CSSProperties}
          />
          <div className="forecast__ticks" aria-hidden="true">
            {TICKS.filter((tick) => tick <= maxHours).map((tick) => (
              <span key={tick} style={{ left: `${(tick / maxHours) * 100}%` }}>
                {tick === 0 ? 'Departure' : `+${tick} h`}
              </span>
            ))}
          </div>
        </div>
      </div>

      <div className="forecast__bottom">
        <ul className="legend" aria-label="Risk levels">
          {RISK_ORDER.map((level) => (
            <li key={level}>
              <span className="risk-dot" style={{ background: RISK_COLOR[level] }} aria-hidden="true" />
              {RISK_LABEL[level]}
            </li>
          ))}
        </ul>
        <div className="forecast__status" role="status">
          {status === 'loading' && (
            <>
              <Loader2 className="spin" size={14} aria-hidden="true" />
              Loading heatmap…
            </>
          )}
          {status === 'error' && (
            <>
              Heatmap unavailable.
              <button type="button" className="link-button" onClick={onRetry}>
                <RotateCw size={13} aria-hidden="true" /> Retry
              </button>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
