'use strict';
const { Op } = require('sequelize');
const BaseService = require('../../core/BaseService');
const { NotFound, Unprocessable } = require('../../core/errors');
const { zonedToUtc, addDays, dowOf, toMin, localParts } = require('../../core/tz');
const { CommonArea, CommonAreaSchedule, CommonAreaRestriction, CommonAreaBlackout, Reservation, Unit } = require('../../models');

const ACTIVE = ['pending', 'approved', 'in_use'];
const detail = [{ model: CommonAreaSchedule, as: 'commonAreaSchedules' }, { model: CommonAreaRestriction, as: 'commonAreaRestrictions' }];

class CommonAreasService extends BaseService {
  constructor() {
    super(CommonArea, { searchFields: ['code', 'name'], filters: ['areaType', 'status', 'isActive'], sortFields: ['code', 'name', 'areaType'], defaultSort: [['name', 'ASC']], detailInclude: detail });
  }
  async create(ctx, dto) {
    if (dto.minBookingMinutes && dto.maxBookingMinutes && dto.minBookingMinutes > dto.maxBookingMinutes) throw Unprocessable('minBookingMinutes no puede superar maxBookingMinutes');
    return super.create(ctx, dto);
  }

  /** Reemplaza el horario semanal. (Se borra físicamente: la BD exige UNIQUE(zona, día) aun para filas "borradas".) */
  async setSchedules(ctx, id, schedules) {
    await this.findOrFail(ctx, id);
    await CommonAreaSchedule.destroy({ where: { commonAreaId: id }, force: true });
    if (schedules.length) await CommonAreaSchedule.bulkCreate(schedules.map((s) => ({ ...s, complexId: ctx.complexId, commonAreaId: id })));
    return CommonAreaSchedule.findAll({ where: { commonAreaId: id }, order: [['dayOfWeek', 'ASC']] });
  }
  async setRestrictions(ctx, id, restrictions) {
    await this.findOrFail(ctx, id);
    await CommonAreaRestriction.destroy({ where: { commonAreaId: id }, force: true });
    if (restrictions.length) await CommonAreaRestriction.bulkCreate(restrictions.map((r) => ({ ...r, complexId: ctx.complexId, commonAreaId: id })));
    return CommonAreaRestriction.findAll({ where: { commonAreaId: id } });
  }

  listBlackouts(ctx, id) { return this.findOrFail(ctx, id).then(() => CommonAreaBlackout.findAll({ where: { commonAreaId: id, endsAt: { [Op.gte]: new Date() } }, order: [['startsAt', 'ASC']] })); }
  async addBlackout(ctx, id, dto) { await this.findOrFail(ctx, id); return CommonAreaBlackout.create({ ...dto, complexId: ctx.complexId, commonAreaId: id }); }
  async removeBlackout(ctx, id, blackoutId) {
    await this.findOrFail(ctx, id);
    const b = await CommonAreaBlackout.findOne({ where: { id: blackoutId, commonAreaId: id } });
    if (!b) throw NotFound('Bloqueo');
    await b.destroy();
  }

  /** Ventana abierta de la zona un día: según el horario semanal (sin horario definido = abierta todo el día). null = cerrada. */
  async windowFor(area, dateStr, tz) {
    const rows = await CommonAreaSchedule.findAll({ where: { commonAreaId: area.id } });
    let open = '00:00', close = '24:00';
    if (rows.length) {
      const s = rows.find((r) => r.dayOfWeek === dowOf(dateStr));
      if (!s) return null;
      open = String(s.openTime).slice(0, 5); close = String(s.closeTime).slice(0, 5);
    }
    return { open, close, from: zonedToUtc(dateStr, open, tz), to: close === '24:00' ? zonedToUtc(addDays(dateStr, 1), '00:00', tz) : zonedToUtc(dateStr, close, tz) };
  }

  /**
   * Disponibilidad de un día. Zona exclusiva: huecos libres = ventana − bloqueos − reservas vigentes.
   * Zona concurrente (aforo): huecos = ventana − bloqueos, y se informa la ocupación por reserva.
   * Para residentes las reservas se muestran anónimas (sin vivienda).
   */
  async availability(ctx, id, dateStr, staffView) {
    const area = await this.findOrFail(ctx, id);
    const tz = ctx.timezone || 'America/Bogota';
    const w = await this.windowFor(area, dateStr, tz);
    const out = { date: dateStr, timezone: tz, area: { id: area.id, code: area.code, name: area.name, capacityMax: area.capacityMax, exclusive: !area.allowsConcurrentBookings },
      open: w ? { from: w.open, to: w.close } : null, blackouts: [], reservations: [], freeSlots: [] };
    if (!w) return out;

    const [blackouts, reservations] = await Promise.all([
      CommonAreaBlackout.findAll({ where: { commonAreaId: id, startsAt: { [Op.lt]: w.to }, endsAt: { [Op.gt]: w.from } }, order: [['startsAt', 'ASC']] }),
      Reservation.findAll({ where: { commonAreaId: id, status: { [Op.in]: ACTIVE }, startsAt: { [Op.lt]: w.to }, endsAt: { [Op.gt]: w.from } },
        include: staffView ? [{ model: Unit, as: 'unit', attributes: ['code'] }] : [], order: [['startsAt', 'ASC']] }),
    ]);
    out.blackouts = blackouts.map((b) => ({ startsAt: b.startsAt, endsAt: b.endsAt, reason: b.reason }));
    out.reservations = reservations.map((r) => ({ startsAt: r.startsAt, endsAt: r.endsAt, attendeesCount: r.attendeesCount, status: r.status, ...(staffView ? { unit: r.unit?.code, id: r.id } : {}) }));

    const busy = [...blackouts.map((b) => [b.startsAt, b.endsAt]), ...(area.allowsConcurrentBookings ? [] : reservations.map((r) => [r.startsAt, r.endsAt]))]
      .map(([a, b]) => [Math.max(+a, +w.from), Math.min(+b, +w.to)]).sort((x, y) => x[0] - y[0]);
    const minLen = (area.minBookingMinutes || area.slotMinutes || 1) * 60000;
    let cursor = +w.from;
    const free = [];
    for (const [a, b] of [...busy, [+w.to, +w.to]]) { if (a - cursor >= minLen) free.push([cursor, a]); cursor = Math.max(cursor, b); }
    out.freeSlots = free.map(([a, b]) => ({ from: new Date(a), to: new Date(b), localFrom: localParts(new Date(a), tz).time, localTo: localParts(new Date(b), tz).time }));
    return out;
  }
}
module.exports = new CommonAreasService();
module.exports.ACTIVE = ACTIVE;
