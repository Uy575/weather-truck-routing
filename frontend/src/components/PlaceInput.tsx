import { useQuery } from '@tanstack/react-query';
import { Loader2, MapPin } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';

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

/** Address search following the ARIA combobox pattern (keyboard and screen-reader friendly). */
export function PlaceInput({ label, placeholder, value, onChange, error }: Props) {
  const id = useId();
  const listId = `${id}-list`;
  const errorId = `${id}-error`;
  const [text, setText] = useState(value?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const blurTimer = useRef<number>();

  // Keep the box in sync when the parent sets a place (the example-trip button).
  useEffect(() => {
    if (value) setText(value.label);
  }, [value]);

  const term = useDebounced(text.trim(), DEBOUNCE_MS);
  const searching = open && term.length >= MIN_CHARS && term !== value?.label;
  const { data: results = [], isFetching, isError } = useQuery({
    queryKey: ['places', term],
    queryFn: ({ signal }) => searchPlaces(term, signal),
    enabled: searching,
    staleTime: 5 * 60_000,
  });

  const choose = (place: Place) => {
    onChange(place);
    setText(place.label);
    setOpen(false);
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || results.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => (index + 1) % results.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (index - 1 + results.length) % results.length);
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(results[Math.min(active, results.length - 1)]);
    }
  };

  const showList = searching && (results.length > 0 || !isFetching);

  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      <div className="combo">
        <MapPin className="combo__icon" size={16} aria-hidden="true" />
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={showList && results[active] ? `${id}-option-${active}` : undefined}
          aria-invalid={Boolean(error)}
          aria-describedby={error ? errorId : undefined}
          autoComplete="off"
          spellCheck={false}
          placeholder={placeholder}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setActive(0);
            setOpen(true);
            if (value) onChange(null); // typing invalidates the chosen place
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => {
            // Delay so a click on an option lands before the list closes.
            blurTimer.current = window.setTimeout(() => setOpen(false), 120);
          }}
          onKeyDown={onKeyDown}
        />
        {isFetching && searching && (
          <Loader2 className="combo__spinner spin" size={16} aria-hidden="true" />
        )}
        {showList && (
          <ul id={listId} role="listbox" className="combo__list" aria-label={`${label} matches`}>
            {results.map((place, index) => (
              <li
                key={`${place.lat},${place.lon},${place.label}`}
                id={`${id}-option-${index}`}
                role="option"
                aria-selected={index === active}
                className={index === active ? 'is-active' : undefined}
                onMouseEnter={() => setActive(index)}
                onMouseDown={(event) => {
                  event.preventDefault();
                  window.clearTimeout(blurTimer.current);
                  choose(place);
                }}
              >
                {place.label}
              </li>
            ))}
            {results.length === 0 && (
              <li className="combo__empty" role="option" aria-selected="false" aria-disabled="true">
                {isError ? 'Place search is unavailable. Try again.' : 'No places found.'}
              </li>
            )}
          </ul>
        )}
      </div>
      {error && (
        <p id={errorId} className="field__error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
