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
| `W` / `S` or `Up` / `Down` | walk forward / back | accelerate / brake and reverse |
| `A` / `D` or `Left` / `Right` | turn left / right | steer left / right |
| `Space` | sprint (faster walk) | handbrake drift (brakes and turns sharper) |
| `E` | get into the nearest car when close | get out of the car |
| Green flag | start or restart | start or restart |

## Gameplay

1. Walk to either car (the hot-pink **Comet** or the teal **Bolt** taxi) and press `E`. The on-screen message tells you when a car is in reach. Cars are solid to the player on foot, and the follow camera pulls in when a building (or, on foot, a car) blocks the view. If every exit side of a car is blocked, pressing `E` keeps you inside.
2. Hold `Space` on foot to sprint. In a car, hold `Space` in a turn for a handbrake drift: speed drops, steering sharpens and the car turns tighter.
3. Reach the spinning gold beacon (on foot or by car) to deliver. Each delivery pays **$100** and raises your wanted level by 1 (maximum 5), then the beacon moves to the next stop (8 stops in total).
4. On your first delivery the **police cruiser** spawns at the south end of the city and chases you. It follows you on foot and in a car, rams you for 10 damage when close, and gets faster at higher wanted levels. Its red/blue roof light bar is only visible while the heat is on.
5. **Lose the police:** when the wanted level is above 0 and the cruiser is more than 32 units away for 210 frames, the wanted level drops by 1 ("Heat reduced!"). If it reaches 0, the heat clears ("Heat cleared!") and the cruiser stops chasing.
6. **Pay 'n' Spray:** stop a car on the green-trimmed respray pad in front of the GARAGE on the east road with a wanted level and at least $50. The car is resprayed to a lime-green finish (its dot on the minimap changes too): $50 is taken, the wanted level clears, health returns to 100 and the car stops ("Resprayed! -$50  Heat cleared"). Hints near the pad tell you if you need heat, $50, or to stop on the pad.
7. Five **wanted pips** sit above the minimap. Gold pips show your current heat; dark pips are empty slots.
8. A hard crash into a building, another car, the police car or the city edge costs 5 health and bounces you back. At 0 health: health resets to 100 and $50 is taken if you have it ("Wrecked!").
9. If the police ram you to 0 health: health resets to 100, $50 is taken, the wanted level clears and the cruiser is removed ("Busted!").
10. **Comet**: faster (top speed 0.72). **Bolt taxi**: slower and heavier (top speed 0.56).

## What is in the project

**Renderer and frame loop** (one hidden `Pen` sprite, 11 `run without screen refresh` custom blocks, 4,340 blocks total)

- Filled triangle rasterizer: side-weighted incenter, shrinking round-capped pen strokes (scaled from the vertex opposite the shortest side), then a 3 px outline to close seams. No wireframe: every wall, roof, car panel, limb and prop is solid-filled.
- Off-screen protection: any projected triangle that leaves the stage goes through `clip tri`, a screen-space Sutherland-Hodgman clipper with a triangle-fan fill. All pen work stays inside a small margin around the stage (x -258..258, y -198..198), so pen sizes stay around 200 and no stroke can streak across the view. Triangles completely outside the box are skipped.
- Near-plane clipping in camera space (all 6 cases), perspective projection (`FOCAL = 250`), pitch (`22°`) and screen-space backface culling.
- Painter-order sort over 19 objects and per-wall-group visibility culling for buildings.
- **Three building levels of detail.** Far buildings (31 units or more) draw only the shell: walls, plinth and cornice. Mid buildings draw the shell plus a dark curtain-wall strip with one wide glowing pane per window row, storefront glass, awning and facade sign. Near buildings (under 17.5 units) add the near-only details: dark window mullions that split each pane in two, a shop shelf with goods on the main storefront, and a bright corner neon strip. Roofs and rooftop props always draw in full.
- **Baked plaza ground:** the lower part of the `Neon Sky` backdrop is filled with the plaza colour, so normal frames do not paint a screen-sized base fill. Only the steep overhead fallback, which needs ground at the top of the screen, paints a plaza base with four triangles in two bands split at y = 60, keeping the pen size small.
- Follow camera with 8 pull-in steps and line-of-sight checks against every building. The normal follow distance stops at 2.2 units on foot and 3.6 units in a car, stays raised as it pulls in, and on foot also checks the whole camera line against parked and chasing cars so they cannot block the view. If every distance is blocked, it switches to a raised, 58-degree overhead view 0.4 units behind the actor that keeps the player or car in frame, never enters a wall or a car, and keeps wall bases behind the camera out of the bottom of the view.
- Whole-frame warp wrappers: `tick` runs one complete frame (input, physics, camera, pedestrians, police, evasion, delivery, garage check, HUD hints and render) without screen refresh, and `enter exit` runs an enter/exit request to completion. This stops Scratch from pausing half-way through camera or collision loops on slow frames.
- Contact shadows under cars and people.
- **Minimap:** a dark panel with two filled triangles, two thick road strokes, thin centre lines, one round pen dot per building, a cyan border, a green garage pad dot, live dots for the beacon, cars, police, pedestrians and player, plus five wanted pips above it.

**City**

- 10 triangle-built buildings (hotel, arcade, market, diner, lofts, garage, cafe, two towers and a Metro tower) with storefronts, glass doors, glowing window rows, cornices, facade signs and billboards, plus rooftops with an air-conditioning unit, a glowing vent and a spire on the towers.
- 1,524 world triangles (106 ground triangles: roads, curbs, double yellow lines, lane dashes, four-stripe zebra crossings on all four sides, four direction arrows and the respray pad), 8 delivery stops.
- **Neon sunset backdrop:** gradient sky, 118 stars, soft neon clouds, a striped sun with halo, four searchlight beams, three procedural skyline layers with lit windows, two rooftop billboards, haze, vignette, and the baked plaza ground.

**Characters and vehicles**

- Human mesh: **68 triangles** per person, 7 colour slots (skin, hair, shirt, trousers, shoes, trim, eyes), with 5 human palettes in total (the player plus 4 pedestrians). Legs and arms are separate triangle groups and swing while walking or running.
- Car meshes: **110 triangles** (Comet coupe), **120 triangles** (Bolt taxi with roof sign) and **122 triangles** (police cruiser with red/blue light bar). Each has 3 factory paint palettes plus one shared lime respray palette (4 paint palettes in total) and 10 colour slots, dark glass, headlights, taillights and four pentagonal wheels with accent spokes. The Comet has side stripes, a hood racing stripe, B-pillars, a front splitter and a rear wing. The Bolt has side checker bands, door pillars and a roof sign; the police cruiser has a light bar. All four wheel triangle groups spin with car speed around their own axle.
- 4 animated pedestrians walking loops along the sidewalks.
- Spinning gold octahedron beacon (16 triangles) with a sparkle ring.

**Project structure**

- Stage owns all 250 variables and 79 lists, the `Neon Sky` SVG backdrop, the Pen extension and 4 HUD monitors (`money`, `health`, `wanted`, `message`).
- `Pen` sprite owns no variables or lists, is hidden, and has no drawing code outside the warp custom blocks. The green-flag script sets up the game and then runs `tick` in a `forever` loop; the `E` key script calls `enter exit`.
- 11 warp procedures: `fill tri`, `clip tri`, `raster tri`, `draw world`, `draw building`, `draw car`, `draw human`, `draw beacon`, `render frame`, `tick`, `enter exit`.

## Performance notes

The game redraws the whole scene with pen strokes every frame, so pen work is the main cost. Profiling the previous build showed building wall details (30-38% of pen events), ground details (15-22%), cars (17-18%), humans (12-13%) and the minimap (6-17%) as the largest sources.

This build cuts pen work while keeping the same style and overall look. Close buildings get extra detail instead of less, and close ground markings and the minimap are redrawn with fewer triangles:

1. The screen-sized plaza base fill is baked into the backdrop, except in the overhead fallback.
2. Far and mid buildings use the cheaper three-tier facade detail; near buildings get extra detail instead.
3. The minimap uses pen lines and round dots instead of many filled rectangles, and the storefront trim and zebra crossings use fewer triangles.

Headless `scratch-vm` count with a fake pen that records every call (same walk and drive path, old build to new build):

| Frame | Pen calls / frame | Points / frame | Stroke length / frame | Painted area / frame |
| --- | --- | --- | --- | --- |
| On foot | 5,499 to 4,447 (-19%) | 563 to 504 (-10%) | 181,461 to 148,892 (-18%) | 1,103k to 777k (-30%) |
| Driving | 1,814 to 1,428 (-21%) | 175 to 164 (-6%) | 94,393 to 71,604 (-24%) | 721k to 406k (-44%) |

Wall-clock time in that headless test is noisy and does not include real canvas pen drawing, so it is not a reliable speed measure. In Scratch 3 Desktop/Web and especially **TurboWarp**, fewer pen calls, shorter strokes and less painted area mean less work for the pen renderer each frame. **TurboWarp** is still recommended for the smoothest frame rate. Rendering output is the same.

## Testing

The generator's built-in validator runs on every build. It checks:

- valid Scratch 3 zip, assets and MD5 costume names, 2 targets (`Stage`, `Pen`), pen extension and hidden Pen sprite;
- every block link, parent, input, shadow and variable/list reference, with no orphan blocks;
- all 11 custom blocks are warp, have matching prototypes, and are called;
- HUD variables and monitors;
- mesh list lengths, wall groups (`gStart`, `gDet`, `gNear`, `gEnd`), palette sizes, non-degenerate triangles, ground triangle count, LOD ranges and required gameplay lists.

The project was also run in a headless `scratch-vm` harness using a recording fake pen renderer:

- walking and sprinting, arrow keys, entering both cars, driving, reversing, handbrake drifts, exiting and wall exit;
- deliveries, wanted levels up to 5, police spawn/chase/ram/busted, crashes and wrecked state;
- police evasion timer, Pay 'n' Spray respray cost, paint change and reset, pad hints and minimap wanted pips;
- an 860-frame stress run that walks into walls and drives around town (several hundred to about 4,900 pen events per frame, pen sizes below 200, every stroke inside x -258..258 and y -198..198, no bad events);
- camera checks: the follow camera never sits inside a building, never goes below its minimum follow distance, and only uses the tilted overhead fallback with a valid offset;
- fallback looks: overhead foot and car views hugging a wall plus a parked car directly behind the player.

Exact stress counts and fallback frame counts vary between runs because Scratch warp loops can yield across steps. The README gives ranges instead of one run's numbers.

The recorded pen strokes were rasterized to check the visual output, including the new window mullions, shop shelf and goods, minimap, arrows, respray pad, lime respray car and backdrop skyline, and the near-wall fallback foot and car views. **The project has not been opened in the Scratch 3 GUI or TurboWarp in this environment**, so the backdrop gradients and clip path were checked as valid SVG and by an approximate renderer, not by the real Scratch stage renderer.

## How the filled triangles work

Each triangle is projected and clipped against the near plane in the `raster tri` custom block. Small on-screen triangles go straight to `fill tri`; triangles that reach past the stage edge go to `clip tri` first, which trims the shape to the screen box and fills the resulting polygon as a fan of triangles. `fill tri` moves the pen to the triangle's incenter without drawing, puts the pen down to stamp the incircle, then repeats a shrinking tripod of thick round-capped strokes toward the incenter. A final 3 px outline closes any edge seam. Layer positions move from each vertex toward the incenter, so each layer stays inside the original triangle. Layer count and scaling come from the triangle's inradius and longest vertex distance, so small distant triangles use few strokes while large near triangles stay solid.

The research behind the approach came from Scratch filled-polygon pen projects (Azex-style incircle fillers): Scratch has no native filled-polygon block, so filled triangles are made by stamping or stroking with a large round pen.
