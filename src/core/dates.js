'use strict';
const { addDays } = require('./tz');
const pad = (n) => String(n).padStart(2, '0');

/** Suma un intervalo (day | week | month | year) a una fecha 'YYYY-MM-DD'. Los meses cortos recortan el día (31-ene + 1 mes = 28/29-feb). */
function addInterval(dateStr, value, unit) {
  if (unit === 'day') return addDays(dateStr, value);
  if (unit === 'week') return addDays(dateStr, value * 7);
  const [y, m, d] = dateStr.split('-').map(Number);
  const t = y * 12 + (m - 1) + (unit === 'month' ? value : value * 12);
  const ny = Math.floor(t / 12), nm = (t % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, new Date(Date.UTC(ny, nm, 0)).getUTCDate()))}`;
}
module.exports = { addInterval };
