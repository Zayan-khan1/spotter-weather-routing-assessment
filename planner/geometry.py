from bisect import bisect_left
from dataclasses import dataclass
from math import asin, cos, radians, sin, sqrt

MILE_METRES = 1609.344


def distance(a, b):
    lon1, lat1 = map(radians, a)
    lon2, lat2 = map(radians, b)
    h = sin((lat2-lat1)/2)**2 + cos(lat1)*cos(lat2)*sin((lon2-lon1)/2)**2
    return 6_371_008.8 * 2 * asin(sqrt(min(1, h)))


def decode_polyline(encoded):
    axes = [0, 0]
    index = 0
    points = []
    while index < len(encoded):
        for axis in range(2):
            value, shift = 0, 0
            while True:
                digit = ord(encoded[index])-63
                index += 1
                value |= (digit & 31) << shift
                if digit < 32:
                    break
                shift += 5
            axes[axis] += ~(value >> 1) if value & 1 else value >> 1
        points.append((axes[1]/1e6, axes[0]/1e6))
    return points


@dataclass
class Route:
    geometry: list
    metres: list
    seconds: list

    @property
    def miles(self):
        return self.metres[-1] / MILE_METRES

    @property
    def duration(self):
        return self.seconds[-1]

    def at(self, miles):
        metres = miles * MILE_METRES
        right = min(max(1, bisect_left(self.metres, metres)), len(self.metres)-1)
        left = right-1
        span = self.metres[right]-self.metres[left]
        fraction = min(1, max(0, (metres-self.metres[left])/span)) if span else 0
        coords = tuple(a+(b-a)*fraction for a,b in zip(self.geometry[left], self.geometry[right]))
        return coords, self.seconds[left] + (self.seconds[right]-self.seconds[left])*fraction, right


def from_trip(trip):
    geometry, metres, seconds = [], [], []
    for leg in trip["legs"]:
        coords = decode_polyline(leg["shape"])
        raw = [0.]
        for a,b in zip(coords,coords[1:]):
            raw.append(raw[-1]+distance(a,b))
        if raw[-1] <= 0:
            continue
        timings = [None]*len(coords)
        elapsed = 0.
        for step in leg.get("maneuvers", []):
            begin, end = step["begin_shape_index"], step["end_shape_index"]
            duration = max(0,step["time"])
            length = raw[end]-raw[begin]
            if length:
                for i in range(begin,end+1):
                    timings[i] = elapsed + duration*(raw[i]-raw[begin])/length
            elapsed += duration
        total = leg["summary"]["time"]
        timings = [total*value/elapsed if value is not None and elapsed
                   else total*dist/raw[-1] for value,dist in zip(timings, raw)]
        timings[0], timings[-1] = 0., total
        base_dist = metres[-1] if metres else 0
        base_time = seconds[-1] if seconds else 0
        factor = leg["summary"]["length"]*MILE_METRES/raw[-1]
        start = int(bool(geometry))
        geometry.extend(coords[start:])
        metres.extend(base_dist+point*factor for point in raw[start:])
        seconds.extend(base_time+point for point in timings[start:])
    if len(geometry)<2:
        raise ValueError("Routing service returned an empty route.")
    return Route(geometry,metres,seconds)


def checkpoint_miles(route, spacing):
    return [0, *(mile for mile in range(spacing, int(route.miles)+1, spacing) if mile < route.miles), route.miles]


def segments(route, checkpoints, boundaries):
    # Each piece belongs to the checkpoint closest to it along the road.
    for checkpoint,start,end in zip(checkpoints, boundaries, boundaries[1:]):
        a, _, begin = route.at(start)
        b, _, finish = route.at(end)
        yield {
            "risk": checkpoint["risk"],
            "geometry": [a, *route.geometry[begin:finish], b],
        }
