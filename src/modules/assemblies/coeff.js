'use strict';
/**
 * Los coeficientes de copropiedad (%, 9 decimales) se comparan como ENTEROS (micro-porcentajes ×1e9) para que
 * "más de la mitad" o "70 %" no dependan del redondeo de punto flotante. 100 % = 1e11, dentro del rango exacto de un double.
 */
const SCALE = 1e9;
const toMicro = (v) => Math.round(Number(v) * SCALE);
const fromMicro = (m) => (m / SCALE).toFixed(9);
/** porcentaje (6 decimales) de part sobre whole */
const pct = (part, whole) => (whole > 0 ? Math.round((part / whole) * 1e8) / 1e6 : 0);
module.exports = { SCALE, toMicro, fromMicro, pct };
