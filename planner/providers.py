"""Geocoding, truck directions and batch forecasts."""
import json
import os
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from math import cos, hypot, radians

import httpx
from django.core.cache import cache

from .geometry import distance, from_trip

VALHALLA = os.getenv("ROUTING_URL", "https://valhalla1.openstreetmap.de/route")
WEATHER = os.getenv("FORECAST_URL", "https://api.open-meteo.com/v1/forecast")
GEOCODER = "https://geocoding-api.open-meteo.com/v1/search"
FORECAST_DAYS = 7
STATES = dict(zip(
    "AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY".split(),
    "Alabama|Alaska|Arizona|Arkansas|California|Colorado|Connecticut|Delaware|District of Columbia|Florida|Georgia|Hawaii|Idaho|Illinois|Indiana|Iowa|Kansas|Kentucky|Louisiana|Maine|Maryland|Massachusetts|Michigan|Minnesota|Mississippi|Missouri|Montana|Nebraska|Nevada|New Hampshire|New Jersey|New Mexico|New York|North Carolina|North Dakota|Ohio|Oklahoma|Oregon|Pennsylvania|Rhode Island|South Carolina|South Dakota|Tennessee|Texas|Utah|Vermont|Virginia|Washington|West Virginia|Wisconsin|Wyoming".split("|"),
    strict=True,
))
client = httpx.Client(timeout=httpx.Timeout(14, connect=4), headers={"User-Agent": "Spotter Weather Route Assessment/1.0"})


class ServiceUnavailable(Exception):
    pass


@dataclass(frozen=True)
class Place:
    name: str
    coordinates: tuple
    timezone: str


def get_json(url, params, service):
    try:
        response = client.get(url, params=params)
        response.raise_for_status()
        return response.json()
    except (httpx.HTTPError, ValueError) as error:
        raise ServiceUnavailable(f"{service} is temporarily unavailable. Please try again.") from error


def geocode(query):
    parts = [part.strip() for part in query.split(",")]
    city, *areas = parts
    if not city or len(areas) > 2 or any(not area for area in areas):
        raise ValueError("Use a city or postal code, optionally followed by a region and country.")
    country_code = "US" if len(areas) == 1 and areas[0].upper() in STATES else ""
    if len(areas) == 2 and len(areas[-1]) == 2:
        country_code = areas[-1].upper()
    regions = [STATES.get(area.upper(),area) if country_code == "US" and index == 0 else area
               for index,area in enumerate(areas)]
    key = "geocode:" + json.dumps([city.casefold(),*[r.casefold() for r in regions]], separators=(",", ":"))
    cached = cache.get(key)
    if cached:
        return cached
    params = {"name": city, "count": 30 if areas else 5, "language": "en"}
    if country_code:
        params["countryCode"] = country_code
    values = get_json(GEOCODER, params, "Location search").get("results", ())
    for item in values:
        state = item.get("admin1", "")
        country = item.get("country", "")
        matches = {item[k].casefold() for k in ("admin1", "admin2", "admin3", "country", "country_code") if item.get(k)}
        if not all(region.casefold() in matches for region in regions):
            continue
        suffix = state if item.get("country_code") == "US" else country or state
        place = Place(f"{item['name']}, {suffix}" if suffix else item["name"],
                      (item["longitude"], item["latitude"]), item.get("timezone") or "UTC")
        cache.set(key, place, 86_400)
        return place
    raise ValueError(f"No location found for {query!r}. Try adding a region or country.")


def directions(start, finish, options, *, via=None, alternates=0):
    coords = [start, via, finish] if via else [start, finish]
    body = {
        "locations": [{"lon": lon, "lat": lat, **({"radius": 10_000} if via and index == 1 else {})}
                      for index, (lon, lat) in enumerate(coords)],
        "costing": "truck",
        "costing_options": {"truck": options},
        "units": "miles",
        "alternates": alternates,
    }
    try:
        response = client.get(VALHALLA, params={"json": json.dumps(body, separators=(",", ":"))})
        if response.status_code == 400 and response.json().get("error_code") in {170, 171, 442, 443, 444}:
            return []
        response.raise_for_status()
        data = response.json()
        return [from_trip(data["trip"]), *(from_trip(a["trip"]) for a in data.get("alternates", []))]
    except (httpx.HTTPError, KeyError, IndexError, TypeError, ValueError) as error:
        raise ServiceUnavailable("Truck directions are temporarily unavailable. Please try again.") from error


def signature(route):
    # Compare sampled road cells, ignoring dense vertices and tiny snap differences.
    spacing = max(.35, min(4, route.miles/30))
    count = int(route.miles/spacing)
    return {tuple(round(component, 2) for component in route.at(i*spacing)[0]) for i in range(count+1)}


def waypoints(route):
    # Try both sides of the main corridor. The router validates any snapped road.
    a, _, _ = route.at(route.miles*.30)
    b, _, _ = route.at(route.miles*.70)
    mid, _, _ = route.at(route.miles*.50)
    latitude_scale = max(.2, cos(radians(mid[1])))
    dx,dy = (b[0]-a[0])*latitude_scale, b[1]-a[1]
    norm = hypot(dx, dy)
    if norm < 1e-8:
        return []
    offset = max(.018, min(.65, route.miles*.0016))
    return [(mid[0]-sign*dy*offset/(norm*latitude_scale), mid[1]+sign*dx*offset/norm)
            for sign in (1,-1)]


def get_routes(origin, destination):
    start, finish = origin.coordinates, destination.coordinates
    if distance(start, finish) < 150:
        raise ValueError("Choose two different locations for the trip.")
    # Load is cargo weight. Full gross vehicle weight requires the truck's tare,
    # which the brief does not collect. The truck profile uses its own defaults.
    key = "route:" + json.dumps((start, finish), separators=(",", ":"))
    cached = cache.get(key)
    if cached:
        return cached
    baseline = directions(start, finish, {}, alternates=2)
    if not baseline:
        raise ValueError("The router found no truck route between these locations.")
    routes, signatures = [], []

    def consider(candidates):
        for route in candidates:
            cells = signature(route)
            if any(len(cells & existing)/max(1, len(cells | existing)) >= .87 for existing in signatures):
                continue
            routes.append(route)
            signatures.append(cells)
            if len(routes) == 3:
                break

    consider(baseline)
    if len(routes) < 3:
        # Fallbacks are alternative truck routes returned by the provider.
        alternatives = [{"use_tolls": 0}, {"use_highways": .25}]
        with ThreadPoolExecutor(max_workers=2) as pool:
            tasks = [pool.submit(directions, start, finish, option) for option in alternatives]
            for task in tasks:
                try:
                    consider(task.result())
                except ServiceUnavailable:
                    continue
                if len(routes) == 3:
                    break
    if len(routes) < 3:
        with ThreadPoolExecutor(max_workers=2) as pool:
            tasks = [pool.submit(directions, start, finish, {}, via=via) for via in waypoints(routes[0])]
            for task in tasks:
                try:
                    consider(task.result())
                except ServiceUnavailable:
                    continue
                if len(routes) == 3:
                    break
    cache.set(key, routes, 900 if len(routes) == 3 else 120)
    return routes


def weather_key(coord):
    lon, lat = coord
    return round(lon, 2), round(lat, 2)


def weather_batch(coords):
    response = get_json(WEATHER, {
        "latitude": ",".join(str(lat) for lon,lat in coords),
        "longitude": ",".join(str(lon) for lon,lat in coords),
        "hourly": "wind_speed_10m,rain,showers,snowfall",
        "wind_speed_unit": "mph",
        "timezone": "GMT",
        "timeformat": "unixtime",
        "forecast_days": FORECAST_DAYS,
    }, "Weather forecast")
    rows = response if isinstance(response, list) else [response]
    if len(rows) != len(coords):
        raise ServiceUnavailable("The forecast provider returned an incomplete batch.")
    result = {}
    for offset,row in enumerate(rows):
        index = row.get("location_id", offset)
        hourly = row.get("hourly", {})
        times = hourly.get("time", [])
        fields = [hourly.get(k, []) for k in ("wind_speed_10m", "rain", "showers", "snowfall")]
        series = {}
        for hour, wind, rain, showers, snow in zip(times, *fields):
            if None not in (wind, rain, showers, snow):
                series[hour] = (wind, (rain+showers)/25.4, snow/2.54)
        if 0 <= index < len(coords):
            result[coords[index]] = series
    if len(result) != len(coords):
        raise ServiceUnavailable("The forecast provider returned unmatched locations.")
    return result


def get_weather(coords):
    keys = list(dict.fromkeys(map(weather_key, coords)))
    namespaces = {f"weather:{lon}:{lat}": (lon,lat) for lon,lat in keys}
    cached = cache.get_many(namespaces)
    result = {namespaces[key]:value for key,value in cached.items()}
    missing = [coord for coord in keys if coord not in result]
    if missing:
        batches = [missing[i:i+24] for i in range(0, len(missing), 24)]
        with ThreadPoolExecutor(max_workers=min(4,len(batches))) as pool:
            for resolved in pool.map(weather_batch, batches):
                result.update(resolved)
                cache.set_many({f"weather:{lon}:{lat}":data for (lon,lat),data in resolved.items()}, 600)
    return result
