'use strict';
/**
 * Cuándo una suscripción da servicio. Un solo criterio para el tenant, requireFeature, los límites del plan, /context
 * y los trabajos programados:
 *
 *   - estado trialing, active o past_due, Y
 *   - su fecha de servicio no ha pasado:
 *       prueba (trialing)            → hasta trial_ends_at (sin gracia)
 *       cancelada al fin del periodo → hasta current_period_end (sin gracia)
 *       pagada (active / past_due)   → hasta current_period_end + GRACE_DAYS días
 *     sin fecha = sin vencimiento.
 *
 * Se calcula al consultar: no hace falta un trabajo que cambie el estado. Sin servicio, el conjunto queda en solo lectura
 * (el tenant rechaza las escrituras con 402) hasta que la plataforma renueve o active la suscripción.
 */
const GRACE_DAYS = 5;
const LIVE_STATUSES = ['trialing', 'active', 'past_due'];
const DAY = 86_400_000;

/** SQL: fecha hasta la que da servicio la suscripción con alias `a` (NULL = sin vencimiento). */
const serviceEndSql = (a = 's') => `(CASE WHEN ${a}.status = 'trialing' THEN COALESCE(${a}.trial_ends_at, ${a}.current_period_end)
  WHEN ${a}.cancel_at_period_end THEN ${a}.current_period_end
  ELSE ${a}.current_period_end + interval '${GRACE_DAYS} days' END)`;

/** SQL: la suscripción con alias `a` da servicio ahora. */
const liveSql = (a = 's') => `(${a}.status IN ('trialing','active','past_due') AND (${serviceEndSql(a)} IS NULL OR ${serviceEndSql(a)} > now()))`;

const toDate = (v) => (v ? new Date(v) : null);

/** Lo mismo en JS para una fila { status, trialEndsAt, currentPeriodEnd, cancelAtPeriodEnd } (o en snake_case). */
function serviceEnd(s) {
  const trial = toDate(s.trialEndsAt ?? s.trial_ends_at), period = toDate(s.currentPeriodEnd ?? s.current_period_end);
  if (s.status === 'trialing') return trial ?? period;
  if (!period) return null;
  if (s.cancelAtPeriodEnd ?? s.cancel_at_period_end) return period;
  return new Date(period.getTime() + GRACE_DAYS * DAY);
}

/**
 * Situación para mostrar y decidir: isLive (da servicio), serviceEndsAt (hasta cuándo), inGrace (el periodo pagado ya
 * venció y corren los días de gracia) y daysLeft (días que le quedan de servicio, redondeados hacia arriba).
 */
function liveness(s, now = new Date()) {
  if (!s) return { isLive: false, serviceEndsAt: null, inGrace: false, daysLeft: null };
  const end = serviceEnd(s);
  const isLive = LIVE_STATUSES.includes(s.status) && (!end || end > now);
  const period = toDate(s.currentPeriodEnd ?? s.current_period_end);
  const inGrace = isLive && s.status !== 'trialing' && !!period && period <= now && !(s.cancelAtPeriodEnd ?? s.cancel_at_period_end);
  return { isLive, serviceEndsAt: end ? end.toISOString() : null, inGrace, daysLeft: isLive && end ? Math.max(0, Math.ceil((end - now) / DAY)) : null };
}

const isLive = (s, now) => liveness(s, now).isLive;

module.exports = { GRACE_DAYS, LIVE_STATUSES, serviceEndSql, liveSql, serviceEnd, liveness, isLive };
