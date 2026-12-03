'use strict';
/**
 * Repositorio documental del conjunto: documentos con versiones (archivo en storage.service), categorías y permisos.
 *
 * Quién ve qué (además de documents.view):
 *   personal (documents.create/update) → todo
 *   all_residents → todos · owners_only → propietarios vigentes y consejo · council → consejo
 *   admin_only → solo el personal · restricted → a quien se le concedió (por usuario o por rol, en document_permissions)
 * Los no-personal no ven archivados ni reemplazados. Ver el archivo en el navegador basta con poder ver el documento;
 * descargarlo exige documents.download (o can_download en un documento restringido).
 */
const { Op, literal } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { localParts } = require('../../core/tz');
const { BadRequest, Conflict, Forbidden, NotFound } = require('../../core/errors');
const { forProvider } = require('../../integrations/storage/storage.service');
const { sequelize, Document, DocumentCategory, DocumentVersion, DocumentPermission, File, Role, User, UnitOwnership } = require('../../models');

const fileAttrs = ['id', 'originalName', 'mimeType', 'sizeBytes', 'createdAt'];
const currentVersion = { model: DocumentVersion, as: 'documentVersions', where: { isCurrent: true }, required: false, separate: true,
  attributes: ['id', 'versionNumber', 'fileId', 'createdAt'], include: [{ model: File, as: 'file', attributes: fileAttrs }] };
const categoryInc = { model: DocumentCategory, as: 'category', attributes: ['id', 'code', 'name'] };

const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has('documents.create') || ctx.permissions.has('documents.update');
const today = (ctx) => localParts(new Date(), ctx.timezone || 'America/Bogota').date;
const esc = (v) => sequelize.escape(v);

class DocumentsService extends BaseService {
  constructor() {
    super(Document, {
      searchFields: ['title', 'description', 'documentNumber'],
      filters: ['categoryId', 'docType', 'visibility', 'status'],
      sortFields: ['title', 'issueDate', 'expiresAt', 'createdAt'],
      defaultSort: [['createdAt', 'DESC']],
      listInclude: [categoryInc, currentVersion],
    });
  }

  /** Qué audiencias alcanza el usuario: propietario vigente, consejo y sus roles (para los documentos restringidos). */
  async audience(ctx) {
    if (ctx._docAudience) return ctx._docAudience;
    const [owner, roles] = await Promise.all([
      ctx.personId ? UnitOwnership.count({ where: { complexId: ctx.complexId, personId: ctx.personId, endDate: null } }) : 0,
      sequelize.query(`SELECT DISTINCT role_id FROM memberships WHERE user_id = :u AND complex_id = :c AND status = 'active' AND deleted_at IS NULL`,
        { replacements: { u: ctx.userId, c: ctx.complexId }, type: sequelize.QueryTypes.SELECT }),
    ]);
    const council = (ctx.roles || []).includes('council_member');
    ctx._docAudience = { owner: owner > 0 || council, council, roleIds: roles.map((r) => r.role_id) };
    return ctx._docAudience;
  }

  /** Subconsulta de documentos restringidos concedidos al usuario (por usuario o por alguno de sus roles). */
  grantedSql(ctx, roleIds, column = 'can_view') {
    const roles = roleIds.length ? ` OR dp.role_id IN (${roleIds.map(esc).join(',')})` : '';
    return `SELECT dp.document_id FROM document_permissions dp WHERE dp.deleted_at IS NULL AND dp.${column} AND (dp.user_id = ${esc(ctx.userId)}${roles})`;
  }

  async baseWhere(ctx) {
    if (isStaff(ctx)) return {};
    const a = await this.audience(ctx);
    const vis = ['all_residents', ...(a.owner ? ['owners_only'] : []), ...(a.council ? ['council'] : [])];
    return {
      status: { [Op.in]: ['active', 'expired'] },
      [Op.or]: [{ visibility: { [Op.in]: vis } }, { visibility: 'restricted', id: { [Op.in]: literal(`(${this.grantedSql(ctx, a.roleIds)})`) } }],
    };
  }

  /** Filtros derivados: por vencer (dentro de sus días de aviso) o vencidos, y etiqueta. */
  queryWhere(ctx, q) {
    const w = [];
    if (q.expiring === true) w.push({ expiresAt: { [Op.ne]: null }, status: 'active' }, literal(`"Document"."expires_at" <= ${esc(today(ctx))}::date + make_interval(days => COALESCE("Document"."reminder_days", 30))`));
    if (q.tag) w.push({ tags: { [Op.contains]: [q.tag] } });
    return w.length ? { [Op.and]: w } : {};
  }

  async can(ctx, doc) {
    if (isStaff(ctx)) return { download: true, edit: true };
    if (doc.visibility !== 'restricted') return { download: ctx.permissions.has('documents.download'), edit: false };
    const a = await this.audience(ctx);
    const [[g]] = await sequelize.query(`SELECT bool_or(can_download) AS download, bool_or(can_edit) AS edit FROM document_permissions dp
      WHERE dp.document_id = :d AND dp.deleted_at IS NULL AND (dp.user_id = :u${a.roleIds.length ? ' OR dp.role_id IN (:r)' : ''})`,
    { replacements: { d: doc.id, u: ctx.userId, r: a.roleIds } });
    return { download: !!g?.download || ctx.permissions.has('documents.download'), edit: !!g?.edit };
  }

  async getById(ctx, id) {
    const staff = isStaff(ctx);
    const doc = await this.findOrFail(ctx, id, { include: [categoryInc] });
    const versions = await DocumentVersion.findAll({ where: { documentId: id, ...(staff ? {} : { isCurrent: true }) }, order: [['versionNumber', 'DESC']],
      include: [{ model: File, as: 'file', attributes: fileAttrs }, { model: User, as: 'uploadedByUser', attributes: ['id', 'firstName', 'lastName'] }] });
    const permissions = staff ? await DocumentPermission.findAll({ where: { documentId: id }, include: [
      { model: Role, as: 'role', attributes: ['id', 'name'] }, { model: User, as: 'user', attributes: ['id', 'email', 'firstName', 'lastName'] }] }) : [];
    return { ...doc.toJSON(), currentVersion: versions.find((v) => v.isCurrent) || null, documentVersions: staff ? versions : undefined,
      documentPermissions: staff ? permissions : undefined, can: await this.can(ctx, doc) };
  }

  async checkFile(ctx, fileId) {
    const f = await File.findOne({ where: { id: fileId, complexId: ctx.complexId } });
    if (!f) throw NotFound('Archivo');
    if (await DocumentVersion.count({ where: { fileId } })) throw Conflict('Ese archivo ya pertenece a otro documento: súbelo de nuevo', 'FILE_IN_USE');
    return f;
  }

  async checkCategory(ctx, categoryId) {
    if (!categoryId) return null;
    const c = await DocumentCategory.findOne({ where: { id: categoryId, complexId: ctx.complexId } });
    if (!c) throw NotFound('Categoría de documento');
    return c;
  }

  async create(ctx, { fileId, ...dto }) {
    const cat = await this.checkCategory(ctx, dto.categoryId);
    if (fileId) await this.checkFile(ctx, fileId);
    if (dto.expiresAt && dto.issueDate && dto.expiresAt < dto.issueDate) throw BadRequest('El vencimiento no puede ser anterior a la expedición');
    const doc = await Document.create({ ...dto, visibility: dto.visibility || cat?.defaultVisibility || 'admin_only', complexId: ctx.complexId, status: 'active', createdBy: ctx.userId });
    if (fileId) await DocumentVersion.create({ complexId: ctx.complexId, documentId: doc.id, versionNumber: 1, fileId, isCurrent: true, uploadedBy: ctx.userId, createdBy: ctx.userId });
    return this.getById(ctx, doc.id);
  }

  async update(ctx, id, dto) {
    const doc = await this.findOrFail(ctx, id);
    if (dto.categoryId !== undefined) await this.checkCategory(ctx, dto.categoryId);
    const issue = dto.issueDate === undefined ? doc.issueDate : dto.issueDate, exp = dto.expiresAt === undefined ? doc.expiresAt : dto.expiresAt;
    if (exp && issue && exp < issue) throw BadRequest('El vencimiento no puede ser anterior a la expedición');
    // Al renovar el vencimiento de un documento vencido vuelve a estar vigente.
    const revive = doc.status === 'expired' && exp && exp >= today(ctx) && dto.status === undefined ? { status: 'active' } : {};
    await doc.update({ ...dto, ...revive, updatedBy: ctx.userId });
    return this.getById(ctx, id);
  }

  /** Nueva versión: la anterior deja de ser la vigente (queda en el historial). */
  async addVersion(ctx, id, { fileId, changeNotes }) {
    await this.findOrFail(ctx, id);
    await this.checkFile(ctx, fileId);
    const last = (await DocumentVersion.max('versionNumber', { where: { documentId: id } })) || 0;
    await DocumentVersion.update({ isCurrent: false }, { where: { documentId: id, isCurrent: true } });
    await DocumentVersion.create({ complexId: ctx.complexId, documentId: id, versionNumber: last + 1, fileId, changeNotes: changeNotes || null, isCurrent: true, uploadedBy: ctx.userId, createdBy: ctx.userId });
    return this.getById(ctx, id);
  }

  /** Archivo de la versión vigente (o de otra, solo el personal). */
  async file(ctx, id, { versionId, download }) {
    const doc = await this.findOrFail(ctx, id);
    if (versionId && !isStaff(ctx)) throw Forbidden('Solo la administración consulta versiones anteriores');
    const v = await DocumentVersion.findOne({ where: { documentId: id, ...(versionId ? { id: versionId } : { isCurrent: true }) }, include: [{ model: File, as: 'file' }] });
    if (!v || !v.file) throw NotFound('Archivo del documento');
    if (download && !(await this.can(ctx, doc)).download) throw Forbidden('No tienes permiso para descargar este documento', 'PERMISSION_DENIED');
    const buffer = await forProvider(v.file.storageProvider).get(v.file.storageKey);
    return { buffer, name: v.file.originalName, mimeType: v.file.mimeType };
  }

  /** Permisos de un documento restringido: reemplazan a los anteriores. */
  async setPermissions(ctx, id, entries) {
    const doc = await this.findOrFail(ctx, id);
    const roleIds = [...new Set(entries.map((e) => e.roleId).filter(Boolean))];
    const userIds = [...new Set(entries.map((e) => e.userId).filter(Boolean))];
    if (roleIds.length) {
      const ok = await Role.count({ where: { id: roleIds, [Op.or]: [{ isSystem: true }, { complexId: ctx.complexId }, ...(ctx.companyId ? [{ companyId: ctx.companyId }] : [])] } });
      if (ok !== roleIds.length) throw NotFound('Rol');
    }
    if (userIds.length) {
      const [{ n }] = await sequelize.query(`SELECT count(DISTINCT user_id)::int AS n FROM memberships WHERE complex_id = :c AND user_id IN (:u) AND deleted_at IS NULL`,
        { replacements: { c: ctx.complexId, u: userIds }, type: sequelize.QueryTypes.SELECT });
      if (n !== userIds.length) throw NotFound('Usuario del conjunto');
    }
    await DocumentPermission.destroy({ where: { documentId: id }, force: true });
    if (entries.length) await DocumentPermission.bulkCreate(entries.map((e) => ({ complexId: ctx.complexId, documentId: id, roleId: e.roleId || null, userId: e.userId || null,
      canView: true, canDownload: !!e.canDownload, canEdit: !!e.canEdit, createdBy: ctx.userId })));
    if (entries.length && doc.visibility !== 'restricted') await doc.update({ visibility: 'restricted', updatedBy: ctx.userId });
    return this.getById(ctx, id);
  }
}

module.exports = new DocumentsService();
