'use strict';
/** Planificador mínimo con setInterval. Al escalar a varias instancias, migrar a BullMQ/pg-boss o pg_cron. */
const logger = require('../config/logger');
const jobs = [require('./markOverdueInvoices.job'), require('./ensurePartitions.job'), require('./calculateLateInterest.job'), require('./expireVisits.job'), require('./closeReservations.job'),
  require('./dispatchNotifications.job'), require('./paymentReminders.job'), require('./publishAnnouncements.job'), require('./pqrsMaintenance.job'), require('./generatePreventiveOrders.job'), require('./markOverdueDecisions.job'), require('./markAbsences.job')];

function start() {
  const timers = jobs.map((j) => {
    const exec = () => Promise.resolve(j.run()).then(() => logger.info({ job: j.name }, 'job ok')).catch((err) => logger.error({ err, job: j.name }, 'job failed'));
    exec();
    return setInterval(exec, j.everyMs);
  });
  return () => timers.forEach(clearInterval);
}
module.exports = { start };
