# mini-gta-3d (Scratch 3)

A small wireframe 3D GTA-style game for Scratch 3. It is generated from code, with no dependencies and no build tool.

Files:

- `mini-gta.sb3` - the Scratch 3 project. Load it in Scratch with **File > Load from your computer**.
- `make-sb3.mjs` - the Node.js generator. It writes the project, reads the zip back, and validates assets, MD5 names, blocks, and parent/next links.

## Rebuild

```sh
node make-sb3.mjs
```

Node.js 18 or newer is needed. The script writes `mini-gta.sb3` in the same folder.

## Controls

- `W` / `S` - walk forward and back.
- `A` / `D` - turn left and right.
- `E` - get in or out of the car when close.
- `W` / `S` - drive and brake or reverse.
- `A` / `D` - steer while driving.
- Green flag - start or restart the game.

Reach the yellow marker box to earn $100. Each delivery raises the wanted level by 1 (maximum 5) and moves the marker to the next stop. A fast crash into a building costs 5 health. At 0 health the health resets to 100 and $50 is taken if you have it.
