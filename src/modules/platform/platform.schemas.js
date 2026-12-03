'use strict';
const { z } = require('zod');

const TENANT_STATUSES = ['onboarding', 'active', 'inactive', 'suspended'];
const SUBSCRIPTION_STATUSES = ['trialing', 'active', 'past_due', 'suspended', 'canceled', 'expired'];
const LIVE_SUBSCRIPTION = ['trialing', 'active', 'past_due'];
const BILLING_CYCLES = ['monthly', 'quarterly', 'semiannual', 'annual'];
const DOC_TYPES = ['CC', 'CE', 'NIT', 'PA', 'TI', 'RC', 'PEP', 'PPT', 'NUIP', 'OTHER'];
const COMPLEX_TYPES = ['residential', 'mixed', 'commercial'];

/** Opcional que admite null (el front manda null en los campos vacíos). */
const opt = (s) => s.nullable().optional();
/** Identificador para subdominios y URLs: minúsculas, números y guiones. */
const slug = z.string().trim().toLowerCase().regex(/^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])$/, 'Solo minúsculas, números y guiones (3 a 60)');
const adminBody = z.object({
  email: z.string().trim().toLowerCase().email().max(200),
  firstName: z.string().trim().min(1).max(100),
  lastName: opt(z.string().trim().max(100)),
}).strict();

module.exports = { TENANT_STATUSES, SUBSCRIPTION_STATUSES, LIVE_SUBSCRIPTION, BILLING_CYCLES, DOC_TYPES, COMPLEX_TYPES, opt, slug, adminBody };
