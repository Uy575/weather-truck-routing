import { ArrowDownUp, Loader2, Route } from 'lucide-react';
import { useId, useState } from 'react';

import type { IntervalMiles, Place, PlanRequest } from '../api/types';
import { toLocalInputValue } from '../lib/format';
import { PlaceInput } from './PlaceInput';

interface Props {
  onSubmit: (request: PlanRequest) => void;
  loading: boolean;
  /** Field errors returned by the API, keyed by request field name. */
  serverErrors: Record<string, string>;
}

type Errors = Partial<Record<'origin' | 'destination' | 'departure' | 'load_lbs', string>>;

const INTERVALS: IntervalMiles[] = [10, 25, 50];
const MAX_LOAD_LBS = 200_000;

const EXAMPLE: { origin: Place; destination: Place } = {
  origin: { label: 'Chicago, Illinois, United States', lat: 41.8756, lon: -87.6244 },
  destination: { label: 'Denver, Colorado, United States', lat: 39.7392, lon: -104.9849 },
};

function nextFullHour(): Date {
  const date = new Date();
  date.setHours(date.getHours() + 1, 0, 0, 0);
  return date;
}

export function TripForm({ onSubmit, loading, serverErrors }: Props) {
  const id = useId();
  const [origin, setOrigin] = useState<Place | null>(null);
  const [destination, setDestination] = useState<Place | null>(null);
  const [departure, setDeparture] = useState(() => toLocalInputValue(nextFullHour()));
  const [load, setLoad] = useState('42000');
  const [interval, setInterval] = useState<IntervalMiles>(25);
  const [errors, setErrors] = useState<Errors>({});
  // Bumped on swap so both inputs remount and show the swapped text, even when one side is empty.
  const [swaps, setSwaps] = useState(0);

  const validate = (): Errors => {
    const found: Errors = {};
    if (!origin) found.origin = 'Choose an origin from the suggestions.';
    if (!destination) found.destination = 'Choose a destination from the suggestions.';
    if (!departure || Number.isNaN(new Date(departure).getTime())) {
      found.departure = 'Enter a departure date and time.';
    }
    const weight = Number(load);
    if (load.trim() === '' || !Number.isFinite(weight) || weight < 0) {
      found.load_lbs = 'Enter the load weight in pounds.';
    } else if (weight > MAX_LOAD_LBS) {
      found.load_lbs = `Load weight cannot exceed ${MAX_LOAD_LBS.toLocaleString()} lb.`;
    }
    return found;
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0 || !origin || !destination) return;
    onSubmit({
      origin,
      destination,
      departure: new Date(departure).toISOString(),
      load_lbs: Number(load),
      interval_miles: interval,
    });
  };

  const errorFor = (field: keyof Errors) => errors[field] ?? serverErrors[field];
  const departureError = errorFor('departure');
  const loadError = errorFor('load_lbs');

  return (
    <form className="trip-form" onSubmit={handleSubmit} noValidate aria-label="Trip details">
      <div className="trip-form__places">
        <PlaceInput
          key={`origin-${swaps}`}
          label="Origin"
          placeholder="City or address"
          value={origin}
          onChange={setOrigin}
          error={errorFor('origin')}
        />
        <button
          type="button"
          className="icon-button trip-form__swap"
          onClick={() => {
            setOrigin(destination);
            setDestination(origin);
            setSwaps((count) => count + 1);
          }}
          aria-label="Swap origin and destination"
          title="Swap origin and destination"
        >
          <ArrowDownUp size={16} aria-hidden="true" />
        </button>
        <PlaceInput
          key={`destination-${swaps}`}
          label="Destination"
          placeholder="City or address"
          value={destination}
          onChange={setDestination}
          error={errorFor('destination')}
        />
      </div>

      <div className="trip-form__row">
        <div className="field">
          <label htmlFor={`${id}-departure`}>Departure</label>
          <input
            id={`${id}-departure`}
            type="datetime-local"
            value={departure}
            min={toLocalInputValue(new Date())}
            onChange={(event) => setDeparture(event.target.value)}
            aria-invalid={Boolean(departureError)}
            aria-describedby={departureError ? `${id}-departure-error` : undefined}
          />
          {departureError && (
            <p id={`${id}-departure-error`} className="field__error" role="alert">
              {departureError}
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor={`${id}-load`}>Load weight</label>
          <div className="input-suffix">
            <input
              id={`${id}-load`}
              type="number"
              inputMode="numeric"
              min={0}
              max={MAX_LOAD_LBS}
              step={500}
              value={load}
              onChange={(event) => setLoad(event.target.value)}
              aria-invalid={Boolean(loadError)}
              aria-describedby={loadError ? `${id}-load-error` : `${id}-load-help`}
            />
            <span aria-hidden="true">lb</span>
          </div>
          {loadError ? (
            <p id={`${id}-load-error`} className="field__error" role="alert">
              {loadError}
            </p>
          ) : (
            <p id={`${id}-load-help`} className="field__help">
              Wind limits tighten above 30,000 and 40,000 lb.
            </p>
          )}
        </div>
      </div>

      <fieldset className="field segmented-field">
        <legend>Sample weather every</legend>
        <div className="segmented" role="radiogroup" aria-label="Weather sampling interval">
          {INTERVALS.map((miles) => (
            <label key={miles} className={miles === interval ? 'is-selected' : undefined}>
              <input
                type="radio"
                name={`${id}-interval`}
                value={miles}
                checked={miles === interval}
                onChange={() => setInterval(miles)}
              />
              {miles} mi
            </label>
          ))}
        </div>
      </fieldset>

      <div className="trip-form__actions">
        <button type="submit" className="button button--primary" disabled={loading}>
          {loading ? (
            <Loader2 className="spin" size={18} aria-hidden="true" />
          ) : (
            <Route size={18} aria-hidden="true" />
          )}
          {loading ? 'Planning routes…' : 'Compare routes'}
        </button>
        <button
          type="button"
          className="button button--ghost"
          disabled={loading}
          onClick={() => {
            setOrigin(EXAMPLE.origin);
            setDestination(EXAMPLE.destination);
            setErrors({});
          }}
        >
          Use example trip
        </button>
      </div>
    </form>
  );
}
