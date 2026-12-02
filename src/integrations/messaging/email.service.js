'use strict';
const logger = require('../../config/logger');
/** Stub: reemplazar por nodemailer / SES / SendGrid. En desarrollo solo registra el correo. */
async function sendMail({ to, subject, text }) {
  logger.info({ to, subject, text }, '[mail:stub]');
}
module.exports = { sendMail };
