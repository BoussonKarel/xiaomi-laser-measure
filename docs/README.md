# Room Mapper

Measure rooms whose corners aren't square, with any laser or tape measure.
Animated drawings show how to hold the laser for every reading.

**https://boussonkarel.github.io/xiaomi-laser-measure/**

## How it works

1. **Draw** the rough shape of the room with your finger.
2. **Choose how to measure.** *Manual measurement*: type in each number, measured corner to corner.
   *Connected laser measure*: the Xiaomi laser over Bluetooth, or any laser with a keyboard mode.
3. **Walls**: the app highlights one at a time.
4. **Corners**: choose how. *Diagonals* are the most exact: the app picks the ones that fix the real corner
   angles, plus extra ones as a check, and starts each from the end where the laser fits. *Angles* are typed
   in from an angle finder. *All corners are 90°* needs nothing more, and is suggested when the walls close up that way,
   or greyed out when they miss each other by more than 10 cm.
5. **Room**: the real shape, wall lengths, corner angles and floor area. If readings contradict
   each other, it says which to measure again.

## Connecting the Xiaomi laser

Needs Chrome or Edge on Android or a computer. Choose *Connected laser measure*, then the Xiaomi.

- **Pair**: reset the laser and turn its Bluetooth on. The laser stops working with Xiaomi Home
  until you add it there again.
- **I already have its token**: paste the `token` from an existing `laser_keys.json`.

A token saved by the earlier Room Mapper in the same browser is reused. The laser accepts one connection at a time.

## Files

No build step. To run it locally: `python -m http.server 8000` in this folder, then http://localhost:8000.

| File | What it does |
|---|---|
| `index.html`, `app.js` | Screens and drawings |
| `geometry.js` | Works out the room from the readings, and finds readings that don't fit |
| `laser.js` | Xiaomi laser over Web Bluetooth |
| `sw.js`, `manifest.webmanifest` | Home-screen install and offline use |

## Open questions

- **Diagonals typed in from a laser under *Manual measurement*.** Manual assumes a tape measure, which reaches
  right into the corner. A laser doesn't fit in there, so its diagonals read short: up to about 2 cm with the
  35 mm wide Xiaomi. *Connected laser measure* corrects for this, Manual doesn't. Undecided: leave it, or
  ask about it somewhere without bringing back an extra step for everyone?

## The earlier version

The first Room Mapper (3D view, doors and windows, OBJ/DXF/SVG export, `bridge.py` support) is in the
git history: `git show 4c4857d:docs/index.html > old-room-mapper.html`.
