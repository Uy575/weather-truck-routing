import RouteIcon from '@mui/icons-material/Route';
import SwapVertIcon from '@mui/icons-material/SwapVert';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import FormLabel from '@mui/material/FormLabel';
import IconButton from '@mui/material/IconButton';
import InputAdornment from '@mui/material/InputAdornment';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import ToggleButton from '@mui/material/ToggleButton';
import ToggleButtonGroup from '@mui/material/ToggleButtonGroup';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import { useId, useState } from 'react';

import type { IntervalMiles, Place, PlanRequest } from '../api/types';
import { toLocalInputValue } from '../lib/format';
import { MONO } from '../theme';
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
  // Bumped when the places are set from outside (swap, example trip) so both
  // inputs remount and show the new text.
  const [resets, setResets] = useState(0);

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

  const setPlaces = (nextOrigin: Place | null, nextDestination: Place | null) => {
    setOrigin(nextOrigin);
    setDestination(nextDestination);
    setResets((count) => count + 1);
  };

  const errorFor = (field: keyof Errors) => errors[field] ?? serverErrors[field];
  const departureError = errorFor('departure');
  const loadError = errorFor('load_lbs');

  return (
    <Stack component="form" spacing={2} onSubmit={handleSubmit} noValidate aria-label="Trip details">
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center' }}>
        <Stack spacing={2} sx={{ flex: 1, minWidth: 0 }}>
          <PlaceInput
            key={`origin-${resets}`}
            label="Origin"
            placeholder="City or address"
            value={origin}
            onChange={setOrigin}
            error={errorFor('origin')}
          />
          <PlaceInput
            key={`destination-${resets}`}
            label="Destination"
            placeholder="City or address"
            value={destination}
            onChange={setDestination}
            error={errorFor('destination')}
          />
        </Stack>
        <Tooltip title="Swap origin and destination">
          <IconButton
            aria-label="Swap origin and destination"
            onClick={() => setPlaces(destination, origin)}
          >
            <SwapVertIcon />
          </IconButton>
        </Tooltip>
      </Stack>

      <Box>
        <Box
          sx={{
            display: 'grid',
            gridTemplateColumns: { xs: '1fr', sm: 'minmax(0, 1.25fr) minmax(0, 1fr)' },
            gap: 2,
            alignItems: 'start',
          }}
        >
          <TextField
            label="Departure"
            type="datetime-local"
            value={departure}
            onChange={(event) => setDeparture(event.target.value)}
            error={Boolean(departureError)}
            helperText={departureError}
            slotProps={{
              inputLabel: { shrink: true },
              htmlInput: { min: toLocalInputValue(new Date()) },
            }}
          />
          <TextField
            label="Load weight"
            type="number"
            value={load}
            onChange={(event) => setLoad(event.target.value)}
            error={Boolean(loadError)}
            helperText={loadError}
            slotProps={{
              input: {
                endAdornment: <InputAdornment position="end">lb</InputAdornment>,
                sx: { fontFamily: MONO },
              },
              htmlInput: { min: 0, max: MAX_LOAD_LBS, step: 500, inputMode: 'numeric' },
            }}
          />
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
          Wind limits tighten for loads above 30,000 lb and again above 40,000 lb.
        </Typography>
      </Box>

      <Box>
        <FormLabel id={`${id}-interval`} sx={{ display: 'block', mb: 0.75, fontSize: 13 }}>
          Sample weather every
        </FormLabel>
        <ToggleButtonGroup
          exclusive
          fullWidth
          size="small"
          color="primary"
          value={interval}
          onChange={(_event, next: IntervalMiles | null) => next !== null && setInterval(next)}
          aria-labelledby={`${id}-interval`}
        >
          {INTERVALS.map((miles) => (
            <ToggleButton key={miles} value={miles}>
              {miles} mi
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
      </Box>

      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1}>
        <Button
          type="submit"
          variant="contained"
          size="large"
          loading={loading}
          loadingPosition="start"
          startIcon={<RouteIcon />}
          sx={{ flex: 1 }}
        >
          {loading ? 'Planning routes…' : 'Compare routes'}
        </Button>
        <Button
          variant="outlined"
          color="inherit"
          size="large"
          disabled={loading}
          onClick={() => {
            setPlaces(EXAMPLE.origin, EXAMPLE.destination);
            setErrors({});
          }}
          sx={{ borderColor: 'divider', whiteSpace: 'nowrap' }}
        >
          Use example trip
        </Button>
      </Stack>
    </Stack>
  );
}
