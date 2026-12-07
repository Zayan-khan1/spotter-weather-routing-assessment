import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowRight, Check, ChevronDown, Clock3, CloudSun, Flag, Layers3, MapPin, Route as RouteIcon,
  ShieldAlert, ShieldCheck, Truck, Wind,
} from 'lucide-react';
import RouteMap from './RouteMap';
import { RISK_COLORS, RISK_LABELS, duration, formatTime, initialDeparture, miles } from './format';
import './style.css';

const example = () => ({origin:'Chicago, IL', destination:'Cleveland, OH', departure:initialDeparture(), load_lb:36000, interval_miles:25});
const INITIAL_FORM = example();
const MIN_HOUR = 0;
const MAX_HOUR = 48;

function RiskBadge({ level }) {
  return <span className={'risk-badge r'+(level ?? 'x')}><i />{RISK_LABELS[level] ?? 'Unknown'}</span>;
}

function TripForm({ form, update, onSubmit, busy }) {
  return <section className="card form-card" aria-labelledby="form-title">
    <div className="section-title"><span className="heading-icon"><RouteIcon size={19}/></span>
      <div><h2 id="form-title">Plan a trip</h2><p>Forecasts are matched to your ETA.</p></div></div>
    <form onSubmit={onSubmit}>
      <label htmlFor="origin">Origin</label>
      <div className="input-icon"><MapPin size={17}/><input id="origin" required maxLength={100} value={form.origin}
        placeholder="City, region or postal code" onChange={e => update('origin',e.target.value)}/></div>
      <label htmlFor="destination">Destination</label>
      <div className="input-icon"><Flag size={17}/><input id="destination" required maxLength={100} value={form.destination}
        placeholder="City, region or postal code" onChange={e => update('destination',e.target.value)}/></div>
      <label htmlFor="departure">Departure</label>
      <input id="departure" type="datetime-local" required value={form.departure} onChange={e => update('departure',e.target.value)}/>
      <p className="field-hint">Local time at origin</p>
      <label htmlFor="load">Load weight</label>
      <div className="input-suffix"><input id="load" type="number" min="0" step="any" required value={form.load_lb}
        onChange={e => update('load_lb',e.target.value)} /><span>lb</span></div>
      <fieldset className="interval"><legend>Checkpoint spacing</legend>
        <div className="segmented">{[10,25,50].map(value => (
          <label key={value}><input type="radio" name="spacing" checked={form.interval_miles === value}
            onChange={() => update('interval_miles',value)}/><span>{value} mi</span></label>
        ))}</div>
      </fieldset>
      <button type="submit" className="primary" disabled={busy}>{busy ? 'Planning trip…' : 'Compare routes'}{busy ? <i className="spinner"/> : <ArrowRight size={18}/>}</button>
    </form>
  </section>;
}

function RouteOption({ route, selected, recommended, onSelect, timezone }) {
  return <button type="button" className={'option'+(selected ? ' selected' : '')} aria-pressed={selected} onClick={onSelect}>
    <div className="option-top"><span className="route-id">{route.id}</span><strong>Route {route.id}</strong>
      {recommended && <span className="recommend"><Check size={13}/> Recommended</span>}
      {!recommended && route.no_travel && <span className="blocked">No travel</span>}
    </div>
    <div className="option-meta"><span><Clock3 size={14}/>{duration(route.duration_seconds)}</span><span>{miles(route.distance_miles)} mi</span><RiskBadge level={route.worst_risk}/></div>
    <div className="bar" aria-label="Route miles by risk">{route.risk_miles.map((value,index) => value>0 &&
      <span key={index} style={{ flex: value, background: RISK_COLORS[index] }} title={miles(value)+' mi '+RISK_LABELS[index]}/>)}
      {route.unknown_miles > 0 && <span style={{flex: route.unknown_miles, background:'#64748b'}} title="Unknown miles"/>}</div>
    <div className="option-bottom"><span>{miles(route.risk_miles[3])} severe mi</span><span>{miles(route.risk_miles[2])} high mi</span>
      {route.average_risk != null ? <span>{route.average_risk.toFixed(2)} avg.</span> : <span>Incomplete</span>}</div>
    {selected && <div className="arrival">Arrives {formatTime(route.arrival, timezone, { timeZoneName: 'short' })}</div>}
  </button>;
}

function Comparison({ plan, selected, select }) {
  return <section className="card compare" aria-labelledby="compare-title">
    <div className="section-title"><span className="heading-icon"><ShieldCheck size={19}/></span>
      <div><h2 id="compare-title">Route comparison</h2>
       <p>{plan ? `${plan.routes.length} route option${plan.routes.length === 1 ? '' : 's'}` : 'Options appear after planning.'}</p></div></div>
    {plan && plan.routes.length < 3 && <p className="inline-note">The router found {plan.routes.length} distinct {plan.routes.length === 1 ? 'option' : 'options'} for these endpoints.</p>}
    {plan && plan.recommended_id === null && <p className="warning"><ShieldAlert size={17}/> No route can be recommended. Check for no-travel conditions or gaps in forecasts.</p>}
    {plan && <div className="option-list">{plan.routes.map(route => <RouteOption key={route.id} route={route}
      selected={selected === route.id} recommended={plan.recommended_id === route.id}
      timezone={plan.destination.timezone} onSelect={()=>select(route.id)}/>)}</div>}
    {plan && <p className="ranking">Ranked by severe miles, high miles, average risk, then travel time.</p>}
  </section>;
}

function Forecast({ plan, enabled, onToggle, hour, setHour }) {
  return <section className="forecast" aria-labelledby="forecast-title">
    <div className="forecast-top"><div className="section-title"><span className="heading-icon"><CloudSun size={19}/></span>
      <div><h2 id="forecast-title">Corridor forecast</h2>
        <p>{plan ? formatTime(plan.forecast.times[hour],plan.origin.timezone,{timeZoneName:'short'}) : '48-hour weather preview'}</p></div></div>
      <button type="button" className="layer-toggle" role="switch" aria-checked={enabled} onClick={onToggle}>
        <Layers3 size={15}/> Heatmap <i /></button></div>
    <div className="slider-row"><span className="hour-chip">+{hour}h</span>
      <label className="sr" htmlFor="forecast-hour">Forecast hour</label>
      <input id="forecast-hour" disabled={!plan} type="range" min={MIN_HOUR} max={MAX_HOUR} step={1} value={hour}
        onChange={e => setHour(Number(e.target.value))} aria-valuetext={`+${hour} hours`} /></div>
    <div className="slider-labels"><span>Now</span><span>12h</span><span>24h</span><span>36h</span><span>48h</span></div>
  </section>;
}

function CheckpointTable({ route, timezone, onSelect }) {
  if (!route) return null;
  return <section className="card checkpoints" aria-labelledby="checkpoint-title">
    <div className="section-title"><span className="heading-icon"><MapPin size={19}/></span>
      <div><h2 id="checkpoint-title">Route {route.id} checkpoints</h2>
        <p>{route.checkpoints.length} forecasts at estimated arrival times · origin time zone</p></div></div>
    <div className="table-scroll"><table><thead><tr><th>Checkpoint</th><th>ETA</th><th>Wind</th><th>Rain</th><th>Snow</th><th>Risk</th></tr></thead>
      <tbody>{route.checkpoints.map((point,index) => <tr key={index}>
        <td><button className="point-link" type="button" onClick={() => onSelect(point)}>
          <MapPin size={14}/>{index === 0 ? 'Origin' : index === route.checkpoints.length-1 ? 'Destination' : `Mile ${miles(point.mile)}`}</button></td>
        <td>{formatTime(point.eta, timezone)}</td>
        <td>{point.weather ? `${point.weather.wind_mph.toFixed(1)} mph` : '—'}</td>
        <td>{point.weather ? `${point.weather.rain_in_per_hour.toFixed(2)} in/h` : '—'}</td>
        <td>{point.weather ? `${point.weather.snow_in_per_hour.toFixed(2)} in/h` : '—'}</td>
        <td><RiskBadge level={point.risk}/>{point.reasons.length>0 && <small className="reason">{point.reasons.join(', ')}</small>}</td>
      </tr>)}</tbody></table></div>
  </section>;
}

function App() {
  const [form,setForm] = useState(INITIAL_FORM);
  const [plan,setPlan] = useState(null);
  const [selected,setSelected] = useState(null);
  const [point,setPoint] = useState(null);
  const [hour,setHour] = useState(0);
  const [heatOn,setHeatOn] = useState(true);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const controller = useRef(null);

  async function submit(input) {
    controller.current?.abort();
    const request = new AbortController();
    controller.current = request;
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/plan/', {
        method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input),signal:request.signal,
      });
      const json = await response.json();
      if (!response.ok) throw new Error(json.error || 'Could not plan your trip.');
      setPlan(json);
      setSelected(json.recommended_id ?? json.routes[0]?.id);
      setPoint(null);
      setHour(0);
    } catch (reason) {
      if (!request.signal.aborted) setError(reason instanceof TypeError
        ? 'Could not reach the planner. Check your connection and select Compare routes to retry.'
        : reason.message || 'Could not plan your trip.');
    } finally {
      if (controller.current === request) setBusy(false);
    }
  }

  useEffect(() => {
    submit(INITIAL_FORM);
    return () => { controller.current?.abort(); controller.current = null; };
  }, []);
  const update = (key,value) => setForm(previous => ({...previous,[key]:value}));
  const selectRoute = id => { setSelected(id); setPoint(null); };
  const selectedRoute = plan?.routes.find(route => route.id === selected);

  return <>
    <header><div className="container topbar">
      <div className="brand"><div className="brand-icon"><Truck size={23}/></div><span>Weather Route Planner</span></div>
      <div className="header-tag"><Wind size={16}/> Truck routing & weather</div>
    </div></header>
    <main className="container">
      <div className="page-title"><div><h1>Compare routes by weather risk</h1>
        <p>See what conditions your truck can expect along the way.</p></div>
        <details className="rules"><summary><ShieldCheck size={16}/> How risk is calculated <ChevronDown size={14}/></summary>
          <div className="rules-details">
            <p>Weather at each ETA is rated by its worst condition.</p>
            <ul>
              <li>Wind reaches Moderate at 25 mph, High at 35, Severe at 45, and No Travel at 55.</li>
              <li>Rain reaches Moderate at 0.10 in/h, High at 0.25, Severe at 0.50, and No Travel above 1.0.</li>
              <li>Snow reaches Moderate at 0.5 in/h, High at 1.0, Severe at 2.0, and No Travel above 3.0.</li>
              <li>Above 40,000 lb, wind from 35 to under 45 mph is Severe. Above 30,000 lb, wind from 45 to under 55 mph is No Travel.</li>
            </ul>
          </div>
        </details>
      </div>
      <div className="main-grid">
        <div className="left-col">
          <TripForm form={form} update={update} onSubmit={event => {event.preventDefault(); submit(form);}} busy={busy}/>
          {error && <div role="alert" className="form-error">{error}{plan && <span>The map still shows the previous trip.</span>}</div>}
        </div>
        <div className="right-col">
          <section className="card map-card" aria-label="Trip map and forecast">
            <div className="map-heading"><div>{plan
              ? <h2><span>{plan.origin.label}</span><ArrowRight size={17}/><span>{plan.destination.label}</span></h2>
              : <h2>Trip map</h2>}
              <p>{plan ? `Departs ${formatTime(plan.departure.utc,plan.origin.timezone,{timeZoneName:'short'})} · ${plan.interval_miles} mi checkpoints`
                       : 'Truck routes and weather checkpoints'}</p></div>
              {busy && <span className="busy" role="status"><i className="spinner"/> Fetching routes and weather</span>}</div>
            <div className="map-wrap">
              <RouteMap plan={plan} selected={selected} hour={hour} heatOn={heatOn} activePoint={point}
                onSelectRoute={selectRoute} onSelectPoint={setPoint}/>
              <div className="legend" aria-label="Weather risk levels">
                {RISK_LABELS.map((name,index) => <span key={name}><i style={{ background: RISK_COLORS[index] }}/>{name}</span>)}
                {plan?.routes.some(route => !route.weather_complete) && <span><i style={{background:'#64748b'}}/>Unknown</span>}
              </div>
            </div>
            <Forecast plan={plan} enabled={heatOn} onToggle={() => setHeatOn(on => !on)} hour={hour} setHour={setHour}/>
          </section>
        </div>
        <aside className="options-col"><Comparison plan={plan} selected={selected} select={selectRoute}/></aside>
        <div className="detail-col"><CheckpointTable route={selectedRoute} timezone={plan?.origin.timezone}
            onSelect={value => {setPoint(value); document.querySelector('.map-card')?.scrollIntoView({block:'nearest'});}}/>
        </div>
      </div>
      <footer>Forecast estimates can change. Check official road closures and local advisories before departure.
        <span>Routing by <a href="https://valhalla.github.io/valhalla/">Valhalla</a> · Forecasts by <a href="https://open-meteo.com/">Open-Meteo</a></span>
      </footer>
    </main>
  </>;
}

createRoot(document.getElementById('root')).render(<App/>);
