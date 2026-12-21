import { compileTrack } from './track.js';
import { Race, medals, fmtTime } from './race.js';
import { MAPS } from './maps.js';
import { View } from './render.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { Bot } from './bot.js';
import { P, SURF, DT, DEFAULTS, SURF_DEFAULTS } from './tuning.js';

const $ = (id) => document.getElementById(id);
const VERSION = 'v0.4';
for (const el of document.querySelectorAll('.ver')) el.textContent = VERSION;
const KEY = 'apexrush:v1';

// ---------- persistence
const store = (() => {
  let data = { best: {}, settings: {}, tuning: {} };
  try { data = { ...data, ...JSON.parse(localStorage.getItem(KEY) || '{}') }; } catch (_) {}
  return {
    data,
    save() { try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (_) {} },
  };
})();

const settings = Object.assign({
  mode: 'tilt', maxAngle: 24, deadzone: 0, invert: false, autoCal: true, curve: 1, sliderRange: 0.8,
  cam: 0, quality: 'high', volume: 0.7, sound: true, haptics: true, ghost: true,
}, store.data.settings);

function applyTuning() {
  Object.assign(P, JSON.parse(JSON.stringify(DEFAULTS)));
  for (const k in SURF) Object.assign(SURF[k], SURF_DEFAULTS[k]);
  const t = store.data.tuning || {};
  for (const k in t) {
    if (k.includes('.')) { const [s, f] = k.split('.'); if (SURF[s]) SURF[s][f] = t[k]; }
    else if (k in P) P[k] = t[k];
  }
}
applyTuning();

// ---------- core objects
const canvas = $('gl');
const view = new View(canvas);
const input = new Input();
const sound = new Sound();
input.settings = settings;
input.haptics = settings.haptics;
view.camMode = settings.cam;
view.setQuality(settings.quality);
sound.setVolume(settings.volume, settings.sound);

let mapIndex = 0, track = null, race = null, bot = null;
let screenName = 'title';
let paused = false;
let ghostRec = [], ghostBest = null;
let prev = null, acc = 0, last = performance.now();
let snapCam = true;
let attract = true; // bot drives behind the menus

function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  view.resize(w, h);
}
window.addEventListener('resize', resize); resize();

function show(name) {
  screenName = name;
  for (const s of document.querySelectorAll('section.screen')) s.hidden = s.id !== name;
  $('hud').hidden = name !== 'race' && name !== 'pause';
  document.body.dataset.screen = name;
}

function loadMap(i, forRace) {
  mapIndex = (i + MAPS.length) % MAPS.length;
  const def = MAPS[mapIndex];
  track = compileTrack(def);
  view.loadTrack(track, def.theme);
  // camera collision uses back-face-agnostic rays against the track
  view.raycast = (o, d, L) => track.world.raycastAny(o, d, L);
  race = new Race(track);
  bot = new Bot(track);
  attract = !forRace;
  const b = store.data.best[def.id];
  ghostBest = b?.ghost || null;
  prev = snap(race.car); snapCam = true;
}

function snap(car) {
  return { pos: { ...car.pos }, q: { ...car.q } };
}
function lerpState(a, car, t) {
  const b = car;
  let qx = b.q.x, qy = b.q.y, qz = b.q.z, qw = b.q.w;
  // shortest-path nlerp
  if (a.q.x * qx + a.q.y * qy + a.q.z * qz + a.q.w * qw < 0) { qx = -qx; qy = -qy; qz = -qz; qw = -qw; }
  const q = { x: a.q.x + (qx - a.q.x) * t, y: a.q.y + (qy - a.q.y) * t, z: a.q.z + (qz - a.q.z) * t, w: a.q.w + (qw - a.q.w) * t };
  const l = Math.hypot(q.x, q.y, q.z, q.w) || 1; q.x /= l; q.y /= l; q.z /= l; q.w /= l;
  return { pos: { x: a.pos.x + (b.pos.x - a.pos.x) * t, y: a.pos.y + (b.pos.y - a.pos.y) * t, z: a.pos.z + (b.pos.z - a.pos.z) * t }, q };
}

// ---------- race flow
function startRace(i) {
  sound.unlock();
  loadMap(i, true);
  restart();
  show('race');
  requestWake();
}
function restart() {
  race.restart();
  ghostRec = [];
  paused = false;
  prev = snap(race.car); snapCam = true;
  if (settings.autoCal && input.hasTilt) input.calibrate();
  $('split').textContent = ''; $('split').className = '';
  lastCount = null;
  updateCpCount();
}
function respawn() { if (!race) return; race.respawn(); prev = snap(race.car); snapCam = true; }

input.onAction = (a) => {
  if (screenName === 'race') {
    if (a === 'respawn') respawn();
    if (a === 'restart') restart();
    if (a === 'pause') pause();
    if (a === 'camera') cycleCam();
  } else if (screenName === 'pause' && a === 'pause') resume();
};
function cycleCam() { settings.cam = view.camMode = (view.camMode + 1) % 3; saveSettings(); }
function pause() { if (screenName !== 'race') return; paused = true; show('pause'); }
function resume() { paused = false; show('race'); last = performance.now(); acc = 0; }

document.addEventListener('visibilitychange', () => { if (document.hidden && screenName === 'race') pause(); });

let lastCount = null;
function handleEvents() {
  for (const e of race.events.splice(0)) {
    if (e.type === 'go') sound.countdown(true);
    else if (e.type === 'cp') {
      const def = MAPS[mapIndex];
      const best = store.data.best[def.id];
      const ref = best?.splits?.[e.index];
      const el = $('split');
      if (ref != null) {
        const d = e.time - ref;
        el.textContent = (d <= 0 ? '−' : '+') + fmtTime(Math.abs(d));
        el.className = d <= 0 ? 'ahead' : 'behind';
        sound.checkpoint(d <= 0);
      } else { el.textContent = fmtTime(e.time); el.className = 'neutral'; sound.checkpoint(true); }
      el.classList.remove('pop'); void el.offsetWidth; el.classList.add('pop');
      updateCpCount();
      buzz(15);
    } else if (e.type === 'finish') finish(e.time);
    else if (e.type === 'pad') { sound.pad(); buzz(10); }
  }
}
function updateCpCount() { $('cpcount').textContent = `${race.cpHit.size}/${track.cpCount}`; }
function buzz(ms) { if (settings.haptics && navigator.vibrate) navigator.vibrate(ms); }

function finish(time) {
  const def = MAPS[mapIndex];
  const best = store.data.best[def.id];
  const record = !best || time < best.time;
  if (record) {
    store.data.best[def.id] = { time, splits: race.splits.slice(), ghost: ghostRec, date: Date.now() };
    store.save();
    ghostBest = ghostRec;
  }
  sound.finish(record);
  const md = medals(def.author || 60);
  const got = time <= md.author ? 'author' : time <= md.gold ? 'gold' : time <= md.silver ? 'silver' : time <= md.bronze ? 'bronze' : null;
  $('fTime').textContent = fmtTime(time);
  $('fBest').textContent = record ? (best ? `New best (−${fmtTime(best.time - time)})` : 'First finish') : `Best ${fmtTime(best.time)} (+${fmtTime(time - best.time)})`;
  $('fMedal').className = 'medal big ' + (got || 'none');
  $('fMedal').textContent = got ? got[0].toUpperCase() + got.slice(1) + ' medal' : 'No medal yet';
  $('fTargets').innerHTML = ['author', 'gold', 'silver', 'bronze'].map((m) => `<span class="medal ${m}">${m[0].toUpperCase() + m.slice(1)} ${fmtTime(md[m])}</span>`).join('');
  $('fRespawns').textContent = race.respawns ? `${race.respawns} respawn${race.respawns > 1 ? 's' : ''}` : 'Clean run';
  setTimeout(() => { if (race.state === 'finished') show('finish'); }, 900);
}

// ---------- main loop
let hudT = 0;
function frame(now) {
  requestAnimationFrame(frame);
  let dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  if (!race) { view.render(); return; }
  const running = screenName === 'race' && !paused;
  if (running || attract || screenName === 'finish') {
    acc += dt;
    let n = 0;
    while (acc >= DT && n < 12) {
      prev = snap(race.car);
      let inp;
      if (attract) {
        inp = bot.drive(race.car);
        if (bot.wantsRespawn(race.car, race.state === 'racing')) { race.respawn(); bot.badT = 0; bot.idx = Math.max(0, bot.idx - 60); prev = snap(race.car); snapCam = true; }
        if (race.state === 'finished' || race.time > 200) { race.restart(); bot.reset(); prev = snap(race.car); snapCam = true; }
      } else if (screenName === 'finish' || race.state === 'finished') inp = { steer: 0, gas: false, brake: true };
      else inp = input.state;
      race.car.lastGas = !!inp.gas;
      race.step(inp);
      if (!attract) {
        if (race.state === 'racing' && race.tick % 2 === 0) {
          const c = race.car;
          ghostRec.push([+c.pos.x.toFixed(2), +c.pos.y.toFixed(2), +c.pos.z.toFixed(2), +c.q.x.toFixed(4), +c.q.y.toFixed(4), +c.q.z.toFixed(4), +c.q.w.toFixed(4)]);
        }
        handleEvents();
        if (race.car.impact > 4) { sound.impact(race.car.impact); if (race.car.impact > 8) buzz(25); }
      } else race.events.length = 0;
      acc -= DT; n++;
    }
    if (n >= 12) acc = 0;
  }
  const alpha = Math.min(1, acc / DT);
  const pose = lerpState(prev, race.car, alpha);
  view.updateCar(pose, dt, race.car);
  view.updateCamera(pose, race.car, dt, snapCam);
  snapCam = false;
  // ghost
  if (!attract && settings.ghost && ghostBest && race.state !== 'countdown') {
    const f = race.time * 50, i = Math.floor(f);
    const a = ghostBest[i], b = ghostBest[i + 1] || a;
    if (a) {
      const t = f - i;
      view.updateGhost(a.map((v, k) => v + (b[k] - v) * t));
    } else view.updateGhost(null);
  } else view.updateGhost(null);
  sound.update(race.car, running);
  view.render();
  // HUD
  if (screenName === 'race' || screenName === 'pause') {
    hudT += dt;
    $('time').textContent = fmtTime(race.state === 'finished' ? race.finishTime : race.time);
    const kmh = Math.round(race.car.speed * 3.6);
    $('speed').textContent = kmh;
    $('gear').textContent = race.car.vf < -0.5 ? 'R' : race.car.gear;
    const cd = race.countdown;
    const count = race.state === 'countdown' ? (cd > 1 ? '3' : cd > 0.5 ? '2' : '1') : (race.time < 0.6 ? 'GO' : '');
    if (count !== lastCount) {
      $('count').textContent = count; lastCount = count;
      $('count').classList.remove('pop'); void $('count').offsetWidth; $('count').classList.add('pop');
      if (count && count !== 'GO') sound.countdown(false);
    }
    const E = race.car.effects;
    const fx = [];
    if (E.engineoff) fx.push(['Engine off', 'fx-orange']);
    if (E.nosteer) fx.push(['No steering', 'fx-purple']);
    if (E.nobrake) fx.push(['No brakes', 'fx-orange']);
    if (E.fragile) fx.push([race.car.broken ? 'Broken' : 'Fragile', 'fx-cyan']);
    if (E.slowmo) fx.push(['Slow-mo', 'fx-blue']);
    if (E.cruise != null) fx.push([`Cruise ${Math.round(E.cruise * 3.6)}`, 'fx-teal']);
    if (race.car.reactorT > 0) fx.push([`Reactor ${race.car.reactorT.toFixed(1)}`, 'fx-green']);
    if (race.car.drift) fx.push(['Drift', 'fx-white']);
    const html = fx.map(([t, c]) => `<span class="${c}">${t}</span>`).join('');
    if (html !== $('effects')._h) { $('effects').innerHTML = html; $('effects')._h = html; }
    if (settings.mode === 'tilt' && input.hasTilt) {
      const s = input.steer;
      $('tiltbar').style.transform = `translateX(${(s * 50).toFixed(1)}%)`;
    }
    const noTilt = settings.mode === 'tilt' && !input.hasTilt && race.tick > 150 && matchMedia('(pointer: coarse)').matches;
    $('notilt').hidden = !noTilt;
    if (noTilt) $('notiltDiag').textContent = input.diag;
  }
}

// ---------- UI wiring
function renderMenu() {
  const list = $('maps');
  list.innerHTML = MAPS.map((m, i) => {
    const b = store.data.best[m.id];
    const md = medals(m.author || 60);
    const got = b ? (b.time <= md.author ? 'author' : b.time <= md.gold ? 'gold' : b.time <= md.silver ? 'silver' : b.time <= md.bronze ? 'bronze' : 'none') : 'none';
    return `<button class="card t-${m.theme}" data-i="${i}">
      <span class="num">${i + 1}</span>
      <span class="name">${esc(m.name)}</span>
      <span class="blurb">${esc(m.blurb)}</span>
      <span class="row"><span class="medal ${got}">${got === 'none' ? '—' : got[0].toUpperCase() + got.slice(1)}</span><span class="pb">${b ? fmtTime(b.time) : 'No time'}</span></span>
    </button>`;
  }).join('');
}
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

$('maps').addEventListener('click', (e) => {
  const c = e.target.closest('.card'); if (!c) return;
  startRace(+c.dataset.i);
});

$('bStart').addEventListener('click', async () => {
  sound.unlock();
  const r = await input.enableTilt();
  tiltResult = r;
  updateTiltStatus();
  goFullscreen();
  renderMenu();
  show('menu');
});

// tell the player whether tilt data is actually arriving (not just whether we asked for it)
let tiltResult = null;
function updateTiltStatus() {
  const el = $('tiltStatus'); if (!el) return;
  if (settings.mode !== 'tilt') { el.textContent = settings.mode === 'slider' ? 'Slider steering' : 'Touch-button steering'; return; }
  if (input.hasTilt) el.textContent = `Tilt working (${input.source})`;
  else if (tiltResult === 'denied') el.textContent = 'Tilt blocked: allow Motion & Orientation access, or switch to touch buttons in Settings';
  else if (tiltResult === 'unsupported') el.textContent = 'This browser has no tilt sensor access: use touch buttons in Settings';
  else el.textContent = 'Waiting for tilt data… if this stays, check Chrome site settings → Motion sensors';
}
setInterval(() => { if (screenName === 'menu') updateTiltStatus(); }, 500);

function goFullscreen() {
  const el = document.documentElement;
  if (!document.fullscreenElement && el.requestFullscreen && matchMedia('(pointer: coarse)').matches) {
    el.requestFullscreen({ navigationUI: 'hide' }).then(() => screen.orientation?.lock?.('landscape').catch(() => {})).catch(() => {});
  }
}
let wake = null;
async function requestWake() { try { wake = await navigator.wakeLock?.request('screen'); } catch (_) {} }

$('bRespawn').addEventListener('pointerdown', (e) => { e.preventDefault(); respawn(); });
$('bRestart').addEventListener('pointerdown', (e) => { e.preventDefault(); restart(); });
$('bPause').addEventListener('pointerdown', (e) => { e.preventDefault(); pause(); });
$('bCam').addEventListener('pointerdown', (e) => { e.preventDefault(); cycleCam(); });
$('pResume').addEventListener('click', resume);
$('pRestart').addEventListener('click', () => { restart(); resume(); });
$('pSettings').addEventListener('click', () => openSettings('pause'));
$('pMenu').addEventListener('click', () => toMenu());
$('fRetry').addEventListener('click', () => { restart(); show('race'); });
$('fNext').addEventListener('click', () => startRace(mapIndex + 1));
$('fMenu').addEventListener('click', () => toMenu());
$('mSettings').addEventListener('click', () => openSettings('menu'));
function toMenu() { loadMap(mapIndex, false); renderMenu(); show('menu'); }

input.bindZones($('hud'));

// ---------- settings screen
let settingsReturn = 'menu';
const TUNE = [
  ['gravity', 'Gravity', 6, 20, 0.1], ['steerRate', 'Steer response (/s)', 4, 40, 1], ['yawGain', 'Yaw grip (/s)', 5, 50, 1],
  ['turnDrag', 'Turn speed loss', 0, 0.2, 0.005], ['brakeDecel', 'Brake (m/s²)', 8, 50, 1], ['shiftCut', 'Shift cut (s)', 0, 0.4, 0.01],
  ['driftMinSpeed', 'Drift min speed (m/s)', 10, 80, 1], ['driftAngleMax', 'Drift max angle (°)', 20, 85, 1], ['driftLatAcc', 'Drift bite (m/s²)', 20, 160, 1],
  ['driftDragAngle', 'Drift speed loss', 0, 60, 1], ['downK', 'Downforce coef', 0, 0.008, 0.0001], ['airBrakeDamp', 'Air brake', 0, 20, 0.5],
  ['turboAccel', 'Yellow turbo (m/s²)', 0, 120, 1], ['turbo2Accel', 'Red turbo (m/s²)', 0, 200, 1], ['wallFriction', 'Wall friction', 0, 1, 0.01],
  ['road.grip', 'Tarmac grip', 20, 200, 1], ['dirt.grip', 'Dirt grip', 5, 100, 1], ['dirt.slideBoost', 'Dirt sweet-spot boost', 0, 10, 0.1],
  ['grass.grip', 'Grass grip', 5, 100, 1], ['ice.grip', 'Ice grip', 0.5, 30, 0.5], ['ice.slideDrag', 'Ice slide loss', 0, 30, 0.5],
  ['plastic.grip', 'Plastic grip', 10, 120, 1],
];
function getTune(k) { if (k.includes('.')) { const [s, f] = k.split('.'); return SURF[s][f]; } return P[k]; }
function openSettings(from) {
  settingsReturn = from;
  $('sMode').value = settings.mode; $('sMax').value = settings.maxAngle; $('sDead').value = settings.deadzone; $('sRange').value = settings.sliderRange;
  $('sInvert').checked = settings.invert; $('sAuto').checked = settings.autoCal; $('sCam').value = settings.cam;
  $('sQuality').value = settings.quality; $('sVol').value = settings.volume; $('sSound').checked = settings.sound;
  $('sHaptics').checked = settings.haptics; $('sGhost').checked = settings.ghost;
  syncLabels();
  $('tune').innerHTML = TUNE.map(([k, label, min, max, step]) => `<label class="tune"><span>${label}</span><input type="range" id="t_${k}" data-k="${k}" min="${min}" max="${max}" step="${step}" value="${getTune(k)}"><output>${(+getTune(k)).toFixed(step < 0.01 ? 4 : step < 1 ? 2 : 0)}</output></label>`).join('');
  show('settings');
}
function syncLabels() {
  $('oMax').textContent = settings.maxAngle + '°'; $('oDead').textContent = settings.deadzone + '°';
  $('oRange').textContent = Math.round(settings.sliderRange * 100) + '%';
  $('oVol').textContent = Math.round(settings.volume * 100) + '%';
}
function saveSettings() {
  store.data.settings = settings; store.save();
  input.settings = settings; input.haptics = settings.haptics;
}
$('settings').addEventListener('input', (e) => {
  const t = e.target;
  if (t.dataset.k) {
    const k = t.dataset.k, v = +t.value;
    store.data.tuning[k] = v; store.save(); applyTuning();
    t.nextElementSibling.textContent = v.toFixed(t.step < 0.01 ? 4 : t.step < 1 ? 2 : 0);
    return;
  }
  settings.mode = $('sMode').value; settings.maxAngle = +$('sMax').value; settings.deadzone = +$('sDead').value; settings.sliderRange = +$('sRange').value;
  settings.invert = $('sInvert').checked; settings.autoCal = $('sAuto').checked; settings.cam = +$('sCam').value;
  settings.quality = $('sQuality').value; settings.volume = +$('sVol').value; settings.sound = $('sSound').checked;
  settings.haptics = $('sHaptics').checked; settings.ghost = $('sGhost').checked;
  view.camMode = settings.cam; view.setQuality(settings.quality); sound.setVolume(settings.volume, settings.sound);
  document.body.dataset.mode = settings.mode;
  syncLabels(); saveSettings();
});
$('sCal').addEventListener('click', () => { input.calibrate(); $('sCal').textContent = 'Calibrated'; setTimeout(() => ($('sCal').textContent = 'Calibrate now'), 1200); });
$('sTilt').addEventListener('click', async () => { const r = await input.enableTilt(); $('sTilt').textContent = r === 'granted' ? 'Tilt enabled' : 'Tilt not available'; });
$('sResetTune').addEventListener('click', () => { store.data.tuning = {}; store.save(); applyTuning(); openSettings(settingsReturn); });
$('sBack').addEventListener('click', () => { if (settingsReturn === 'pause') show('pause'); else { renderMenu(); show('menu'); } });
$('sClear').addEventListener('click', () => {
  const b = $('sClear');
  if (b.dataset.armed) { store.data.best = {}; store.save(); ghostBest = null; b.textContent = 'Times cleared'; delete b.dataset.armed; }
  else { b.dataset.armed = '1'; b.textContent = 'Tap again to clear all times'; }
});
// live tilt meter in settings
setInterval(() => {
  if (screenName !== 'settings') return;
  const s = input.steer;
  $('sMeter').style.transform = `translateX(${(s * 50).toFixed(1)}%)`;
  $('sRaw').textContent = (input.hasTilt ? `${(input.tiltAngle - input.neutral).toFixed(1)}° → steer ${s.toFixed(2)}` : 'No tilt data yet') + ` · ${input.diag}`;
}, 50);

document.body.dataset.mode = settings.mode;

// boot: attract mode behind the title
loadMap(0, false);
show('title');
requestAnimationFrame(frame);

// service worker for offline play (only on http(s), not file://)
if ('serviceWorker' in navigator && location.protocol.startsWith('http') && !location.hostname.match(/^(localhost|127\.)/)) {
  navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' }).then((r) => r.update?.()).catch(() => {});
}
window.__apex = { get race() { return race; }, get track() { return track; }, view, input, P, SURF, startRace, MAPS, demo: (i) => loadMap(i, false) };
