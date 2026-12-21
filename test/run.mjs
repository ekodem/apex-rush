// npm test: physics targets, determinism, and "the bot can finish every map".
import { compileTrack, toLocal } from '../src/track.js';
import { Race } from '../src/race.js';
import { Bot } from '../src/bot.js';
import { MAPS } from '../src/maps.js';
import { P } from '../src/tuning.js';

let fails = 0;
const ok = (cond, msg) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${msg}`); if (!cond) fails++; };

// 1. flat-road acceleration, gear bands, top speed cap
{
  const T = compileTrack({ start: { p: [0, 0.3, 0] }, pieces: [['start', 40], ['straight', 4000], ['finish']] });
  const r = new Race(T);
  while (r.state === 'countdown') r.step({});
  const shifts = []; let g = 1, t100 = null, t200 = null;
  for (let i = 0; i < 3000; i++) {
    r.step({ steer: 0, gas: true });
    const k = r.car.kmh;
    if (r.car.gear !== g) { shifts.push(Math.round(k)); g = r.car.gear; }
    if (t100 == null && k >= 100) t100 = r.time;
    if (t200 == null && k >= 200) t200 = r.time;
  }
  ok(JSON.stringify(shifts) === JSON.stringify([102, 162, 235, 342]), `gear shifts at ${shifts.join('/')} km/h (doc: 102/162/235/342)`);
  ok(t100 > 1.5 && t100 < 2.5, `0-100 km/h in ${t100.toFixed(2)} s`);
  ok(t200 > 4 && t200 < 6.5, `0-200 km/h in ${t200.toFixed(2)} s`);
}
// 2. determinism: same inputs -> identical result
{
  const run = () => {
    const T = compileTrack(MAPS[0]); const r = new Race(T); const b = new Bot(T);
    for (let i = 0; i < 1500; i++) r.step(b.drive(r.car));
    return [r.car.pos.x, r.car.pos.y, r.car.pos.z, r.car.vel.x].join(',');
  };
  ok(run() === run(), 'deterministic replay of 15 s of driving');
}
// 3. drift: brake + steer above 180 km/h starts a drift; it turns tighter but costs speed
{
  const pad = () => compileTrack({ start: { p: [0, 0.3, 0] }, pieces: [['start', 40, { width: 300, profile: 'open' }], ['straight', 900, { width: 300, profile: 'open' }]] });
  const go = (drift) => {
    const r = new Race(pad()); while (r.state === 'countdown') r.step({});
    while (r.car.kmh < 300) r.step({ gas: true });
    let d = false; const v0 = r.car.kmh;
    for (let i = 0; i < 150; i++) { const br = drift && i < 6; r.step({ steer: 1, gas: !br, brake: br }); if (r.car.drift) d = true; }
    return { d, loss: v0 - r.car.kmh };
  };
  const a = go(false), b = go(true);
  ok(!a.d && b.d, 'drift starts only on brake + steer above 180 km/h');
  ok(b.loss > a.loss, `full drift scrubs more speed (${b.loss.toFixed(0)} vs ${a.loss.toFixed(0)} km/h)`);
}
// 4. every map finishes with the bot
for (const m of MAPS) {
  const T = compileTrack(m); const r = new Race(T); const b = new Bot(T);
  let grace = 0;
  for (let i = 0; i < 20000 && r.state !== 'finished'; i++) {
    r.step(b.drive(r.car));
    if (b.wantsRespawn(r.car, r.state === 'racing')) {
      r.respawn(); b.badT = 0;
      let bi = 0, bd = 1e18; T.centerline.forEach((c, k) => { const d = (c.p.x - r.car.pos.x) ** 2 + (c.p.y - r.car.pos.y) ** 2 + (c.p.z - r.car.pos.z) ** 2; if (d < bd) { bd = d; bi = k; } }); b.idx = bi;
    }
    if (r.respawns > 3) break;
  }
  ok(r.state === 'finished', `${m.name}: bot ${r.state === 'finished' ? 'finished in ' + r.finishTime.toFixed(2) + ' s' : 'did NOT finish'} (respawns ${r.respawns}, author ${m.author})`);
}
console.log(fails ? `\n${fails} failing` : '\nall passing');
process.exit(fails ? 1 : 0);
