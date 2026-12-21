import { compileTrack } from '../src/track.js';
import { Race } from '../src/race.js';
import { qrot, FWD } from '../src/math.js';
// big flat pad: use 'open' profile, wide
function pad(surface) { return compileTrack({ start: { p: [0, 0.3, 0] }, pieces: [['start', 40, { surface, width: 300, profile: 'open' }], ['straight', 600, { surface, width: 300, profile: 'open' }]] }); }
function runUp(race, kmh) { while (race.state === 'countdown') race.step({}); let i = 0; while (race.car.kmh < kmh && i++ < 6000) race.step({ steer: 0, gas: true }); }
function heading(c) { const f = qrot(c.q, FWD); return Math.atan2(f.x, f.z); }
export function turnTest(surface, kmh, mode, secs = 2) {
  const race = new Race(pad(surface)); runUp(race, kmh);
  const c = race.car; const v0 = c.kmh; const h0 = heading(c);
  let maxSlip = 0, drifted = false;
  for (let i = 0; i < secs * 100; i++) {
    const brake = mode === 'drift' && i < 6;
    race.step({ steer: 1, gas: !brake, brake });
    maxSlip = Math.max(maxSlip, Math.abs(c.slip)); if (c.drift) drifted = true;
  }
  const dh = Math.abs(heading(c) - h0) * 180 / Math.PI;
  return `${surface.padEnd(7)} ${mode.padEnd(5)} @${kmh}: ${v0.toFixed(0)}->${c.kmh.toFixed(0)} km/h in ${secs}s, turned ${dh.toFixed(0)}deg, max slip ${(maxSlip*57.3).toFixed(0)}deg${drifted?' (drift)':''}`;
}
for (const k of [100, 200, 300]) { console.log(turnTest('road', k, 'grip')); console.log(turnTest('road', k, 'drift')); }
for (const s of ['dirt', 'grass', 'ice', 'plastic']) console.log(turnTest(s, 150, 'grip'));
// top speed per surface after 25s of gas
for (const s of ['road', 'dirt', 'grass', 'ice', 'plastic', 'penalty']) {
  const race = new Race(pad(s)); while (race.state === 'countdown') race.step({});
  for (let i = 0; i < 2500; i++) race.step({ steer: 0, gas: true });
  console.log(`${s} 25s straight: ${race.car.kmh.toFixed(0)} km/h`);
}
