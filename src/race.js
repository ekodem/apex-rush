// Race logic: countdown, timer, checkpoints, finish, respawn, pads/effects.
import { v3, add, sub, scale, qrot, FWD, UP } from './math.js';
import { toLocal } from './track.js';
import { Car } from './car.js';
import { P, DT } from './tuning.js';

export const PAD_TYPES = ['turbo', 'turbo2', 'reactor', 'reactorUp', 'reactorDown', 'engineoff', 'nosteer', 'nobrake', 'fragile', 'slowmo', 'cruise', 'reset'];
const COUNTDOWN = 1.5; // seconds before the clock starts

export class Race {
  constructor(track) {
    this.track = track;
    this.car = new Car(track.world);
    this.startItem = track.items.find((i) => i.type === 'start');
    this.restart();
  }

  spawnFrame(item) {
    // spawn a few metres behind gate centre, on the road surface
    const back = item.type === 'start' ? -8 : 0;
    return { p: add(item.p, scale(qrot(item.q, FWD), back)), q: item.q };
  }

  restart() {
    this.tick = 0;           // physics ticks since spawn (incl. countdown)
    this.time = 0;           // race time (s), runs after countdown
    this.state = 'countdown';
    this.cpHit = new Set();
    this.splits = [];        // times at each checkpoint crossing
    this.lastCp = null;      // {item, effects, time}
    this.finishTime = null;
    this.respawns = 0;
    this.inPad = new Set();
    this.events = [];
    this.car.reset(this.spawnFrame(this.startItem));
  }

  respawn() {
    if (this.state === 'finished') return;
    if (!this.lastCp) { this.restart(); return; }
    this.respawns++;
    const snap = this.lastCp.effects;
    this.car.reset(this.spawnFrame(this.lastCp.item), snap);
    this.inPad = new Set();
    this.events.push({ type: 'respawn' });
  }

  get countdown() { return Math.max(0, COUNTDOWN - this.tick * DT); }

  // Advance one physics tick. input = {steer, gas, brake}
  step(input) {
    const car = this.car;
    this.tick++;
    if (this.state === 'countdown') {
      // hold the car in place, let suspension settle
      car.step({ steer: input.steer, gas: false, brake: true }, DT);
      car.vel = v3(0, Math.min(0, car.vel.y), 0);
      if (this.tick * DT >= COUNTDOWN) { this.state = 'racing'; this.events.push({ type: 'go' }); }
      return;
    }
    const scaleT = car.effects.slowmo ? P.slowmoScale : 1;
    car.step(input, DT * scaleT);
    if (this.state === 'racing') this.time += DT;
    this.checkItems();
    if (car.pos.y < -30) this.respawn();
  }

  checkItems() {
    const car = this.car;
    for (const it of this.track.items) {
      const l = toLocal(it, car.pos);
      const lp = toLocal(it, car.prevPos);
      const inWidth = Math.abs(l.x) < it.W + 1.5 && l.y > -2 && l.y < 9;
      if (it.type === 'cp' || it.type === 'finish') {
        if (this.state !== 'racing' || !inWidth || !(lp.z < 0 && l.z >= 0)) continue;
        // sub-tick interpolation of crossing time
        const frac = lp.z === l.z ? 1 : (-lp.z) / (l.z - lp.z);
        const t = this.time - DT * (1 - frac);
        if (it.type === 'cp') {
          if (this.cpHit.has(it)) { this.lastCp = { item: it, effects: this.snapEffects(), time: t }; continue; }
          this.cpHit.add(it);
          this.splits.push(t);
          this.lastCp = { item: it, effects: this.snapEffects(), time: t };
          this.events.push({ type: 'cp', time: t, index: this.splits.length - 1 });
        } else if (this.cpHit.size >= this.track.cpCount) {
          this.finishTime = Math.round(t * 1000) / 1000;
          this.state = 'finished';
          this.events.push({ type: 'finish', time: this.finishTime });
        }
      } else if (PAD_TYPES.includes(it.type)) {
        const inside = inWidth && Math.abs(l.x) < it.W * 0.8 && l.y < 3 && Math.abs(l.z) < it.len / 2;
        if (inside && !this.inPad.has(it)) { this.inPad.add(it); this.applyPad(it.type); }
        else if (!inside) this.inPad.delete(it);
      }
    }
  }

  snapEffects() { return { ...this.car.effects, broken: this.car.broken }; }

  applyPad(type) {
    const car = this.car, E = car.effects;
    this.events.push({ type: 'pad', pad: type });
    switch (type) {
      case 'turbo': car.boostT = car.boostTotal = P.turboTime; car.boostA = P.turboAccel; break;
      case 'turbo2': car.boostT = car.boostTotal = P.turbo2Time; car.boostA = P.turbo2Accel; break;
      case 'reactor': case 'reactorUp': case 'reactorDown': car.reactorT = P.reactorTime; car.reactorType = type; break;
      case 'engineoff': E.engineoff = true; break;
      case 'nosteer': E.nosteer = true; break;
      case 'nobrake': E.nobrake = true; break;
      case 'fragile': E.fragile = true; break;
      case 'slowmo': E.slowmo = true; break;
      case 'cruise': E.cruise = Math.max(5, car.speed); break;
      case 'reset':
        Object.assign(E, { engineoff: false, nosteer: false, nobrake: false, fragile: false, slowmo: false, cruise: null });
        car.broken = false; car.reactorT = 0; break;
    }
  }
}

// medal thresholds from an author time (genre convention: gold 6%, silver 20%, bronze 50% slower)
export function medals(author) {
  const up = (t) => Math.ceil(t * 10) / 10;
  return { author, gold: up(author * 1.06), silver: up(author * 1.2), bronze: up(author * 1.5) };
}

export function fmtTime(t) {
  if (t == null) return '--:--.---';
  const neg = t < 0; t = Math.abs(t);
  const m = Math.floor(t / 60), s = t - m * 60;
  return (neg ? '-' : '') + (m > 0 ? m + ':' + s.toFixed(3).padStart(6, '0') : s.toFixed(3));
}
