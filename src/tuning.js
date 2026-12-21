// All physics constants live here so they can be tuned from the in-game panel.
// Values marked (doc) come from community-documented behaviour of the genre's
// reference car; values marked (est) are estimates tuned by feel/tests.

export const DT = 0.01; // 100 physics ticks per second (doc)
export const KMH = 1 / 3.6;

export const P = {
  gravity: 9.81 * 1.25,     // (est) arcade gravity, a little heavier than real
  mass: 1000,
  maxSpeed: 1000 * KMH,     // (doc) 1000 km/h hard cap

  // Engine: forward acceleration (m/s^2) on flat road vs speed (km/h). Falls off
  // with speed on a fixed curve, independent of gear (doc).
  accel: [[0, 16], [50, 15], [100, 12.5], [150, 10], [200, 7.6], [250, 5.6],
          [300, 4.1], [400, 2.3], [500, 1.25], [600, 0.65], [800, 0.25], [1000, 0]],
  // Gear bands in km/h (doc): 1: 0-102, 2: 102-162, 3: 162-235, 4: 235-342, 5: 342+
  gears: [0, 102, 162, 235, 342],
  shiftCut: 0.10,           // (est) seconds with no drive while shifting (doc: brief cut)
  downshiftHyst: 6,         // km/h

  brakeDecel: 26,           // (est)
  reverseAccel: 9, maxReverse: 75 * KMH,
  dragConst: 0.35,          // rolling resistance m/s^2
  dragQuad: 0.000025,       // * v^2 (air)
  coastDecel: 0.8,          // extra engine braking with no gas

  // Steering. Input is a target; the actual steer chases it at steerRate per second (doc: per-tick approach).
  steerRate: 14,
  // Minimum turn radius (m) at full steer vs speed (km/h)
  turnRadius: [[0, 5.5], [50, 7.5], [100, 14], [150, 24], [200, 38], [300, 80],
               [400, 145], [500, 235], [700, 470], [1000, 950]],
  yawGain: 22,              // how hard the chassis chases the target yaw rate (1/s)
  turnDrag: 0.055,          // speed loss per unit lateral accel while gripping

  // Road drift (doc: brake tap while steering above ~180 km/h starts a drift)
  driftMinSpeed: 180 * KMH,
  driftMinSteer: 0.35,
  driftAngleMin: 6, driftAngleMax: 55, // degrees: target slip angle at light/full steer
  driftAngleGain: 5,        // yaw correction toward target angle (1/s)
  driftLatAcc: 70,          // how strongly velocity bends toward the nose in a drift
  driftDragBase: 0.6,       // m/s^2
  driftDragAngle: 22,       // m/s^2 * sin(angle)^2
  driftExitAngle: 2.5,      // degrees
  driftExitSpeed: 60 * KMH,

  // Suspension
  wheelR: 0.38, suspRest: 0.32, suspK: 42000, suspC: 5000, suspMax: 0.30, reboundMul: 1.8,
  downK: 0.0035, downMax: 25, // (est) downforce accel = min(downMax, downK*v^2) while grounded
  loadMin: 0.35, loadMax: 1.6, // grip multiplier range from normal load
  alignK: 10, alignRate: 20, // chassis-to-surface alignment while grounded
  airAngDamp: 0.15,
  airBrakeDamp: 7,          // (doc) braking in the air stops rotation
  airBrakeDrag: 0.6,

  // Collisions with walls / chassis
  wallRestitution: 0.12, wallFriction: 0.28,

  // Boosters (est: exact numbers are not public)
  turboAccel: 38, turboTime: 1.0,   // yellow
  turbo2Accel: 70, turbo2Time: 1.0, // red
  reactorTime: 6, reactorThrust: 11, reactorLift: 7, reactorSteer: 1.6, reactorLevel: 3,

  // Effects
  slowmoScale: 0.55,
  fragileBreak: 9,          // m/s impact velocity that breaks a fragile car
};

// Per-surface multipliers. grip = max lateral acceleration (m/s^2) while gripping.
// slideBoost: extra accel when sliding inside the sweet-spot angle window (doc: dirt/grass
// gain speed at a specific slide angle). Ice: driving straight is fastest (doc, Oct 2022 update).
export const SURF = {
  road:    { name: 'Tarmac',  grip: 88, accel: 1.00, drag: 0.0, yaw: 1.0, turnDrag: 1.0, canDrift: true,  slideBoost: 0,   sweet: [0, 0],  slideDrag: 6, overRot: 1.0 },
  wall:    { name: 'Wall',    grip: 70, accel: 0.95, drag: 0.0, yaw: 1.0, turnDrag: 1.1, canDrift: true,  slideBoost: 0,   sweet: [0, 0],  slideDrag: 6, overRot: 1.0 },
  plastic: { name: 'Plastic', grip: 46, accel: 0.93, drag: 0.6, yaw: 0.9, turnDrag: 1.6, canDrift: false, slideBoost: 0,   sweet: [0, 0],  slideDrag: 10, overRot: 1.15 },
  dirt:    { name: 'Dirt',    grip: 30, accel: 0.86, drag: 1.0, yaw: 0.85, turnDrag: 0.9, canDrift: false, slideBoost: 3.2, sweet: [7, 19], slideDrag: 5, overRot: 1.7 },
  grass:   { name: 'Grass',   grip: 22, accel: 0.74, drag: 2.2, yaw: 0.8, turnDrag: 0.9, canDrift: false, slideBoost: 2.4, sweet: [6, 16], slideDrag: 6, overRot: 1.6 },
  penalty: { name: 'Penalty', grip: 18, accel: 0.45, drag: 3.6, yaw: 0.7, turnDrag: 1.0, canDrift: false, slideBoost: 0,   sweet: [0, 0],  slideDrag: 9, overRot: 1.3 },
  icewall: { name: 'Ice wall', grip: 30, accel: 0.90, drag: 0.2, yaw: 0.9, turnDrag: 0.3, canDrift: false, slideBoost: 0, sweet: [0, 0], slideDrag: 6, overRot: 1.2 },
  ice:     { name: 'Ice',     grip: 3.5, accel: 0.90, drag: 0.2, yaw: 0.55, turnDrag: 0.3, canDrift: false, slideBoost: 0,  sweet: [0, 0],  slideDrag: 10, overRot: 7 },
};

export const DEFAULTS = JSON.parse(JSON.stringify(P));
export const SURF_DEFAULTS = JSON.parse(JSON.stringify(SURF));
