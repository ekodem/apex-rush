// Input: tilt steering (iOS + Android), thumb pedals, keyboard.
// Tilt is read raw from each sensor event with no smoothing; the physics tick reads the
// newest value, so the only latency is the sensor's own event rate.
//
// Two sensor sources, whichever delivers data:
//  - deviceorientation (fused gyro + accelerometer): preferred
//  - devicemotion accelerationIncludingGravity: fallback for phones/browsers that don't
//    send orientation events (e.g. no gyroscope, or orientation blocked)

export class Input {
  constructor() {
    this.settings = { mode: 'tilt', maxAngle: 24, deadzone: 0, invert: false, curve: 1 };
    this.tiltAngle = 0;     // raw roll angle (deg), + = right edge down
    this.neutral = 0;
    this.hasTilt = false;
    this.tiltEvents = 0; this.orientEvents = 0; this.motionEvents = 0; this.nullEvents = 0;
    this.source = 'none';
    this.lastOrient = 0;
    this.motionSign = 1;
    this.gas = false; this.brake = false;
    this.touchLeft = false; this.touchRight = false; // button steering mode
    this.sliderSteer = 0; this.sliderId = null;      // slider steering mode
    this.keys = new Set();
    this.onAction = () => {};
    this._pointers = new Map();
    this._orient = (e) => this.handleOrientation(e);
    this._motion = (e) => this.handleMotion(e);
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => { this.keys.clear(); this._pointers.clear(); this.sliderId = null; this.sliderSteer = 0; this.drawSlider(0); this.syncPointers(); });
    // Android needs no permission: listen straight away
    if (window.DeviceOrientationEvent && typeof DeviceOrientationEvent.requestPermission !== 'function') this.listen();
  }

  listen() {
    window.removeEventListener('deviceorientation', this._orient);
    window.removeEventListener('devicemotion', this._motion);
    window.addEventListener('deviceorientation', this._orient);
    window.addEventListener('devicemotion', this._motion);
  }

  // Must be called from a user gesture (tap). Returns 'granted' | 'denied' | 'unsupported'.
  async enableTilt() {
    try {
      if (!window.DeviceOrientationEvent && !window.DeviceMotionEvent) return 'unsupported';
      const DOE = window.DeviceOrientationEvent, DME = window.DeviceMotionEvent;
      if (DOE && typeof DOE.requestPermission === 'function') {
        const r = await DOE.requestPermission();
        if (r !== 'granted') return 'denied';
        if (DME && typeof DME.requestPermission === 'function') { try { await DME.requestPermission(); } catch (_) {} }
      }
      this.listen();
      return 'granted';
    } catch (err) {
      return 'denied';
    }
  }

  // Screen rotation in degrees. Falls back to the gravity direction when the API and the
  // page layout disagree (some browsers report 0 while the page is landscape).
  screenAngle(ux) {
    const so = screen.orientation;
    let a = so && typeof so.angle === 'number' ? so.angle : typeof window.orientation === 'number' ? window.orientation : 0;
    a = ((a % 360) + 360) % 360;
    const landscapeLayout = window.innerWidth > window.innerHeight;
    if (landscapeLayout && (a === 0 || a === 180)) a = ux >= 0 ? 90 : 270;
    if (!landscapeLayout && (a === 90 || a === 270)) a = 0;
    return a;
  }

  // up: world-up in device coordinates (x right, y top, z out of screen)
  setFromUp(ux, uy, uz) {
    const D = Math.PI / 180;
    const t = this.screenAngle(ux) * D;
    const sx = ux * Math.cos(t) - uy * Math.sin(t);
    const sy = ux * Math.sin(t) + uy * Math.cos(t);
    // steering-wheel roll about the screen normal; falls back to lateral tilt when the phone is flat
    const wheel = Math.atan2(-sx, sy);
    const lateral = Math.asin(Math.max(-1, Math.min(1, -sx)));
    const w = Math.max(0, Math.min(1, (sy - 0.2) / 0.25));
    this.tiltAngle = (w * wheel + (1 - w) * lateral) / D;
    this.hasTilt = true; this.tiltEvents++;
    this.screenUp = sy;
    void uz;
  }

  handleOrientation(e) {
    if (e.beta == null || e.gamma == null) { this.nullEvents++; return; }
    this.orientEvents++; this.lastOrient = performance.now(); this.source = 'orientation';
    const D = Math.PI / 180;
    const b = e.beta * D, g = e.gamma * D;
    this.setFromUp(-Math.cos(b) * Math.sin(g), Math.sin(b), Math.cos(b) * Math.cos(g));
  }

  handleMotion(e) {
    const a = e.accelerationIncludingGravity;
    if (!a || a.x == null || a.y == null || a.z == null) { this.nullEvents++; return; }
    this.motionEvents++;
    // orientation data is better when it's flowing; use motion only as a fallback
    if (performance.now() - this.lastOrient < 400) return;
    const l = Math.hypot(a.x, a.y, a.z);
    if (l < 1) return;
    // spec: reading points up at rest. Some browsers invert it; held in landscape the
    // screen's up axis must point roughly up, so flip when it consistently doesn't.
    let ux = a.x / l * this.motionSign, uy = a.y / l * this.motionSign, uz = a.z / l * this.motionSign;
    this.source = 'motion';
    this.setFromUp(ux, uy, uz);
    if (this.screenUp < -0.5) {
      this._neg = (this._neg || 0) + 1;
      if (this._neg > 20) { this.motionSign *= -1; this._neg = 0; }
    } else this._neg = 0;
  }

  calibrate() { this.neutral = this.tiltAngle; }

  get diag() {
    return `source ${this.source} · orientation ${this.orientEvents} · motion ${this.motionEvents} · empty ${this.nullEvents} · screen ${this.screenAngle(1)}°`;
  }

  get steer() {
    const s = this.settings;
    let v = 0;
    if (s.mode === 'tilt' && this.hasTilt) {
      let a = this.tiltAngle - this.neutral;
      if (a > 180) a -= 360; if (a < -180) a += 360;
      const dz = s.deadzone || 0;
      a = Math.abs(a) <= dz ? 0 : Math.sign(a) * (Math.abs(a) - dz);
      v = Math.max(-1, Math.min(1, a / Math.max(4, (s.maxAngle ?? 24) - dz)));
      const curve = s.curve ?? 1;
      if (curve !== 1) v = Math.sign(v) * Math.abs(v) ** curve;
      if (s.invert) v = -v;
    } else if (s.mode === 'buttons') {
      v = (this.touchRight ? 1 : 0) - (this.touchLeft ? 1 : 0);
    } else if (s.mode === 'slider') {
      v = this.sliderSteer;
    }
    const kb = (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0);
    if (kb) v = kb;
    return Number.isFinite(v) ? v : 0;
  }

  get state() {
    const gas = this.gas || this.keys.has('ArrowUp') || this.keys.has('KeyW');
    const brake = this.brake || this.keys.has('ArrowDown') || this.keys.has('KeyS') || this.keys.has('Space');
    return { steer: this.steer, gas, brake };
  }

  key(e, down) {
    const k = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(k)) e.preventDefault();
    if (down) {
      if (!this.keys.has(k)) {
        if (k === 'Enter' || k === 'KeyQ') this.onAction('respawn');
        if (k === 'Backspace' || k === 'KeyR' || k === 'Delete') this.onAction('restart');
        if (k === 'Escape' || k === 'KeyP') this.onAction('pause');
        if (k === 'KeyC') this.onAction('camera');
      }
      this.keys.add(k);
    } else this.keys.delete(k);
  }

  // Slider steering: thumb position along the track maps straight to steer (-1..1),
  // springs back to centre on release
  updateSlider(x) {
    const tr = this.sliderTrack || (this.sliderTrack = document.querySelector('.z-slider .track'));
    if (!tr) return;
    const r = tr.getBoundingClientRect();
    const knob = 34;
    const half = Math.max(20, r.width / 2 - knob) * (this.settings.sliderRange ?? 1);
    const v = Math.max(-1, Math.min(1, (x - (r.left + r.width / 2)) / half));
    this.sliderSteer = v;
    this.drawSlider(v * Math.max(20, r.width / 2 - knob));
  }
  drawSlider(px) {
    const k = this.sliderKnob || (this.sliderKnob = document.getElementById('sliderKnob'));
    if (k) k.style.transform = `translate(calc(-50% + ${px.toFixed(1)}px), -50%)`;
  }

  // Touch zones: element with data-zone="gas|brake|left|right|slider"
  bindZones(root) {
    const down = (e) => {
      const z = e.target.closest('[data-zone]');
      if (!z) return;
      e.preventDefault();
      try { z.setPointerCapture(e.pointerId); } catch (_) {}
      this._pointers.set(e.pointerId, z.dataset.zone);
      if (z.dataset.zone === 'slider') { this.sliderId = e.pointerId; this.updateSlider(e.clientX); }
      this.syncPointers();
      if (navigator.vibrate && this.haptics) navigator.vibrate(8);
    };
    const up = (e) => {
      if (e.pointerId === this.sliderId) { this.sliderId = null; this.sliderSteer = 0; this.drawSlider(0); }
      if (this._pointers.delete(e.pointerId)) this.syncPointers();
    };
    const move = (e) => {
      if (e.pointerId === this.sliderId) { e.preventDefault(); this.updateSlider(e.clientX); return; }
      // allow sliding a thumb between zones
      if (!this._pointers.has(e.pointerId)) return;
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-zone]');
      if (el && el.dataset.zone !== 'slider' && el.dataset.zone !== this._pointers.get(e.pointerId)) { this._pointers.set(e.pointerId, el.dataset.zone); this.syncPointers(); }
    };
    root.addEventListener('pointerdown', down, { passive: false });
    root.addEventListener('pointermove', move, { passive: false });
    root.addEventListener('pointerup', up); root.addEventListener('pointercancel', up); root.addEventListener('lostpointercapture', up);
  }

  syncPointers() {
    const z = [...this._pointers.values()];
    this.gas = z.includes('gas'); this.brake = z.includes('brake');
    this.touchLeft = z.includes('left'); this.touchRight = z.includes('right');
    document.querySelectorAll('[data-zone]').forEach((el) => el.classList.toggle('on', z.includes(el.dataset.zone)));
  }
}
