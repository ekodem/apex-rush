// Input: tilt steering (iOS + Android), thumb pedals, keyboard.
// Tilt is read raw from each sensor event with no smoothing; the physics tick reads the
// newest value, so the only latency is the sensor's own event rate.

export class Input {
  constructor() {
    this.settings = { mode: 'tilt', maxAngle: 24, deadzone: 0, invert: false, curve: 1 };
    this.tiltAngle = 0;     // raw roll angle (deg), + = right edge down
    this.neutral = 0;
    this.hasTilt = false;
    this.tiltEvents = 0;
    this.gas = false; this.brake = false;
    this.touchLeft = false; this.touchRight = false; // button steering mode
    this.keys = new Set();
    this.onAction = () => {};
    this._pointers = new Map();
    this._orient = (e) => this.handleOrientation(e);
    window.addEventListener('keydown', (e) => this.key(e, true));
    window.addEventListener('keyup', (e) => this.key(e, false));
    window.addEventListener('blur', () => { this.keys.clear(); this._pointers.clear(); this.syncPointers(); });
  }

  // Must be called from a user gesture (tap). Returns 'granted' | 'denied' | 'unsupported'.
  async enableTilt() {
    try {
      const DOE = window.DeviceOrientationEvent;
      if (!DOE) return 'unsupported';
      if (typeof DOE.requestPermission === 'function') {
        const r = await DOE.requestPermission();
        if (r !== 'granted') return 'denied';
      }
      window.removeEventListener('deviceorientation', this._orient);
      window.addEventListener('deviceorientation', this._orient);
      return 'granted';
    } catch (err) {
      return 'denied';
    }
  }

  screenAngle() {
    const so = screen.orientation;
    if (so && typeof so.angle === 'number') return so.angle;
    if (typeof window.orientation === 'number') return window.orientation;
    return 0;
  }

  handleOrientation(e) {
    if (e.beta == null || e.gamma == null) return;
    this.hasTilt = true; this.tiltEvents++;
    const D = Math.PI / 180;
    const b = e.beta * D, g = e.gamma * D;
    // world-up expressed in device coordinates (x right, y top, z out of screen)
    const ux = -Math.cos(b) * Math.sin(g), uy = Math.sin(b), uz = Math.cos(b) * Math.cos(g);
    // rotate into screen coordinates for the current orientation
    const t = this.screenAngle() * D;
    const sx = ux * Math.cos(t) - uy * Math.sin(t);
    const sy = ux * Math.sin(t) + uy * Math.cos(t);
    // steering-wheel roll about the screen normal; falls back to lateral tilt when the phone is flat
    const wheel = Math.atan2(-sx, sy);
    const lateral = Math.asin(Math.max(-1, Math.min(1, -sx)));
    const w = Math.max(0, Math.min(1, (sy - 0.2) / 0.25));
    this.tiltAngle = (w * wheel + (1 - w) * lateral) / D;
    void uz;
  }

  calibrate() { this.neutral = this.tiltAngle; }

  get steer() {
    const s = this.settings;
    let v = 0;
    if (s.mode === 'tilt' && this.hasTilt) {
      let a = this.tiltAngle - this.neutral;
      if (a > 180) a -= 360; if (a < -180) a += 360;
      const dz = s.deadzone;
      a = Math.abs(a) <= dz ? 0 : Math.sign(a) * (Math.abs(a) - dz);
      v = Math.max(-1, Math.min(1, a / Math.max(4, s.maxAngle - dz)));
      if (s.curve !== 1) v = Math.sign(v) * Math.abs(v) ** s.curve;
      if (s.invert) v = -v;
    } else if (s.mode === 'buttons') {
      v = (this.touchRight ? 1 : 0) - (this.touchLeft ? 1 : 0);
    }
    const kb = (this.keys.has('ArrowRight') || this.keys.has('KeyD') ? 1 : 0) - (this.keys.has('ArrowLeft') || this.keys.has('KeyA') ? 1 : 0);
    if (kb) v = kb;
    return v;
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

  // Touch zones: element with data-zone="gas|brake|left|right"
  bindZones(root) {
    const down = (e) => {
      const z = e.target.closest('[data-zone]');
      if (!z) return;
      e.preventDefault();
      try { z.setPointerCapture(e.pointerId); } catch (_) {}
      this._pointers.set(e.pointerId, z.dataset.zone);
      this.syncPointers();
      if (navigator.vibrate && this.haptics) navigator.vibrate(8);
    };
    const up = (e) => { if (this._pointers.delete(e.pointerId)) this.syncPointers(); };
    const move = (e) => {
      // allow sliding a thumb between zones
      if (!this._pointers.has(e.pointerId)) return;
      const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-zone]');
      if (el && el.dataset.zone !== this._pointers.get(e.pointerId)) { this._pointers.set(e.pointerId, el.dataset.zone); this.syncPointers(); }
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
