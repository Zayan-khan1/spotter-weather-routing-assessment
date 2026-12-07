from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from math import floor, isfinite
from zoneinfo import ZoneInfo

from .geometry import checkpoint_miles, segments
from .providers import FORECAST_DAYS, geocode, get_routes, get_weather, weather_key
from .risk import Risk, rank, weather_risk


def timestamps(at, zone):
    return {"utc": at.isoformat(), "local": at.astimezone(ZoneInfo(zone)).isoformat()}


def local_departure(value, zone):
    try:
        at = datetime.fromisoformat(value)
    except ValueError as error:
        raise ValueError("Enter a valid departure date and time.") from error
    if at.tzinfo is not None:
        return at.astimezone(UTC)
    region = ZoneInfo(zone)
    candidates = {at.replace(tzinfo=region, fold=fold).astimezone(UTC) for fold in (0,1)}
    valid = [candidate for candidate in candidates if candidate.astimezone(region).replace(tzinfo=None) == at]
    if len(valid) != 1:
        raise ValueError("Choose an unambiguous departure time outside the daylight-saving clock change.")
    return valid[0]


def read_forecast(series, at):
    # Winds are instantaneous. Precipitation totals describe the preceding
    # hour, so an ETA uses the hour ending immediately after that time.
    seconds = at.timestamp()
    earlier = floor(seconds/3600)*3600
    later = earlier+3600
    current, following = series.get(earlier), series.get(later)
    if not current or not following:
        return None
    wind = current[0] + (following[0]-current[0])*(seconds-earlier)/3600
    return wind, following[1], following[2]


def forecast_at(data, coord, at, load):
    sample = read_forecast(data.get(weather_key(coord), {}), at)
    if sample is None:
        return None, None, []
    level, reasons = weather_risk(*sample, load)
    weather = dict(zip(("wind_mph", "rain_in_per_hour", "snow_in_per_hour"), (round(x, 3) for x in sample)))
    return int(level), weather, reasons


def summarize(route, positions, departure, data, load, route_id):
    checkpoints = []
    for miles in positions:
        coord, elapsed, _ = route.at(miles)
        eta = departure+timedelta(seconds=elapsed)
        level, weather, reasons = forecast_at(data, coord, eta, load)
        checkpoints.append({
            "mile": round(miles, 3), "coordinates": coord, "eta": eta.isoformat(),
            "risk": level, "weather": weather, "reasons": reasons,
        })
    miles_by_risk = [0.0]*len(Risk)
    unknown = 0.
    boundaries = [0, *((a+b)/2 for a,b in zip(positions,positions[1:])), route.miles]
    for point, start, end in zip(checkpoints, boundaries, boundaries[1:]):
        if point["risk"] is None:
            unknown += end-start
        else:
            miles_by_risk[point["risk"]] += end-start
    geometry_segments = list(segments(route, checkpoints, boundaries))
    complete = all(c["risk"] is not None for c in checkpoints)
    no_travel = any(c["risk"] == int(Risk.NO_TRAVEL) for c in checkpoints)
    return {
        "id": route_id, "distance_miles": route.miles, "duration_seconds": route.duration,
        "arrival": (departure+timedelta(seconds=route.duration)).isoformat(),
        "risk_miles": miles_by_risk, "unknown_miles": unknown, "weather_complete": complete,
        "no_travel": no_travel,
        "worst_risk": max((c["risk"] for c in checkpoints if c["risk"] is not None), default=None),
        "average_risk": sum(i*d for i,d in enumerate(miles_by_risk))/route.miles if complete else None,
        "checkpoints": checkpoints, "segments": geometry_segments,
    }


def make_plan(payload, *, now=None):
    now = now or datetime.now(UTC)
    try:
        origin_text, destination_text = (payload[key].strip() for key in ("origin","destination"))
        departure_text = payload["departure"]
        load = float(payload["load_lb"])
        spacing = int(payload["interval_miles"])
    except (AttributeError, KeyError, TypeError, ValueError, OverflowError) as error:
        raise ValueError("Enter an origin, destination, departure time, load weight and checkpoint spacing.") from error
    if (not isfinite(load) or load < 0 or isinstance(payload["load_lb"], bool)
            or isinstance(payload["interval_miles"], bool) or spacing not in (10,25,50)
            or spacing != float(payload["interval_miles"])):
        raise ValueError("Use a nonnegative load in pounds and checkpoint spacing of 10, 25 or 50 miles.")
    if any(not 1 < len(value) <= 100 for value in (origin_text,destination_text)):
        raise ValueError("Enter an origin and destination between 2 and 100 characters.")
    if not isinstance(departure_text, str) or len(departure_text) > 40 or "T" not in departure_text:
        raise ValueError("Enter a valid departure date and time.")
    with ThreadPoolExecutor(max_workers=2) as pool:
        origin_job = pool.submit(geocode,origin_text)
        destination_job = pool.submit(geocode,destination_text)
        origin,destination = origin_job.result(),destination_job.result()
    departure = local_departure(departure_text, origin.timezone)
    forecast_limit = now.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=FORECAST_DAYS, hours=-1)
    if departure < now-timedelta(minutes=5) or departure >= forecast_limit:
        raise ValueError("Choose a departure from now within the next seven forecast days, in the origin's time zone.")
    routes = get_routes(origin,destination)
    positions = [checkpoint_miles(route,spacing) for route in routes]
    points = [route.at(mile)[0] for route,miles in zip(routes,positions) for mile in miles]
    # At 50-mile checkpoint spacing, retain a 25-mile heatmap grid so the
    # display does not lose detail as the driver's sampling setting changes.
    heat_coords = {weather_key(route.at(mile)[0]):route.at(mile)[0]
                   for route in routes for mile in checkpoint_miles(route,min(spacing,25))}
    weather = get_weather([*points,*heat_coords.values()])
    options = [summarize(route,miles,departure,weather,load,i)
               for i,(route,miles) in enumerate(zip(routes,positions),1)]
    recommended = rank(options)
    hour_zero = now.replace(minute=0,second=0,microsecond=0)
    times = [(hour_zero+timedelta(hours=hour)).isoformat() for hour in range(49)]
    heat = [{"coordinates":coord,"levels":[forecast_at(weather,coord,hour_zero+timedelta(hours=hour),load)[0]
                                          for hour in range(49)]}
            for coord in heat_coords.values()]
    return {
        "origin": {"label":origin.name,"coordinates":origin.coordinates,"timezone":origin.timezone},
        "destination": {"label":destination.name,"coordinates":destination.coordinates,"timezone":destination.timezone},
        "departure": timestamps(departure,origin.timezone), "generated_at":now.isoformat(),
        "load_lb": load, "interval_miles": spacing, "routes": options,
        "recommended_id": recommended["id"] if recommended else None,
        "forecast": {"times":times,"points":heat},
    }
