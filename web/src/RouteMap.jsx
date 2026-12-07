import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.heat';
import { RISK_COLORS, RISK_LABELS, UNKNOWN_COLOR, formatTime, miles } from './format';

const INITIAL = [39.6, -96.1];
const RISK_WEIGHT = [.12, .35, .57, .78, 1];
const latLng = ([lon, lat]) => [lat, lon];

function endpoint(point, label) {
  const tip = document.createElement('span');
  tip.textContent = point.label;
  return L.marker(latLng(point.coordinates), {
    icon: L.divIcon({ className: 'endpoint-icon', html: label, iconSize: [26,26], iconAnchor: [13,13] }),
    keyboard: true, title: point.label,
  }).bindTooltip(tip);
}

function routeBounds(plan) {
  return L.latLngBounds(plan.routes.flatMap(route => route.checkpoints.map(p => latLng(p.coordinates))));
}

export default function RouteMap({ plan, selected, hour, heatOn, activePoint, onSelectRoute, onSelectPoint }) {
  const element = useRef(null);
  const state = useRef(null);
  const callbacks = useRef({});
  callbacks.current = { onSelectPoint, onSelectRoute };

  useEffect(() => {
    const map = L.map(element.current, { preferCanvas: true, zoomControl: false, minZoom: 2 }).setView(INITIAL, 4);
    L.tileLayer(import.meta.env.VITE_MAP_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    L.control.zoom({ position: 'bottomright' }).addTo(map);
    map.createPane('forecastPane');
    map.getPane('forecastPane').style.zIndex = 350;
    map.getPane('forecastPane').style.pointerEvents = 'none';
    const heat = L.heatLayer([], {
      pane: 'forecastPane', radius: 30, blur: 24, minOpacity: .15, max: 1, maxZoom: 6,
      gradient: { .12: '#6edbb1', .35: '#f0cd53', .58: '#f9924c', .8: '#ee5867', 1: '#a855f7' },
    }).addTo(map);
    const routes = L.layerGroup().addTo(map);
    const points = L.layerGroup().addTo(map);
    const ends = L.layerGroup().addTo(map);
    state.current = { map, heat, routes, points, ends };
    const resize = new ResizeObserver(() => map.invalidateSize({ pan: false }));
    resize.observe(element.current);
    return () => { resize.disconnect(); map.remove(); state.current = null; };
  }, []);

  useEffect(() => {
    if (!plan) return;
    const {map, ends} = state.current;
    ends.clearLayers().addLayer(endpoint(plan.origin, 'A')).addLayer(endpoint(plan.destination, 'B'));
    const bounds = routeBounds(plan);
    if (bounds.isValid()) map.fitBounds(bounds, { padding: [55,58], maxZoom: 12 });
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
        if (current) L.polyline(geometry, {color: '#fff', weight: 9, opacity: .95, interactive: false}).addTo(routes);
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
          color: '#fff', weight: current ? 2 : 1, fillColor: color, fillOpacity: current ? 1 : .65,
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
      return level === null ? [] : [[...latLng(point.coordinates), RISK_WEIGHT[level]]];
    }) : [];
    heat.setLatLngs(samples);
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
    body.append(bold, line);
    L.popup().setLatLng(latLng(activePoint.coordinates)).setContent(body).openOn(map);
  }, [activePoint, plan]);

  return <div ref={element} className="map" role="region" aria-label="Trip route, weather and checkpoints map" />;
}
