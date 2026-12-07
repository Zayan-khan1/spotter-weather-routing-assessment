"""Checkpoint thresholds and distance-weighted route ordering."""
from enum import IntEnum


class Risk(IntEnum):
    LOW = 0
    MODERATE = 1
    HIGH = 2
    SEVERE = 3
    NO_TRAVEL = 4


def weather_risk(wind, rain, snow, load):
    if wind >= 55 or (wind >= 45 and load > 30_000):
        wind_risk = Risk.NO_TRAVEL
    elif wind >= 45 or (wind >= 35 and load > 40_000):
        wind_risk = Risk.SEVERE
    elif wind >= 35:
        wind_risk = Risk.HIGH
    else:
        wind_risk = Risk.MODERATE if wind >= 25 else Risk.LOW

    def precipitation(value, thresholds):
        moderate, high, severe, no_travel = thresholds
        if value > no_travel:
            return Risk.NO_TRAVEL
        if value >= severe:
            return Risk.SEVERE
        if value >= high:
            return Risk.HIGH
        return Risk.MODERATE if value >= moderate else Risk.LOW

    levels = {
        "wind": wind_risk,
        "rain": precipitation(rain, (.1, .25, .5, 1)),
        "snow": precipitation(snow, (.5, 1, 2, 3)),
    }
    worst = max(levels.values())
    return worst, [name for name, level in levels.items() if worst > Risk.LOW and level == worst]


def rank(routes):
    def key(route):
        miles = route["risk_miles"]
        return (miles[Risk.SEVERE], miles[Risk.HIGH], route["average_risk"], route["duration_seconds"])

    eligible = [r for r in routes if not r["no_travel"] and r["weather_complete"]]
    return min(eligible, key=key) if eligible else None
