// Small vector / quaternion helpers used by the physics and track code.
// Y is up. Car/piece local frame: +Z forward, +Y up, +X left.

export const v3 = (x = 0, y = 0, z = 0) => ({ x, y, z });
export const add = (a, b) => v3(a.x + b.x, a.y + b.y, a.z + b.z);
export const sub = (a, b) => v3(a.x - b.x, a.y - b.y, a.z - b.z);
export const scale = (a, s) => v3(a.x * s, a.y * s, a.z * s);
export const addS = (a, b, s) => v3(a.x + b.x * s, a.y + b.y * s, a.z + b.z * s);
export const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
export const cross = (a, b) => v3(a.y * b.z - a.z * b.y, a.z * b.x - a.x * b.z, a.x * b.y - a.y * b.x);
export const len = (a) => Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
export const norm = (a) => { const l = len(a); return l > 1e-12 ? scale(a, 1 / l) : v3(0, 1, 0); };
export const lerp = (a, b, t) => v3(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
export const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
export const smoothD = (t) => (t <= 0 || t >= 1 ? 0 : 6 * t * (1 - t));

// Quaternions {x,y,z,w}
export const q4 = (x = 0, y = 0, z = 0, w = 1) => ({ x, y, z, w });
export const qmul = (a, b) => q4(
  a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z
);
export const qnorm = (q) => { const l = Math.hypot(q.x, q.y, q.z, q.w) || 1; return q4(q.x / l, q.y / l, q.z / l, q.w / l); };
export const qaxis = (ax, ang) => { const s = Math.sin(ang / 2); const n = norm(ax); return q4(n.x * s, n.y * s, n.z * s, Math.cos(ang / 2)); };
export const qconj = (q) => q4(-q.x, -q.y, -q.z, q.w);
export function qrot(q, v) {
  // v' = q v q*
  const ix = q.w * v.x + q.y * v.z - q.z * v.y;
  const iy = q.w * v.y + q.z * v.x - q.x * v.z;
  const iz = q.w * v.z + q.x * v.y - q.y * v.x;
  const iw = -q.x * v.x - q.y * v.y - q.z * v.z;
  return v3(
    ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y,
    iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z,
    iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x
  );
}
export const qinvrot = (q, v) => qrot(qconj(q), v);

// Build a quaternion from forward (+Z) and up (+Y) vectors.
export function qbasis(fwd, up) {
  const f = norm(fwd);
  let u = sub(up, scale(f, dot(up, f)));
  u = norm(u);
  const l = cross(u, f); // left = up x fwd
  // rotation matrix columns: X=l, Y=u, Z=f
  const m00 = l.x, m01 = u.x, m02 = f.x;
  const m10 = l.y, m11 = u.y, m12 = f.y;
  const m20 = l.z, m21 = u.z, m22 = f.z;
  const tr = m00 + m11 + m22;
  let q;
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = q4((m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s);
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = q4(0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s);
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = q4((m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s);
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = q4((m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s);
  }
  return qnorm(q);
}

export const FWD = v3(0, 0, 1), UP = v3(0, 1, 0), LEFT = v3(1, 0, 0);

// Piecewise-linear lookup in a sorted [[x, y], ...] table.
export function table(tab, x) {
  if (x <= tab[0][0]) return tab[0][1];
  for (let i = 1; i < tab.length; i++) {
    if (x <= tab[i][0]) {
      const [x0, y0] = tab[i - 1], [x1, y1] = tab[i];
      return y0 + (y1 - y0) * (x - x0) / (x1 - x0);
    }
  }
  return tab[tab.length - 1][1];
}

// Deterministic PRNG for scenery
export function rng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
