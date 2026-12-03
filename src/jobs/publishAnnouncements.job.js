'use strict';
const { adminQuery } = require('../config/database');
const { runInTenant } = require('../core/transaction');
const { liveSql } = require('../core/subscription');
const logger = require('../config/logger');

/** Cada minuto: publica los comunicados programados cuya hora (scheduled_for) ya llegó. */
async function run() {
  const due = await adminQuery(`SELECT a.id, a.complex_id, a.published_by, c.company_id FROM announcements a JOIN complexes c ON c.id = a.complex_id
                                 WHERE a.status = 'scheduled' AND a.scheduled_for <= now() AND a.deleted_at IS NULL AND c.deleted_at IS NULL
                                   AND EXISTS (SELECT 1 FROM subscriptions s WHERE s.company_id = c.company_id AND s.deleted_at IS NULL AND ${liveSql('s')})`);
  const svc = require('../modules/communications/announcements.service'); // carga perezosa: evita ciclos al arrancar
  for (const a of due) {
    // contexto de sistema: el job actúa con los permisos del propio sistema, no de un usuario
    const ctx = { complexId: a.complex_id, companyId: a.company_id, userId: a.published_by, isPlatformAdmin: true, permissions: new Set() };
    try { await runInTenant(ctx, () => svc.publish(ctx, a.id, { force: true })); }
    catch (err) { logger.error({ err, announcementId: a.id }, 'scheduled announcement failed'); }
  }
  return due.length;
}
module.exports = { name: 'publishAnnouncements', everyMs: 60 * 1000, run };
