import EmojiEventsIcon from '@mui/icons-material/EmojiEvents';
import LocalShippingIcon from '@mui/icons-material/LocalShipping';
import RefreshIcon from '@mui/icons-material/Refresh';
import Alert from '@mui/material/Alert';
import AlertTitle from '@mui/material/AlertTitle';
import Avatar from '@mui/material/Avatar';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Skeleton from '@mui/material/Skeleton';
import Stack from '@mui/material/Stack';
import Typography from '@mui/material/Typography';
import { useMutation } from '@tanstack/react-query';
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

  const showResults = Boolean(bannerError || plan.isPending || data);

  return (
    // Wide screens: side panel and map side by side, each filling the viewport height.
    // Narrow screens: one scrolling column in the order form, map, results. The panel
    // uses `display: contents` there so its two halves can sit either side of the map.
    <Box
      sx={{
        display: { xs: 'flex', md: 'grid' },
        flexDirection: 'column',
        gridTemplateColumns: { md: '380px minmax(0, 1fr)', lg: '430px minmax(0, 1fr)' },
        height: { md: '100dvh' },
        minHeight: '100dvh',
      }}
    >
      <Box
        component="aside"
        aria-label="Trip planner"
        sx={{
          display: { xs: 'contents', md: 'flex' },
          flexDirection: 'column',
          minHeight: 0,
          overflowY: 'auto',
          bgcolor: 'background.paper',
          borderRight: 1,
          borderColor: 'divider',
        }}
      >
        <Box sx={{ order: 1, p: 2.5, bgcolor: 'background.paper', borderBottom: 1, borderColor: 'divider' }}>
          <Stack component="header" direction="row" spacing={1.5} sx={{ alignItems: 'center', mb: 2.5 }}>
            <Avatar variant="rounded" sx={{ bgcolor: 'primary.main', color: 'primary.contrastText' }}>
              <LocalShippingIcon />
            </Avatar>
            <Box>
              <Typography variant="h1">Weather-Aware Truck Routing</Typography>
              <Typography variant="body2" color="text.secondary" sx={{ fontSize: 13 }}>
                Pick the safest route for your load and departure time.
              </Typography>
            </Box>
          </Stack>
          <TripForm onSubmit={submit} loading={plan.isPending} serverErrors={fieldErrors} />
        </Box>

        {showResults && (
          <Stack
            spacing={2}
            aria-live="polite"
            aria-busy={plan.isPending}
            sx={{ order: 3, p: 2.5, bgcolor: 'background.paper' }}
          >
            {bannerError && (
              <Alert
                severity="error"
                variant="outlined"
                action={
                  plan.variables && (
                    <Button
                      color="inherit"
                      size="small"
                      startIcon={<RefreshIcon />}
                      onClick={() => plan.mutate(plan.variables)}
                    >
                      Try again
                    </Button>
                  )
                }
              >
                <AlertTitle>Could not plan this trip</AlertTitle>
                {bannerError}
              </Alert>
            )}

            {plan.isPending && (
              <Stack spacing={1.5} aria-label="Loading routes">
                {[0, 1, 2].map((item) => (
                  <Skeleton key={item} variant="rounded" height={148} animation="wave" />
                ))}
              </Stack>
            )}

            {data && !plan.isPending && (
              <>
                {recommended && (
                  <Alert severity="success" variant="outlined" icon={<EmojiEventsIcon fontSize="inherit" />}>
                    <AlertTitle>Recommended: {recommended.name}</AlertTitle>
                    {data.recommendation_reason}
                  </Alert>
                )}

                <Stack
                  component="ul"
                  spacing={1.5}
                  aria-label="Route options, best first"
                  sx={{ m: 0, p: 0 }}
                >
                  {routes.map((route) => (
                    <RouteCard
                      key={route.id}
                      route={route}
                      recommended={route.id === data.recommended_route_id}
                      selected={route.id === selectedId}
                      onSelect={setSelectedId}
                    />
                  ))}
                </Stack>

                {routes.length < 3 && (
                  <Alert severity="info" variant="outlined">
                    Only {routes.length === 1 ? 'one distinct route was' : 'two distinct routes were'}{' '}
                    found for this trip. Options that were much slower or mostly the same road were
                    left out.
                  </Alert>
                )}

                {selected && <CheckpointTable route={selected} onFocusCheckpoint={focusCheckpoint} />}

                <Typography variant="caption" color="text.secondary" sx={{ lineHeight: 1.5 }}>
                  Ranked by fewest No Travel, Severe and High miles, then average risk, then travel
                  time. Weather is sampled every {data.interval_miles} miles at the truck's arrival
                  time, assuming nonstop driving at truck speed. Times are in your local time zone.
                </Typography>
              </>
            )}
          </Stack>
        )}
      </Box>

      <Box
        component="main"
        sx={{ order: 2, minWidth: 0, minHeight: { xs: 480, md: 0 }, height: { xs: '78dvh', md: 'auto' } }}
      >
        <MapPanel
          plan={plan.isPending ? null : data}
          planKey={plan.submittedAt}
          planning={plan.isPending}
          selectedId={selectedId}
          onSelect={setSelectedId}
          focus={focus}
        />
      </Box>
    </Box>
  );
}
