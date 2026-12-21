// Car simulation, stepped at a fixed 100 Hz. Deterministic: same inputs -> same result.
// Rigid body + 4 raycast wheels for suspension; an arcade "contact-plane" model for
// grip, steering, drifting and surfaces; sphere proxies for chassis collisions.
import {
  v3, add, sub, scale, addS, dot, cross, len, norm, clamp, table,
  q4, qmul, qnorm, qrot, qinvrot, qaxis, FWD, UP, LEFT,
} from './math.js';
import { P, SURF, DT } from './tuning.js';

const D2R = Math.PI / 180;
const KMH = 3.6;

// local frame: +X left, +Y up, +Z forward
const WHEELS = [
  { x: 0.95, z: 1.55, front: true }, { x: -0.95, z: 1.55, front: true },
  { x: 0.95, z: -1.45, front: false }, { x: -0.95, z: -1.45, front: false },
];
const MOUNT_Y = 0.05;
const SPHERES = [
  { p: v3(0, 0.0, 2.05), r: 0.35 },
  { p: v3(0.95, -0.05, 1.55), r: 0.36 }, { p: v3(-0.95, -0.05, 1.55), r: 0.36 },
  { p: v3(0.95, -0.05, -1.45), r: 0.38 }, { p: v3(-0.95, -0.05, -1.45), r: 0.38 },
  { p: v3(0, 0.1, 0.2), r: 0.5 },
  { p: v3(0.7, 0.05, 0.0), r: 0.42 }, { p: v3(-0.7, 0.05, 0.0), r: 0.42 },
  { p: v3(0, 0.45, -0.4), r: 0.42 },
  { p: v3(0, 0.55, -1.95), r: 0.35 },
];
// inertia (pitch about X, yaw about Y, roll about Z), arcade-stable
const I_LOCAL = v3(2600, 3000, 1100);
const BLEND_KEYS = ['grip', 'accel', 'drag', 'yaw', 'turnDrag', 'slideBoost', 'slideDrag'];

export class Car {
  constructor(world) {
    this.world = world;
    this.contacts = [];
    this.reset({ p: v3(0, 1, 0), q: q4() });
  }

  reset(frame, keepEffects = null) {
    const up = qrot(frame.q, UP);
    this.pos = add(frame.p, scale(up, 0.62));
    this.q = frame.q;
    this.vel = v3(); this.angVel = v3();
    this.steer = 0; this.gear = 1; this.shiftT = 0;
    this.drift = null; this.airTime = 0;
    this.boostT = 0; this.boostTotal = 1; this.boostA = 0;
    this.reactorT = 0; this.reactorType = null;
    this.effects = keepEffects ? { ...keepEffects } : { engineoff: false, nosteer: false, nobrake: false, fragile: false, slowmo: false, cruise: null };
    this.broken = keepEffects?.broken || false;
    this.wheels = WHEELS.map(() => ({ comp: 0, grounded: false, n: UP, surf: 'road', spin: 0, steerVis: 0 }));
    this.grounded = 0; this.slip = 0; this.surfName = 'road'; this.load = 1;
    this.prevN = null; this.prevGrounded = 0; this.surfW = v3();
    this.impact = 0; this.lastBrake = false; this.speed = 0; this.vf = 0;
    this.prevPos = this.pos;
  }

  get fwd() { return qrot(this.q, FWD); }
  get up() { return qrot(this.q, UP); }
  get left() { return qrot(this.q, LEFT); }
  get kmh() { return len(this.vel) * KMH; }

  invI(v) {
    const l = qinvrot(this.q, v);
    return qrot(this.q, v3(l.x / I_LOCAL.x, l.y / I_LOCAL.y, l.z / I_LOCAL.z));
  }

  applyImpulse(J, r) { // J world impulse at world offset r from COM
    this.vel = addS(this.vel, J, 1 / P.mass);
    this.angVel = add(this.angVel, this.invI(cross(r, J)));
  }

  // input: {steer: -1..1 (+ right), gas: bool|0..1, brake: bool}
  step(input, dt = DT) {
    const E = this.effects;
    this.prevPos = this.pos;
    let steerIn = E.nosteer || !Number.isFinite(input.steer) ? 0 : clamp(input.steer, -1, 1);
    let gas = input.gas ? 1 : 0;
    let brake = input.brake && !E.nobrake;
    if (E.cruise != null) { gas = 0; brake = false; }
    if (this.broken) steerIn *= 0.55;
    // steering chases the input target
    const ds = steerIn - this.steer;
    const maxd = P.steerRate * dt;
    this.steer += clamp(ds, -maxd, maxd);

    const up = this.up, fwdC = this.fwd;
    // ---- suspension raycasts
    let force = v3(0, -P.gravity * P.mass, 0);
    let torque = v3();
    const rayLen = P.suspRest + P.wheelR;
    let nSum = v3(), g = 0, nLoad = 0;
    const blend = {}; for (const k of BLEND_KEYS) blend[k] = 0;
    const surfCount = {};
    for (let i = 0; i < 4; i++) {
      const W = WHEELS[i], w = this.wheels[i];
      const mountL = v3(W.x, MOUNT_Y, W.z);
      const r = qrot(this.q, mountL);
      const o = add(this.pos, r);
      const hit = this.world.raycast(o, scale(up, -1), rayLen);
      if (hit) {
        const comp = rayLen - hit.t;
        const cv = (comp - w.comp) / dt;
        // stronger damping on rebound so a loaded spring doesn't throw the car off the road
        let F = P.suspK * comp + P.suspC * cv * (cv < 0 ? P.reboundMul : 1);
        if (comp > P.suspMax * 0.7) F += P.suspK * 12 * (comp - P.suspMax * 0.7) + P.suspC * 3 * cv;
        F = clamp(F, 0, 90000);
        nLoad += F;
        const Fv = scale(hit.n, F);
        force = add(force, Fv);
        torque = add(torque, cross(r, Fv));
        w.comp = comp; w.grounded = true; w.n = hit.n; w.surf = hit.surf;
        nSum = add(nSum, hit.n); g++;
        const S = SURF[hit.surf] || SURF.road;
        for (const k of BLEND_KEYS) blend[k] += S[k];
        surfCount[hit.surf] = (surfCount[hit.surf] || 0) + 1;
      } else {
        w.comp = Math.max(0, w.comp - dt * 4); w.grounded = false;
      }
    }
    this.grounded = g;

    // ---- integrate forces
    this.vel = addS(this.vel, force, dt / P.mass);
    this.angVel = add(this.angVel, scale(this.invI(torque), dt));

    // ---- boosters (apply on ground or air)
    if (this.boostT > 0) {
      const a = this.boostA * (this.boostT / this.boostTotal);
      this.vel = addS(this.vel, fwdC, a * dt);
      this.boostT -= dt;
    }
    if (this.reactorT > 0) {
      if (gas || E.cruise != null) this.vel = addS(this.vel, fwdC, P.reactorThrust * dt);
      if (this.reactorType === 'reactorUp') this.vel = addS(this.vel, UP, P.reactorLift * dt);
      if (this.reactorType === 'reactorDown') this.vel = addS(this.vel, UP, -P.reactorLift * dt);
      this.reactorT -= dt;
    }

    if (g > 0) {
      // aerodynamic downforce keeps the car planted over crests, loops and wallrides
      if (g >= 2) {
        const sp0 = len(this.vel);
        this.vel = addS(this.vel, norm(nSum), -Math.min(P.downMax, P.downK * sp0 * sp0) * dt);
      }
      this.airTime = 0;
      for (const k of BLEND_KEYS) blend[k] /= g;
      let dom = 'road', dc = -1;
      for (const s in surfCount) if (surfCount[s] > dc) { dc = surfCount[s]; dom = s; }
      const S = SURF[dom] || SURF.road;
      this.surfName = dom;
      // tyre grip scales with how hard the car is pressed into the surface (smoothed)
      const lf = clamp(nLoad / (P.mass * P.gravity), P.loadMin, P.loadMax);
      this.load += (lf - this.load) * Math.min(1, dt / 0.06);
      this.ground(input, steerIn, gas, brake, norm(nSum), g / 4, blend, S, dt);
      this.prevGrounded = g;
    } else {
      this.prevGrounded = 0; this.prevN = null;
      this.airTime += dt;
      if (this.drift && this.airTime > 0.35) this.drift = null;
      this.air(brake, steerIn, dt);
    }

    // ---- integrate pose
    const om = this.angVel;
    const omL = len(om);
    if (omL > 14) this.angVel = scale(om, 14 / omL);
    this.pos = addS(this.pos, this.vel, dt);
    const dq = qmul(q4(this.angVel.x, this.angVel.y, this.angVel.z, 0), this.q);
    this.q = qnorm(q4(this.q.x + dq.x * 0.5 * dt, this.q.y + dq.y * 0.5 * dt, this.q.z + dq.z * 0.5 * dt, this.q.w + dq.w * 0.5 * dt));

    this.collide(dt);

    const sp = len(this.vel);
    if (sp > P.maxSpeed) this.vel = scale(this.vel, P.maxSpeed / sp);
    this.speed = len(this.vel);

    // visuals
    for (let i = 0; i < 4; i++) {
      const w = this.wheels[i];
      w.spin += (this.vf / P.wheelR) * dt;
      if (WHEELS[i].front) w.steerVis = -this.steer * clamp(0.55 - this.speed * 0.004, 0.12, 0.55);
    }
    this.lastBrake = !!input.brake;
  }

  ground(input, steerIn, gas, brake, n, gf, B, S, dt) {
    const E = this.effects;
    const F = this.fwd;
    let fwd = norm(sub(F, scale(n, dot(F, n))));
    const left = cross(n, fwd);
    let v = this.vel;
    const vn = dot(v, n);
    let vf = dot(v, fwd), vl = dot(v, left);
    const sp = Math.hypot(vf, vl);
    const kmh = Math.abs(vf) * KMH;
    this.vf = vf;
    const slip = sp > 1 ? Math.atan2(vl, Math.max(Math.abs(vf), 0.5)) : 0; // + = velocity left of nose
    this.slip = slip;
    let yawRate = dot(this.angVel, n);

    // ---- gearbox (doc bands) with brief power cut on shifts
    let tg = 1;
    for (let i = 1; i < P.gears.length; i++) if (kmh >= P.gears[i]) tg = i + 1;
    if (tg > this.gear) { this.gear = tg; this.shiftT = P.shiftCut; }
    else if (tg < this.gear && kmh < P.gears[this.gear - 1] - P.downshiftHyst) { this.gear = tg; this.shiftT = P.shiftCut * 0.5; }
    if (this.shiftT > 0) this.shiftT -= dt;

    // ---- drift state (road only)
    const steer = this.steer;
    if (!this.drift && S.canDrift && brake && gf >= 0.75 && vf > P.driftMinSpeed && Math.abs(steer) > P.driftMinSteer) {
      this.drift = { dir: Math.sign(steer), t: 0 };
      // rear steps out: kick the nose into the corner
      yawRate += -this.drift.dir * 0.9;
    }
    if (this.drift && (!S.canDrift || sp < P.driftExitSpeed || vf < 0)) this.drift = null;

    let along = v3(); // planar acceleration accumulator
    const vhat = sp > 0.01 ? norm(add(scale(fwd, vf), scale(left, vl))) : fwd;

    if (this.drift) {
      const d = this.drift; d.t += dt;
      const amt = clamp(steer * d.dir, -1, 1);
      const counter = amt < -0.05;
      const tgtDeg = amt > 0.05 ? P.driftAngleMin + (P.driftAngleMax - P.driftAngleMin) * amt : 0;
      const target = d.dir * tgtDeg * D2R; // slip sign: right drift -> slip > 0
      // velocity bends toward the nose
      const sl = Math.abs(slip);
      const latA = P.driftLatAcc * clamp(Math.sin(sl) / Math.sin(25 * D2R), 0, 1.4) * gf;
      const wv = sp > 1 ? -Math.sign(slip) * latA / sp : 0; // velocity angular rate (left +)
      const gain = P.driftAngleGain * (counter ? 2.5 : 1);
      const wDesired = wv - gain * (target - slip);
      yawRate += (wDesired - yawRate) * Math.min(1, 18 * dt);
      // rotate planar velocity by wv*dt
      const a = wv * dt, ca = Math.cos(a), sa = Math.sin(a);
      const nf = vf * ca - vl * sa, nl = vf * sa + vl * ca;
      vf = nf; vl = nl;
      // drag from slide angle
      const dd = P.driftDragBase + P.driftDragAngle * Math.sin(sl) ** 2;
      along = addS(along, vhat, -dd);
      if (sl < P.driftExitAngle * D2R && (d.t > 0.25) && (amt < 0.3 || counter)) this.drift = null;
    } else {
      // ---- grip mode
      const R = table(P.turnRadius, kmh);
      let wt = -steer * vf / R; // right steer -> negative yaw rate
      // grip limits how fast the car can rotate its path; low-grip surfaces let the nose over-rotate (slides)
      const wtMax = (B.grip * gf * this.load / Math.max(sp, 3)) * (S.overRot || 1);
      wt = clamp(wt, -wtMax, wtMax);
      // self-aligning when slide exceeds the surface's limit
      const cap = (S === SURF.ice ? 70 : S.canDrift ? 12 : 32) * D2R;
      if (Math.abs(slip) > cap) wt += Math.sign(slip) * (Math.abs(slip) - cap) * 6;
      yawRate += (wt - yawRate) * Math.min(1, P.yawGain * B.yaw * gf * dt);
      // lateral grip: kill sideways velocity up to the grip limit
      const maxDv = B.grip * gf * this.load * dt;
      const dv = clamp(-vl, -maxDv, maxDv);
      vl += dv;
      const latAcc = Math.abs(dv) / dt;
      along = addS(along, vhat, -P.turnDrag * B.turnDrag * latAcc);
      // sliding costs speed; sweet-spot slides on dirt/grass gain it
      const sl = Math.abs(slip) / D2R;
      along = addS(along, vhat, -B.slideDrag * Math.sin(Math.abs(slip)));
      if (gas && B.slideBoost > 0 && sp > 8 && sl >= S.sweet[0] && sl <= S.sweet[1]) along = addS(along, vhat, B.slideBoost * gf);
    }
    // write back yaw (only the component about the contact normal)
    const curYaw = dot(this.angVel, n);
    this.angVel = addS(this.angVel, n, yawRate - curYaw);
    // keep the chassis aligned with the surface (banks, loops, wallrides): follow the
    // measured rotation rate of the contact normal (smoothed) plus a correction toward it
    if (this.prevN && this.prevGrounded >= 2) {
      const ws = scale(cross(this.prevN, n), 1 / dt);
      const kf = Math.min(1, dt / 0.05);
      this.surfW = add(scale(this.surfW, 1 - kf), scale(ws, kf));
    } else this.surfW = v3();
    if (gf >= 0.5) {
      const up = this.up;
      const yawPart = scale(n, dot(this.angVel, n));
      const rest = sub(this.angVel, yawPart);
      const sw = sub(this.surfW, scale(n, dot(this.surfW, n)));
      const target = add(sw, scale(cross(up, n), P.alignK));
      const k = Math.min(1, P.alignRate * gf * dt);
      this.angVel = add(yawPart, add(scale(rest, 1 - k), scale(target, k)));
    }
    this.prevN = n;

    // ---- engine / brake / drag
    let a = table(P.accel, kmh) * B.accel * gf;
    if (this.shiftT > 0 || E.engineoff) a = 0;
    if (this.broken) a *= 0.5;
    const driveDir = this.drift ? scale(vhat, Math.cos(Math.abs(slip))) : fwd;
    if (E.cruise != null) {
      if (sp < E.cruise - 0.2) along = addS(along, driveDir, Math.min(a > 0 ? Math.max(a, 4) : 0, (E.cruise - sp) / dt));
    } else if (gas) {
      if (vf > -0.5) along = addS(along, driveDir, a);
      else along = addS(along, fwd, P.brakeDecel * 0.8 * gf);
    }
    if (brake) {
      if (vf > 0.5) {
        along = addS(along, vhat, -P.brakeDecel * Math.min(1, B.grip / 30) * gf);
      } else if (!gas && vf > -P.maxReverse) {
        along = addS(along, fwd, -P.reverseAccel * Math.min(1, B.grip / 30) * gf);
      }
    }
    const drag = P.dragConst + B.drag + P.dragQuad * sp * sp + (gas ? 0 : P.coastDecel);
    // drag only opposes motion and never reverses it
    let vp = add(scale(fwd, vf), scale(left, vl));
    vp = addS(vp, along, dt);
    const spNew = len(vp);
    const dDrag = Math.min(spNew, drag * dt);
    if (spNew > 1e-6) vp = scale(vp, (spNew - dDrag) / spNew);
    if (E.cruise != null) {
      const s2 = len(vp);
      if (s2 > E.cruise) vp = scale(vp, E.cruise / s2);
    }
    // engine can't push past top speed on its own (handled by curve); clamp tiny creep at rest
    if (!gas && !brake && len(vp) < 0.05) vp = v3();
    this.vel = add(vp, scale(n, vn));
  }

  air(brake, steerIn, dt) {
    const E = this.effects;
    this.vf = dot(this.vel, this.fwd);
    this.angVel = scale(this.angVel, Math.max(0, 1 - P.airAngDamp * dt));
    if (this.reactorT > 0) {
      // reactor gives air control: steer yaws, chassis levels itself
      const up = this.up;
      const lvl = cross(up, UP);
      this.angVel = addS(this.angVel, lvl, P.reactorLevel * 4 * dt);
      this.angVel = scale(this.angVel, Math.max(0, 1 - 2.5 * dt));
      const yaw = dot(this.angVel, UP);
      this.angVel = addS(this.angVel, UP, (-steerIn * P.reactorSteer - yaw) * Math.min(1, 6 * dt));
    }
    if (brake) {
      this.angVel = scale(this.angVel, Math.max(0, 1 - P.airBrakeDamp * dt));
      const sp = len(this.vel);
      if (sp > 0.1) this.vel = scale(this.vel, Math.max(0, sp - P.airBrakeDrag * dt) / sp);
    }
    const sp = len(this.vel);
    if (sp > 0.1) this.vel = scale(this.vel, Math.max(0, sp - P.dragQuad * sp * sp * dt) / sp);
  }

  collide(dt) {
    let push = v3();
    let maxImpact = 0;
    const cs = this.contacts;
    for (let iter = 0; iter < 2; iter++) {
      for (const s of SPHERES) {
        const r = qrot(this.q, s.p);
        const c = add(this.pos, r);
        this.world.sphere(c, s.r, cs);
        for (const ct of cs) {
          const n = ct.n;
          // positional correction
          this.pos = addS(this.pos, n, ct.depth * 0.85);
          const rc = sub(ct.p, this.pos);
          const vrel = add(this.vel, cross(this.angVel, rc));
          const vn = dot(vrel, n);
          if (vn >= 0) continue;
          const floor = dot(n, this.up) > 0.7;
          const e = floor ? 0 : P.wallRestitution;
          const mu = floor ? 0.04 : P.wallFriction;
          const rxn = cross(rc, n);
          const k = 1 / P.mass + dot(n, cross(this.invI(rxn), rc));
          const j = -(1 + e) * vn / k;
          let J = scale(n, j);
          // friction
          const vt = sub(vrel, scale(n, vn));
          const vtl = len(vt);
          if (vtl > 1e-4) {
            const tdir = scale(vt, 1 / vtl);
            const rxt = cross(rc, tdir);
            const kt = 1 / P.mass + dot(tdir, cross(this.invI(rxt), rc));
            const jt = Math.min(vtl / kt, mu * j);
            J = addS(J, tdir, -jt);
          }
          this.applyImpulse(J, rc);
          if (!floor) maxImpact = Math.max(maxImpact, -vn);
          else maxImpact = Math.max(maxImpact, -vn * 0.5);
        }
      }
    }
    this.impact = maxImpact;
    if (this.effects.fragile && maxImpact > P.fragileBreak) this.broken = true;
  }
}
