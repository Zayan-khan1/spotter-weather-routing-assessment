# Loom walkthrough

Aim for six to seven minutes. Record the hosted app in a desktop browser, then switch to the code editor for the implementation. Choose Full screen in Loom if you're switching to a separate code editor. If you open the GitHub source in the same Chrome window, you can record that window. Turn on your microphone. Close tabs and files that contain credentials. The camera is optional.

## 0:00–0:40 · Introduce the planner

Open the hosted app. Wait for the Chicago to Cleveland example and all three options to load before you press Record.

> This is my weather-aware truck route planner. It uses React for the map and Django for the planning API. I'll compare routes, show how the forecast at each checkpoint affects the recommendation, and then walk through the implementation.

Point to the departure field and the local time note. The form interprets it in the origin's time zone. Point out the load field and the 10, 25, and 50-mile checkpoint options.

## 0:40–2:05 · Walk through the map

1. Point to the three route cards and the recommended badge. Click Route 2 and show the solid line and updated checkpoint table. The other routes stay visible as dashed lines.
2. Click a checkpoint. Show its ETA and risk in the map popup, then scroll to its wind, rain, and snow in the table.
3. Move the slider from Now toward 48 hours. Explain that the heatmap represents a single forecast hour across all corridors. The route line colors and recommendation still reflect when the driver would reach each checkpoint.
4. Briefly toggle the heatmap off and back on so the viewer can see the route lines clearly.

## 2:05–3:30 · Show why load changes eligibility

If you are recording while the example forecast is still current, enter Denver, CO to Cheyenne, WY, departure **December 9, 2026 at 5:30 AM** origin time, and **10 mi** checkpoints.

- Plan with **30,000 lb**. On the December 7 forecast check, Route 1 reached Cheyenne at roughly **47 mph** and showed Severe, with no No Travel checkpoint. Route 3 was recommended even though it was longer.
- Change the load to **36,000 lb** and plan again. Route 1 became **No Travel** under the greater-than-30,000-lb rule. Show the destination checkpoint and read out the wind value you actually see.
- If the forecast has updated, describe the current results. The boundary test in `planner/tests.py` can demonstrate the load rule independently of live weather.

## 3:30–5:55 · Show the code

| Open | Highlight | Say in your own words |
| --- | --- | --- |
| `planner/providers.py`, `get_routes` | Truck profile, provider alternates, and fallback preferences | “I request three real routes. If the provider returns fewer, I try alternate corridor preferences and waypoints and filter out substantially overlapping options.” |
| `planner/geometry.py`, `from_trip` and `checkpoint_miles` | Maneuver timestamps and sample distances | “I accumulate road distance and maneuver time along the shape. At each selected mileage, I interpolate the ETA and always sample the start and destination.” |
| `planner/planning.py`, `summarize` | Forecast at the checkpoint ETA and midpoint boundaries | “I sample weather at the arrival time. The road between adjacent midpoints is assigned to its closest checkpoint, so the miles in each risk band add up to the route's length.” |
| `planner/risk.py`, `weather_risk` and `rank` | The heavy-load wind rules and ranking tuple | “I classify each weather condition, take the worst, and exclude routes with No Travel or missing data. Then I compare severe miles, high miles, weighted average risk, and driving time in that order.” |
| `web/src/RouteMap.jsx`, `heat.setLatLngs` | The effect that takes an hour and updates the heat layer | “The API returns the 49 hourly snapshots with the plan. Moving the slider only changes which snapshot is drawn, so it stays responsive.” |

## 5:55–6:35 · Close with validation

Return to the app or show the test output. Mention the threshold boundaries, the 30,000-lb comparison, and checking the 48-hour slider and route selection in a browser. Say that missing weather is marked Unknown and that the app reports when there are fewer than three distinct routes.

After recording, verify the final 5–10 minute duration, play a few sections with sound, and check the Loom's link in a private browser window. Submit the public GitHub repository, hosted app, and Loom URL in the Full Stack Developer assessment form.
