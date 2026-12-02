'use strict';
/** Utilidades de zona horaria (sin dependencias): las reglas de horario se expresan en hora LOCAL del conjunto. */
const WD = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

const fmt = (tz) => new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', second: '2-digit', weekday: 'short' });

/** { date:'YYYY-MM-DD', time:'HH:MM', minutes, dow (1=lunes..7), month:'YYYY-MM' } de un instante en la zona dada. */
function localParts(date, tz) {
  const p = Object.fromEntries(fmt(tz).formatToParts(date).map((x) => [x.type, x.value]));
  const hh = p.hour === '24' ? '00' : p.hour;
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${hh}:${p.minute}`, minutes: Number(hh) * 60 + Number(p.minute), dow: WD[p.weekday], month: `${p.year}-${p.month}` };
}
function offsetMs(ts, tz) {
  const p = Object.fromEntries(fmt(tz).formatToParts(new Date(ts)).map((x) => [x.type, x.value]));
  const hh = p.hour === '24' ? 0 : Number(p.hour);
  return Date.UTC(+p.year, +p.month - 1, +p.day, hh, +p.minute, +p.second) - ts;
}
/** Instante UTC que corresponde a "fecha + hora" en la zona dada (dos pasadas: robusto ante cambios de horario). */
function zonedToUtc(dateStr, timeStr, tz) {
  const [y, m, d] = dateStr.split('-').map(Number); const [hh, mm] = timeStr.split(':').map(Number);
  const guess = Date.UTC(y, m - 1, d, hh, mm, 0);
  let utc = guess - offsetMs(guess, tz);
  const off2 = offsetMs(utc, tz);
  if (guess - off2 !== utc) utc = guess - off2;
  return new Date(utc);
}
const addDays = (dateStr, n) => new Date(Date.parse(`${dateStr}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const dowOf = (dateStr) => { const d = new Date(`${dateStr}T00:00:00Z`).getUTCDay(); return d === 0 ? 7 : d; };
const toMin = (t) => { const [h, m] = t.split(':').map(Number); return h * 60 + m; };
module.exports = { localParts, zonedToUtc, addDays, dowOf, toMin };
