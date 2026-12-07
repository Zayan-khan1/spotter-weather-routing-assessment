# Weather-Aware Truck Routing

A React map and Django API for comparing truck routes by the weather a driver is likely to encounter. Enter two locations, a departure time, a load weight and checkpoint spacing. Compare route risk and open any checkpoint to inspect the estimated arrival and the forecast that produced its rating.

## Run locally

Use Python 3.12 and Node 20.19+ or 22.12+. The public demo providers do not require API keys.

```bash
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
npm --prefix web ci
npm --prefix web run build
python manage.py runserver 127.0.0.1:8012
```

Open http://127.0.0.1:8012. Run `python manage.py test` for the backend checks. For React development, keep Django running and use `npm --prefix web run dev`. Vite forwards API requests to Django.

The initial Chicago → Cleveland example uses a live forecast. To try a different trip, enter a city, city and region, city and country, or a postal code. Departure is interpreted in the origin's time zone. Route arrival time on the card uses the destination's time zone, and the checkpoint table uses the origin's time zone. The API also accepts a departure timestamp with an explicit offset.

## API

`POST /api/plan/` accepts JSON. Replace the departure below with a current local time at the origin.

```json
{
  "origin": "Chicago, IL",
  "destination": "Cleveland, OH",
  "departure": "2026-12-07T10:30",
  "load_lb": 36000,
  "interval_miles": 25
}
```

The response includes each route's road geometry, checkpoint ETAs, weather and risk, plus risk miles, average risk and duration. `recommended_id` is null when no option can be recommended. `forecast` contains the 49 hourly corridor snapshots starting at the current UTC hour.

## How the plan is made

1. **Alternatives.** Valhalla computes routes with its truck profile. The app requests two alternatives. When the service supplies fewer, it tries different toll and highway preferences, then truck routes through nearby waypoints on either side of the corridor. It removes substantially overlapping options and reports how many distinct options the provider could find. The app never fills empty slots with copies.
2. **Checkpoint ETAs.** The planner walks the route geometry at the selected 10, 25, or 50-mile interval and includes both endpoints. It interpolates times within the router's maneuvers so arrival estimates account for different road speeds along the route. Distance is scaled to the provider's leg mileage. These are driving estimates and exclude breaks or later traffic changes.
3. **Weather.** Open-Meteo forecasts are fetched in batches for unique locations rounded to 0.01 degrees. Wind is the sustained 10 m speed in mph and is interpolated between forecast hours. Rain includes showers. Rain and snow amounts describe their preceding hour and are converted from millimeters and centimeters to inches. Checkpoint precipitation uses the hourly bucket containing the ETA.
4. **Risk.** Each checkpoint takes the maximum of its wind, rain, and snow ratings. For overlapping rain and snow boundary values, the higher severity wins. The No Travel rain and snow rules use strict greater-than limits. Load limits are also strict greater-than comparisons. Each checkpoint represents the road between the midpoints to its neighbors. This gives the origin and destination a share of the distance and makes average risk distance-weighted on a 0–4 scale.
5. **Recommendation.** Routes with No Travel conditions or incomplete forecasts are excluded from recommendation. Remaining routes are ordered by severe miles, high miles, average risk, and travel time, in that order. A fast route can lose because it has more miles in a higher-priority risk category.
6. **Forecast slider.** Route colors and checkpoint values use the driver's ETAs. The map heatmap shows conditions across the entire corridor at one forecast hour. Changing the slider updates the canvas from the plan response, without starting another provider request. The timeline shows the highest available corridor risk in each hour. The heat layer stamps each checkpoint’s own risk color, so dense Low-risk samples stay Low.

## Design decisions and limits

- The form collects cargo load weight, so it affects the supplied wind rules. The routing engine's truck profile uses its own vehicle defaults because the assessment provides no tare weight, measurements, axle loading, or hazmat details.
- The app accepts departures within the supplied seven-day forecast. Any checkpoint beyond the available weather horizon is shown as Unknown. The corridor slider has a separate 48-hour window.
- Route and weather caching reduce repeat provider requests. Geocoding is cached for one day, route geometry for up to 15 minutes, and weather for 10 minutes. Tile images are handled by the browser. The forecast cache is per worker, so the demo uses a single threaded Gunicorn worker.
- Public routing, geocoding, and tile services are best effort. A short trip, island, or single road may have fewer than three distinct routes. This is a planning aid. Use truck-specific road restrictions, advisories, and closure notices for operational decisions.

## Deployment

The React build ships with Django on the same origin. For a hosting service, build the React assets, install Python dependencies, run `python manage.py collectstatic --noinput`, and serve `weatherroute.wsgi` with Gunicorn. Set `DJANGO_DEBUG=0`, a private `DJANGO_SECRET_KEY`, and `DJANGO_ALLOWED_HOSTS`. Set `DJANGO_TRUST_HTTPS_PROXY=1` behind a trusted HTTPS proxy. The repository includes a Render Blueprint and uses Render's external hostname when deployed there.

Optional overrides are `ROUTING_URL`, `FORECAST_URL`, and the Vite build-time setting `VITE_MAP_TILE_URL`. If you change tile providers, update the attribution to match their terms.

## Data sources

- [Valhalla routing API](https://valhalla.github.io/valhalla/api/route/api-reference/)
- [Open-Meteo forecast API](https://open-meteo.com/en/docs) and [location lookup](https://open-meteo.com/en/docs/geocoding-api)
- [OpenStreetMap map data and attribution](https://www.openstreetmap.org/copyright)
