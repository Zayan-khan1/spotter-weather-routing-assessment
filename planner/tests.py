import json
from datetime import UTC, datetime, timedelta
from unittest.mock import patch

from django.test import SimpleTestCase

from .geometry import MILE_METRES, Route, checkpoint_miles
from .planning import local_departure, make_plan, summarize
from .providers import Place
from .risk import Risk, rank, weather_risk


class CheckpointRulesTests(SimpleTestCase):
    def test_wind_and_load_rules(self):
        for wind, load, expected in (
            (24.99, 45_000, Risk.LOW), (25, 45_000, Risk.MODERATE),
            (35, 40_000, Risk.HIGH), (35, 40_001, Risk.SEVERE),
            (44.99, 41_000, Risk.SEVERE), (45, 30_000, Risk.SEVERE),
            (45, 30_001, Risk.NO_TRAVEL), (55, 0, Risk.NO_TRAVEL),
        ):
            with self.subTest(wind=wind, load=load):
                self.assertEqual(weather_risk(wind, 0, 0, load)[0], expected)

    def test_precipitation_boundaries_take_higher_shared_band(self):
        for rain, snow, expected in (
            (.10, 0, Risk.MODERATE), (.25, 0, Risk.HIGH), (.50, 0, Risk.SEVERE),
            (1, 0, Risk.SEVERE), (1.01, 0, Risk.NO_TRAVEL),
            (0, .5, Risk.MODERATE), (0, 1, Risk.HIGH), (0, 2, Risk.SEVERE),
            (0, 3, Risk.SEVERE), (0, 3.01, Risk.NO_TRAVEL),
        ):
            with self.subTest(rain=rain, snow=snow):
                self.assertEqual(weather_risk(0, rain, snow, 0)[0], expected)

    def test_recommendation_uses_order_in_brief_and_excludes_unsafe_routes(self):
        def candidate(severe, high, average, time, *, complete=True, blocked=False):
            return {"risk_miles": [0, 0, high, severe, 0], "average_risk": average,
                    "duration_seconds": time, "weather_complete": complete, "no_travel": blocked}

        preferred = candidate(0, 10, 1, 300)
        self.assertIs(rank([candidate(1, 0, .01, 35), candidate(0, 11, .01, 40),
                            candidate(0, 10, 1.1, 45), candidate(0, 10, 1, 350),
                            candidate(0, 0, 0, 20, blocked=True),
                            candidate(0, 0, 0, 20, complete=False), preferred]), preferred)
        self.assertIsNone(rank([candidate(0, 0, 0, 0, blocked=True)]))


class PlanningTests(SimpleTestCase):
    def setUp(self):
        self.route = Route([(-90, 40), (-89, 40), (-88, 40)],
                           [0, 25*MILE_METRES, 50*MILE_METRES], [0, 2700, 3600])
        self.now = datetime(2026, 12, 7, 15, tzinfo=UTC)
        self.origin = Place("Example A", (-90,40), "America/Chicago")
        self.destination = Place("Example B", (-88,40), "America/New_York")

    def test_spacing_keeps_endpoints_and_uses_route_segment_timing(self):
        self.assertEqual(checkpoint_miles(self.route, 25), [0, 25, 50])
        self.assertEqual(checkpoint_miles(self.route, 10), [0, 10, 20, 30, 40, 50])
        self.assertEqual(self.route.at(25)[1], 2700)
        self.assertEqual(self.route.at(37.5)[1], 3150)

    def test_dst_gaps_and_ambiguous_local_times_are_rejected(self):
        with self.assertRaises(ValueError):
            local_departure("2026-03-08T02:30", "America/Chicago")
        with self.assertRaises(ValueError):
            local_departure("2026-11-01T01:30", "America/Chicago")
        self.assertEqual(local_departure("2026-12-07T09:00", "America/Chicago"), self.now)

    def test_eta_heatmap_and_miles(self):
        def forecast(coords):
            start = int(self.now.timestamp())
            return {coord: {start+i*3600:(31 if coord[0] == -89 else 5,0,0) for i in range(56)}
                    for coord in coords}
        with patch("planner.planning.geocode", side_effect=lambda x:self.origin if x=="Origin" else self.destination), \
             patch("planner.planning.get_routes", return_value=[self.route]*3), \
             patch("planner.planning.get_weather", side_effect=forecast):
            plan = make_plan({"origin":"Origin","destination":"Destination",
                              "departure":"2026-12-07T09:00","load_lb":30_000,"interval_miles":25}, now=self.now)
        self.assertEqual(len(plan["routes"]), 3)
        self.assertEqual(plan["recommended_id"], 1)
        route = plan["routes"][0]
        self.assertEqual(route["checkpoints"][1]["eta"], (self.now+timedelta(minutes=45)).isoformat())
        self.assertAlmostEqual(sum(route["risk_miles"]),50)
        self.assertAlmostEqual(route["risk_miles"][Risk.MODERATE],25)
        self.assertEqual(len(plan["forecast"]["times"]),49)
        self.assertTrue(all(len(p["levels"]) == 49 for p in plan["forecast"]["points"]))
        self.assertEqual(len(route["segments"]),3)

    def test_unknown_weather_is_not_treated_as_low(self):
        route = summarize(self.route,[0,25,50],self.now,{},0,1)
        self.assertFalse(route["weather_complete"])
        self.assertEqual(route["unknown_miles"],50)
        self.assertIsNone(rank([route]))

    def test_api_errors_are_json(self):
        self.assertEqual(self.client.post("/api/plan/", data="text", content_type="text/plain").status_code,415)
        response = self.client.post("/api/plan/", data=json.dumps({"origin":"Chicago"}),content_type="application/json")
        self.assertEqual(response.status_code,400)
        self.assertIn("error",response.json())
