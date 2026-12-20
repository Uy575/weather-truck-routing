"""Text shown at the top of the Swagger page (/api/docs/)."""

API_DESCRIPTION = """
Backend for the Weather-Aware Truck Routing app.

## What each endpoint is for

| Endpoint | Used by the app for | Third-party service it calls |
| --- | --- | --- |
| `GET /api/geocode/` | Address suggestions while typing origin and destination | **Photon** (OpenStreetMap place search) |
| `POST /api/plan/` | Route options, checkpoints, risk levels and the recommendation | **OSRM** (routes and travel times), then **Open-Meteo** (hourly forecast) |
| `POST /api/heatmap/` | The weather heatmap and its 0-48 hour slider | **Open-Meteo** (hourly forecast) |
| `GET /api/health/` | Uptime checks | None |

## Order of calls in the app

1. `geocode` turns what the user types into coordinates.
2. `plan` is called once per trip. It returns everything drawn on the routes.
3. `heatmap` is called once per plan, with the route lines from step 2. It returns
   every forecast hour, so moving the slider makes no further requests.

## Risk levels

`low`, `moderate`, `high`, `severe`, `no_travel`. A null level means the forecast
does not reach that time yet.

## Errors

| Status | Meaning |
| --- | --- |
| 400 | Invalid input. The body maps each field name to its message. |
| 422 | No drivable route exists between the two places. |
| 429 | Too many requests from this client. |
| 502 | A third-party service failed. `service` says which one. |

No authentication is required. All services used are keyless.
"""
