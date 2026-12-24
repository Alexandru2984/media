const relative = new Intl.RelativeTimeFormat('ro', { numeric: 'auto', style: 'short' });
const UNITS = [[60, 'second', 1], [3600, 'minute', 60], [86_400, 'hour', 3600], [604_800, 'day', 86_400]];

const parsed = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
};

export function formatDate(value, now = Date.now()) {
  const date = parsed(value);
  if (!date) return 'dată necunoscută';
  const seconds = Math.round((date.getTime() - now) / 1000);
  const distance = Math.abs(seconds);
  if (distance < 45) return 'acum';
  for (const [limit, unit, size] of UNITS) {
    if (distance < limit) return relative.format(Math.round(seconds / size), unit);
  }
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString('ro-RO', { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
}

export const fullDate = (value) => parsed(value)?.toLocaleString('ro-RO', { dateStyle: 'medium', timeStyle: 'short' }) || '';

export const clockTime = (value) => parsed(value)?.toLocaleTimeString('ro-RO', { hour: '2-digit', minute: '2-digit' }) || '';

export function dayLabel(value, now = Date.now()) {
  const date = parsed(value);
  if (!date) return '';
  const start = (time) => new Date(time).setHours(0, 0, 0, 0);
  const days = Math.round((start(now) - start(date)) / 86_400_000);
  if (days === 0) return 'Astăzi';
  if (days === 1) return 'Ieri';
  return date.toLocaleDateString('ro-RO', { weekday: 'long', day: 'numeric', month: 'long' });
}
