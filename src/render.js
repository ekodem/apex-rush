// three.js view: track meshes, themed scenery, the car, camera, particles.
import * as THREE from '../vendor/three.module.min.js';
import { rng } from './math.js';

export const THEMES = {
  sunrise: { skyTop: '#2b4f9a', skyHor: '#ffc08a', fog: '#f4c29a', sun: '#fff1d6', ground: '#5d9a45', ground2: '#4f8a3b', accent: '#ff6b2c', accent2: '#ffd23f', road: '#3b3f46', scenery: 'pines', light: 1.0, night: false },
  canyon:  { skyTop: '#4f86d4', skyHor: '#f6dcb4', fog: '#eac9a0', sun: '#fff4e0', ground: '#c47f4b', ground2: '#b36f3e', accent: '#e8442a', accent2: '#ffb000', road: '#45403c', scenery: 'mesas', light: 1.05, night: false },
  frost:   { skyTop: '#1c3366', skyHor: '#b8d3f2', fog: '#c9dcf2', sun: '#e8f2ff', ground: '#e9f1f8', ground2: '#d9e6f2', accent: '#2fb4ff', accent2: '#ffffff', road: '#4a5260', scenery: 'snowpines', light: 0.95, night: false },
  neon:    { skyTop: '#04010d', skyHor: '#3b0f63', fog: '#1a0830', sun: '#b07cff', ground: '#0a0a16', ground2: '#12122a', accent: '#ff2fd0', accent2: '#29f0ff', road: '#1e1f2b', scenery: 'towers', light: 0.55, night: true },
  garden:  { skyTop: '#3d9be6', skyHor: '#dff5ff', fog: '#d6effa', sun: '#fffbe8', ground: '#4fae52', ground2: '#43a047', accent: '#8b5cf6', accent2: '#ff8fb1', road: '#3d4148', scenery: 'roundtrees', light: 1.05, night: false },
  sky:     { skyTop: '#2a78dc', skyHor: '#f4fbff', fog: '#e6f3ff', sun: '#ffffff', ground: '#7cc46a', ground2: '#6db35c', accent: '#ffcc22', accent2: '#ff5a5a', road: '#3a3e45', scenery: 'clouds', light: 1.1, night: false },
};

// ---------- canvas textures
function canvasTex(w, h, draw, repeat = true) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  t.anisotropy = 4;
  return t;
}
function noise(g, w, h, base, amt, n = 4000, seed = 1) {
  g.fillStyle = base; g.fillRect(0, 0, w, h);
  const r = rng(seed);
  for (let i = 0; i < n; i++) {
    const v = (r() - 0.5) * amt;
    g.fillStyle = v > 0 ? `rgba(255,255,255,${v})` : `rgba(0,0,0,${-v})`;
    g.fillRect(r() * w, r() * h, 1 + r() * 2, 1 + r() * 2);
  }
}

function makeMaterials(th) {
  const M = {};
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0, ...o });
  // road: 16 m wide x 16 m long tile, edge lines + centre dashes
  const road = canvasTex(256, 256, (g, w, h) => {
    noise(g, w, h, th.road, 0.18, 6000, 3);
    g.fillStyle = '#e9e9e9'; g.fillRect(6, 0, 6, h); g.fillRect(w - 12, 0, 6, h);
    g.fillStyle = 'rgba(255,255,255,0.75)'; g.fillRect(w / 2 - 3, 0, 6, h / 2);
  });
  road.repeat.set(1 / 16, 1 / 16); road.offset.set(0.5, 0);
  M.surf_road = std({ map: road, roughness: 0.7 });
  const dirt = canvasTex(256, 256, (g, w, h) => {
    noise(g, w, h, '#a8683d', 0.35, 9000, 5);
    const r = rng(9); g.strokeStyle = 'rgba(70,35,15,0.35)'; g.lineWidth = 3;
    for (let i = 0; i < 14; i++) { g.beginPath(); const x = r() * w; g.moveTo(x, 0); g.bezierCurveTo(x + 20, h * 0.3, x - 20, h * 0.6, x + r() * 10, h); g.stroke(); }
  });
  dirt.repeat.set(1 / 12, 1 / 12);
  M.surf_dirt = std({ map: dirt, roughness: 1 });
  const grass = canvasTex(256, 256, (g, w, h) => {
    noise(g, w, h, th.ground, 0.25, 9000, 7);
    g.fillStyle = 'rgba(0,0,0,0.06)'; g.fillRect(0, 0, w, h / 2);
  });
  grass.repeat.set(1 / 12, 1 / 12);
  M.surf_grass = std({ map: grass, roughness: 1 });
  M.surf_penalty = std({ map: grass, color: '#7a8a50', roughness: 1 });
  const ice = canvasTex(256, 256, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h); gr.addColorStop(0, '#dff4ff'); gr.addColorStop(1, '#b6def7');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const r = rng(11); g.strokeStyle = 'rgba(255,255,255,0.7)'; g.lineWidth = 1.5;
    for (let i = 0; i < 40; i++) { g.beginPath(); const x = r() * w, y = r() * h; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 30, y + 40 + r() * 60); g.stroke(); }
  });
  ice.repeat.set(1 / 10, 1 / 14);
  M.surf_ice = std({ map: ice, roughness: 0.12, metalness: 0.1 });
  const plastic = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = th.accent; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.35)'; g.lineWidth = 4;
    for (let i = 0; i <= w; i += 32) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i, h); g.stroke(); g.beginPath(); g.moveTo(0, i); g.lineTo(w, i); g.stroke(); }
  });
  plastic.repeat.set(1 / 8, 1 / 8);
  M.surf_plastic = std({ map: plastic, roughness: 0.35 });
  const kerb = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#f4f4f4'; g.fillRect(0, 0, w, h);
    g.fillStyle = th.accent; g.fillRect(0, 0, w, h / 2);
  });
  kerb.repeat.set(1, 1 / 4);
  M.walltop = std({ map: kerb, roughness: 0.6 });
  const wall = canvasTex(64, 128, (g, w, h) => {
    g.fillStyle = '#f0f2f5'; g.fillRect(0, 0, w, h);
    g.fillStyle = th.accent2; g.fillRect(0, h * 0.62, w, h * 0.12);
  });
  wall.repeat.set(1 / 1.1, 1 / 6);
  M.wallface = std({ map: wall, roughness: 0.6 });
  M.edge = std({ color: '#d9dce2' });
  const concrete = canvasTex(128, 128, (g, w, h) => noise(g, w, h, th.night ? '#2a2b3a' : '#9a9ea8', 0.2, 3000, 13));
  concrete.repeat.set(1 / 4, 1 / 8);
  M.side = std({ map: concrete });
  M.under = std({ map: concrete, color: '#888' });
  M.bank = M.surf_dirt;
  return M;
}

const PAD_STYLE = {
  turbo: ['#ffcc00', '#7a5200', 'chev'], turbo2: ['#ff2a2a', '#6a0000', 'chev'],
  reactor: ['#3dff8a', '#0a5a2a', 'chev'], reactorUp: ['#3dff8a', '#0a5a2a', 'up'], reactorDown: ['#3dff8a', '#0a5a2a', 'down'],
  engineoff: ['#ff7a00', '#4a1d00', 'power'], nosteer: ['#a855f7', '#2a0a4a', 'wheel'], nobrake: ['#ff9f1c', '#4a2a00', 'brake'],
  fragile: ['#4dd8ff', '#0a3a4a', 'crack'], slowmo: ['#4c6fff', '#0a1a5a', 'clock'], cruise: ['#14b8a6', '#063a35', 'cruise'],
  reset: ['#ffffff', '#1b7f3a', 'reset'],
};
function padTexture(type) {
  const [c1, c2, icon] = PAD_STYLE[type] || ['#fff', '#000', 'chev'];
  return canvasTex(256, 128, (g, w, h) => {
    g.fillStyle = c2; g.fillRect(0, 0, w, h);
    g.fillStyle = c1; g.strokeStyle = c1; g.lineWidth = 12; g.lineCap = 'round'; g.lineJoin = 'round';
    const cx = w / 2, cy = h / 2;
    if (icon === 'chev' || icon === 'up' || icon === 'down') {
      for (let i = 0; i < 3; i++) { const y = 26 + i * 34; g.beginPath(); g.moveTo(cx - 70, y - 18); g.lineTo(cx, y + 14); g.lineTo(cx + 70, y - 18); g.stroke(); }
      if (icon !== 'chev') { g.font = 'bold 40px sans-serif'; g.textAlign = 'center'; g.fillText(icon === 'up' ? '▲' : '▼', 30, cy + 14); g.fillText(icon === 'up' ? '▲' : '▼', w - 30, cy + 14); }
    } else if (icon === 'power') {
      g.beginPath(); g.arc(cx, cy, 38, -Math.PI * 0.3, Math.PI * 1.3); g.stroke(); g.beginPath(); g.moveTo(cx, cy - 48); g.lineTo(cx, cy); g.stroke();
    } else if (icon === 'wheel') {
      g.beginPath(); g.arc(cx, cy, 40, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(cx - 40, cy); g.lineTo(cx + 40, cy); g.moveTo(cx, cy); g.lineTo(cx, cy + 40); g.stroke();
      g.strokeStyle = '#ff3b3b'; g.beginPath(); g.moveTo(cx - 55, cy - 50); g.lineTo(cx + 55, cy + 50); g.stroke();
    } else if (icon === 'brake') {
      g.beginPath(); g.arc(cx, cy, 36, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.arc(cx, cy, 52, Math.PI * 0.75, Math.PI * 1.25); g.stroke(); g.beginPath(); g.arc(cx, cy, 52, -Math.PI * 0.25, Math.PI * 0.25); g.stroke();
      g.strokeStyle = '#ff3b3b'; g.beginPath(); g.moveTo(cx - 55, cy - 50); g.lineTo(cx + 55, cy + 50); g.stroke();
    } else if (icon === 'crack') {
      g.beginPath(); g.moveTo(cx - 60, cy - 30); g.lineTo(cx - 20, cy + 10); g.lineTo(cx + 5, cy - 25); g.lineTo(cx + 30, cy + 25); g.lineTo(cx + 65, cy - 5); g.stroke();
    } else if (icon === 'clock') {
      g.beginPath(); g.arc(cx, cy, 42, 0, Math.PI * 2); g.stroke(); g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx, cy - 28); g.moveTo(cx, cy); g.lineTo(cx + 22, cy + 8); g.stroke();
    } else if (icon === 'cruise') {
      g.beginPath(); g.arc(cx, cy + 15, 46, Math.PI, 0); g.stroke(); g.beginPath(); g.moveTo(cx, cy + 15); g.lineTo(cx + 30, cy - 15); g.stroke();
    } else if (icon === 'reset') {
      g.beginPath(); g.arc(cx, cy, 38, -Math.PI * 0.2, Math.PI * 1.5); g.stroke(); g.beginPath(); g.moveTo(cx + 34, cy - 40); g.lineTo(cx + 34, cy - 12); g.lineTo(cx + 8, cy - 18); g.stroke();
    }
  }, false);
}

function bannerTexture(text, bg, fg) {
  return canvasTex(512, 64, (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    if (text === 'FINISH' || text === 'START') {
      const s = 16; for (let y = 0; y < h; y += s) for (let x = 0; x < 64; x += s) { g.fillStyle = ((x + y) / s) % 2 ? '#111' : '#fff'; g.fillRect(x, y, s, s); g.fillRect(w - 64 + x, y, s, s); }
    }
    g.fillStyle = fg; g.font = 'bold 40px "Archivo Black", Impact, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, w / 2, h / 2 + 2);
  }, false);
}

// ---------- the car: an original open-wheel racer built from primitives
export function buildCar(colors = { body: '#0fb5a8', accent: '#ff5a36', dark: '#1a1d24' }, ghost = false) {
  const root = new THREE.Group();
  const mat = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.45, metalness: 0.15, ...(ghost ? { transparent: true, opacity: 0.35, depthWrite: false } : {}), ...o });
  const body = mat(colors.body), acc = mat(colors.accent), dark = mat(colors.dark, { roughness: 0.7 }), tyre = mat('#15161a', { roughness: 0.95 }), rim = mat('#c9ced6', { metalness: 0.6, roughness: 0.3 });
  const box = (w, h, l, m, x, y, z) => { const g = new THREE.Mesh(new THREE.BoxGeometry(w, h, l), m); g.position.set(x, y, z); g.castShadow = !ghost; root.add(g); return g; };
  // tub and tapered nose
  box(0.86, 0.42, 2.6, body, 0, 0.02, -0.15);
  const nose = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.42, 1.5, 4, 1), body);
  nose.rotation.x = Math.PI / 2; nose.rotation.y = Math.PI / 4; nose.scale.set(1.15, 1, 0.55); nose.position.set(0, -0.04, 1.85); nose.castShadow = !ghost; root.add(nose);
  // sidepods with intakes
  box(0.46, 0.36, 1.5, body, 0.68, -0.02, -0.15); box(0.46, 0.36, 1.5, body, -0.68, -0.02, -0.15);
  box(0.48, 0.1, 1.52, acc, 0.68, 0.17, -0.15); box(0.48, 0.1, 1.52, acc, -0.68, 0.17, -0.15);
  box(0.36, 0.22, 0.05, dark, 0.68, 0.0, 0.62); box(0.36, 0.22, 0.05, dark, -0.68, 0.0, 0.62);
  // cockpit + helmet + airbox fin
  box(0.56, 0.06, 0.9, dark, 0, 0.25, 0.25);
  const helm = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), acc); helm.position.set(0, 0.36, 0.05); root.add(helm);
  box(0.3, 0.42, 1.1, body, 0, 0.36, -0.75);
  box(0.04, 0.3, 1.0, acc, 0, 0.62, -0.9);
  // front wing
  box(2.1, 0.05, 0.45, acc, 0, -0.27, 2.35); box(0.05, 0.22, 0.5, dark, 1.05, -0.2, 2.35); box(0.05, 0.22, 0.5, dark, -1.05, -0.2, 2.35);
  // rear wing
  box(1.7, 0.07, 0.42, acc, 0, 0.62, -1.95); box(1.7, 0.05, 0.3, body, 0, 0.5, -1.9);
  box(0.05, 0.42, 0.5, dark, 0.85, 0.5, -1.95); box(0.05, 0.42, 0.5, dark, -0.85, 0.5, -1.95);
  box(0.12, 0.4, 0.12, dark, 0, 0.34, -1.85);
  // number roundel
  const num = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.34), new THREE.MeshBasicMaterial({ map: canvasTex(64, 64, (g) => { g.fillStyle = '#fff'; g.beginPath(); g.arc(32, 32, 30, 0, 7); g.fill(); g.fillStyle = '#111'; g.font = 'bold 36px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('7', 32, 34); }, false), transparent: true, opacity: ghost ? 0.4 : 1 }));
  num.position.set(0, 0.235, 1.15); num.rotation.x = -Math.PI / 2; num.rotation.z = Math.PI; root.add(num);
  // wheels (+X is left)
  const wheels = [];
  const wdefs = [[0.95, 1.55, 0.34], [-0.95, 1.55, 0.34], [0.95, -1.45, 0.42], [-0.95, -1.45, 0.42]];
  for (const [x, z, w] of wdefs) {
    const pivot = new THREE.Group(); pivot.position.set(x, -0.14, z); root.add(pivot);
    const spin = new THREE.Group(); pivot.add(spin);
    const t = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, w, 18), tyre); t.rotation.z = Math.PI / 2; t.castShadow = !ghost; spin.add(t);
    const r = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, w + 0.02, 8), rim); r.rotation.z = Math.PI / 2; spin.add(r);
    const mark = new THREE.Mesh(new THREE.BoxGeometry(w + 0.04, 0.06, 0.3), acc); spin.add(mark);
    // suspension arms
    const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(x) - 0.4, 0.04, 0.08), dark); arm.position.set(x > 0 ? -(Math.abs(x) - 0.4) / 2 : (Math.abs(x) - 0.4) / 2, 0.1, 0); pivot.add(arm);
    wheels.push({ pivot, spin, base: -0.14 });
  }
  root.userData.wheels = wheels;
  return root;
}

// ---------- particles (smoke / sparks / boost flames)
class Particles {
  constructor(scene, color, size, max = 160, additive = false) {
    this.max = max; this.n = 0;
    this.pos = new Float32Array(max * 3); this.vel = new Float32Array(max * 3); this.life = new Float32Array(max);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const tex = canvasTex(64, 64, (g) => { const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); }, false);
    this.mat = new THREE.PointsMaterial({ color, size, map: tex, transparent: true, depthWrite: false, opacity: 0.6, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending, sizeAttenuation: true });
    this.points = new THREE.Points(geo, this.mat); this.points.frustumCulled = false;
    scene.add(this.points);
    this.i = 0;
  }
  emit(p, v, life) {
    const i = this.i; this.i = (this.i + 1) % this.max;
    this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
    this.vel[i * 3] = v.x; this.vel[i * 3 + 1] = v.y; this.vel[i * 3 + 2] = v.z; this.life[i] = life;
  }
  update(dt) {
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { this.pos[i * 3 + 1] = -9999; continue; }
      this.life[i] -= dt;
      this.pos[i * 3] += this.vel[i * 3] * dt; this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt; this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.points.geometry.attributes.position.needsUpdate = true;
  }
}

export class View {
  constructor(canvas) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, 1, 0.3, 4000);
    this.trackGroup = new THREE.Group(); this.scene.add(this.trackGroup);
    this.car = buildCar(); this.scene.add(this.car);
    this.ghost = buildCar({ body: '#ffffff', accent: '#aaccff', dark: '#556' }, true); this.ghost.visible = false; this.scene.add(this.ghost);
    this.hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1.2); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight(0xffffff, 2.2); this.scene.add(this.sun); this.scene.add(this.sun.target);
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera; sc.left = -40; sc.right = 40; sc.top = 40; sc.bottom = -40; sc.near = 1; sc.far = 300;
    this.sun.shadow.bias = -0.0008;
    this.smoke = new Particles(this.scene, 0xdddddd, 2.2, 200);
    this.flame = new Particles(this.scene, 0xff8a2a, 1.2, 120, true);
    this.dust = new Particles(this.scene, 0xc08050, 2.6, 160);
    this.cam = { pos: new THREE.Vector3(), fwd: new THREE.Vector3(0, 0, 1), up: new THREE.Vector3(0, 1, 0), init: false };
    this.camMode = 0;
    this.setQuality('high');
    this._v = new THREE.Vector3(); this._q = new THREE.Quaternion();
  }

  setQuality(q) {
    this.quality = q;
    const dpr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1);
    this.renderer.setPixelRatio(dpr);
    this.renderer.shadowMap.enabled = q !== 'low';
    this.sun.castShadow = q !== 'low';
  }

  resize(w, h) { this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); }

  loadTrack(track, themeName) {
    const th = THEMES[themeName] || THEMES.sunrise;
    this.theme = th;
    // clear
    this.scene.remove(this.trackGroup);
    this.trackGroup.traverse((o) => { o.geometry?.dispose?.(); });
    this.trackGroup = new THREE.Group(); this.scene.add(this.trackGroup);
    const G = this.trackGroup;
    const M = makeMaterials(th);
    // sky + fog
    this.scene.fog = new THREE.Fog(th.fog, 250, 2600);
    this.scene.background = new THREE.Color(th.skyHor);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(3000, 24, 12), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { top: { value: new THREE.Color(th.skyTop) }, hor: { value: new THREE.Color(th.skyHor) }, sunDir: { value: new THREE.Vector3(0.4, 0.35, -0.85).normalize() }, sunCol: { value: new THREE.Color(th.sun) } },
      vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
      fragmentShader: 'uniform vec3 top; uniform vec3 hor; uniform vec3 sunDir; uniform vec3 sunCol; varying vec3 vP; void main(){ float h = max(vP.y,0.0); vec3 c = mix(hor, top, pow(h,0.55)); float s = max(dot(normalize(vP), sunDir),0.0); c += sunCol*pow(s,400.0)*1.5 + sunCol*pow(s,8.0)*0.25; gl_FragColor = vec4(c,1.0); }',
    }));
    sky.renderOrder = -1; G.add(sky); this.sky = sky;
    this.hemi.color.set(th.night ? '#8a7cff' : '#ffffff'); this.hemi.groundColor.set(th.ground);
    this.hemi.intensity = 1.25 * th.light; this.sun.intensity = 2.4 * th.light; this.sun.color.set(th.sun);
    this.sunDir = new THREE.Vector3(0.4, 0.75, -0.55).normalize();
    // ground
    const gTex = canvasTex(256, 256, (g, w, h) => {
      noise(g, w, h, th.ground, 0.22, 7000, 17);
      if (th.night) { g.strokeStyle = th.accent2; g.globalAlpha = 0.35; g.lineWidth = 2; g.strokeRect(0, 0, w, h); g.globalAlpha = 1; }
      else { g.fillStyle = th.ground2; g.fillRect(0, 0, w, h / 2); }
    });
    gTex.repeat.set(200, 200);
    const ground = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000), new THREE.MeshStandardMaterial({ map: gTex, roughness: 1, ...(th.night ? { emissive: new THREE.Color(th.accent2), emissiveMap: gTex, emissiveIntensity: 0.25 } : {}) }));
    ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true; G.add(ground);
    // track meshes
    for (const key in track.meshes) {
      const m = track.meshes[key];
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(m.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(m.nrm, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(m.uv, 2));
      const mesh = new THREE.Mesh(geo, M[key] || M.side);
      mesh.receiveShadow = true; mesh.castShadow = key !== 'under' && !key.startsWith('surf');
      G.add(mesh);
    }
    this.addSupports(track, M, th);
    this.addItems(track, th);
    this.addScenery(track, th);
  }

  addSupports(track, M, th) {
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshStandardMaterial({ color: th.night ? '#2a2a40' : '#c9ccd3', roughness: 0.8 });
    const list = [];
    let acc = 0, last = null;
    for (const f of track.frames) {
      if (last) acc += Math.hypot(f.p.x - last.p.x, f.p.z - last.p.z);
      last = f;
      const up = new THREE.Vector3(0, 1, 0).applyQuaternion(new THREE.Quaternion(f.q.x, f.q.y, f.q.z, f.q.w));
      if (acc < 28 || f.p.y < 3 || up.y < 0.85) continue;
      acc = 0;
      list.push(f);
    }
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    const m4 = new THREE.Matrix4();
    list.forEach((f, i) => {
      const h = f.p.y - 1.2;
      m4.compose(new THREE.Vector3(f.p.x, h / 2, f.p.z), new THREE.Quaternion(), new THREE.Vector3(2.2, h, 2.2));
      inst.setMatrixAt(i, m4);
    });
    inst.castShadow = true; inst.receiveShadow = true;
    this.trackGroup.add(inst);
  }

  addItems(track, th) {
    const G = this.trackGroup;
    const padTex = {};
    this.gates = [];
    for (const it of track.items) {
      const q = new THREE.Quaternion(it.q.x, it.q.y, it.q.z, it.q.w);
      const grp = new THREE.Group(); grp.position.set(it.p.x, it.p.y, it.p.z); grp.quaternion.copy(q); G.add(grp);
      if (PAD_STYLE[it.type]) {
        padTex[it.type] = padTex[it.type] || padTexture(it.type);
        const w = it.W * 1.6;
        const pad = new THREE.Mesh(new THREE.PlaneGeometry(w, it.len), new THREE.MeshStandardMaterial({ map: padTex[it.type], emissive: new THREE.Color(PAD_STYLE[it.type][0]), emissiveMap: padTex[it.type], emissiveIntensity: 0.6, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
        pad.rotation.x = -Math.PI / 2; pad.position.y = 0.03; pad.receiveShadow = true; grp.add(pad);
      } else if (it.type === 'cp' || it.type === 'start' || it.type === 'finish') {
        const ice = it.kind === 'ice';
        const half = it.W + (ice ? 5.6 : 1.6), H = ice ? 9.5 : 8;
        const col = it.type === 'cp' ? th.accent2 : it.type === 'finish' ? '#ffffff' : '#3ddc84';
        const pm = new THREE.MeshStandardMaterial({ color: '#22252d', roughness: 0.5 });
        for (const sx of [-1, 1]) {
          const p = new THREE.Mesh(new THREE.BoxGeometry(0.9, H, 0.9), pm); p.position.set(sx * half, H / 2 - 1, 0); p.castShadow = true; grp.add(p);
          const glow = new THREE.Mesh(new THREE.BoxGeometry(0.25, H - 1.5, 0.95), new THREE.MeshBasicMaterial({ color: col })); glow.position.set(sx * (half - 0.35), H / 2 - 1, 0); grp.add(glow);
        }
        const label = it.type === 'cp' ? 'CHECKPOINT' : it.type.toUpperCase();
        const bt = bannerTexture(label, '#16181e', col);
        const beam = new THREE.Mesh(new THREE.BoxGeometry(half * 2 + 0.9, 1.6, 0.6), [pm, pm, pm, pm, new THREE.MeshBasicMaterial({ map: bt }), new THREE.MeshBasicMaterial({ map: bt })]);
        beam.position.y = H - 1.4; beam.castShadow = true; grp.add(beam);
        // flip back face text
        this.gates.push({ item: it, grp });
      }
    }
  }

  addScenery(track, th) {
    const G = this.trackGroup;
    const r = rng(track.def.id ? [...track.def.id].reduce((a, c) => a * 31 + c.charCodeAt(0), 7) : 7);
    const b = track.bounds, pad = 260;
    const cx = (b.minx + b.maxx) / 2, cz = (b.minz + b.maxz) / 2;
    // coarse occupancy grid of the track to keep scenery off it
    const cell = 20, occ = new Set();
    for (const c of track.centerline) for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) occ.add((Math.floor(c.p.x / cell) + dx) + ',' + (Math.floor(c.p.z / cell) + dz));
    const spots = (n, rmin, rmax) => {
      const out = [];
      for (let i = 0; i < n * 3 && out.length < n; i++) {
        const x = b.minx - pad + r() * (b.maxx - b.minx + pad * 2), z = b.minz - pad + r() * (b.maxz - b.minz + pad * 2);
        if (occ.has(Math.floor(x / cell) + ',' + Math.floor(z / cell))) continue;
        out.push({ x, z, s: rmin + r() * (rmax - rmin), r: r() });
      }
      return out;
    };
    const inst = (geo, mat, list, f) => {
      const m = new THREE.InstancedMesh(geo, mat, list.length), m4 = new THREE.Matrix4();
      list.forEach((s, i) => { f(m4, s); m.setMatrixAt(i, m4); });
      m.castShadow = true; m.receiveShadow = true; G.add(m); return m;
    };
    const Q = new THREE.Quaternion(), V = (x, y, z) => new THREE.Vector3(x, y, z);
    const std = (c, o = {}) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.9, flatShading: true, ...o });
    if (th.scenery === 'pines' || th.scenery === 'snowpines') {
      const list = spots(420, 0.8, 1.6);
      const leaf = std(th.scenery === 'snowpines' ? '#e9f2f8' : '#2f6b3a');
      inst(new THREE.ConeGeometry(4, 14, 7), leaf, list, (m4, s) => m4.compose(V(s.x, 7 * s.s + 2 * s.s, s.z), Q, V(s.s, s.s, s.s)));
      inst(new THREE.CylinderGeometry(0.5, 0.7, 4, 5), std('#5a3a22'), list, (m4, s) => m4.compose(V(s.x, 2 * s.s, s.z), Q, V(s.s, s.s, s.s)));
      this.mountains(G, th, cx, cz, th.scenery === 'snowpines' ? '#f2f6fb' : '#6f8fb5');
    } else if (th.scenery === 'mesas') {
      const list = spots(70, 18, 60);
      inst(new THREE.CylinderGeometry(1, 1.25, 1, 7), std('#b2502e'), list, (m4, s) => m4.compose(V(s.x, s.s * 0.6, s.z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), s.r * 6), V(s.s, s.s * 1.2, s.s * 0.8)));
      const rocks = spots(200, 2, 7);
      inst(new THREE.DodecahedronGeometry(1, 0), std('#9c4a2c'), rocks, (m4, s) => m4.compose(V(s.x, s.s * 0.4, s.z), new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), s.r * 6), V(s.s, s.s * 0.7, s.s)));
      const cacti = spots(160, 0.7, 1.4);
      inst(new THREE.CylinderGeometry(0.6, 0.7, 7, 6), std('#4f7a3a'), cacti, (m4, s) => m4.compose(V(s.x, 3.5 * s.s, s.z), Q, V(s.s, s.s, s.s)));
      this.mountains(G, th, cx, cz, '#c46b45');
    } else if (th.scenery === 'towers') {
      const list = spots(160, 20, 90);
      const tex = canvasTex(64, 128, (g, w, h) => { g.fillStyle = '#0a0a14'; g.fillRect(0, 0, w, h); for (let y = 4; y < h; y += 8) for (let x = 4; x < w; x += 8) { if (Math.random() < 0.45) { g.fillStyle = Math.random() < 0.5 ? th.accent : th.accent2; g.globalAlpha = 0.5 + Math.random() * 0.5; g.fillRect(x, y, 4, 4); } } g.globalAlpha = 1; });
      const mat = new THREE.MeshStandardMaterial({ color: '#111122', emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 1.1, map: tex });
      inst(new THREE.BoxGeometry(1, 1, 1), mat, list, (m4, s) => m4.compose(V(s.x, s.s * 1.5, s.z), Q, V(14 + s.r * 16, s.s * 3, 14 + s.r * 12)));
      // light rings along the track
      const ringMat = new THREE.MeshBasicMaterial({ color: th.accent });
      const ringMat2 = new THREE.MeshBasicMaterial({ color: th.accent2 });
      let acc = 0, k = 0;
      for (let i = 1; i < track.centerline.length; i++) {
        const c = track.centerline[i], p = track.centerline[i - 1];
        if (c.gap || p.gap) continue;
        acc += Math.hypot(c.p.x - p.p.x, c.p.y - p.p.y, c.p.z - p.p.z);
        if (acc < 60) continue; acc = 0; k++;
        const ring = new THREE.Mesh(new THREE.TorusGeometry(c.W + 5, 0.35, 6, 32, Math.PI), k % 2 ? ringMat : ringMat2);
        ring.position.set(c.p.x, c.p.y, c.p.z); ring.quaternion.set(c.q.x, c.q.y, c.q.z, c.q.w); G.add(ring);
      }
    } else if (th.scenery === 'roundtrees') {
      const list = spots(380, 0.8, 1.7);
      const cols = ['#2e8b3e', '#3fa34d', '#57b65f'];
      cols.forEach((c, ci) => {
        const sub = list.filter((_, i) => i % 3 === ci);
        inst(new THREE.IcosahedronGeometry(4, 0), std(c), sub, (m4, s) => m4.compose(V(s.x, 7 * s.s, s.z), Q, V(s.s, s.s * 1.1, s.s)));
      });
      inst(new THREE.CylinderGeometry(0.5, 0.7, 5, 5), std('#6b4a2e'), list, (m4, s) => m4.compose(V(s.x, 2.5 * s.s, s.z), Q, V(s.s, s.s, s.s)));
      const fl = spots(500, 0.6, 1.2);
      inst(new THREE.IcosahedronGeometry(0.6, 0), std(th.accent2), fl, (m4, s) => m4.compose(V(s.x, 0.4, s.z), Q, V(s.s, s.s, s.s)));
      this.mountains(G, th, cx, cz, '#7fb3a0');
    } else if (th.scenery === 'clouds') {
      const list = spots(120, 8, 22);
      const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, flatShading: true, transparent: true, opacity: 0.92 });
      inst(new THREE.IcosahedronGeometry(1, 1), mat, list, (m4, s) => m4.compose(V(s.x, 25 + s.r * 70, s.z), Q, V(s.s * 2.2, s.s * 0.8, s.s * 1.4)));
      const trees = spots(250, 0.8, 1.4);
      inst(new THREE.ConeGeometry(4, 12, 7), std('#3d8a45'), trees, (m4, s) => m4.compose(V(s.x, 6 * s.s, s.z), Q, V(s.s, s.s, s.s)));
      this.mountains(G, th, cx, cz, '#9ec0e8');
    }
  }

  mountains(G, th, cx, cz, color) {
    const r = rng(99);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 1, flatShading: true });
    const geo = new THREE.ConeGeometry(1, 1, 6);
    const n = 46;
    const m = new THREE.InstancedMesh(geo, mat, n), m4 = new THREE.Matrix4();
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r() * 0.1, d = 1500 + r() * 500, h = 120 + r() * 260, w = 180 + r() * 220;
      m4.compose(new THREE.Vector3(cx + Math.cos(a) * d, h / 2 - 5, cz + Math.sin(a) * d), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r() * 3), new THREE.Vector3(w, h, w));
      m.setMatrixAt(i, m4);
    }
    G.add(m);
  }

  // pose: {pos, q, wheels, steer} interpolated by caller
  updateCar(state, dt, carSim) {
    const c = this.car;
    c.position.set(state.pos.x, state.pos.y, state.pos.z);
    c.quaternion.set(state.q.x, state.q.y, state.q.z, state.q.w);
    const W = c.userData.wheels;
    for (let i = 0; i < 4; i++) {
      const w = carSim.wheels[i];
      W[i].pivot.position.y = W[i].base + (0.1 - w.comp) * 0.6;
      W[i].pivot.rotation.y = w.steerVis || 0;
      W[i].spin.rotation.x = w.spin;
    }
    // particles
    const sp = carSim.speed;
    const slide = Math.abs(carSim.slip) > 0.12 && sp > 8 && carSim.grounded >= 2;
    const fwd = this._v.set(0, 0, 1).applyQuaternion(c.quaternion).clone();
    const left = new THREE.Vector3(1, 0, 0).applyQuaternion(c.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(c.quaternion);
    const rear = c.position.clone().addScaledVector(fwd, -1.5).addScaledVector(up, -0.45);
    const surf = carSim.surfName;
    if ((slide || carSim.drift) && Math.random() < 0.9) {
      for (const sx of [-1, 1]) {
        const p = rear.clone().addScaledVector(left, sx * 0.95);
        const sys = surf === 'dirt' || surf === 'grass' ? this.dust : this.smoke;
        sys.emit(p, { x: (Math.random() - 0.5) * 3, y: 1 + Math.random() * 2, z: (Math.random() - 0.5) * 3 }, 0.9);
      }
    }
    if (carSim.boostT > 0 || carSim.reactorT > 0) {
      const p = c.position.clone().addScaledVector(fwd, -2.3).addScaledVector(up, 0.1);
      for (let k = 0; k < 2; k++) this.flame.emit(p, { x: -fwd.x * 18 + (Math.random() - 0.5) * 3, y: -fwd.y * 18 + (Math.random() - 0.5) * 3, z: -fwd.z * 18 + (Math.random() - 0.5) * 3 }, 0.25);
    }
    this.smoke.update(dt); this.dust.update(dt); this.flame.update(dt);
    // shadow follows car
    if (this.sun.castShadow) {
      this.sun.target.position.copy(c.position);
      this.sun.position.copy(c.position).addScaledVector(this.sunDir, 120);
    }
  }

  updateGhost(pose) {
    if (!pose) { this.ghost.visible = false; return; }
    this.ghost.visible = true;
    this.ghost.position.set(pose[0], pose[1], pose[2]);
    this.ghost.quaternion.set(pose[3], pose[4], pose[5], pose[6]);
  }

  // chase camera. snap=true right after spawn/respawn
  updateCamera(state, carSim, dt, snap = false) {
    const cam = this.cam;
    const q = this._q.set(state.q.x, state.q.y, state.q.z, state.q.w);
    const carPos = new THREE.Vector3(state.pos.x, state.pos.y, state.pos.z);
    const carF = new THREE.Vector3(0, 0, 1).applyQuaternion(q);
    const carU = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    // follow car's up while it's on the track (loops, wallrides), drift back to world up in the air
    const upT = carSim.grounded >= 2 ? carU : new THREE.Vector3(0, 1, 0);
    const kU = snap ? 1 : 1 - Math.exp(-dt * (carSim.grounded >= 2 ? 6 : 1.5));
    cam.up.lerp(upT, kU).normalize();
    // heading: use velocity direction when moving fast (shows drifts), else car forward
    const vel = new THREE.Vector3(carSim.vel.x, carSim.vel.y, carSim.vel.z);
    let dirT = carF.clone();
    if (carSim.speed > 15 && carSim.grounded >= 2) dirT.lerp(vel.clone().normalize(), 0.35);
    if (carSim.grounded === 0 && carSim.speed > 10) dirT = vel.clone().normalize().lerp(carF, 0.3);
    dirT.addScaledVector(cam.up, -dirT.dot(cam.up)).normalize();
    const kF = snap ? 1 : 1 - Math.exp(-dt * 9);
    cam.fwd.lerp(dirT, kF).normalize();
    const kmh = carSim.speed * 3.6;
    let dist, height, look;
    if (this.camMode === 0) { dist = 6.6 + Math.min(kmh, 600) * 0.004; height = 2.3; look = 4; }
    else if (this.camMode === 1) { dist = 10 + Math.min(kmh, 600) * 0.005; height = 3.6; look = 6; }
    else { dist = -0.3; height = 0.75; look = 12; }
    const target = carPos.clone().addScaledVector(cam.fwd, -dist).addScaledVector(cam.up, height);
    // keep the camera out of walls: pull it in front of the first surface between car and camera
    if (this.raycast && this.camMode !== 2) {
      const from = carPos.clone().addScaledVector(carU, 0.8);
      const d = target.clone().sub(from); const L = d.length();
      if (L > 0.1) {
        d.divideScalar(L);
        const hit = this.raycast({ x: from.x, y: from.y, z: from.z }, { x: d.x, y: d.y, z: d.z }, L);
        if (hit) target.copy(from).addScaledVector(d, Math.max(0.5, hit.t - 0.6));
      }
    }
    if (this.camMode === 2) { target.copy(carPos).addScaledVector(carF, -0.2).addScaledVector(carU, 0.72); cam.pos.copy(target); }
    else if (snap || !cam.init) cam.pos.copy(target);
    else cam.pos.lerp(target, 1 - Math.exp(-dt * 16));
    cam.init = true;
    const lookAt = this.camMode === 2 ? carPos.clone().addScaledVector(carF, look).addScaledVector(carU, 0.6) : carPos.clone().addScaledVector(cam.fwd, look).addScaledVector(cam.up, 0.9);
    this.camera.position.copy(cam.pos);
    this.camera.up.copy(this.camMode === 2 ? carU : cam.up);
    this.camera.lookAt(lookAt);
    const fovT = 68 + Math.min(kmh, 900) * 0.022 + (carSim.boostT > 0 ? 4 : 0);
    this.camera.fov += (fovT - this.camera.fov) * (1 - Math.exp(-dt * 4));
    this.camera.updateProjectionMatrix();
    this.car.visible = this.camMode !== 2;
  }

  render() { this.renderer.render(this.scene, this.camera); }
}
