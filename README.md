# Apex Rush

An arcade time-attack stunt racer for phones. Tilt to steer, thumbs on gas and brake,
race the clock and your own ghost across six original tracks.

Play: open the GitHub Pages link on your phone, tap **Tap to start**, allow motion access
(iPhone asks), and add it to your home screen for fullscreen.

## Controls
- **Tilt** the phone like a steering wheel (landscape). Centre is calibrated at each start.
- **Right thumb**: gas. **Left thumb**: brake / reverse / air brake.
- **↺ CP**: respawn at the last checkpoint. **⟲ Run**: restart.
- Desktop: arrow keys or WASD, Space brake, Enter respawn, R restart, C camera, P pause.
- Settings has touch-button steering, sensitivity (full-lock angle), dead zone, invert.

## Physics
Custom deterministic simulation at a fixed 100 ticks per second (`src/car.js`):
rigid body with four raycast wheels, a contact-plane grip model, gearbox, drift state,
surfaces, boosters and effect blocks. Values in `src/tuning.js` are marked `(doc)` where
they follow community-documented behaviour of the genre's reference car (gear bands
102/162/235/342 km/h, brief power cut on shifts, 1000 km/h cap, brake-tap drift above
~180 km/h, sweet-spot slides on dirt/grass, straight-is-fastest ice, air brake) and
`(est)` where they're estimates tuned by feel and tests. Every value can be adjusted
live in Settings → Physics tuning.

Surfaces: tarmac, dirt, grass, penalty grass, plastic, ice, bobsleigh ice walls.
Pads: yellow and red turbo, reactor (with air control), engine off, no steering,
no brakes, fragile, slow-motion, cruise control, reset.

## Development
No build step: plain ES modules plus a vendored three.js (`vendor/`).

```
npm run serve   # http://localhost:8765
npm test        # physics targets + an autopilot must finish every map
```

`test/handling.mjs` prints grip vs drift turning and per-surface numbers for tuning.
