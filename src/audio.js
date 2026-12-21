// Synthesized audio (no samples): engine, wind, skid, boost, chimes, impacts.
export class Sound {
  constructor() { this.ctx = null; this.vol = 0.7; this.on = true; }

  // must be called from a user gesture
  unlock() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.gain.value = this.on ? this.vol : 0; this.master.connect(c.destination);
    // engine: two detuned saws + square through a lowpass
    this.engGain = c.createGain(); this.engGain.gain.value = 0;
    this.engFilter = c.createBiquadFilter(); this.engFilter.type = 'lowpass'; this.engFilter.frequency.value = 900; this.engFilter.Q.value = 4;
    this.engFilter.connect(this.engGain); this.engGain.connect(this.master);
    this.oscs = [['sawtooth', 1], ['sawtooth', 1.007], ['square', 0.5]].map(([t, m]) => {
      const o = c.createOscillator(); o.type = t; o.frequency.value = 60; const g = c.createGain(); g.gain.value = t === 'square' ? 0.25 : 0.4;
      o.connect(g); g.connect(this.engFilter); o.start(); return { o, m };
    });
    // noise source for wind + skids
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const mkNoise = (type, f, q) => {
      const s = c.createBufferSource(); s.buffer = buf; s.loop = true;
      const fl = c.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
      const g = c.createGain(); g.gain.value = 0; s.connect(fl); fl.connect(g); g.connect(this.master); s.start();
      return { g, fl };
    };
    this.wind = mkNoise('bandpass', 600, 0.6);
    this.skid = mkNoise('bandpass', 1800, 3);
    this.boost = mkNoise('lowpass', 500, 1);
  }

  setVolume(v, on = this.on) {
    this.vol = v; this.on = on;
    if (this.master) this.master.gain.setTargetAtTime(on ? v : 0, this.ctx.currentTime, 0.05);
  }

  update(car, running) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const kmh = car.speed * 3.6;
    // fake rpm within the current gear band
    const bands = [0, 102, 162, 235, 342, 1000];
    const g = Math.max(1, Math.min(5, car.gear));
    const lo = bands[g - 1], hi = g === 5 ? 700 : bands[g];
    const frac = Math.max(0, Math.min(1.1, (kmh - lo) / (hi - lo)));
    const rpm = 0.25 + 0.75 * frac;
    const f = 55 + rpm * 150 + g * 6;
    for (const { o, m } of this.oscs) o.frequency.setTargetAtTime(f * m, t, 0.03);
    const gas = car.lastGas ? 1 : 0.5;
    this.engFilter.frequency.setTargetAtTime(500 + rpm * 1800 * gas, t, 0.05);
    this.engGain.gain.setTargetAtTime(running && !car.effects.engineoff ? 0.16 + 0.1 * gas : 0.02, t, 0.05);
    this.wind.g.gain.setTargetAtTime(Math.min(0.25, kmh / 2500), t, 0.1);
    this.wind.fl.frequency.setTargetAtTime(400 + kmh, t, 0.1);
    const slide = (Math.abs(car.slip) > 0.12 || car.drift) && car.grounded >= 2 && car.speed > 8;
    this.skid.g.gain.setTargetAtTime(slide ? (car.surfName === 'road' || car.surfName === 'wall' ? 0.18 : 0.08) : 0, t, 0.04);
    this.skid.fl.frequency.setTargetAtTime(car.surfName === 'road' ? 1900 : 700, t, 0.05);
    this.boost.g.gain.setTargetAtTime(car.boostT > 0 || car.reactorT > 0 ? 0.35 : 0, t, 0.05);
  }

  tone(freqs, dur = 0.12, type = 'sine', vol = 0.25, gap = 0.08) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime;
    freqs.forEach((f, i) => {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type; o.frequency.value = f;
      const st = t0 + i * gap;
      g.gain.setValueAtTime(0, st); g.gain.linearRampToValueAtTime(vol, st + 0.01); g.gain.exponentialRampToValueAtTime(0.001, st + dur);
      o.connect(g); g.connect(this.master); o.start(st); o.stop(st + dur + 0.05);
    });
  }
  checkpoint(ahead) { this.tone(ahead ? [880, 1320] : [660, 990], 0.18, 'triangle', 0.22, 0.07); }
  countdown(go) { this.tone(go ? [1046] : [523], go ? 0.4 : 0.15, 'square', 0.12); }
  finish(record) { this.tone(record ? [523, 659, 784, 1046, 1318] : [523, 659, 784], 0.3, 'triangle', 0.22, 0.09); }
  pad() { this.tone([300, 600], 0.2, 'sawtooth', 0.08, 0.04); }
  impact(v) {
    if (!this.ctx || v < 3) return;
    const t0 = this.ctx.currentTime, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = 'square'; o.frequency.setValueAtTime(140, t0); o.frequency.exponentialRampToValueAtTime(40, t0 + 0.15);
    g.gain.setValueAtTime(Math.min(0.4, v / 40), t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + 0.2);
    o.connect(g); g.connect(this.master); o.start(t0); o.stop(t0 + 0.25);
  }
}
