// Original maps. Pieces chain head-to-tail. Turn angles: + left, - right (degrees).
import { P } from './tuning.js';

const D2R = Math.PI / 180;

// Jump: kicker of `up` degrees, then a landing ramp placed on the car's ballistic path
// for a design speed (km/h). Returns a list of pieces.
export function jump(kmh, up = 10, opts = {}) {
  const { drop = 0, surface = 'road', land = 70, profile } = opts;
  const v = kmh / 3.6, A = up * D2R, g = P.gravity;
  // kicker radius grows with speed so the car is fully redirected (~2.5 g of lift)
  const R = opts.R ?? Math.max(40, (v * v) / (2.5 * g));
  const y = (x) => x * Math.tan(A) - g * x * x / (2 * v * v * Math.cos(A) ** 2);
  // touchdown x where y = -drop
  const a = g / (2 * v * v * Math.cos(A) ** 2), b = Math.tan(A);
  const xt = (b + Math.sqrt(b * b + 4 * a * drop)) / (2 * a);
  const xs = xt * (opts.catch ?? 0.38);
  const ys = y(xs) - 3;
  const B = Math.atan2(ys + drop, xt - xs); // landing ramp slope (down)
  const rampLen = (xt - xs) / Math.cos(B) + land * 0.25;
  const o = { surface, ...(profile ? { profile } : {}) };
  return [
    ['up', R, up, o],
    ['gap', xs, ys, -B / D2R],
    ['straight', rampLen, { ...o, profile: profile || 'road' }],
    ['up', Math.max(110, (v * v) / (3 * g)), B / D2R, o],
  ];
}

const flat = (L, o = {}) => ['straight', L, o];

export const MAPS = [
  {
    id: 'sunrise', name: 'Sunrise Circuit', theme: 'sunrise', author: 29.5,
    blurb: 'Tarmac warm-up: banked sweepers, a gap jump and a loop.',
    start: { p: [0, 12, 0], yaw: 0 },
    pieces: [
      ['start'], flat(150),
      ['turn', 72, -90, { bank: 18 }],
      ['cp'], flat(40),
      ['turn', 44, 70], ['turn', 44, -70],
      flat(90),
      ...jump(262, 8, { drop: 2 }),
      ['cp'], flat(70),
      ['turn', 90, -100, { bank: 24 }],
      flat(70),
      ['loop', 26, -1],
      flat(50),
      ['turn', 60, 180, { bank: 22 }],
      flat(80, { items: [['turbo', 0.5]] }),
      ['turn', 120, -45, { bank: 10 }],
      ['finish'],
    ],
  },
  {
    id: 'canyon', name: 'Red Canyon', theme: 'canyon', author: 35.6,
    blurb: 'Dirt slides. Hold the sweet-spot angle to gain speed.',
    start: { p: [0, 10, 0], yaw: 0 },
    pieces: [
      ['start'], flat(90),
      ['straight', 60, { surface: 'dirt' }],
      ['turn', 50, 90, { surface: 'dirt' }],
      ['slope', 90, 8, { surface: 'dirt' }],
      ['cp', 32, { surface: 'dirt' }],
      ['turn', 40, -110, { surface: 'dirt' }],
      ['straight', 70, { surface: 'dirt' }],
      ...jump(182, 12, { drop: 0, surface: 'dirt' }),
      ['straight', 50, { surface: 'dirt' }],
      ['turn', 45, 120, { surface: 'dirt' }],
      ['slope', 80, -8, { surface: 'dirt' }],
      ['cp', 32, { surface: 'dirt' }],
      ['turn', 36, -80, { surface: 'dirt' }], ['turn', 36, 80, { surface: 'dirt' }],
      ['straight', 40, { surface: 'dirt' }],
      flat(50, { items: [['turbo', 0.5]] }),
      ['turn', 70, -90, { bank: 15 }],
      flat(70),
      ...jump(264, 8, { drop: 3 }),
      flat(60),
      ['finish'],
    ],
  },
  {
    id: 'frost', name: 'Glacier Run', theme: 'frost', author: 42.6,
    blurb: 'Bobsleigh ice: let the walls turn you, keep the nose straight.',
    start: { p: [0, 34, 0], yaw: 0 },
    pieces: [
      ['start', 40, { profile: 'ice' }], flat(60, { profile: 'ice' }),
      ['slope', 120, -6, { surface: 'ice' }],
      ['turn', 90, -90, { surface: 'ice' }],
      ['straight', 40, { surface: 'ice' }],
      ['turn', 80, 100, { surface: 'ice' }],
      ['slope', 100, -5, { surface: 'ice' }],
      ['cp', 32, { profile: 'ice' }],
      ['turn', 70, -70, { profile: 'ice' }],
      ['straight', 40, { surface: 'ice' }],
      ['turn', 75, 80, { surface: 'ice' }], ['turn', 75, -80, { surface: 'ice' }],
      ['slope', 100, -6, { surface: 'ice' }],
      ['cp', 32, { profile: 'ice' }],
      ['turn', 95, 140, { surface: 'ice' }],
      ['straight', 50, { surface: 'ice' }],
      flat(40, { profile: 'ice', items: [['turbo', 0.5]] }),
      flat(60),
      ...jump(335, 7, { drop: 3, land: 120 }),
      flat(80),
      ['finish'],
    ],
  },
  {
    id: 'neon', name: 'Neon Overdrive', theme: 'neon', author: 32.6,
    blurb: 'Full speed at night: red turbos, a wallride and a reactor flight.',
    start: { p: [0, 70, 0], yaw: 0 },
    pieces: [
      ['start'], flat(60, { items: [['turbo2', 0.6]] }),
      ['slope', 300, -30],
      flat(80),
      ['turn', 140, -60, { bank: 25 }],
      ['cp'],
      ['turn', 140, 120, { bank: 50, bankRamp: 0.4 }],
      flat(60),
      ['slope', 260, -22],
      ['cp', 32, { items: [['turbo2', 0.8]] }],
      ['loop', 34, 1],
      flat(60, { items: [['reactor', 0.6]] }),
      ...jump(380, 7, { drop: 6, land: 140 }),
      flat(120),
      ['turn', 220, -90, { bank: 30 }],
      ['cp'],
      ['turn', 160, 90, { bank: 30 }],
      flat(100),
      ['finish'],
    ],
  },
  {
    id: 'glitch', name: 'Glitch Garden', theme: 'garden', author: 39.6,
    blurb: 'Effect blocks: engine off, no steering, cruise, slow-mo, fragile.',
    start: { p: [0, 26, 0], yaw: 0 },
    pieces: [
      ['start'], flat(60, { items: [['engineoff', 0.8]] }),
      ['slope', 120, -14],
      ['turn', 60, -90],
      flat(40, { items: [['reset', 0.5]] }),
      ['cp'],
      ['straight', 60, { surface: 'plastic', items: [['nosteer', 0.4]] }],
      ...jump(205, 9, { drop: 2, surface: 'plastic', profile: 'road' }),
      flat(30, { items: [['reset', 0.5]] }),
      ['turn', 50, 100, { surface: 'grass', profile: 'road' }],
      flat(40, { items: [['cruise', 0.5]] }),
      ['turn', 44, -70], ['turn', 44, 70], ['turn', 44, -70],
      flat(40, { items: [['reset', 0.5]] }),
      ['cp'],
      flat(50, { items: [['slowmo', 0.3], ['turbo', 0.7]] }),
      ...jump(262, 12, { drop: 0, land: 120 }),
      flat(90, { items: [['reset', 0.3], ['fragile', 0.8]] }),
      ['turn', 70, -90, { bank: 16 }],
      ['slope', 80, 6], ['slope', 80, -6],
      ['cp', 32, { items: [['reset', 0.8]] }],
      ['turn', 60, 90, { bank: 18 }],
      ['finish'],
    ],
  },
  {
    id: 'spiral', name: 'Sky Spiral', theme: 'sky', author: 47.8,
    blurb: 'Climb a helix into the clouds, then drop through the grand loop.',
    start: { p: [0, 6, 0], yaw: 0 },
    pieces: [
      ['start'], flat(120, { items: [['turbo', 0.6]] }),
      ['turn', 70, -360, { rise: 34, bank: 14 }],
      ['cp'],
      ['turn', 60, 90, { bank: 20 }],
      flat(40),
      ['slope', 150, -26],
      ['loop', 40, -1],
      ['straight', 60, { surface: 'dirt' }],
      ['turn', 50, 90, { surface: 'dirt' }],
      ['cp', 32],
      flat(80, { items: [['turbo', 0.3]] }),
      ['turn', 95, 180, { bank: 50, bankRamp: 0.4 }],
      flat(60, { items: [['reactor', 0.5]] }),
      ...jump(330, 8, { drop: 2, land: 160 }),
      flat(120),
      ['turn', 80, -90, { bank: 22 }],
      ['cp'],
      ['straight', 60, { surface: 'ice' }],
      ['turn', 110, -90, { surface: 'ice' }],
      ['straight', 50, { surface: 'ice' }],
      flat(50, { profile: 'ice', items: [['turbo2', 0.5]] }),
      flat(40),
      ['turn', 110, -90, { bank: 25 }],
      ['finish'],
    ],
  },
];
