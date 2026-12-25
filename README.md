# mini-gta-3d (Scratch 3)

A filled-polygon 3D GTA-style game for Scratch 3, generated entirely from code. Every building, car, person and prop is built from stitched triangles and drawn with the Scratch pen extension. No extensions other than **Pen** are needed.

## Files

- `mini-gta.sb3` - the Scratch 3 project. Load it in Scratch with **File > Load from your computer**, or drag it into [TurboWarp](https://turbowarp.org/).
- `make-sb3.mjs` - the Node.js generator. It writes the project, reads the zip back, and validates assets, MD5 names, blocks, parent/next links, warp procedures, lists and mesh data.

## Rebuild

```sh
node make-sb3.mjs
```

Node.js 18 or newer is needed. The script writes `mini-gta.sb3` in the same folder. The build is deterministic.

## Controls

| Key | On foot | In a car |
| --- | --- | --- |
| `W` / `S` | walk forward / back | accelerate / brake and reverse |
| `A` / `D` | turn left / right | steer left / right |
| `E` | get into the nearest car when close | get out of the car |
| Green flag | start or restart | start or restart |

## Gameplay

1. Walk to either car (the hot-pink **Comet** or the teal **Bolt** taxi) and press `E`. The on-screen message tells you when a car is in reach. Cars are solid to the player on foot, and the follow camera pulls in when a building (or, on foot, a car) blocks the view. If every exit side of a car is blocked, pressing `E` keeps you inside.
2. Reach the spinning gold beacon (on foot or by car) to deliver. Each delivery pays **$100** and raises your wanted level by 1 (maximum 5), then the beacon moves to the next stop (8 stops in total).
3. On your first delivery the **police cruiser** spawns at the south end of the city and chases you. It follows you on foot and in a car, rams you for 10 damage when close, and gets faster at higher wanted levels. Its red/blue roof light bar is only visible while the heat is on.
4. A hard crash into a building, another car, the police car or the city edge costs 5 health and bounces you back. At 0 health: health resets to 100 and $50 is taken if you have it ("Wrecked!").
5. If the police ram you to 0 health: health resets to 100, $50 is taken, the wanted level clears and the cruiser is removed ("Busted!").
6. **Comet**: faster (top speed 0.72). **Bolt taxi**: slower and heavier (top speed 0.56).

## What is in the project

**Renderer** (one hidden `Pen` sprite, 8 `run without screen refresh` custom blocks, ~2,585 blocks total)

- Filled triangle rasterizer: side-weighted incenter, shrinking round-capped pen strokes (scaled from the vertex opposite the shortest side), then a thin outline. No wireframe: every wall, roof, car panel, limb and prop is solid-filled.
- Near-plane clipping in camera space (6 cases), perspective projection (`FOCAL = 250`), pitch (`22°`) and screen-space backface culling.
- Painter-order sort over 19 objects, per-wall-group visibility culling for buildings, and two level-of-detail tiers (full facade detail within 31 units, shell only beyond).
- Follow camera with building collision so walls do not block the view; pulls in and lowers when space is tight.
- Minimap with buildings, delivery stops, both cars, police, pedestrians and the player.

**City**

- 10 detailed triangle-built buildings (hotel, arcade, market, diner, lofts, garage, cafe, two towers and a Metro tower) with storefronts, glass doors, glowing window rows, cornices, facade signs and billboards, plus rooftops with an air-conditioning unit, a glowing vent and a spire on the towers.
- 1,670 world triangles (108 ground triangles: roads, curbs, double yellow lines, lane dashes, zebra crossings), 8 delivery stops, neon sunset skyline backdrop.

**Characters and vehicles**

- Human mesh: **68 triangles** per person, 7 colour slots (skin, hair, shirt, trousers, shoes, trim, eyes), with 5 human palettes in total (the player plus 4 pedestrians). Legs and arms are separate triangle groups and swing while walking or running.
- Car meshes: **110 triangles** (Comet coupe), **120 triangles** (Bolt taxi with roof sign) and **122 triangles** (police cruiser with push bar and light bar). Each has 3 paint palettes and 10 colour slots, dark glass, headlights, taillights, mirrors, spoilers and four pentagonal wheels with accent spokes. All four wheel triangle groups spin with car speed around their own axle.
- 4 animated pedestrians walking loops along the sidewalks.
- Spinning gold octahedron beacon (16 triangles) with a sparkle ring.

**Project structure**

- Stage owns all 231 variables and 73 lists, the `Neon Sky` SVG backdrop, the Pen extension and 4 HUD monitors (`money`, `health`, `wanted`, `message`).
- `Pen` sprite owns no variables or lists, is hidden, and has no drawing code outside the warp custom blocks.
- 8 warp procedures: `fill tri`, `raster tri`, `draw world`, `draw building`, `draw car`, `draw human`, `draw beacon`, `render frame`.

## Performance notes

The game redraws the whole scene with pen strokes every frame, so it is heavy for the Scratch VM. The headless `scratch-vm` test run takes roughly 80-100 ms per frame in Node.js (about 5,000-8,000 pen strokes per frame). Scratch 3 Desktop/Web works, but **TurboWarp** is recommended if you want the smoothest frame rate. Rendering output is the same.

## Testing

The generator's built-in validator runs on every build. It checks:

- valid Scratch 3 zip, assets and MD5 costume names, 2 targets (`Stage`, `Pen`), pen extension and hidden Pen sprite;
- every block link, parent, input, shadow and variable/list reference, with no orphan blocks;
- all 8 custom blocks are warp, have matching prototypes, and are called;
- HUD variables and monitors;
- mesh list lengths, wall groups, palette sizes, non-degenerate triangles and required gameplay lists.

The project was also run in a headless `scratch-vm` harness using a recording fake pen renderer (walking, both cars, delivery, wanted levels, police chase/ram/busted, crashes/wrecked and exit/enter), and the recorded pen strokes were rasterized to check the visual output.

## How the filled triangles work

Each triangle is projected and clipped in the `raster tri` custom block, which calls `fill tri`. `fill tri` moves the pen to the triangle's incenter without drawing, puts the pen down to stamp the incircle, then repeats a shrinking tripod of thick round-capped strokes toward the incenter. A final thin outline closes any edge seam. Layer count and scaling come from the triangle's inradius and longest vertex distance, so small distant triangles use few strokes while large near triangles stay solid.

The research behind the approach came from Scratch filled-polygon pen projects (Azex-style incircle fillers): Scratch has no native filled-polygon block, so filled triangles are made by stamping or stroking with a large round pen.
