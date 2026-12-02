'use strict';
const env = require('./config/env');
const logger = require('./config/logger');
const { sequelize, adminSequelize } = require('./config/database');
const app = require('./app');
const { explainDbError } = require('./config/dbHints');

(async () => {
  await sequelize.authenticate();
  if (adminSequelize !== sequelize) await adminSequelize.authenticate();
  const stopJobs = env.ENABLE_JOBS === 'true' ? require('./jobs').start() : () => {};
  const server = app.listen(env.PORT, () => logger.info(`API escuchando en :${env.PORT} (${env.NODE_ENV})`));

  const shutdown = async (sig) => {
    logger.info(`${sig} recibido, cerrando...`);
    stopJobs();
    server.close(async () => { await sequelize.close(); if (adminSequelize !== sequelize) await adminSequelize.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 10_000).unref();
  };
  ['SIGINT', 'SIGTERM'].forEach((s) => process.on(s, () => shutdown(s)));
})().catch((err) => {
  console.error(`\n✗ No se pudo iniciar: ${err.message}`);
  const hint = explainDbError(err);
  if (hint) console.error(`  → ${hint}\n`);
  logger.error({ err }, 'No se pudo iniciar');
  process.exit(1);
});
