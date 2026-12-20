import { useMutation } from '@tanstack/react-query';
import { AlertTriangle, Award, RotateCw, Truck } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { ApiError, planTrip } from './api/client';
import type { Checkpoint, PlanRequest } from './api/types';
import { CheckpointTable } from './components/CheckpointTable';
import { MapPanel } from './components/MapPanel';
import type { CheckpointFocus } from './components/MapView';
import { RouteCard } from './components/RouteCard';
import { TripForm } from './components/TripForm';

const NO_ERRORS: Record<string, string> = {};

export function App() {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [focus, setFocus] = useState<CheckpointFocus | null>(null);

  const plan = useMutation({
    mutationFn: planTrip,
    onMutate: () => setFocus(null),
    onSuccess: (data) => setSelectedId(data.recommended_route_id),
  });
  const submit = useCallback((request: PlanRequest) => plan.mutate(request), [plan.mutate]);

  const data = plan.data ?? null;
  const routes = useMemo(
    () => (data ? [...data.routes].sort((a, b) => a.rank - b.rank) : []),
    [data],
  );
  const selected = routes.find((route) => route.id === selectedId) ?? null;
  const recommended = routes.find((route) => route.id === data?.recommended_route_id) ?? null;

  const error = plan.error instanceof ApiError ? plan.error : null;
  const fieldErrors = error?.fields ?? NO_ERRORS;
  // Field errors are shown next to their inputs; anything else gets a banner.
  const bannerError =
    plan.isError && Object.keys(fieldErrors).length === 0
      ? (error?.message ?? 'Something went wrong. Please try again.')
      : null;

  const focusCheckpoint = useCallback(
    (checkpoint: Checkpoint) => {
      if (selectedId) setFocus({ routeId: selectedId, checkpoint, nonce: Date.now() });
    },
    [selectedId],
  );

  return (
    <div className="app">
      <aside className="sidebar" aria-label="Trip planner">
        <div className="sidebar__top">
          <header className="brand">
            <span className="brand__mark">
              <Truck size={20} aria-hidden="true" />
            </span>
            <div>
              <h1>Weather-Aware Truck Routing</h1>
              <p>Pick the safest route for your load and departure time.</p>
            </div>
          </header>
          <TripForm onSubmit={submit} loading={plan.isPending} serverErrors={fieldErrors} />
        </div>

        <div className="sidebar__results" aria-live="polite" aria-busy={plan.isPending}>
          {bannerError && (
            <div className="alert" role="alert">
              <AlertTriangle size={18} aria-hidden="true" />
              <div>
                <strong>Could not plan this trip</strong>
                <p>{bannerError}</p>
                {plan.variables && (
                  <button
                    type="button"
                    className="link-button"
                    onClick={() => plan.mutate(plan.variables)}
                  >
                    <RotateCw size={13} aria-hidden="true" /> Try again
                  </button>
                )}
              </div>
            </div>
          )}

          {plan.isPending && (
            <ul className="route-list" aria-label="Loading routes">
              {[0, 1, 2].map((item) => (
                <li key={item} className="route-card route-card--skeleton" aria-hidden="true" />
              ))}
            </ul>
          )}

          {data && !plan.isPending && (
            <>
              {recommended && (
                <section className="recommendation" aria-labelledby="recommendation-title">
                  <Award size={18} aria-hidden="true" />
                  <div>
                    <h2 id="recommendation-title">Recommended: {recommended.name}</h2>
                    <p>{data.recommendation_reason}</p>
                  </div>
                </section>
              )}

              <ul className="route-list" aria-label="Route options, best first">
                {routes.map((route) => (
                  <RouteCard
                    key={route.id}
                    route={route}
                    recommended={route.id === data.recommended_route_id}
                    selected={route.id === selectedId}
                    onSelect={setSelectedId}
                  />
                ))}
              </ul>

              {routes.length < 3 && (
                <p className="footnote footnote--notice">
                  Only {routes.length === 1 ? 'one distinct route was' : 'two distinct routes were'}{' '}
                  found for this trip. Options that were much slower or mostly the same road were
                  left out.
                </p>
              )}

              {selected && <CheckpointTable route={selected} onFocusCheckpoint={focusCheckpoint} />}

              <p className="footnote">
                Ranked by fewest No Travel, Severe and High miles, then average risk, then travel
                time. Weather is sampled every {data.interval_miles} miles at the truck's arrival
                time, assuming nonstop driving at truck speed. Times are in your local time zone.
              </p>
            </>
          )}
        </div>
      </aside>

      <main className="main">
        <MapPanel
          plan={plan.isPending ? null : data}
          planKey={plan.submittedAt}
          planning={plan.isPending}
          selectedId={selectedId}
          onSelect={setSelectedId}
          focus={focus}
        />
      </main>
    </div>
  );
}
