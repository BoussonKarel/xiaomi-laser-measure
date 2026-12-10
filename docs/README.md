# Room Mapper

Map a room with the Mi Smart Laser Measure, then export it.
Everything is in `index.html`, so no build step is needed.

## Run it

Web Bluetooth only works over `https://` or `localhost`, in Chrome or Edge (desktop or Android):

```
python -m http.server 8000
```

Run that inside `docs/`, then open http://localhost:8000 and turn off your phone's Bluetooth. Under **Laser settings**, either:

- **Pair laser…**: reset the laser, turn its Bluetooth on and press it. The app pairs the laser itself,
  the same way `mipair.py` does, and saves the new token. After that the laser no longer works with
  Xiaomi Home until you add it there again. The app also shows the `laser_keys.json` values for the Python scripts.
- or paste the `token` from an existing `laser_keys.json`.

Then click **Connect laser**.

The nicest setup is to host it on GitHub Pages and open it in Chrome on an Android phone,
so you can walk around the room with the phone and the laser.

**No Web Bluetooth (Firefox, Safari, iOS)?** From the repo root, `pip install websockets`, run
`python bridge.py`, and click **Python bridge**.

## Android app

Room Mapper is an installable web app (PWA). It gets a home-screen icon, opens full-screen,
works offline, and keeps the screen on while the laser is connected.

1. Turn on GitHub Pages for this repo (Settings → Pages → *Deploy from a branch* → `main` / `/docs`).
   The app is then at `https://boussonkarel.github.io/xiaomi-laser-measure/`. The phone needs `https://`.
2. Open the URL in **Chrome on Android** and tap **Install app**, or use the ⋮ menu → *Install app*.
3. Allow Bluetooth and "Nearby devices" when asked. On older Android versions, Location must also be on for Bluetooth scanning.

It's a PWA rather than a native APK because Android's WebView (used by Cordova and Capacitor) has no Web Bluetooth.
Chrome does have it, and the installed app runs in Chrome. If you want a real `.apk` (e.g. for sideloading),
wrap the hosted URL with [Bubblewrap](https://github.com/GoogleChromeLabs/bubblewrap) (a Trusted Web Activity).

## Measuring a room

1. Stand in a corner and measure along the first wall. Each reading adds the next wall.
2. Before the next wall, pick the turn at that corner (default: right 90°). Walk all the way around the room.
3. When the end lands within the tolerance (default 50 mm) of the start, the room snaps closed.
   Otherwise **Close room** adds the missing wall.
4. **Corners that aren't square?** Use one of these:
   - **∠ Diagonal**: measure from the start of the previous wall to the end of this wall.
     The app works out the exact corner angle from that triangle (you still pick left or right).
   - **Fit corners**: measure all the walls, then press it. Every corner without a diagonal
     is adjusted by the smallest amount that makes the room close.
5. Press ◎ next to any field (ceiling height, a door's width, etc.) and the next laser reading goes into that field.
6. **+ Door / + Window** adds an opening. Its "from start" distance is measured from the wall's starting corner.

You can type any value by hand, and the "Recent" chips put an earlier reading back in.

## Exports

| Format | Use |
|---|---|
| `.obj` | 3D model in meters, Y-up, with floor, ceiling and walls (openings cut out). Faces point inwards. Blender, SketchUp, Fusion 360, 3ds Max |
| `.dxf` | 2D plan in mm (R12). Layers `WALLS`, `DOORS`, `WINDOWS`, `DIMS`. AutoCAD, LibreCAD, FreeCAD, Fusion sketches |
| `.svg` | Plan at a 1:50 print scale, with dimensions |
| `.json` | Saves the room so you can open it again later |

## If the laser connects but nothing happens

Open **Laser settings & log**. If the log says a characteristic is missing, run
`python bridge.py --services`, find the service that holds `0000fea8-…`, and add that UUID
under **Extra services**. If the Bluetooth picker stays empty, the laser isn't advertising: wake it, turn its Bluetooth on,
and make sure nothing else (your phone, `laser_reader.py`) is connected to it. It accepts one connection at a time.
