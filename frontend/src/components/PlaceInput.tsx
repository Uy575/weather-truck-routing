import Autocomplete from '@mui/material/Autocomplete';
import TextField from '@mui/material/TextField';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';

import { searchPlaces } from '../api/client';
import type { Place } from '../api/types';

interface Props {
  label: string;
  placeholder: string;
  value: Place | null;
  onChange: (place: Place | null) => void;
  error?: string;
}

const DEBOUNCE_MS = 250;
const MIN_CHARS = 3;

function useDebounced<T>(value: T, delay: number): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(value), delay);
    return () => window.clearTimeout(timer);
  }, [value, delay]);
  return debounced;
}

const samePlace = (a: Place, b: Place) => a.label === b.label && a.lat === b.lat && a.lon === b.lon;

/** Address search: a Material UI Autocomplete fed by the geocoding endpoint. */
export function PlaceInput({ label, placeholder, value, onChange, error }: Props) {
  const [text, setText] = useState(value?.label ?? '');
  const term = useDebounced(text.trim(), DEBOUNCE_MS);
  const searching = term.length >= MIN_CHARS && term !== value?.label;

  const { data: results = [], isFetching, isError } = useQuery({
    queryKey: ['places', term],
    queryFn: ({ signal }) => searchPlaces(term, signal),
    enabled: searching,
    staleTime: 5 * 60_000,
  });

  // The chosen place must stay in the option list or Autocomplete reports it as invalid.
  const options = value && !results.some((place) => samePlace(place, value)) ? [value, ...results] : results;

  let noOptionsText = 'No places found.';
  if (text.trim().length < MIN_CHARS) noOptionsText = `Type at least ${MIN_CHARS} letters.`;
  else if (isError) noOptionsText = 'Place search is unavailable. Try again.';

  return (
    <Autocomplete
      options={options}
      value={value}
      onChange={(_event, place) => onChange(place)}
      inputValue={text}
      onInputChange={(_event, next) => setText(next)}
      getOptionLabel={(place) => place.label}
      getOptionKey={(place) => `${place.lat},${place.lon},${place.label}`}
      isOptionEqualToValue={samePlace}
      filterOptions={(places) => places} // the server already filtered
      loading={isFetching && searching}
      loadingText="Searching…"
      noOptionsText={noOptionsText}
      autoHighlight
      renderInput={(params) => (
        <TextField
          {...params}
          label={label}
          placeholder={placeholder}
          error={Boolean(error)}
          helperText={error}
        />
      )}
    />
  );
}
