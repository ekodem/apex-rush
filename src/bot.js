// Autopilot used by tests (does every map finish?) and the menu's attract mode.
import { sub, qinvrot, qrot, FWD, UP, table, clamp, dot } from './math.js';
import { P, SURF } from './tuning.js';

export class Bot {
  constructor(track, opts = {}) {
    this.cl = track.centerline;
    this.idx = 0;
    this.opts = opts;
  }
  reset() { this.idx = 0; this.badT = 0; }
  // true when the car is upside down or stalled long enough that a player would respawn
  wantsRespawn(car, racing = true, dt = 0.01) {
    if (!racing) { this.badT = 0; return false; }
    const up = qrot(car.q, UP);
    const bad = (up.y < 0.2 && car.grounded === 0 && car.speed < 25) || car.speed < 2;
    this.badT = bad ? (this.badT || 0) + dt : 0;
    return this.badT > 1.2;
  }
  nearest(pos) {
    const cl = this.cl;
    let best = this.idx, bd = 1e18;
    const lo = Math.max(0, this.idx - 10), hi = Math.min(cl.length - 1, this.idx + 80);
    for (let i = lo; i <= hi; i++) {
      const d = sub(cl[i].p, pos);
      const dd = d.x * d.x + d.y * d.y + d.z * d.z;
      if (dd < bd) { bd = dd; best = i; }
    }
    this.idx = best;
    return best;
  }
  drive(car) {
    const cl = this.cl;
    const i0 = this.nearest(car.pos);
    const sp = car.speed;
    const Ld = clamp(9 + sp * 0.42, 11, 70);
    const s0 = cl[i0].s;
    let j = i0;
    while (j < cl.length - 1 && cl[j].s - s0 < Ld) j++;
    const tgt = cl[j].p;
    const local = qinvrot(car.q, sub(tgt, car.pos));
    const kmh = Math.abs(car.vf) * 3.6;
    const R = table(P.turnRadius, kmh);
    const Lh = Math.max(4, Math.hypot(local.x, local.z));
    let steer = clamp((-2 * local.x / (Lh * Lh)) * R * 1.15, -1, 1);
    // speed: look at heading change ahead
    const surf = SURF[cl[i0].surf] || SURF.road;
    let brake = false;
    const look = Math.max(40, sp * 1.6);
    const f0 = qrot(cl[i0].q, FWD);
    let k = i0;
    while (k < cl.length - 1 && cl[k].s - s0 < look) {
      k++;
      const a = cl[k - 1], b = cl[k];
      if (b.gap || a.gap) continue;
      const fa = qrot(a.q, FWD), fb = qrot(b.q, FWD);
      const ds = Math.max(0.5, b.s - a.s);
      const dh = Math.acos(clamp((fa.x * fb.x + fa.z * fb.z) / (Math.hypot(fa.x, fa.z) * Math.hypot(fb.x, fb.z) || 1), -1, 1));
      const curv = dh / ds;
      if (curv > 1e-4 && Math.hypot(fa.x, fa.z) > 0.7) {
        // banked road adds lateral support
        const bu = qrot(b.q, UP);
        const bank = Math.acos(clamp(bu.y / Math.hypot(bu.x, bu.y, bu.z), -1, 1));
        const sb = SURF[b.surf] || surf;
        const cap = (b.surf === 'ice' ? 40 : sb.grip) + P.gravity * Math.tan(Math.min(bank, 1.2)) * 1.2;
        let vmax = Math.sqrt(cap * (this.opts.aggr ?? 0.9) / curv);
        // the steering lock also limits how tight the car can turn at speed
        for (let kv = vmax * 3.6; kv > 40; kv -= 10) { if (table(P.turnRadius, kv) * 1.05 <= 1 / curv) { vmax = Math.min(vmax, kv / 3.6); break; } }
        if (sp > vmax * 1.06 && (b.s - s0) < sp * 1.2) brake = true;
      }
    }
    void f0; void dot;
    if (this.opts.noBrake || car.surfName === 'ice' || car.surfName === 'icewall') brake = false;
    // don't brake mid-corner at drift speed (the bot doesn't drift)
    if (brake && Math.abs(steer) > 0.3 && car.vf > P.driftMinSpeed) brake = false;
    if (car.grounded === 0) steer = 0; // no air steering (reactor yaw would spin the bot)
    if (car.surfName === 'ice') steer *= 0.35;
    if (car.surfName === 'icewall') steer *= 0.6;
    return { steer, gas: !brake, brake };
  }
}
