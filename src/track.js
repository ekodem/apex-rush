// Track builder: chains pieces head-to-tail ("turtle" style), sweeps a cross-section
// profile along each piece, and produces render geometry, collision triangles,
// trigger items and a centerline. No rendering code here: runs in Node for tests.
import {
  v3, add, sub, scale, dot, cross, norm, len, clamp, smooth, smoothD,
  q4, qmul, qaxis, qrot, qbasis, qinvrot, FWD, UP, LEFT,
} from './math.js';

const D2R = Math.PI / 180;
export const HALF_W = 8; // half road width (m)

// ---------- cross-section profiles (x = left+, y = up), traversed so outward normal = FWD x dir
function profile(kind, W) {
  const P = [];
  const seg = (x, y, mat) => P.push({ x, y, mat }); // mat applies to segment ending at this point
  if (kind === 'road') {
    P.push({ x: -W - 0.9, y: -1.4 });
    seg(-W - 0.9, 1.1, 'side'); seg(-W, 1.1, 'walltop'); seg(-W, 0, 'wallface');
    seg(W, 0, 'SURF');
    seg(W, 1.1, 'wallface'); seg(W + 0.9, 1.1, 'walltop'); seg(W + 0.9, -1.4, 'side');
    seg(-W - 0.9, -1.4, 'under');
  } else if (kind === 'open') {
    P.push({ x: -W - 0.4, y: -1.4 });
    seg(-W - 0.4, -0.05, 'side'); seg(-W, 0, 'edge'); seg(W, 0, 'SURF'); seg(W + 0.4, -0.05, 'edge');
    seg(W + 0.4, -1.4, 'side'); seg(-W - 0.4, -1.4, 'under');
  } else if (kind === 'dirt') {
    // earth banks that curve up into a low wall
    P.push({ x: -W - 3.6, y: -1.4 });
    seg(-W - 3.6, 3.0, 'side'); seg(-W - 3.0, 3.0, 'walltop'); seg(-W - 2.9, 1.9, 'bank');
    seg(-W - 1.6, 0.55, 'bank'); seg(-W, 0, 'bank');
    seg(W, 0, 'SURF');
    seg(W + 1.6, 0.55, 'bank'); seg(W + 2.9, 1.9, 'bank'); seg(W + 3.0, 3.0, 'bank');
    seg(W + 3.6, 3.0, 'walltop'); seg(W + 3.6, -1.4, 'side');
    seg(-W - 3.6, -1.4, 'under');
  } else if (kind === 'ice') {
    // bobsleigh half-pipe walls
    // bobsleigh: curved wall to vertical, a tall vertical section, then an inward lip
    const R1 = 4.5, VH = 3.5, R2 = 2.2;
    const wallPts = [];
    for (let i = 1; i <= 8; i++) { const a = (i / 8) * 90 * D2R; wallPts.push({ x: R1 * Math.sin(a), y: R1 * (1 - Math.cos(a)) }); }
    wallPts.push({ x: R1, y: R1 + VH });
    for (let i = 1; i <= 4; i++) { const b = (i / 4) * 55 * D2R; wallPts.push({ x: R1 - R2 + R2 * Math.cos(b), y: R1 + VH + R2 * Math.sin(b) }); }
    const top = wallPts[wallPts.length - 1];
    const ox = W + R1 + 0.8, H = R1 + VH + R2 + 0.3;
    P.push({ x: -ox, y: -1.4 });
    seg(-ox, H, 'side');
    seg(-W - top.x, H, 'walltop');
    seg(-W - top.x, top.y, 'walltop');
    for (let i = wallPts.length - 2; i >= 0; i--) seg(-W - wallPts[i].x, wallPts[i].y, 'SURFWALL');
    seg(-W, 0, 'SURFWALL');
    seg(W, 0, 'SURF');
    for (const p of wallPts) seg(W + p.x, p.y, 'SURFWALL');
    seg(W + top.x, H, 'walltop');
    seg(ox, H, 'walltop');
    seg(ox, -1.4, 'side');
    seg(-ox, -1.4, 'under');
  }
  return P;
}

// ---------- piece local geometry: returns { L, at(u) -> {p, q}, samples }
function localPiece(type, a, o) {
  const I = q4();
  switch (type) {
    case 'straight': {
      const L = a[0];
      return { at: (u) => ({ p: v3(0, 0, L * u), q: I }), n: Math.max(2, Math.ceil(L / 4)) };
    }
    case 'turn': {
      const R = a[0], ang = a[1] * D2R, sgn = Math.sign(ang), A = Math.abs(ang);
      const bank = (o.bank || 0) * D2R;
      const ramp = o.bankRamp ?? 0.3;
      const rise = o.rise || 0;
      const env = (u) => smooth(u / ramp) * smooth((1 - u) / ramp);
      if (!bank) {
        return {
          at: (u) => {
            const th = A * u;
            const y = rise * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI));
            const pitch = rise ? Math.atan(rise * (1 - Math.cos(2 * Math.PI * u)) / (R * A)) : 0;
            const q = qmul(qaxis(UP, sgn * th), qaxis(LEFT, -pitch));
            return { p: v3(sgn * R * (1 - Math.cos(th)), y, R * Math.sin(th)), q };
          },
          n: Math.max(4, Math.ceil(Math.max(R * A / 3, A / (3 * D2R)))),
        };
      }
      // banked: curvature follows the bank envelope (clothoid-like entry/exit), so the
      // bank is only steep where the turn is tight
      const N = 1200, floor = 0.12;
      const prof = (t) => floor + (1 - floor) * env(t);
      let tot = 0; for (let i = 0; i < N; i++) tot += prof((i + 0.5) / N);
      const Lh = A * R / (tot / N);
      const ds = Lh / N, k0 = A / (tot * ds);
      const X = [0], Z = [0], H = [0];
      let x = 0, z = 0, h = 0;
      for (let i = 0; i < N; i++) {
        const k = prof((i + 0.5) / N) * k0, hm = h + k * ds / 2;
        x += Math.sin(hm) * ds; z += Math.cos(hm) * ds; h += k * ds;
        X.push(x); Z.push(z); H.push(h);
      }
      const samp = (u) => { const f = clamp(u, 0, 1) * N, i = Math.min(N - 1, Math.floor(f)), t = f - i; return [X[i] + (X[i + 1] - X[i]) * t, Z[i] + (Z[i + 1] - Z[i]) * t, H[i] + (H[i + 1] - H[i]) * t]; };
      return {
        at: (u) => {
          const [px, pz, th] = samp(u);
          const y = rise * (u - Math.sin(2 * Math.PI * u) / (2 * Math.PI));
          const pitch = rise ? Math.atan(rise * (1 - Math.cos(2 * Math.PI * u)) / Lh) : 0;
          const q = qmul(qmul(qaxis(UP, sgn * th), qaxis(LEFT, -pitch)), qaxis(FWD, -sgn * bank * env(u)));
          return { p: v3(sgn * px, y, pz), q };
        },
        n: Math.max(8, Math.ceil(Math.max(Lh / 2, A / (1.5 * D2R)))),
      };
    }
    case 'slope': {
      const L = a[0], dy = a[1];
      return {
        at: (u) => {
          const pitch = Math.atan(dy * smoothD(u) / L);
          return { p: v3(0, dy * smooth(u), L * u), q: qaxis(LEFT, -pitch) };
        },
        n: Math.max(6, Math.ceil(L / 2.5)),
      };
    }
    case 'up': case 'down': { // circular arc curving up (or down) by angle
      const R = a[0], A = a[1] * D2R, s = type === 'up' ? 1 : -1;
      return {
        at: (u) => {
          const th = A * u;
          return { p: v3(0, s * R * (1 - Math.cos(th)), R * Math.sin(th)), q: qaxis(LEFT, -s * th) };
        },
        n: Math.max(4, Math.ceil(Math.max(R * A / 2, A / (3 * D2R)))),
      };
    }
    case 'loop': {
      // vertical loop with eased (clothoid-like) curvature at entry/exit, offset sideways
      const R = a[0], side = a[1] ?? 1, W = (o.width ?? HALF_W);
      const off = side * (2 * W + 3.5);
      const N = 2000, ramp = 0.2;
      const prof = (t) => (t < ramp ? smooth(t / ramp) : t > 1 - ramp ? smooth((1 - t) / ramp) : 1);
      let tot = 0; for (let i = 0; i < N; i++) tot += prof((i + 0.5) / N);
      const Ltot = 2 * Math.PI * R / (tot / N);
      const ds = Ltot / N, kScale = (2 * Math.PI) / (tot * ds);
      const Y = [0], Z = [0], PH = [0];
      let y = 0, z = 0, ph = 0;
      for (let i = 0; i < N; i++) {
        const k = prof((i + 0.5) / N) * kScale;
        const phm = ph + k * ds / 2;
        y += Math.sin(phm) * ds; z += Math.cos(phm) * ds; ph += k * ds;
        Y.push(y); Z.push(z); PH.push(ph);
      }
      const samp = (u) => {
        const f = clamp(u, 0, 1) * N, i = Math.min(N - 1, Math.floor(f)), t = f - i;
        return { y: Y[i] + (Y[i + 1] - Y[i]) * t, z: Z[i] + (Z[i + 1] - Z[i]) * t, ph: PH[i] + (PH[i + 1] - PH[i]) * t };
      };
      const pos = (u) => { const s = samp(u); return v3(off * smooth(u), s.y, s.z); };
      return {
        at: (u) => {
          const s = samp(u), e = 1e-4;
          const f = norm(sub(pos(Math.min(1, u + e)), pos(Math.max(0, u - e))));
          const up = v3(0, Math.cos(s.ph), -Math.sin(s.ph));
          return { p: pos(u), q: qbasis(f, up) };
        },
        n: Math.ceil(Ltot / 1.6),
      };
    }
    default: throw new Error('unknown piece ' + type);
  }
}

// ---------- triangle helpers
function makeTri(a, b, c, surf, solid = true) {
  const e1 = sub(b, a), e2 = sub(c, a);
  const n = norm(cross(e1, e2));
  return {
    a, b, c, e1, e2, n, surf, solid,
    minx: Math.min(a.x, b.x, c.x), maxx: Math.max(a.x, b.x, c.x),
    miny: Math.min(a.y, b.y, c.y), maxy: Math.max(a.y, b.y, c.y),
    minz: Math.min(a.z, b.z, c.z), maxz: Math.max(a.z, b.z, c.z),
  };
}

// ---------- spatial hash collision world
export class CollisionWorld {
  constructor(cell = 8) { this.cell = cell; this.map = new Map(); this.tris = []; this.groundY = 0; }
  key(ix, iz) { return (ix + 32768) * 65536 + (iz + 32768); }
  add(t) {
    this.tris.push(t);
    const c = this.cell;
    for (let ix = Math.floor(t.minx / c); ix <= Math.floor(t.maxx / c); ix++)
      for (let iz = Math.floor(t.minz / c); iz <= Math.floor(t.maxz / c); iz++) {
        const k = this.key(ix, iz);
        let arr = this.map.get(k);
        if (!arr) this.map.set(k, (arr = []));
        arr.push(t);
      }
  }
  query(minx, maxx, minz, maxz, out) {
    const c = this.cell;
    out.length = 0;
    this._stamp = (this._stamp || 0) + 1;
    const st = this._stamp;
    for (let ix = Math.floor(minx / c); ix <= Math.floor(maxx / c); ix++)
      for (let iz = Math.floor(minz / c); iz <= Math.floor(maxz / c); iz++) {
        const arr = this.map.get(this.key(ix, iz));
        if (!arr) continue;
        for (const t of arr) if (t._st !== st) { t._st = st; out.push(t); }
      }
    return out;
  }
  // Ray vs triangles (+ ground plane). Returns nearest {t, n, surf, p} or null.
  raycast(o, d, maxT) {
    const ex = v3(o.x + d.x * maxT, o.y + d.y * maxT, o.z + d.z * maxT);
    const cand = this.query(Math.min(o.x, ex.x), Math.max(o.x, ex.x), Math.min(o.z, ex.z), Math.max(o.z, ex.z), this._q || (this._q = []));
    let best = null, bt = maxT;
    const miny = Math.min(o.y, ex.y), maxy = Math.max(o.y, ex.y);
    for (const tr of cand) {
      if (tr.maxy < miny || tr.miny > maxy) continue;
      // Moller-Trumbore
      const p = cross(d, tr.e2);
      const det = dot(tr.e1, p);
      if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det;
      const s = sub(o, tr.a);
      const u = dot(s, p) * inv; if (u < 0 || u > 1) continue;
      const qv = cross(s, tr.e1);
      const v = dot(d, qv) * inv; if (v < 0 || u + v > 1) continue;
      const t = dot(tr.e2, qv) * inv;
      if (t > 0 && t < bt) {
        // only count faces we approach from their outside
        if (dot(tr.n, d) >= 0) continue;
        bt = t; best = { t, n: tr.n, surf: tr.surf };
      }
    }
    // ground plane
    if (d.y < -1e-6) {
      const t = (this.groundY - o.y) / d.y;
      if (t > 0 && t < bt) { bt = t; best = { t, n: UP, surf: 'grass' }; }
    }
    return best;
  }
  // Ray against any face, either side (for the camera)
  raycastAny(o, d, maxT) {
    const ex = v3(o.x + d.x * maxT, o.y + d.y * maxT, o.z + d.z * maxT);
    const cand = this.query(Math.min(o.x, ex.x) - 0.5, Math.max(o.x, ex.x) + 0.5, Math.min(o.z, ex.z) - 0.5, Math.max(o.z, ex.z) + 0.5, this._q3 || (this._q3 = []));
    let best = null, bt = maxT;
    for (const tr of cand) {
      const p = cross(d, tr.e2), det = dot(tr.e1, p);
      if (Math.abs(det) < 1e-9) continue;
      const inv = 1 / det, s = sub(o, tr.a);
      const u = dot(s, p) * inv; if (u < 0 || u > 1) continue;
      const qv = cross(s, tr.e1), v = dot(d, qv) * inv; if (v < 0 || u + v > 1) continue;
      const t = dot(tr.e2, qv) * inv;
      if (t > 0 && t < bt) { bt = t; best = { t }; }
    }
    return best;
  }
  // Sphere contacts: array of {p (closest point), n, depth, surf}
  sphere(c, r, out) {
    out.length = 0;
    const cand = this.query(c.x - r, c.x + r, c.z - r, c.z + r, this._q2 || (this._q2 = []));
    for (const tr of cand) {
      if (!tr.solid || tr.maxy < c.y - r || tr.miny > c.y + r) continue;
      const cp = closestOnTri(c, tr.a, tr.b, tr.c);
      const dv = sub(c, cp);
      const d2 = dot(dv, dv);
      if (d2 < r * r) {
        const d = Math.sqrt(d2);
        // ignore contacts from behind a face (sphere centre on the inside)
        const pd = dot(dv, tr.n);
        if (pd < -1e-4) continue;
        let n = d > 1e-6 ? scale(dv, 1 / d) : tr.n;
        const face = d < 1e-6 || dot(n, tr.n) > 0.9995;
        out.push({ p: cp, n, depth: r - d, surf: tr.surf, face, tn: tr.n });
      }
    }
    if (c.y - r < this.groundY) out.push({ p: v3(c.x, this.groundY, c.z), n: UP, depth: this.groundY - (c.y - r), surf: 'grass', face: true, tn: UP });
    // drop internal-edge contacts: an edge/vertex hit is ignored when a face contact of a
    // nearly coplanar triangle exists (otherwise facet seams launch the car at speed)
    if (out.length > 1) {
      const faces = out.filter((o) => o.face);
      if (faces.length) {
        for (let i = out.length - 1; i >= 0; i--) {
          const o = out[i];
          if (o.face) continue;
          if (faces.some((f) => dot(f.tn, o.tn) > 0.85)) out.splice(i, 1);
          else { o.n = o.tn; }
        }
      }
    }
    return out;
  }
}

export function closestOnTri(p, a, b, c) {
  const ab = sub(b, a), ac = sub(c, a), ap = sub(p, a);
  const d1 = dot(ab, ap), d2 = dot(ac, ap);
  if (d1 <= 0 && d2 <= 0) return a;
  const bp = sub(p, b), d3 = dot(ab, bp), d4 = dot(ac, bp);
  if (d3 >= 0 && d4 <= d3) return b;
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return add(a, scale(ab, d1 / (d1 - d3)));
  const cpv = sub(p, c), d5 = dot(ab, cpv), d6 = dot(ac, cpv);
  if (d6 >= 0 && d5 <= d6) return c;
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return add(a, scale(ac, d2 / (d2 - d6)));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return add(b, scale(sub(c, b), (d4 - d3) / ((d4 - d3) + (d5 - d6))));
  const den = 1 / (va + vb + vc);
  return add(a, add(scale(ab, vb * den), scale(ac, vc * den)));
}

// ---------- compile a map definition
// def.pieces: [type, ...args, opts?]. Types: start, finish, cp, straight, turn, slope, up, down, loop, gap
export function compileTrack(def) {
  const world = new CollisionWorld(8);
  const meshes = {}; // material -> {pos:[], nrm:[], uv:[]}
  const items = [];
  const centerline = [];
  const frames = []; // per-sample frames for supports/scenery
  let frame = { p: v3(...(def.start?.p || [0, 0.3, 0])), q: qaxis(UP, (def.start?.yaw || 0) * D2R) };
  let sTotal = 0;
  const pieces = def.pieces.map(normPiece);
  const bounds = { minx: 1e9, maxx: -1e9, minz: 1e9, maxz: -1e9, maxy: 0 };

  const meshOf = (m) => meshes[m] || (meshes[m] = { pos: [], nrm: [], uv: [] });

  for (let pi = 0; pi < pieces.length; pi++) {
    const pc = pieces[pi];
    if (pc.type === 'gap') {
      const [dz, dy = 0, pitch = 0] = pc.args;
      const f = qrot(frame.q, FWD);
      const yaw = Math.atan2(f.x, f.z);
      const fl = v3(Math.sin(yaw), 0, Math.cos(yaw));
      frame = { p: add(add(frame.p, scale(fl, dz)), v3(0, dy, 0)), q: qmul(qaxis(UP, yaw), qaxis(LEFT, -pitch * D2R)) };
      centerline.push({ p: frame.p, q: frame.q, s: (sTotal += Math.hypot(dz, dy)), gap: true, piece: pi });
      continue;
    }
    const o = pc.opts;
    const W = o.width ?? HALF_W;
    const surf = o.surface || 'road';
    const kind = o.profile || (surf === 'dirt' ? 'dirt' : surf === 'ice' ? 'ice' : 'road');
    const lp = localPiece(pc.type, pc.args, o);
    const n = lp.n;
    const prof = profile(kind, W);
    const world0 = frame;
    const toWorld = (u) => {
      const l = lp.at(u);
      return { p: add(world0.p, qrot(world0.q, l.p)), q: qmul(world0.q, l.q) };
    };
    // sample frames
    const S = [];
    let acc = 0, prev = null;
    for (let i = 0; i <= n; i++) {
      const u = i / n;
      const fr = toWorld(u);
      if (prev) acc += len(sub(fr.p, prev.p));
      fr.s = acc; fr.u = u;
      S.push(fr); prev = fr;
    }
    const L = acc;
    // profile points to world per sample
    const pts = S.map((fr) => prof.map((pp) => add(fr.p, qrot(fr.q, v3(pp.x, pp.y, 0)))));
    // profile cumulative lengths for uv
    const pl = [0];
    for (let k = 1; k < prof.length; k++) pl.push(pl[k - 1] + Math.hypot(prof[k].x - prof[k - 1].x, prof[k].y - prof[k - 1].y));
    for (let k = 1; k < prof.length; k++) {
      let mat = prof[k].mat;
      let csurf = null;
      if (mat === 'SURF') { csurf = surf; mat = 'surf_' + surf; }
      else if (mat === 'SURFWALL') { csurf = surf === 'ice' ? 'icewall' : surf; mat = 'surf_' + surf; }
      else if (mat === 'wallface' || mat === 'walltop' || mat === 'edge') csurf = 'wall';
      else if (mat === 'bank') { csurf = surf === 'dirt' ? 'dirt' : 'wall'; mat = surf === 'dirt' ? 'surf_dirt' : 'walltop'; }
      else csurf = 'wall';
      const M = meshOf(mat);
      const isRoad = prof[k].mat === 'SURF';
      for (let i = 0; i < n; i++) {
        const A = pts[i][k - 1], B = pts[i][k], C = pts[i + 1][k], Dd = pts[i + 1][k - 1];
        // expected outward normal
        const dir = sub(B, A);
        const fwd = norm(sub(pts[i + 1][k - 1], A));
        const exp = cross(fwd, dir);
        let t1 = [A, B, C], t2 = [A, C, Dd];
        if (dot(cross(sub(B, A), sub(C, A)), exp) < 0) { t1 = [A, C, B]; t2 = [A, Dd, C]; }
        world.add(makeTri(t1[0], t1[1], t1[2], csurf));
        world.add(makeTri(t2[0], t2[1], t2[2], csurf));
        // render: uvs (u across profile in metres, v along track in metres)
        const sv0 = sTotal + S[i].s, sv1 = sTotal + S[i + 1].s;
        const u0 = isRoad ? (prof[k - 1].x) : pl[k - 1], u1 = isRoad ? prof[k].x : pl[k];
        const uvA = [u0, sv0], uvB = [u1, sv0], uvC = [u1, sv1], uvD = [u0, sv1];
        const uvs = (t1[1] === B) ? [uvA, uvB, uvC, uvA, uvC, uvD] : [uvA, uvC, uvB, uvA, uvD, uvC];
        const verts = [...t1, ...t2];
        const nA = norm(cross(sub(t1[1], t1[0]), sub(t1[2], t1[0])));
        const nB = norm(cross(sub(t2[1], t2[0]), sub(t2[2], t2[0])));
        verts.forEach((vv, j) => {
          M.pos.push(vv.x, vv.y, vv.z);
          const nn = j < 3 ? nA : nB;
          M.nrm.push(nn.x, nn.y, nn.z);
          M.uv.push(uvs[j][0], uvs[j][1]);
        });
      }
    }
    // end caps where neighbour is a gap or track end
    const prevGap = pi === 0 || pieces[pi - 1].type === 'gap';
    const nextGap = pi === pieces.length - 1 || pieces[pi + 1].type === 'gap';
    if (prevGap) addCap(meshOf('side'), world, pts[0], S[0], true);
    if (nextGap) addCap(meshOf('side'), world, pts[n], S[n], false);

    // centerline + frames
    for (let i = 0; i <= n; i++) {
      const fr = S[i];
      centerline.push({ p: fr.p, q: fr.q, s: sTotal + fr.s, piece: pi, surf, W });
      frames.push({ p: fr.p, q: fr.q, kind, W });
      bounds.minx = Math.min(bounds.minx, fr.p.x); bounds.maxx = Math.max(bounds.maxx, fr.p.x);
      bounds.minz = Math.min(bounds.minz, fr.p.z); bounds.maxz = Math.max(bounds.maxz, fr.p.z);
      bounds.maxy = Math.max(bounds.maxy, fr.p.y);
    }
    // items
    for (const it of o.items || []) {
      const [type, u = 0.5, extra = {}] = it;
      const fr = toWorld(u);
      items.push({ type, p: fr.p, q: fr.q, W, kind, len: extra.len || 6, piece: pi, ...extra });
    }
    sTotal += L;
    frame = S[n];
    frame = { p: frame.p, q: frame.q };
  }
  const cps = items.filter((i) => i.type === 'cp').length;
  return { def, world, meshes, items, centerline, frames, length: sTotal, bounds, cpCount: cps };
}

function addCap(M, world, ring, fr, isStart) {
  // fan triangulation of the profile polygon (profiles are simple and roughly convex pieces)
  const c = ring.reduce((a, p) => add(a, p), v3());
  const ctr = scale(c, 1 / ring.length);
  const f = qrot(fr.q, FWD);
  const want = isStart ? scale(f, -1) : f;
  for (let k = 1; k < ring.length; k++) {
    let a = ctr, b = ring[k - 1], cc = ring[k];
    let nn = cross(sub(b, a), sub(cc, a));
    if (len(nn) < 1e-6) continue;
    if (dot(nn, want) < 0) [b, cc] = [cc, b];
    nn = norm(cross(sub(b, a), sub(cc, a)));
    world.add(makeTri(a, b, cc, 'wall'));
    for (const v of [a, b, cc]) { M.pos.push(v.x, v.y, v.z); M.nrm.push(nn.x, nn.y, nn.z); M.uv.push(0, 0); }
  }
}

function normPiece(p) {
  const [type, ...rest] = p;
  let opts = {};
  if (rest.length && typeof rest[rest.length - 1] === 'object' && !Array.isArray(rest[rest.length - 1])) opts = rest.pop();
  // shorthand blocks
  if (type === 'start') return { type: 'straight', args: [rest[0] || 40], opts: { ...opts, items: [['start', 0.35], ...(opts.items || [])] } };
  if (type === 'finish') return { type: 'straight', args: [rest[0] || 48], opts: { ...opts, items: [['finish', 0.3], ...(opts.items || [])] } };
  if (type === 'cp') return { type: 'straight', args: [rest[0] || 32], opts: { ...opts, items: [['cp', 0.5], ...(opts.items || [])] } };
  return { type, args: rest, opts };
}

// Local coordinates of a world point in an item's frame
export function toLocal(item, p) { return qinvrot(item.q, sub(p, item.p)); }
