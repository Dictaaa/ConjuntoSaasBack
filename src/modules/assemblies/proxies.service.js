'use strict';
const { Op } = require('sequelize');
const { getPolicy } = require('../../core/policies');
const { localParts } = require('../../core/tz');
const { AppError, Conflict, Forbidden, NotFound } = require('../../core/errors');
const { Assembly, AssemblyProxy, AssemblyAttendance, Unit, Person, UnitOwnership, Document } = require('../../models');

const STAFF = 'assemblies.update';
const E = (s, c, m) => new AppError(s, c, m);
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has(STAFF);
const personInc = (as) => ({ model: Person, as, attributes: ['id', 'fullName', 'documentNumber'] });
const inc = [{ model: Unit, as: 'unit', attributes: ['id', 'code'] }, personInc('grantorPerson'), personInc('proxyPerson')];
const ACTIVE = ['pending', 'validated'];

/** Poderes de representación: el propietario otorga, la administración valida y recién entonces el apoderado puede registrarse. */
class ProxiesService {
  async assembly(ctx, id) {
    const a = await Assembly.findOne({ where: { id, complexId: ctx.complexId } });
    if (!a) throw NotFound('Asamblea');
    return a;
  }
  async create(ctx, id, dto) {
    const a = await this.assembly(ctx, id), staff = isStaff(ctx);
    if (!['draft', 'convened', 'in_progress'].includes(a.status)) throw Conflict(`La asamblea está "${a.status}": no admite poderes`, 'NOT_OPEN');
    const grantor = staff ? dto.grantorPersonId : ctx.personId;
    if (!grantor) throw E(422, 'GRANTOR_REQUIRED', 'Indica grantorPersonId: quién otorga el poder');
    if (!staff && dto.grantorPersonId && dto.grantorPersonId !== ctx.personId) throw Forbidden('Solo puedes otorgar poderes a tu nombre', 'NOT_YOURSELF');
    if (!dto.proxyPersonId && dto.proxyDocumentNumber) {                  // el propietario no ve el directorio: indica el documento del apoderado
      const p = await Person.findOne({ where: { complexId: ctx.complexId, documentNumber: dto.proxyDocumentNumber }, attributes: ['id'] });
      if (!p) throw E(422, 'PROXY_PERSON_NOT_FOUND', 'No encontramos a esa persona en el conjunto: pide a la administración que la registre');
      dto = { ...dto, proxyPersonId: p.id };
    }
    if (!dto.proxyPersonId) throw E(422, 'PROXY_REQUIRED', 'Indica proxyPersonId o proxyDocumentNumber: quién representa');
    if (grantor === dto.proxyPersonId) throw E(422, 'SELF_PROXY', 'El apoderado no puede ser quien otorga el poder');
    if (!(await Unit.count({ where: { id: dto.unitId, complexId: ctx.complexId } }))) throw NotFound('Vivienda');
    if (!(await Person.count({ where: { id: dto.proxyPersonId, complexId: ctx.complexId } }))) throw NotFound('Apoderado');
    if (!(await UnitOwnership.count({ where: { complexId: ctx.complexId, unitId: dto.unitId, personId: grantor, endDate: null } }))) throw E(422, 'NOT_OWNER', 'Quien otorga el poder no es propietario vigente de la unidad');
    if (dto.documentId && !(await Document.count({ where: { id: dto.documentId, complexId: ctx.complexId } }))) throw NotFound('Documento');
    if (await AssemblyAttendance.count({ where: { assemblyId: id, unitId: dto.unitId } })) throw E(409, 'UNIT_ALREADY_PRESENT', 'La unidad ya está registrada en la asamblea');
    if (await AssemblyProxy.count({ where: { assemblyId: id, unitId: dto.unitId, status: { [Op.in]: ACTIVE } } })) throw E(409, 'PROXY_EXISTS', 'La unidad ya tiene un poder vigente para esta asamblea');
    const max = Number(await getPolicy(ctx, 'assemblies.max_proxies_per_person', 0));       // el reglamento de cada conjunto puede limitarlos; 0 = sin límite
    if (max > 0 && (await AssemblyProxy.count({ where: { assemblyId: id, proxyPersonId: dto.proxyPersonId, status: { [Op.in]: ACTIVE } } })) >= max) throw E(422, 'PROXY_LIMIT', `Una persona no puede representar a más de ${max} unidades`);
    const row = await AssemblyProxy.create({ complexId: ctx.complexId, assemblyId: id, unitId: dto.unitId, grantorPersonId: grantor, proxyPersonId: dto.proxyPersonId,
      validUntil: dto.validUntil || null, documentId: dto.documentId || null, grantedAt: localParts(new Date(), ctx.timezone || 'America/Bogota').date, status: 'pending' });
    return this.get(ctx, id, row.id);
  }
  async get(ctx, id, proxyId) {
    const p = await AssemblyProxy.findOne({ where: { id: proxyId, assemblyId: id, complexId: ctx.complexId }, include: inc });
    if (!p) throw NotFound('Poder');
    return p;
  }
  /** La administración ve todos; el propietario ve los que otorgó o recibió. */
  async list(ctx, id) {
    await this.assembly(ctx, id);
    const where = { assemblyId: id, ...(isStaff(ctx) ? {} : { [Op.or]: [{ grantorPersonId: ctx.personId || null }, { proxyPersonId: ctx.personId || null }] }) };
    return AssemblyProxy.findAll({ where, include: inc, order: [['createdAt', 'ASC']] });
  }
  async validate(ctx, id, proxyId) {
    const p = await this.get(ctx, id, proxyId);
    if (p.status !== 'pending') throw Conflict(`El poder está "${p.status}"`, 'NOT_PENDING');
    await p.update({ status: 'validated', validatedBy: ctx.userId, validatedAt: new Date() });
    return this.get(ctx, id, proxyId);
  }
  async reject(ctx, id, proxyId, reason) {
    const p = await this.get(ctx, id, proxyId);
    if (p.status !== 'pending') throw Conflict(`El poder está "${p.status}"`, 'NOT_PENDING');
    await p.update({ status: 'rejected', rejectionReason: reason, validatedBy: ctx.userId, validatedAt: new Date() });
    return this.get(ctx, id, proxyId);
  }
  /** Revocar: el propietario que lo otorgó o la administración. No si el apoderado ya se registró con él. */
  async revoke(ctx, id, proxyId) {
    const p = await this.get(ctx, id, proxyId);
    if (!isStaff(ctx) && p.grantorPersonId !== ctx.personId) throw NotFound('Poder');
    if (!ACTIVE.includes(p.status)) throw Conflict(`El poder está "${p.status}"`, 'NOT_ACTIVE');
    if (await AssemblyAttendance.count({ where: { proxyId } })) throw E(409, 'IN_USE', 'El apoderado ya se registró con este poder');
    await p.update({ status: 'revoked' });
    return this.get(ctx, id, proxyId);
  }
}
module.exports = new ProxiesService();
