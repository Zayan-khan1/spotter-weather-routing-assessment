import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import CorridorHeat from './CorridorHeat';
import { RISK_COLORS, RISK_LABELS, UNKNOWN_COLOR, formatTime, miles } from './format';

const INITIAL = [41.4, -85.5];
const latLng = ([lon, lat]) => [lat, lon];
const FIT_OPTIONS = { padding: [48,44], maxZoom: 12, animate: false };

function endpoint(point, label) {
  const tip = document.createElement('span');
  tip.textContent = point.label;
  return L.marker(latLng(point.coordinates), {
    icon: L.divIcon({ className: 'endpoint-icon', html: label, iconSize: [26,26], iconAnchor: [13,13] }),
    keyboard: true, title: point.label,
  }).bindTooltip(tip);
}

function routeBounds(plan) {
  const bounds = L.latLngBounds();
  for (const route of plan.routes) {
    for (const segment of route.segments) {
      for (const coordinate of segment.geometry) bounds.extend(latLng(coordinate));
    }
  }
  return bounds;
}

export default function RouteMap({ plan, selected, hour, heatOn, activePoint, onSelectRoute, onSelectPoint }) {
  const element = useRef(null);
  const state = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { onSelectPoint, onSelectRoute };

  useEffect(() => {
    const map = L.map(element.current, { preferCanvas: true, zoomControl: false, minZoom: 2, zoomSnap: .25, zoomDelta: .75 }).setView(INITIAL, 6);
    L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    map.createPane('forecastPane');
    map.getPane('forecastPane').style.zIndex = 350;
    map.getPane('forecastPane').style.pointerEvents = 'none';
    const heat = new CorridorHeat().addTo(map);
    const routes = L.layerGroup().addTo(map);
    const points = L.layerGroup().addTo(map);
    const ends = L.layerGroup().addTo(map);
    state.current = { map, heat, routes, points, ends, bounds: null };
    let width = element.current.clientWidth;
    const resize = new ResizeObserver(([entry]) => {
      const nextWidth = entry.contentRect.width;
      const majorResize = Math.abs(nextWidth - width) > 100;
      width = nextWidth;
      map.invalidateSize({ animate: false });
      const bounds = state.current.bounds;
      if (majorResize && bounds?.isValid()) map.fitBounds(bounds,FIT_OPTIONS);
    });
    resize.observe(element.current);
    return () => { resize.disconnect(); map.remove(); state.current = null; };
  }, []);

  useEffect(() => {
    if (!plan) return;
    const {map, ends} = state.current;
    ends.clearLayers().addLayer(endpoint(plan.origin, 'A')).addLayer(endpoint(plan.destination, 'B'));
    const bounds = routeBounds(plan);
    state.current.bounds = bounds;
    map.invalidateSize({ animate: false });
    if (bounds.isValid()) map.fitBounds(bounds,FIT_OPTIONS);
  }, [plan]);

  useEffect(() => {
    if (!plan) return;
    const {routes, points} = state.current;
    routes.clearLayers();
    points.clearLayers();
    const order = [...plan.routes].sort((a,b) => Number(a.id === selected) - Number(b.id === selected));
    for (const route of order) {
      const current = route.id === selected;
      for (const segment of route.segments) {
        const geometry = segment.geometry.map(latLng);
        if (current) L.polyline(geometry, {color: '#0e1d2b', weight: 9, opacity: .95, interactive: false}).addTo(routes);
        L.polyline(geometry, {
          color: RISK_COLORS[segment.risk] ?? UNKNOWN_COLOR,
          weight: current ? 5.5 : 4,
          opacity: current ? 1 : .66,
          dashArray: current ? undefined : '7 8',
        }).on('click', () => callbacks.current.onSelectRoute(route.id)).addTo(routes);
      }
      for (const [index, point] of route.checkpoints.entries()) {
        if (!index || index === route.checkpoints.length-1) continue;
        const color = RISK_COLORS[point.risk] ?? UNKNOWN_COLOR;
        const marker = L.circleMarker(latLng(point.coordinates), {
          radius: current ? 4.5 : 3,
          color: '#142536', weight: current ? 1.7 : 1, fillColor: color, fillOpacity: current ? 1 : .65,
        });
        const tip = document.createElement('span');
        tip.textContent = `Route ${route.id} · mi ${miles(point.mile)} · ${RISK_LABELS[point.risk] ?? 'Unknown'} · ${formatTime(point.eta, plan.origin.timezone)}`;
        marker.bindTooltip(tip).on('click', () => {
          callbacks.current.onSelectRoute(route.id);
          callbacks.current.onSelectPoint(point);
        }).addTo(points);
      }
    }
  }, [plan, selected]);

  useEffect(() => {
    const heat = state.current.heat;
    const samples = heatOn && plan ? plan.forecast.points.flatMap(point => {
      const level = point.levels[hour];
      return level === null ? [] : [[latLng(point.coordinates), level]];
    }) : [];
    heat.setSamples(samples.sort((a,b) => a[1]-b[1]));
  }, [plan, hour, heatOn]);

  useEffect(() => {
    const { map } = state.current;
    if (!activePoint || !plan) {
      map.closePopup();
      return;
    }
    const body = document.createElement('div');
    const bold = document.createElement('strong');
    bold.textContent = `Mile ${miles(activePoint.mile)} · ${RISK_LABELS[activePoint.risk] ?? 'Unknown'}`;
    const line = document.createElement('div');
    line.textContent = `ETA ${formatTime(activePoint.eta, plan.origin.timezone, { timeZoneName: 'short' })}`;
    body.className = 'checkpoint-popup';
    body.append(bold, line);
    if (activePoint.weather) {
      const conditions = document.createElement('div');
      const {wind_mph, rain_in_per_hour, snow_in_per_hour} = activePoint.weather;
      conditions.textContent = `Wind ${wind_mph.toFixed(1)} mph · Rain ${rain_in_per_hour.toFixed(2)} in/h · Snow ${snow_in_per_hour.toFixed(2)} in/h`;
      body.append(conditions);
    }
    L.popup().setLatLng(latLng(activePoint.coordinates)).setContent(body).openOn(map);
  }, [activePoint, plan]);

  return <div ref={element} className="map" role="region" aria-label="Trip route, weather and checkpoints map" />;
}
