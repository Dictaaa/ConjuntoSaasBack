'use strict';
/**
 * Mapa interactivo del conjunto (funcionalidad map_builder): planos (map_layers: general del conjunto, de una torre, de un
 * piso, parqueaderos o zonas comunes) con sus elementos (map_elements) dibujados en un lienzo de canvas_width × canvas_height.
 * Cada elemento puede representar una entidad real (inmueble, torre, zona común, parqueadero, portería o activo): así el
 * plano muestra su estado en vivo (ocupación, mora, zona reservada ahora…) y enlaza a su ficha.
 *
 * El editor guarda el plano completo de una vez (PUT /map/layers/:id/elements): los elementos sin id se crean, los que
 * traen id se actualizan y los que ya no vienen se eliminan.
 */
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { ownUnitIds } = require('../../core/ownScope');
const { BadRequest, NotFound } = require('../../core/errors');
const { forProvider } = require('../../integrations/storage/storage.service');
const { sequelize, MapLayer, MapElement, File, Building, Floor, Unit, CommonArea, ParkingSpace, AccessPoint, Asset } = require('../../models');

/** Entidad que puede enlazar cada elemento: columna, modelo y qué se muestra de ella. */
const LINKS = {
  unitId: { model: Unit, attrs: ['id', 'code', 'buildingId', 'floorId', 'kind', 'occupancyStatus'], label: (u) => u.code },
  buildingId: { model: Building, attrs: ['id', 'code', 'name'], label: (b) => b.name || b.code },
  commonAreaId: { model: CommonArea, attrs: ['id', 'code', 'name', 'status', 'areaType', 'requiresReservation'], label: (a) => a.name },
  parkingSpaceId: { model: ParkingSpace, attrs: ['id', 'code', 'kind', 'ownerUnitId'], label: (p) => p.code },
  accessPointId: { model: AccessPoint, attrs: ['id', 'code', 'name', 'accessPointType', 'isActive'], label: (a) => a.name },
  assetId: { model: Asset, attrs: ['id', 'code', 'name', 'status'], label: (a) => a.name },
};
const LINK_KEYS = Object.keys(LINKS);
const isStaff = (ctx) => ctx.isPlatformAdmin || ctx.permissions.has('map.update') || ctx.permissions.has('units.update');
const sel = (sql, replacements) => sequelize.query(sql, { replacements, type: sequelize.QueryTypes.SELECT });

const layerInc = [
  { model: Building, as: 'building', attributes: ['id', 'code', 'name'] },
  { model: Floor, as: 'floor', attributes: ['id', 'levelNumber', 'name'] },
];

class MapService extends BaseService {
  constructor() {
    super(MapLayer, {
      searchFields: ['name'],
      filters: ['layerType', 'buildingId', 'floorId', 'isActive'],
      sortFields: ['sortOrder', 'name', 'createdAt'],
      defaultSort: [['sortOrder', 'ASC'], ['name', 'ASC']],
      listInclude: layerInc,
      detailInclude: layerInc,
    });
  }

  /** Quien no administra solo ve los planos activos. */
  async baseWhere(ctx) { return isStaff(ctx) ? {} : { isActive: true }; }

  async list(ctx, query) {
    const res = await super.list(ctx, query);
    const ids = res.rows.map((l) => l.id);
    const counts = ids.length ? await sel(`SELECT layer_id, count(*)::int AS n FROM map_elements WHERE layer_id IN (:ids) AND deleted_at IS NULL GROUP BY layer_id`, { ids }) : [];
    const by = new Map(counts.map((c) => [c.layer_id, c.n]));
    return { ...res, rows: res.rows.map((l) => ({ ...l.toJSON(), elementCount: by.get(l.id) || 0 })) };
  }

  async checkRefs(ctx, dto) {
    if (dto.buildingId && !(await Building.count({ where: { id: dto.buildingId, complexId: ctx.complexId } }))) throw NotFound('Torre');
    if (dto.floorId) {
      const f = await Floor.findOne({ where: { id: dto.floorId, complexId: ctx.complexId } });
      if (!f) throw NotFound('Piso');
      if (dto.buildingId && f.buildingId !== dto.buildingId) throw BadRequest('El piso no es de esa torre');
      dto.buildingId = dto.buildingId || f.buildingId;
    }
    if (dto.backgroundFileId && !(await File.count({ where: { id: dto.backgroundFileId, complexId: ctx.complexId } }))) throw NotFound('Imagen de fondo');
    return dto;
  }

  async create(ctx, dto) { return super.create(ctx, { ...(await this.checkRefs(ctx, { ...dto })), createdBy: ctx.userId }); }
  async update(ctx, id, dto) { return super.update(ctx, id, { ...(await this.checkRefs(ctx, { ...dto })), updatedBy: ctx.userId }); }

  /** Plano con sus elementos, la entidad que representa cada uno y su estado en vivo. */
  async getById(ctx, id) {
    const layer = await this.findOrFail(ctx, id, { include: layerInc });
    const elements = await MapElement.findAll({ where: { layerId: id, ...(isStaff(ctx) ? {} : { isVisible: true }) }, order: [['zIndex', 'ASC'], ['createdAt', 'ASC']] });
    const states = await this.states(ctx, elements);
    return {
      ...layer.toJSON(),
      canEdit: isStaff(ctx),
      elements: elements.map((e) => {
        const key = LINK_KEYS.find((k) => e[k]);
        return { ...e.toJSON(), linkType: key || null, entity: key ? states.get(`${key}:${e[key]}`) || null : null };
      }),
    };
  }

  /** Estado de las entidades enlazadas: una consulta por tipo. */
  async states(ctx, elements) {
    const out = new Map();
    const staff = isStaff(ctx) || ctx.permissions.has('invoices.view');
    const mine = new Set((await ownUnitIds(ctx, '__map_staff__')) || []);
    for (const key of LINK_KEYS) {
      const ids = [...new Set(elements.map((e) => e[key]).filter(Boolean))];
      if (!ids.length) continue;
      const rows = await LINKS[key].model.findAll({ where: { id: { [Op.in]: ids }, complexId: ctx.complexId }, attributes: LINKS[key].attrs });
      const extra = await this.extraState(ctx, key, ids, staff);
      for (const r of rows) {
        const j = r.toJSON();
        out.set(`${key}:${r.id}`, { ...j, label: LINKS[key].label(j), ...(extra.get(r.id) || {}), ...(key === 'unitId' ? { mine: mine.has(r.id) } : {}) });
      }
    }
    return out;
  }

  async extraState(ctx, key, ids, staff) {
    const m = new Map();
    if (key === 'unitId' && staff) {
      for (const r of await sel(`SELECT unit_id, total_balance, overdue_balance FROM v_unit_receivables WHERE complex_id = :c AND unit_id IN (:ids)`, { c: ctx.complexId, ids })) {
        m.set(r.unit_id, { balance: Number(r.total_balance) || 0, overdue: Number(r.overdue_balance) || 0 });
      }
    }
    if (key === 'commonAreaId') {
      for (const r of await sel(`SELECT common_area_id, count(*)::int AS n FROM reservations WHERE complex_id = :c AND common_area_id IN (:ids)
          AND deleted_at IS NULL AND status IN ('approved','in_use') AND starts_at <= now() AND ends_at > now() GROUP BY common_area_id`, { c: ctx.complexId, ids })) {
        m.set(r.common_area_id, { inUse: r.n > 0 });
      }
    }
    if (key === 'assetId') {
      for (const r of await sel(`SELECT asset_id, count(*)::int AS n FROM work_orders WHERE complex_id = :c AND asset_id IN (:ids) AND deleted_at IS NULL
          AND status NOT IN ('completed','verified','cancelled') GROUP BY asset_id`, { c: ctx.complexId, ids })) {
        m.set(r.asset_id, { openOrders: r.n });
      }
    }
    return m;
  }

  /** Guarda el plano completo (ver arriba). Devuelve el plano actualizado. */
  async saveElements(ctx, id, elements) {
    const layer = await this.findOrFail(ctx, id);
    // Cada entidad enlazada debe ser del conjunto
    for (const key of LINK_KEYS) {
      const ids = [...new Set(elements.map((e) => e[key]).filter(Boolean))];
      if (ids.length && (await LINKS[key].model.count({ where: { id: { [Op.in]: ids }, complexId: ctx.complexId } })) !== ids.length) {
        throw NotFound('Alguna de las entidades enlazadas');
      }
    }
    for (const e of elements) {
      if (LINK_KEYS.filter((k) => e[k]).length > 1) throw BadRequest('Cada elemento se enlaza a una sola entidad');
    }
    const units = elements.map((e) => e.unitId).filter(Boolean);
    if (new Set(units).size !== units.length) throw BadRequest('Un inmueble aparece dos veces en el plano');

    const existing = await MapElement.findAll({ where: { layerId: layer.id }, attributes: ['id'] });
    const keep = new Set(elements.filter((e) => e.id).map((e) => e.id));
    const known = new Set(existing.map((e) => e.id));
    const unknown = [...keep].filter((x) => !known.has(x));
    if (unknown.length) throw NotFound('Elemento del plano');
    const gone = existing.filter((e) => !keep.has(e.id)).map((e) => e.id);
    // Primero se borran los que salen (libera los índices únicos de inmueble/parqueadero)
    if (gone.length) await MapElement.destroy({ where: { id: { [Op.in]: gone } } });
    for (const { id: eid, ...e } of elements) {
      const data = { ...Object.fromEntries(LINK_KEYS.map((k) => [k, e[k] || null])), ...e };
      if (eid) await MapElement.update({ ...data, updatedBy: ctx.userId }, { where: { id: eid, layerId: layer.id } });
      else await MapElement.create({ ...data, complexId: ctx.complexId, layerId: layer.id, createdBy: ctx.userId });
    }
    await layer.update({ updatedBy: ctx.userId, updatedAt: new Date() });
    return this.getById(ctx, id);
  }

  /** Imagen de fondo del plano. */
  async background(ctx, id) {
    const layer = await this.findOrFail(ctx, id);
    if (!layer.backgroundFileId) throw NotFound('Imagen de fondo');
    const f = await File.findOne({ where: { id: layer.backgroundFileId, complexId: ctx.complexId } });
    if (!f) throw NotFound('Imagen de fondo');
    return { buffer: await forProvider(f.storageProvider).get(f.storageKey), mimeType: f.mimeType };
  }

  /** Entidades que se pueden ubicar en el plano (paleta del editor), con cuáles ya están en este plano. */
  async catalog(ctx, layerId) {
    const c = ctx.complexId;
    const [units, buildings, commonAreas, parkingSpaces, accessPoints, assets, placed] = await Promise.all([
      sel(`SELECT u.id, u.code, u.kind, u.building_id AS "buildingId", u.floor_id AS "floorId", b.code AS "buildingCode" FROM units u
           LEFT JOIN buildings b ON b.id = u.building_id WHERE u.complex_id = :c AND u.deleted_at IS NULL ORDER BY b.code NULLS FIRST, u.code LIMIT 5000`, { c }),
      sel(`SELECT id, code, name FROM buildings WHERE complex_id = :c AND deleted_at IS NULL ORDER BY code`, { c }),
      sel(`SELECT id, code, name, area_type AS "areaType" FROM common_areas WHERE complex_id = :c AND deleted_at IS NULL ORDER BY name`, { c }),
      sel(`SELECT id, code, kind FROM parking_spaces WHERE complex_id = :c AND deleted_at IS NULL ORDER BY code LIMIT 5000`, { c }),
      sel(`SELECT id, code, name, access_point_type AS "accessPointType" FROM access_points WHERE complex_id = :c AND deleted_at IS NULL ORDER BY name`, { c }),
      sel(`SELECT id, code, name FROM assets WHERE complex_id = :c AND deleted_at IS NULL ORDER BY name LIMIT 2000`, { c }),
      layerId ? sel(`SELECT unit_id AS "unitId", parking_space_id AS "parkingSpaceId" FROM map_elements WHERE layer_id = :layerId AND deleted_at IS NULL`, { layerId }) : [],
    ]);
    return { units, buildings, commonAreas, parkingSpaces, accessPoints, assets,
      placed: { unitIds: placed.map((p) => p.unitId).filter(Boolean), parkingSpaceIds: placed.map((p) => p.parkingSpaceId).filter(Boolean) } };
  }
}

module.exports = new MapService();
module.exports.LINK_KEYS = LINK_KEYS;
