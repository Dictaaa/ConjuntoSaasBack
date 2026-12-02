'use strict';
/** Caché en memoria con TTL (suficiente para una instancia; usar Redis al escalar horizontalmente). */
class TtlCache {
  constructor(ttlMs, max = 5000) { this.ttl = ttlMs; this.max = max; this.map = new Map(); }
  get(k) {
    const e = this.map.get(k);
    if (!e) return undefined;
    if (e.exp < Date.now()) { this.map.delete(k); return undefined; }
    return e.v;
  }
  set(k, v) {
    if (this.map.size >= this.max) this.map.delete(this.map.keys().next().value);
    this.map.set(k, { v, exp: Date.now() + this.ttl });
    return v;
  }
  delete(k) { this.map.delete(k); }
  clear() { this.map.clear(); }
  async wrap(k, fn) { const c = this.get(k); if (c !== undefined) return c; return this.set(k, await fn()); }
}
module.exports = TtlCache;
