# Weather-Aware Truck Routing

A React + Django app that helps a truck driver choose the safest route for a trip, based on
the forecast along each route **at the time the truck will be there**, the load weight, and
travel time.

**Live app:** <https://weather-truck-routing-xi.vercel.app>  
**API docs (Swagger):** <https://weather-truck-routing-api-eta.vercel.app/api/docs/>

Enter an origin, destination, departure time and load weight. The app:

1. Finds up to three route options.
2. Places a checkpoint every 10, 25 or 50 miles and looks up the forecast for each one at the
   truck's estimated arrival time.
3. Classifies each checkpoint as Low, Moderate, High, Severe or No Travel using the risk and
   load rules.
4. Recommends a route and says which rule decided it.
5. Draws the routes, checkpoints, ETAs and summaries on a map, with a weather heatmap along
   the corridor and a 0–48 hour forecast slider.

## Run it locally

Requirements: Python 3.12+, Node 20+. No API keys are needed.

```bash
# Terminal 1: API on http://127.0.0.1:8010
cd backend
python3 -m venv .venv
.venv/bin/pip install -r requirements-dev.txt
.venv/bin/python manage.py runserver 127.0.0.1:8010

# Terminal 2: web app on http://127.0.0.1:3010
cd frontend
npm install
npm start
```

Open <http://127.0.0.1:3010> and click **Use example trip**, then **Compare routes**.

API documentation (Swagger UI) is at <http://127.0.0.1:8010/api/docs/>.

There is no database and no migration step: the service is stateless.

### Checks

```bash
cd backend  && .venv/bin/python -m pytest        # 124 tests, no network access needed
cd backend  && .venv/bin/ruff check . && .venv/bin/ruff format --check .
cd frontend && npm run typecheck && npm run build
```

## How it works

```
frontend/  React + TypeScript (webpack), Material UI, MapLibre GL, TanStack Query
backend/   Django + Django REST Framework
  trips/domain/     Pure logic, no I/O
    risk.py           thresholds, load rules, worst-of-three
    sampling.py       distance and time along a route, checkpoint placement
    recommend.py      the ranking
  trips/services/   I/O and orchestration
    routing.py        OSRM client, route options
    weather.py        Open-Meteo client, batching, caching
    planner.py        request -> scored, ranked routes
    heatmap.py        corridor grid x 49 forecast hours
    geocoding.py      Photon place search
  trips/views.py    thin HTTP layer
```

The rules live in `trips/domain` as pure functions, so every threshold and tie-break is unit
tested directly. Services receive their API clients as arguments, so the planner and the HTTP
endpoints are tested with in-memory fakes.

### Third-party services

| Need | Service | Notes |
| --- | --- | --- |
| Routing | [OSRM](https://project-osrm.org) public demo server | Keyless. Set `OSRM_BASE_URL` to use your own. |
| Weather | [Open-Meteo](https://open-meteo.com) | Keyless. Hourly forecast in mph and inches. |
| Place search | [Photon](https://photon.komoot.io) | Keyless. OpenStreetMap data. |
| Basemap | CARTO Dark Matter | Keyless vector tiles. |

All three backend clients sit behind small classes (`OsrmClient`, `OpenMeteoClient`,
`PhotonClient`), so swapping a provider touches one file.

### API

| Endpoint | Purpose |
| --- | --- |
| `POST /api/plan/` | Routes, checkpoints, risk, ranking |
| `POST /api/heatmap/` | Corridor grid with a risk score per forecast hour |
| `GET /api/geocode/?q=` | Place search for the address fields |
| `GET /api/health/` | Liveness check |
| `GET /api/docs/` | Swagger UI: what each endpoint is for, with request and response shapes |
| `GET /api/schema/` | The OpenAPI 3 schema behind the Swagger page |

## Decisions where the brief was open

**Shared band edges.** The bands share their edges (rain 0.10–0.25 and 0.25–0.50). A value
on a shared edge takes the higher band: 0.25 in/hr of rain is High. The No Travel band follows
the brief's own operator: wind is No Travel at ≥ 55 mph; rain and snow only when strictly
above 1.00 and 3.0. Values are not rounded first, so 34.6 mph is Moderate.

**One level per checkpoint.** The worst of the wind, rain and snow levels. The popup shows all
three and names the one that set the level.

**Load rules.** Applied to wind only, exactly as written: "over 30,000 lb" means strictly more
than 30,000.

**Wind.** Sustained wind speed at 10 m is classified. Gusts are shown for information only.

**Rain and snow rates.** Open-Meteo gives the total for the hour ending at each timestamp,
which is already inches per hour. A checkpoint uses the hourly bucket that contains its ETA.
Rain is rain plus showers.

**Miles of risk.** Weather is sampled at points, but the ranking compares miles. Each
checkpoint stands for the road halfway back to the previous checkpoint and halfway on to the
next, so the stretches cover the route exactly once.

**No Travel in the ranking.** The brief's list starts at Severe. A route the truck must not
drive cannot be the safest, so No Travel miles are compared first. The full order is:
fewest No Travel miles, fewest Severe miles, fewest High miles, lowest average risk, shortest
travel time.

**Average risk.** Distance-weighted mean of the levels (Low = 0 … No Travel = 4). Differences
below 0.05 count as a tie. Without that tolerance, a longer route with the *same* bad-weather
miles would win on average risk only because it adds calm miles.

**No forecast.** If a checkpoint's ETA is beyond the forecast, it is marked "No forecast" and
drawn grey. It is never counted as Low, and those miles are reported separately.

**Truck speed.** OSRM returns car travel times. They are multiplied by 1.15
(`TRUCK_DURATION_FACTOR`) before ETAs are computed. ETAs assume nonstop driving: mandatory
rest breaks are not modelled.

**Three routes.** OSRM often returns fewer than three alternatives. The client then builds
more: it joins an alternative for half the trip to the main route for the other half, and
tries routes forced through points beside the main route. A generated option is dropped if it
is more than 60% slower than the fastest, mostly the same road as an existing option, or
drives out and back along the same road. Some trips (few roads, mountains) honestly have fewer
than three sensible routes; the UI then says so instead of showing a bad one.

**Heatmap.** A grid of at most 220 points within the trip corridor, with spacing that adapts
to trip length. Each point carries a 0–4 risk score for each of the 49 hours, with the load
rules applied. Hour 0 on the slider is the departure time.

## Performance notes

- One batched weather request covers the checkpoints of all routes (up to 100 locations per
  call, calls in parallel).
- Forecasts are cached for 30 minutes on a ~3.5 mile grid; routes are cached for 6 hours.
  Changing only the load, interval or departure does not call the routing API again.
- The heatmap arrives in one response with every hour. Moving the slider changes one paint
  property on the map and makes no request, and playback blends between hours.
- Slider state lives in the map panel, so playback never re-renders the form or route list.
- Route geometry is thinned to about 3,000 points per route for drawing; ETAs are computed on
  the full-resolution line first.

## Limitations

- The OSRM demo server uses a car profile: it does not know truck height, weight or hazmat
  restrictions. For production, point `OSRM_BASE_URL` at a truck-profile router.
- The public OSRM and Open-Meteo endpoints are rate-limited and intended for light use.
- The in-memory cache is per process. With several workers, use Redis or Memcached.
- Times are shown in the viewer's time zone, not each checkpoint's local time.

## Deploying

The repo deploys to Vercel as two projects, one per folder.

**Backend** (root directory `backend/`): Vercel detects Django from `manage.py`. Set these
environment variables before the first deploy:

| Variable | Value |
| --- | --- |
| `DJANGO_DEBUG` | `0` |
| `DJANGO_SECRET_KEY` | a long random string |
| `DJANGO_ALLOWED_HOSTS` | `.vercel.app` (or your domain) |
| `CORS_ALLOWED_ORIGINS` | the frontend's URL, e.g. `https://your-frontend.vercel.app` |

**Frontend** (root directory `frontend/`): set `API_BASE_URL` to the backend's URL, without a
trailing slash. It is read at build time.

Anywhere else: run the backend with `gunicorn config.wsgi`, and serve `frontend/dist` (built
with `API_BASE_URL` set) from any static host.
