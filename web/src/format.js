export const RISK_LABELS = ['Low', 'Moderate', 'High', 'Severe', 'No travel'];
export const RISK_COLORS = ['#54d6a6', '#f2c262', '#ff966c', '#fb7892', '#c69afa'];
export const UNKNOWN_COLOR = '#9aaabd';

export function formatTime(value, timezone, options = {}) {
  return new Intl.DateTimeFormat('en-US', {
    timeZone: timezone, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit',
    ...options,
  }).format(new Date(value));
}

export function duration(seconds) {
  const minutes = Math.round(seconds / 60);
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}
export function miles(value) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(value);
}

export function initialDeparture() {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(d);
  const v = Object.fromEntries(parts.map(({type, value}) => [type, value]));
  return `${v.year}-${v.month}-${v.day}T${v.hour}:${v.minute}`;
}
