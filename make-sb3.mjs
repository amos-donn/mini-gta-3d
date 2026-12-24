#!/usr/bin/env node
// make-sb3.mjs - builds mini-gta.sb3 (a small wireframe 3D GTA-style game for Scratch 3).
// No dependencies. Run: node make-sb3.mjs
//
// The generated project contains:
//   Stage  : black backdrop, pen extension, all variables and lists
//   Pen    : one hidden sprite that updates the game and draws every frame
//            inside a "run without screen refresh" custom block (render frame %s).

import { createHash } from 'node:crypto';
import { deflateRawSync, inflateRawSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUTPUT = join(__dirname, 'mini-gta.sb3');

// ---------------------------------------------------------------------------
// 1. City, buildings, markers and the wireframe edge buffer
// ---------------------------------------------------------------------------

// x, z, width, height, depth, wire colour (warm sunset palette on black)
const BUILDINGS = [
  { x: -11, z: 12, w: 8, h: 11, d: 8, color: '#ff8a5b' },
  { x: 12, z: 13, w: 9, h: 7, d: 10, color: '#ffb86b' },
  { x: -13, z: -11, w: 10, h: 15, d: 8, color: '#ffb86b' },
  { x: 11, z: -12, w: 7, h: 9, d: 7, color: '#ff8a5b' },
  { x: -11, z: 24, w: 10, h: 13, d: 10, color: '#ff8a5b' },
  { x: 13, z: 25, w: 9, h: 18, d: 9, color: '#ffb86b' },
  { x: -11, z: -25, w: 9, h: 10, d: 11, color: '#ffb86b' },
  { x: 11, z: -23, w: 9, h: 14, d: 9, color: '#ff8a5b' }
];

// Marker stops. The first is straight ahead of the player, so the first
// delivery can be done by walking forward. All stops sit on the open roads.
const MARKERS = [
  { x: 0, z: 9 },
  { x: 15, z: 0 },
  { x: -15, z: 0 },
  { x: 0, z: -14 },
  { x: 22, z: 0 },
  { x: 0, z: 22 }
];

const COLORS = {
  ground: '#5a4a78',
  marker: '#ffe45e',
  car: '#ff5b7f',
  player: '#5fe6ff'
};

// Box edges as pairs of corner indices. Corner layout:
// 0(-x,0,-z) 1(x,0,-z) 2(x,0,z) 3(-x,0,z) 4(-x,h,-z) 5(x,h,-z) 6(x,h,z) 7(-x,h,z)
const BOX_EDGES = [
  [0, 1], [1, 2], [2, 3], [3, 0],       // ground rim
  [4, 5], [5, 6], [6, 7], [7, 4],       // roof rim
  [0, 4], [1, 5], [2, 6], [3, 7]        // uprights
];

function boxCorners(w, h, d) {
  const x = w / 2;
  const z = d / 2;
  return [
    [-x, 0, -z], [x, 0, -z], [x, 0, z], [-x, 0, z],
    [-x, h, -z], [x, h, -z], [x, h, z], [-x, h, z]
  ];
}

function buildEdges() {
  const edges = []; // { x1,y1,z1, x2,y2,z2, color, group }

  // Ground grid / road lines: 10 edges.
  for (const g of [-24, -12, 0, 12, 24]) {
    edges.push({ x1: g, y1: 0, z1: -30, x2: g, y2: 0, z2: 30, color: COLORS.ground, group: 'static' });
  }
  for (const g of [-24, -12, 0, 12, 24]) {
    edges.push({ x1: -30, y1: 0, z1: g, x2: 30, y2: 0, z2: g, color: COLORS.ground, group: 'static' });
  }

  // Buildings: 8 boxes x 12 edges = 96 edges, in world space.
  for (const b of BUILDINGS) {
    const c = boxCorners(b.w, b.h, b.d);
    for (const [a, e] of BOX_EDGES) {
      edges.push({
        x1: c[a][0] + b.x, y1: c[a][1], z1: c[a][2] + b.z,
        x2: c[e][0] + b.x, y2: c[e][1], z2: c[e][2] + b.z,
        color: b.color, group: 'static'
      });
    }
  }

  // Marker box: 12 local-space edges (anchored at markerX, markerZ, yaw 0).
  for (const [a, e] of BOX_EDGES) {
    const c = boxCorners(1.8, 1.8, 1.8);
    edges.push({
      x1: c[a][0], y1: c[a][1], z1: c[a][2],
      x2: c[e][0], y2: c[e][1], z2: c[e][2],
      color: COLORS.marker, group: 'marker'
    });
  }

  // Car box: 12 local-space edges (anchored at carX, carZ, carYaw).
  const car = boxCorners(2.2, 1.5, 4.4);
  for (const [a, e] of BOX_EDGES) {
    edges.push({
      x1: car[a][0], y1: car[a][1], z1: car[a][2],
      x2: car[e][0], y2: car[e][1], z2: car[e][2],
      color: COLORS.car, group: 'car'
    });
  }

  // Player box: 12 local-space edges (anchored at px, pz, pyaw). These are
  // last, so setting the render limit to 130 hides the player while driving.
  const player = boxCorners(0.8, 1.8, 0.8);
  for (const [a, e] of BOX_EDGES) {
    edges.push({
      x1: player[a][0], y1: player[a][1], z1: player[a][2],
      x2: player[e][0], y2: player[e][1], z2: player[e][2],
      color: COLORS.player, group: 'player'
    });
  }

  return edges;
}

const EDGES = buildEdges();
const EDGE_INDEX = {
  ground: 10,
  staticEnd: 106,   // ground + buildings
  markerEnd: 118,   // + marker
  carEnd: 130,      // + car
  all: EDGES.length // + player
};
if (EDGE_INDEX.all > 150) throw new Error('Too many edges for the frame budget.');

// ---------------------------------------------------------------------------
// 2. Variables, lists and monitor layout
// ---------------------------------------------------------------------------

const HUD_VARIABLES = ['money', 'wanted', 'health', 'message'];

const VARIABLE_DEFAULTS = {
  money: 0,
  wanted: 0,
  health: 100,
  message: 'Walk to the yellow marker',

  inCar: 0,
  px: 0, pz: 0, pyaw: 0,
  carX: 3.2, carZ: 0, carYaw: 0, carSpeed: 0,
  actorX: 0, actorZ: 0, actorYaw: 0,
  markerIdx: 1, markerX: 0, markerZ: 9,
  msgTimer: 0,

  camYaw: 0, camX: 0, camY: 4.6, camZ: -7.8, camSin: 0, camCos: 1,
  pitchSin: 0, pitchCos: 1, focal: 220, edgeCount: 142,

  moveStep: 0, steerStep: 0, speedBefore: 0, newX: 0, newZ: 0, blocked: 0, i: 1,

  idx: 1, exv: 0, eyv: 0, ezv: 0, wx: 0, wy: 0, wz: 0,
  ax: 0, az: 0, ang: 0, ca: 1, sa: 0,
  dx: 0, dy: 0, dz: 0, xc: 0, zc0: 0, yc: 0, zc: 0,
  sxA: 0, syA: 0, zA: 0, sxB: 0, syB: 0, zB: 0
};

const LIST_VALUES = {
  bx: BUILDINGS.map(b => b.x),
  bz: BUILDINGS.map(b => b.z),
  bw: BUILDINGS.map(b => b.w),
  bd: BUILDINGS.map(b => b.d),
  mx: MARKERS.map(m => m.x),
  mz: MARKERS.map(m => m.z),
  ex1: EDGES.map(e => e.x1), ey1: EDGES.map(e => e.y1), ez1: EDGES.map(e => e.z1),
  ex2: EDGES.map(e => e.x2), ey2: EDGES.map(e => e.y2), ez2: EDGES.map(e => e.z2),
  ecol: EDGES.map(e => e.color)
};

const VARS = {}; // name -> { id, name, initial }
for (const [name, initial] of Object.entries(VARIABLE_DEFAULTS)) {
  VARS[name] = { id: 'var_' + name, name, initial };
}
const LISTS = {}; // name -> { id, name, value }
for (const [name, value] of Object.entries(LIST_VALUES)) {
  LISTS[name] = { id: 'list_' + name, name, value };
}

function makeMonitor(name, x, y) {
  return {
    id: VARS[name].id,
    mode: 'default',
    opcode: 'data_variable',
    params: { VARIABLE: name },
    spriteName: null,
    value: VARS[name].initial,
    width: 0,
    height: 0,
    x,
    y,
    visible: true,
    sliderMin: 0,
    sliderMax: 100,
    isDiscrete: true
  };
}

const MONITORS = [
  makeMonitor('money', 8, 6),
  makeMonitor('wanted', 362, 6),
  makeMonitor('health', 8, 32),
  makeMonitor('message', 120, 328)
];

// ---------------------------------------------------------------------------
// 3. Tiny AST for Scratch blocks
// ---------------------------------------------------------------------------

const lit = value => ({ lit: value });
const V = name => ({ variable: name });
const expr = (opcode, inputs = {}, fields = {}) => ({ opcode, inputs, fields });
const stmt = (opcode, inputs = {}, fields = {}) => ({ opcode, inputs, fields });

// Reporter expression whose result is a boolean. These are wired into
// boolean slots without a shadow input.
const BOOLEAN_OPS = new Set([
  'operator_equals', 'operator_lt', 'operator_gt',
  'operator_and', 'operator_or', 'operator_not',
  'sensing_keypressed'
]);

const add = (a, b) => expr('operator_add', { NUM1: a, NUM2: b });
const sub = (a, b) => expr('operator_subtract', { NUM1: a, NUM2: b });
const mul = (a, b) => expr('operator_multiply', { NUM1: a, NUM2: b });
const div = (a, b) => expr('operator_divide', { NUM1: a, NUM2: b });
const mod = (a, b) => expr('operator_mod', { NUM1: a, NUM2: b });
const eq = (a, b) => expr('operator_equals', { OPERAND1: a, OPERAND2: b });
const lt = (a, b) => expr('operator_lt', { OPERAND1: a, OPERAND2: b });
const gt = (a, b) => expr('operator_gt', { OPERAND1: a, OPERAND2: b });
const and = (a, b) => expr('operator_and', { OPERAND1: a, OPERAND2: b });
const or = (a, b) => expr('operator_or', { OPERAND1: a, OPERAND2: b });
const not = a => expr('operator_not', { OPERAND: a });
const sinOf = a => expr('operator_mathop', { NUM: a }, { OPERATOR: ['sin', null] });
const cosOf = a => expr('operator_mathop', { NUM: a }, { OPERATOR: ['cos', null] });
const absOf = a => expr('operator_mathop', { NUM: a }, { OPERATOR: ['abs', null] });
const keyPressed = key => expr('sensing_keypressed', { KEY_OPTION: { keyOption: key } });
const itemOf = (listName, index) => expr('data_itemoflist', { INDEX: index }, { LIST: listField(listName) });

const setV = (name, value) => stmt('data_setvariableto', { VALUE: value }, { VARIABLE: varField(name) });
const changeV = (name, value) => stmt('data_changevariableby', { VALUE: value }, { VARIABLE: varField(name) });
const ifThen = (condition, body) => stmt('control_if', { CONDITION: condition, SUBSTACK: body });
const ifElse = (condition, body, elseBody) => stmt('control_if_else', { CONDITION: condition, SUBSTACK: body, SUBSTACK2: elseBody });
const repeat = (times, body) => stmt('control_repeat', { TIMES: times, SUBSTACK: body });
const forever = body => stmt('control_forever', { SUBSTACK: body });
const gotoXY = (x, y) => stmt('motion_gotoxy', { X: x, Y: y });
const setPenColor = color => stmt('pen_setPenColorToColor', { COLOR: color });
const callProcedure = (argId, value) => stmt('procedures_call', { [argId]: value }, {});

function varField(name) {
  if (!VARS[name]) throw new Error(`Unknown variable: ${name}`);
  return [VARS[name].name, VARS[name].id];
}
function listField(name) {
  if (!LISTS[name]) throw new Error(`Unknown list: ${name}`);
  return [LISTS[name].name, LISTS[name].id];
}

// ---------------------------------------------------------------------------
// 4. Scratch 3 block compiler with strict parent/next links
// ---------------------------------------------------------------------------

const NUMERIC_SLOTS = new Set([
  'motion_gotoxy.X', 'motion_gotoxy.Y',
  'operator_add.NUM1', 'operator_add.NUM2',
  'operator_subtract.NUM1', 'operator_subtract.NUM2',
  'operator_multiply.NUM1', 'operator_multiply.NUM2',
  'operator_divide.NUM1', 'operator_divide.NUM2',
  'operator_mod.NUM1', 'operator_mod.NUM2',
  'operator_mathop.NUM', 'operator_round.NUM',
  'pen_setPenSizeTo.SIZE',
  'data_changevariableby.VALUE',
  'data_itemoflist.INDEX'
]);

function slotShadow(opcode, inputName) {
  const key = `${opcode}.${inputName}`;
  if (key === 'control_repeat.TIMES') return { type: 6, value: '10' }; // whole number
  if (key === 'pen_setPenColorToColor.COLOR') return { type: 9, value: '#000000' }; // colour picker
  if (NUMERIC_SLOTS.has(key)) return { type: 4, value: '0' }; // number
  return { type: 10, value: '' }; // text / fallback
}

class Compiler {
  constructor() {
    this.blocks = {};
    this.counter = 0;
  }

  newId(prefix = 'b') {
    this.counter += 1;
    return `${prefix}${String(this.counter).padStart(4, '0')}`;
  }

  baseBlock(id, opcode, parent, { shadow = false, topLevel = false, x = 0, y = 0, mutation = null } = {}) {
    const block = {
      opcode,
      next: null,
      parent,
      inputs: {},
      fields: {},
      shadow,
      topLevel
    };
    if (topLevel) {
      block.x = x;
      block.y = y;
    }
    if (mutation) block.mutation = mutation;
    this.blocks[id] = block;
    return block;
  }

  // Creates a top-level hat block and returns its id.
  addHat(opcode, { x, y, fields = {} }) {
    const id = this.newId('hat');
    const block = this.baseBlock(id, opcode, null, { topLevel: true, x, y });
    for (const [name, value] of Object.entries(fields)) block.fields[name] = value;
    return id;
  }

  // Compiles a vertical stack. Returns the first block id, or null if empty.
  compileStack(stack, parentId) {
    let first = null;
    let previous = null;
    for (const node of stack) {
      const id = this.newId();
      const block = this.baseBlock(id, node.opcode, previous || parentId);
      if (previous) this.blocks[previous].next = id;
      else first = id;
      this.fillBlock(id, block, node);
      previous = id;
    }
    // Note: this does NOT set the parent's `next` link. A nested stack is held in
    // the parent's SUBSTACK/CONDITION input, not in its next chain. Callers that need
    // a next link (hats and procedure definitions) set it explicitly.
    return first;
  }

  fillBlock(id, block, node) {
    if (node.mutation) block.mutation = node.mutation;
    for (const [name, value] of Object.entries(node.fields || {})) {
      block.fields[name] = value;
    }
    for (const [name, value] of Object.entries(node.inputs || {})) {
      const spec = this.compileInput(id, node.opcode, name, value);
      if (spec) block.inputs[name] = spec;
    }
  }

  compileInput(parentId, parentOpcode, inputName, value) {
    // A nested stack belongs to a control block.
    if (Array.isArray(value)) {
      const first = this.compileStack(value, parentId);
      return first ? [2, first] : null;
    }

    const shadow = slotShadow(parentOpcode, inputName);

    // Dropdown shadow blocks (e.g. sensing_keyoptions for "key w pressed?").
    if (value && value.keyOption) {
      const keyId = this.newId('key');
      const keyBlock = this.baseBlock(keyId, 'sensing_keyoptions', parentId, { shadow: true });
      keyBlock.fields.KEY_OPTION = [value.keyOption, null];
      return [1, keyId];
    }

    // Inline variable reporter.
    if (value && value.variable) {
      const v = VARS[value.variable];
      if (!v) throw new Error(`Unknown variable: ${value.variable}`);
      return [3, [12, v.name, v.id], [shadow.type, shadow.value]];
    }

    // Literal number/text/colour in the slot's shadow type.
    if (value && value.lit !== undefined) {
      return [1, [shadow.type, String(value.lit)]];
    }

    // Reporter block plugged into an input.
    if (value && value.opcode) {
      const id = this.compileExpression(value, parentId);
      if (BOOLEAN_OPS.has(value.opcode)) return [2, id];
      return [3, id, [shadow.type, shadow.value]];
    }

    throw new Error(`Cannot compile input ${parentOpcode}.${inputName}`);
  }

  compileExpression(node, parentId) {
    const id = this.newId();
    const block = this.baseBlock(id, node.opcode, parentId);
    this.fillBlock(id, block, node);
    return id;
  }

  // Defines a warp custom block with one text/number argument.
  defineProcedure({ proccode, name, args, x, y }) {
    const defId = this.newId('def');
    const protoId = this.newId('proto');
    const def = this.baseBlock(defId, 'procedures_definition', null, { topLevel: true, x, y });
    def.inputs.custom_block = [1, protoId];

    const proto = this.baseBlock(protoId, 'procedures_prototype', defId, { shadow: true });
    for (const arg of args) {
      const reporterId = this.newId('argshadow');
      const reporter = this.baseBlock(reporterId, 'argument_reporter_string_number', protoId, { shadow: true });
      reporter.fields.VALUE = [arg.name, null];
      proto.inputs[arg.id] = [1, reporterId];
    }
    proto.mutation = {
      tagName: 'mutation',
      children: [],
      proccode,
      argumentids: JSON.stringify(args.map(a => a.id)),
      argumentnames: JSON.stringify(args.map(a => a.name)),
      argumentdefaults: JSON.stringify(args.map(() => '')),
      warp: 'true'
    };
    return { defId, protoId, proccode, argumentIds: args.map(a => a.id) };
  }
}

// ---------------------------------------------------------------------------
// 5. Game code (Scratch AST)
// ---------------------------------------------------------------------------

const NEAR = 0.6;
const CAM_FOOT = { dist: 7.8, height: 4.6, edges: 130 + 12 };
const CAM_CAR = { dist: 9.0, height: 5.4, edges: EDGE_INDEX.carEnd };
const PLAYER_R = 0.65;
const CAR_R = 1.3;
const CAR_MAX = 0.65;
const CAR_REVERSE = -0.3;
const MARKER_R2 = 4.84; // 2.2^2
const ENTER_R2 = 12.96; // 3.6^2
const WORLD_LIMIT = 36;

function distanceSq(ax, az, bx, bz) {
  return add(mul(sub(ax, bx), sub(ax, bx)), mul(sub(az, bz), sub(az, bz)));
}

function collisionCheck(radius) {
  return [
    setV('blocked', lit(0)),
    ifThen(
      or(gt(absOf(V('newX')), lit(WORLD_LIMIT)), gt(absOf(V('newZ')), lit(WORLD_LIMIT))),
      [setV('blocked', lit(1))]
    ),
    setV('i', lit(1)),
    repeat(lit(BUILDINGS.length), [
      ifThen(
        and(
          lt(absOf(sub(V('newX'), itemOf('bx', V('i')))), add(div(itemOf('bw', V('i')), lit(2)), lit(radius))),
          lt(absOf(sub(V('newZ'), itemOf('bz', V('i')))), add(div(itemOf('bd', V('i')), lit(2)), lit(radius)))
        ),
        [setV('blocked', lit(1))]
      ),
      changeV('i', lit(1))
    ])
  ];
}

function walkBranch() {
  return [
    setV('moveStep', lit(0)),
    ifThen(keyPressed('w'), [setV('moveStep', lit(0.2))]),
    ifThen(keyPressed('s'), [setV('moveStep', lit(-0.14))]),
    ifThen(not(eq(V('moveStep'), lit(0))), [
      setV('newX', add(V('px'), mul(sinOf(V('pyaw')), V('moveStep')))),
      setV('newZ', add(V('pz'), mul(cosOf(V('pyaw')), V('moveStep')))),
      ...collisionCheck(PLAYER_R),
      ifThen(eq(V('blocked'), lit(0)), [setV('px', V('newX')), setV('pz', V('newZ'))])
    ]),
    ifThen(keyPressed('a'), [changeV('pyaw', lit(-5))]),
    ifThen(keyPressed('d'), [changeV('pyaw', lit(5))])
  ];
}

function driveBranch() {
  return [
    ifThen(keyPressed('w'), [changeV('carSpeed', lit(0.035))]),
    ifThen(keyPressed('s'), [changeV('carSpeed', lit(-0.055))]),
    ifThen(and(not(keyPressed('w')), not(keyPressed('s'))), [
      setV('carSpeed', mul(V('carSpeed'), lit(0.965)))
    ]),
    ifThen(gt(V('carSpeed'), lit(CAR_MAX)), [setV('carSpeed', lit(CAR_MAX))]),
    ifThen(lt(V('carSpeed'), lit(CAR_REVERSE)), [setV('carSpeed', lit(CAR_REVERSE))]),
    ifThen(lt(absOf(V('carSpeed')), lit(0.01)), [setV('carSpeed', lit(0))]),

    setV('steerStep', mul(div(absOf(V('carSpeed')), lit(CAR_MAX)), lit(3.6))),
    ifThen(keyPressed('a'), [changeV('carYaw', sub(lit(0), V('steerStep')))]),
    ifThen(keyPressed('d'), [changeV('carYaw', V('steerStep'))]),

    setV('speedBefore', V('carSpeed')),
    setV('newX', add(V('carX'), mul(sinOf(V('carYaw')), V('carSpeed')))),
    setV('newZ', add(V('carZ'), mul(cosOf(V('carYaw')), V('carSpeed')))),
    ...collisionCheck(CAR_R),
    ifElse(
      eq(V('blocked'), lit(0)),
      [setV('carX', V('newX')), setV('carZ', V('newZ'))],
      [
        setV('carSpeed', mul(sub(lit(0), V('carSpeed')), lit(0.25))),
        ifThen(gt(absOf(V('speedBefore')), lit(0.4)), [
          changeV('health', lit(-5)),
          ifElse(
            gt(V('health'), lit(0)),
            [setV('message', lit('Crash! Health -5.')), setV('msgTimer', lit(20))],
            [
              setV('health', lit(100)),
              ifElse(
                gt(V('money'), lit(49)),
                [changeV('money', lit(-50))],
                [setV('money', lit(0))]
              ),
              setV('message', lit('Wrecked! Health reset. -$50.')),
              setV('msgTimer', lit(55))
            ]
          )
        ])
      ]
    )
  ];
}

function renderFrameBody() {
  const arg = () => expr('argument_reporter_string_number', {}, { VALUE: ['edge limit', null] });

  // Reads one endpoint from the ex/ey/ez lists, converts local box space to
  // world space for moving objects, then transforms world space to camera
  // space and projects it. The first endpoint writes zA/sxA/syA, the second zB/sxB/syB.
  const endpoint = (suffix, which) => {
    const zOut = `z${suffix}`;
    const sxOut = `sx${suffix}`;
    const syOut = `sy${suffix}`;
    const staticOrLocal = [
      ifElse(
        gt(V('idx'), lit(EDGE_INDEX.staticEnd)),
        [
          // Marker: 107..118, car: 119..130, player: 131..142
          ifElse(
            gt(V('idx'), lit(EDGE_INDEX.carEnd)),
            [setV('ax', V('px')), setV('az', V('pz')), setV('ang', V('pyaw'))],
            [
              ifElse(
                gt(V('idx'), lit(EDGE_INDEX.markerEnd)),
                [setV('ax', V('carX')), setV('az', V('carZ')), setV('ang', V('carYaw'))],
                [setV('ax', V('markerX')), setV('az', V('markerZ')), setV('ang', lit(0))]
              )
            ]
          ),
          setV('ca', cosOf(V('ang'))),
          setV('sa', sinOf(V('ang'))),
          // local (lx, ly, lz) -> world: (ax + lx*ca + lz*sa, ly, az - lx*sa + lz*ca)
          setV('wx', add(add(V('ax'), mul(V('exv'), V('ca'))), mul(V('ezv'), V('sa')))),
          setV('wy', V('eyv')),
          setV('wz', add(sub(V('az'), mul(V('exv'), V('sa'))), mul(V('ezv'), V('ca'))))
        ],
        [setV('wx', V('exv')), setV('wy', V('eyv')), setV('wz', V('ezv'))]
      )
    ];

    return [
      setV('exv', itemOf(`ex${which}`, V('idx'))),
      setV('eyv', itemOf(`ey${which}`, V('idx'))),
      setV('ezv', itemOf(`ez${which}`, V('idx'))),
      ...staticOrLocal,
      // Translate to the camera and rotate by camera yaw.
      setV('dx', sub(V('wx'), V('camX'))),
      setV('dy', sub(V('wy'), V('camY'))),
      setV('dz', sub(V('wz'), V('camZ'))),
      setV('xc', sub(mul(V('dx'), V('camCos')), mul(V('dz'), V('camSin')))),
      setV('zc0', add(mul(V('dx'), V('camSin')), mul(V('dz'), V('camCos')))),
      // Rotate by camera pitch (24 degrees down).
      setV('yc', add(mul(V('dy'), V('pitchCos')), mul(V('zc0'), V('pitchSin')))),
      setV('zc', sub(mul(V('zc0'), V('pitchCos')), mul(V('dy'), V('pitchSin')))),
      // Perspective projection. Only project points in front of the camera.
      ifThen(gt(V('zc'), lit(NEAR)), [
        setV(sxOut, div(mul(V('xc'), V('focal')), V('zc'))),
        setV(syOut, div(mul(V('yc'), V('focal')), V('zc')))
      ]),
      setV(zOut, V('zc'))
    ];
  };

  return [
    stmt('pen_penUp'),
    stmt('pen_clear'),
    stmt('pen_setPenSizeTo', { SIZE: lit(2) }),
    setV('idx', lit(1)),
    repeat(arg(), [
      ...endpoint('A', 1),
      ...endpoint('B', 2),
      // Skip edges with an endpoint behind the camera or too close to the lens.
      ifThen(
        and(gt(V('zA'), lit(NEAR)), gt(V('zB'), lit(NEAR))),
        [
          setPenColor(itemOf('ecol', V('idx'))),
          stmt('pen_penUp'),
          gotoXY(V('sxA'), V('syA')),
          stmt('pen_penDown'),
          gotoXY(V('sxB'), V('syB')),
          stmt('pen_penUp')
        ]
      ),
      changeV('idx', lit(1))
    ]),
    stmt('pen_penUp')
  ];
}

function defineRenderProcedure(c, x, y) {
  const proc = c.defineProcedure({
    proccode: 'render frame %s',
    name: 'render frame',
    args: [{ id: 'arg_edge_limit', name: 'edge limit' }],
    x,
    y
  });
  const body = renderFrameBody();
  const first = c.compileStack(body, proc.defId);
  if (!first) throw new Error('Render procedure body is empty');
  c.blocks[proc.defId].next = first;
  return proc;
}

function procedureCall(proc) {
  return {
    opcode: 'procedures_call',
    inputs: { [proc.argumentIds[0]]: V('edgeCount') },
    fields: {},
    mutation: {
      tagName: 'mutation',
      children: [],
      proccode: proc.proccode,
      argumentids: JSON.stringify(proc.argumentIds),
      warp: 'true'
    }
  };
}

function buildMainScript(proc) {
  const init = [
    stmt('looks_hide'),
    stmt('pen_penUp'),
    stmt('pen_clear'),
    setV('money', lit(0)),
    setV('wanted', lit(0)),
    setV('health', lit(100)),
    setV('message', lit('Walk to the yellow marker')),
    setV('msgTimer', lit(0)),
    setV('inCar', lit(0)),
    setV('px', lit(0)), setV('pz', lit(0)), setV('pyaw', lit(0)),
    setV('carX', lit(3.2)), setV('carZ', lit(0)), setV('carYaw', lit(0)), setV('carSpeed', lit(0)),
    setV('markerIdx', lit(1)),
    setV('markerX', itemOf('mx', V('markerIdx'))),
    setV('markerZ', itemOf('mz', V('markerIdx'))),
    setV('focal', lit(220)),
    setV('pitchSin', sinOf(lit(24))),
    setV('pitchCos', cosOf(lit(24))),
    setV('edgeCount', lit(EDGE_INDEX.all)),
    setV('camYaw', lit(0)),
    setV('camX', lit(0)),
    setV('camY', lit(CAM_FOOT.height)),
    setV('camZ', lit(-CAM_FOOT.dist)),
    setV('camSin', lit(0)),
    setV('camCos', lit(1))
  ];

  const loop = [
    // Pick the actor that the camera follows and the marker check uses.
    ifElse(
      eq(V('inCar'), lit(1)),
      [setV('actorX', V('carX')), setV('actorZ', V('carZ')), setV('actorYaw', V('carYaw'))],
      [setV('actorX', V('px')), setV('actorZ', V('pz')), setV('actorYaw', V('pyaw'))]
    ),

    // Third-person camera: behind the actor, slightly above, looking down 24 degrees.
    setV('camYaw', V('actorYaw')),
    ifElse(
      eq(V('inCar'), lit(1)),
      [
        setV('camX', sub(V('actorX'), mul(sinOf(V('camYaw')), lit(CAM_CAR.dist)))),
        setV('camZ', sub(V('actorZ'), mul(cosOf(V('camYaw')), lit(CAM_CAR.dist)))),
        setV('camY', lit(CAM_CAR.height)),
        setV('edgeCount', lit(CAM_CAR.edges))
      ],
      [
        setV('camX', sub(V('actorX'), mul(sinOf(V('camYaw')), lit(CAM_FOOT.dist)))),
        setV('camZ', sub(V('actorZ'), mul(cosOf(V('camYaw')), lit(CAM_FOOT.dist)))),
        setV('camY', lit(CAM_FOOT.height)),
        setV('edgeCount', lit(CAM_FOOT.edges))
      ]
    ),
    setV('camSin', sinOf(V('camYaw'))),
    setV('camCos', cosOf(V('camYaw'))),

    // Controls: walk on foot, drive in the car.
    ifElse(eq(V('inCar'), lit(0)), walkBranch(), driveBranch()),

    // Yellow marker: reaching it pays $100, raises wanted by 1 (max 5) and moves it.
    ifThen(
      lt(distanceSq(V('actorX'), V('actorZ'), V('markerX'), V('markerZ')), lit(MARKER_R2)),
      [
        changeV('money', lit(100)),
        ifElse(
          lt(V('wanted'), lit(5)),
          [
            changeV('wanted', lit(1)),
            setV('message', lit('Delivered! +$100. Wanted up.'))
          ],
          [setV('message', lit('Delivered! +$100. Max wanted.'))]
        ),
        setV('markerIdx', add(mod(V('markerIdx'), lit(MARKERS.length)), lit(1))),
        setV('markerX', itemOf('mx', V('markerIdx'))),
        setV('markerZ', itemOf('mz', V('markerIdx'))),
        setV('msgTimer', lit(55))
      ]
    ),

    // HUD message line: event messages show first, then context hints.
    ifElse(
      gt(V('msgTimer'), lit(0)),
      [changeV('msgTimer', lit(-1))],
      [
        ifElse(
          eq(V('inCar'), lit(1)),
          [setV('message', lit('W/S drive. A/D steer. E exit.'))],
          [
            ifElse(
              lt(distanceSq(V('px'), V('pz'), V('carX'), V('carZ')), lit(ENTER_R2)),
              [setV('message', lit('Press E to enter the car'))],
              [setV('message', lit('Walk to the yellow marker'))]
            )
          ]
        )
      ]
    ),

    // Draw the whole frame in one non-yielding pass.
    procedureCall(proc)
  ];

  return [...init, forever(loop)];
}

function buildEnterExitScript() {
  return [
    ifElse(
      eq(V('inCar'), lit(0)),
      [
        // Get in only when close enough to the parked car.
        ifThen(lt(distanceSq(V('px'), V('pz'), V('carX'), V('carZ')), lit(ENTER_R2)), [
          setV('inCar', lit(1)),
          setV('carSpeed', lit(0)),
          setV('msgTimer', lit(0))
        ])
      ],
      [
        // Step out on the right-hand side of the car and face the same way.
        setV('inCar', lit(0)),
        setV('px', add(V('carX'), mul(cosOf(V('carYaw')), lit(2.4)))),
        setV('pz', sub(V('carZ'), mul(sinOf(V('carYaw')), lit(2.4)))),
        setV('pyaw', V('carYaw')),
        setV('carSpeed', lit(0)),
        setV('msgTimer', lit(0))
      ]
    )
  ];
}

function buildSpriteBlocks() {
  const c = new Compiler();
  const proc = defineRenderProcedure(c, 560, 60);

  // Main script: green flag -> initialise -> forever { tick; render frame }.
  const flagHat = c.addHat('event_whenflagclicked', { x: 40, y: 40 });
  const mainFirst = c.compileStack(buildMainScript(proc), flagHat);
  c.blocks[flagHat].next = mainFirst;

  // E key hat toggles getting in and out of the car.
  const keyHat = c.addHat('event_whenkeypressed', { x: 40, y: 640, fields: { KEY_OPTION: ['e', null] } });
  const keyFirst = c.compileStack(buildEnterExitScript(), keyHat);
  c.blocks[keyHat].next = keyFirst;

  return c.blocks;
}

// ---------------------------------------------------------------------------
// 6. Assets, project.json and zip writer
// ---------------------------------------------------------------------------

const md5 = buffer => createHash('md5').update(buffer).digest('hex');

function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])) >>> 0, 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function makeTransparentPng() {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(1, 0);      // width
  ihdr.writeUInt32BE(1, 4);      // height
  ihdr[8] = 8;                   // bit depth
  ihdr[9] = 6;                   // RGBA
  ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  const raw = Buffer.from([0, 0, 0, 0, 0]); // one scanline: filter 0 + RGBA(0,0,0,0)
  const idat = deflateRawSync(raw);
  return Buffer.concat([
    signature,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0))
  ]);
}

function buildProject() {
  const blocks = buildSpriteBlocks();

  const blackSvg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="480" height="360" viewBox="0 0 480 360">' +
    '<rect width="480" height="360" fill="#000000"/></svg>',
    'utf8'
  );
  const penPng = makeTransparentPng();
  const backdrop = { name: 'black', data: blackSvg, ext: 'svg', md5: md5(blackSvg), center: [240, 180] };
  const penCostume = { name: 'pen', data: penPng, ext: 'png', md5: md5(penPng), center: [0, 0] };

  const stageVariables = {};
  for (const v of Object.values(VARS)) stageVariables[v.id] = [v.name, v.initial];
  const stageLists = {};
  for (const l of Object.values(LISTS)) stageLists[l.id] = [l.name, l.value];

  const stage = {
    isStage: true,
    name: 'Stage',
    variables: stageVariables,
    lists: stageLists,
    broadcasts: {},
    blocks: {},
    comments: {},
    currentCostume: 0,
    costumes: [{
      assetId: backdrop.md5,
      name: backdrop.name,
      md5ext: `${backdrop.md5}.${backdrop.ext}`,
      dataFormat: backdrop.ext,
      rotationCenterX: backdrop.center[0],
      rotationCenterY: backdrop.center[1]
    }],
    sounds: [],
    volume: 100,
    layerOrder: 0,
    tempo: 60,
    videoTransparency: 50,
    videoState: 'on',
    textToSpeechLanguage: null
  };

  const sprite = {
    isStage: false,
    name: 'Pen',
    variables: {},
    lists: {},
    broadcasts: {},
    blocks,
    comments: {},
    currentCostume: 0,
    costumes: [{
      assetId: penCostume.md5,
      name: penCostume.name,
      bitmapResolution: 1,
      md5ext: `${penCostume.md5}.${penCostume.ext}`,
      dataFormat: penCostume.ext,
      rotationCenterX: penCostume.center[0],
      rotationCenterY: penCostume.center[1]
    }],
    sounds: [],
    volume: 100,
    layerOrder: 1,
    visible: false,
    x: 0,
    y: 0,
    size: 100,
    direction: 90,
    draggable: false,
    rotationStyle: 'all around'
  };

  const project = {
    targets: [stage, sprite],
    monitors: MONITORS,
    extensions: ['pen'],
    meta: { semver: '3.0.0', vm: '5.0.300', agent: 'make-sb3.mjs' }
  };

  const assets = [
    { name: `${backdrop.md5}.${backdrop.ext}`, data: backdrop.data },
    { name: `${penCostume.md5}.${penCostume.ext}`, data: penCostume.data }
  ];

  return { project, assets };
}

// ---------------------------------------------------------------------------
// 7. Zip writer and reader (store/deflate, enough for .sb3)
// ---------------------------------------------------------------------------

function crc32(buffer) {
  if (!crc32.table) {
    crc32.table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      crc32.table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = crc32.table[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function zipWrite(entries) {
  // Fixed DOS timestamp: 2026-01-01 00:00:00. Keeps the build deterministic.
  const dosTime = 0;
  const dosDate = ((2026 - 1980) << 9) | (1 << 5) | 1;

  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8');
    const raw = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const compressed = deflateRawSync(raw);
    const useDeflate = compressed.length < raw.length;
    const body = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw) >>> 0;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);           // version needed
    local.writeUInt16LE(0x0800, 6);       // UTF-8 names
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(dosTime, 10);
    local.writeUInt16LE(dosDate, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28);
    localParts.push(local, nameBuf, body);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);         // version made by
    central.writeUInt16LE(20, 6);         // version needed
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt16LE(dosTime, 12);
    central.writeUInt16LE(dosDate, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30);         // extra
    central.writeUInt16LE(0, 32);         // comment
    central.writeUInt16LE(0, 34);         // disk start
    central.writeUInt16LE(0, 36);         // internal attrs
    central.writeUInt32LE(0, 38);         // external attrs
    central.writeUInt32LE(offset, 42);    // local header offset
    centralParts.push(central, nameBuf);

    offset += local.length + nameBuf.length + body.length;
  }

  const centralSize = centralParts.reduce((n, b) => n + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralSize, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, ...centralParts, eocd]);
}

function zipRead(buffer) {
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 22 - 65535); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('Zip EOCD not found');
  const count = buffer.readUInt16LE(eocd + 10);
  const centralSize = buffer.readUInt32LE(eocd + 12);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  if (centralOffset + centralSize > eocd) throw new Error('Zip central directory is out of range');

  const files = new Map();
  let pos = centralOffset;
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(pos) !== 0x02014b50) throw new Error('Bad central directory header');
    const method = buffer.readUInt16LE(pos + 10);
    const crc = buffer.readUInt32LE(pos + 16);
    const compSize = buffer.readUInt32LE(pos + 20);
    const rawSize = buffer.readUInt32LE(pos + 24);
    const nameLen = buffer.readUInt16LE(pos + 28);
    const extraLen = buffer.readUInt16LE(pos + 30);
    const commentLen = buffer.readUInt16LE(pos + 32);
    const localOffset = buffer.readUInt32LE(pos + 42);
    const name = buffer.subarray(pos + 46, pos + 46 + nameLen).toString('utf8');

    if (buffer.readUInt32LE(localOffset) !== 0x04034b50) throw new Error(`Bad local header for ${name}`);
    const localNameLen = buffer.readUInt16LE(localOffset + 26);
    const localExtraLen = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLen + localExtraLen;
    const body = buffer.subarray(dataStart, dataStart + compSize);
    let data;
    if (method === 0) data = Buffer.from(body);
    else if (method === 8) data = inflateRawSync(body);
    else throw new Error(`Unsupported zip method ${method} for ${name}`);
    if (data.length !== rawSize) throw new Error(`Size mismatch for ${name}`);
    if ((crc32(data) >>> 0) !== crc) throw new Error(`CRC mismatch for ${name}`);
    if (files.has(name)) throw new Error(`Duplicate zip entry ${name}`);
    files.set(name, data);

    pos += 46 + nameLen + extraLen + commentLen;
  }
  return files;
}

// ---------------------------------------------------------------------------
// 8. Format validator (runs on the zip after it is built, then parsed back)
// ---------------------------------------------------------------------------

function validateSb3(buffer) {
  const errors = [];
  const fail = msg => errors.push(msg);

  let files;
  let project;
  try {
    files = zipRead(buffer);
  } catch (err) {
    return { errors: [`Zip is not readable: ${err.message}`] };
  }

  if (!files.has('project.json')) {
    return { errors: ['Zip has no project.json at the root'] };
  }
  for (const name of files.keys()) {
    if (name.startsWith('/') || name.includes('..')) fail(`Unsafe zip entry name: ${name}`);
  }

  try {
    project = JSON.parse(files.get('project.json').toString('utf8'));
  } catch (err) {
    return { errors: [`project.json is not valid JSON: ${err.message}`] };
  }

  if (!Array.isArray(project.targets) || project.targets.length !== 2) {
    fail('Expected exactly two targets (Stage and Pen)');
    return { errors };
  }
  const [stage, sprite] = project.targets;
  if (!stage.isStage || stage.name !== 'Stage') fail('First target must be the Stage');
  if (sprite.isStage || sprite.name !== 'Pen') fail('Second target must be the Pen sprite');
  if (!Array.isArray(project.extensions) || !project.extensions.includes('pen')) {
    fail('The pen extension must be enabled in extensions');
  }

  // Every costume asset must exist under its md5ext name, with a valid md5.
  for (const target of project.targets) {
    for (const costume of target.costumes || []) {
      const ext = costume.dataFormat;
      if (costume.md5ext !== `${costume.assetId}.${ext}`) {
        fail(`${target.name}: costume ${costume.name} md5ext does not match its assetId`);
      }
      if (!files.has(costume.md5ext)) {
        fail(`${target.name}: missing costume asset ${costume.md5ext}`);
        continue;
      }
      const actual = md5(files.get(costume.md5ext));
      if (actual !== costume.assetId) {
        fail(`${target.name}: costume ${costume.md5ext} has md5 ${actual}, expected ${costume.assetId}`);
      }
    }
  }

  // Collect declarations from the stage.
  const stageVars = new Map(); // id -> name
  const stageLists = new Map();
  for (const [id, def] of Object.entries(stage.variables || {})) {
    if (!Array.isArray(def) || typeof def[0] !== 'string') fail(`Bad stage variable ${id}`);
    else stageVars.set(id, def[0]);
  }
  for (const [id, def] of Object.entries(stage.lists || {})) {
    if (!Array.isArray(def) || typeof def[0] !== 'string' || !Array.isArray(def[1])) fail(`Bad stage list ${id}`);
    else stageLists.set(id, def[0]);
  }
  // All variables/lists on the sprite would shadow the stage's; we want stage-owned data only.
  if (Object.keys(sprite.variables || {}).length) fail('Pen sprite should not declare variables; HUD data belongs to the stage');
  if (Object.keys(sprite.lists || {}).length) fail('Pen sprite should not declare lists; city data belongs to the stage');

  for (const name of HUD_VARIABLES) {
    if (![...stageVars.values()].includes(name)) fail(`Stage is missing the HUD variable "${name}"`);
  }
  for (const monitor of project.monitors || []) {
    if (!stageVars.has(monitor.id)) fail(`Monitor ${monitor.id} has no stage variable`);
    else if (stageVars.get(monitor.id) !== monitor.params.VARIABLE) {
      fail(`Monitor variable name mismatch for ${monitor.id}`);
    }
  }

  // Inline variable primitives look like [12, "name", "id"].
  function checkVariableRef(primitive, where) {
    if (!Array.isArray(primitive) || primitive.length < 3) {
      fail(`${where}: malformed variable primitive`);
      return;
    }
    const [, name, varId] = primitive;
    if (!stageVars.has(varId)) fail(`${where}: variable ${varId} (${name}) is not declared on the stage`);
    else if (stageVars.get(varId) !== name) fail(`${where}: variable id ${varId} has name ${name}, expected ${stageVars.get(varId)}`);
  }

  // Check block contents for both targets.
  let totalBlocks = 0;
  let procedures = [];
  for (const target of project.targets) {
    const blocks = target.blocks || {};
    totalBlocks += Object.keys(blocks).length;

    for (const [id, block] of Object.entries(blocks)) {
      if (Array.isArray(block)) {
        fail(`${target.name}: top-level primitive block ${id} is not expected`);
        continue;
      }
      if (typeof block.opcode !== 'string') fail(`${target.name}.${id}: missing opcode`);
      for (const key of ['next', 'parent', 'inputs', 'fields', 'shadow', 'topLevel']) {
        if (!(key in block)) fail(`${target.name}.${id}: missing field ${key}`);
      }

      if (block.parent !== null) {
        if (!(block.parent in blocks)) fail(`${target.name}.${id}: parent ${block.parent} does not exist`);
        else if (block.topLevel) fail(`${target.name}.${id}: top-level block has a parent`);
      } else if (!block.topLevel) {
        fail(`${target.name}.${id}: non-top-level block has no parent`);
      }

      if (block.next !== null) {
        if (!(block.next in blocks)) fail(`${target.name}.${id}: next ${block.next} does not exist`);
        else if (blocks[block.next].parent !== id) {
          fail(`${target.name}.${id}: next ${block.next} does not point back with parent`);
        }
      }

      // Variable fields on blocks must refer to stage variables with the same name.
      if (block.fields && block.fields.VARIABLE) {
        const [name, varId] = block.fields.VARIABLE;
        if (!stageVars.has(varId)) fail(`${target.name}.${id}: VARIABLE field ${varId} is not on the stage`);
        else if (stageVars.get(varId) !== name) fail(`${target.name}.${id}: VARIABLE field name mismatch for ${varId}`);
      }
      if (block.fields && block.fields.LIST) {
        const [name, listId] = block.fields.LIST;
        if (!stageLists.has(listId)) fail(`${target.name}.${id}: LIST field ${listId} is not on the stage`);
        else if (stageLists.get(listId) !== name) fail(`${target.name}.${id}: LIST field name mismatch for ${listId}`);
      }

      // Walk every input descriptor.
      for (const [inputName, spec] of Object.entries(block.inputs || {})) {
        if (!Array.isArray(spec)) {
          fail(`${target.name}.${id}: input ${inputName} is not an array`);
          continue;
        }
        const kind = spec[0];
        if (![1, 2, 3].includes(kind)) fail(`${target.name}.${id}.${inputName}: bad input kind ${kind}`);

        const checkBlockRef = (candidate, expectParent, expectShadow) => {
          if (Array.isArray(candidate)) return;
          if (typeof candidate !== 'string') {
            fail(`${target.name}.${id}.${inputName}: input reference is not a block id or primitive`);
            return;
          }
          if (!(candidate in blocks)) {
            fail(`${target.name}.${id}.${inputName}: block ${candidate} does not exist`);
            return;
          }
          if (expectParent && blocks[candidate].parent !== id) {
            fail(`${target.name}.${id}.${inputName}: input ${candidate} does not point back with parent`);
          }
          if (expectShadow && blocks[candidate].shadow !== true) {
            fail(`${target.name}.${id}.${inputName}: ${candidate} should be a shadow block`);
          }
          // Variable/list primitives inline in input arrays.
          if (Array.isArray(candidate) && candidate[0] === 12) {
            checkVariableRef(candidate, `${target.name}.${id}.${inputName}`);
          }
        };

        if (kind === 1) {
          if (Array.isArray(spec[1])) {
            if (spec[1][0] === 12) checkVariableRef(spec[1], `${target.name}.${id}.${inputName}`);
          } else {
            checkBlockRef(spec[1], true, true);
          }
        } else if (kind === 2) {
          checkBlockRef(spec[1], true, false);
        } else {
          if (Array.isArray(spec[1])) {
            if (spec[1][0] === 12) checkVariableRef(spec[1], `${target.name}.${id}.${inputName}`);
          } else {
            checkBlockRef(spec[1], true, false);
          }
          if (Array.isArray(spec[2])) {
            if (spec[2][0] === 12) checkVariableRef(spec[2], `${target.name}.${id}.${inputName}`);
          } else {
            checkBlockRef(spec[2], true, true);
          }
        }

        if (target === sprite && spec.length < 2) fail(`${target.name}.${id}.${inputName}: incomplete input`);
      }

      // Inline variable primitives may also appear directly in [3, [12, ...], shadow].
      if (block.opcode === 'procedures_call') {
        if (!block.mutation) fail(`${target.name}.${id}: procedure call missing mutation`);
      }
      if (block.opcode === 'procedures_definition') {
        const protoRef = block.inputs.custom_block && block.inputs.custom_block[1];
        if (typeof protoRef !== 'string' || !blocks[protoRef]) {
          fail(`${target.name}.${id}: procedure definition has no prototype`);
        } else if (blocks[protoRef].opcode !== 'procedures_prototype') {
          fail(`${target.name}.${id}: custom_block input is not a procedures_prototype`);
        } else if (blocks[protoRef].parent !== id) {
          fail(`${target.name}.${id}: prototype does not point back to the definition`);
        }
      }
      if (block.opcode === 'procedures_prototype') {
        const m = block.mutation || {};
        if (m.tagName !== 'mutation' || !Array.isArray(m.children)) fail(`${target.name}.${id}: bad prototype mutation header`);
        if (typeof m.proccode !== 'string') fail(`${target.name}.${id}: prototype has no proccode`);
        for (const key of ['argumentids', 'argumentnames', 'argumentdefaults']) {
          try {
            const arr = JSON.parse(m[key]);
            if (!Array.isArray(arr)) fail(`${target.name}.${id}: mutation ${key} is not a JSON array`);
          } catch {
            fail(`${target.name}.${id}: mutation ${key} is not valid JSON`);
          }
        }
        if (m.warp !== 'true' && m.warp !== true) fail(`${target.name}.${id}: warp must be true for run without screen refresh`);
        procedures.push({ target: target.name, id, proto: m, defParent: block.parent });
      }
    }

    // All blocks must be reachable from a top-level hat through next/input links.
    const reachable = new Set();
    const visit = id => {
      if (reachable.has(id) || !(id in blocks)) return;
      reachable.add(id);
      const b = blocks[id];
      if (b.next) visit(b.next);
      for (const spec of Object.values(b.inputs || {})) {
        for (const part of spec) {
          if (typeof part === 'string' && part in blocks) visit(part);
        }
      }
    };
    for (const [id, b] of Object.entries(blocks)) {
      if (b.topLevel) visit(id);
    }
    for (const id of Object.keys(blocks)) {
      if (!reachable.has(id)) fail(`${target.name}.${id}: block is orphaned (not reachable from a hat)`);
    }
  }

  // Procedure definitions/calls must match one-to-one.
  const spriteBlocks = sprite.blocks;
  for (const p of procedures) {
    const calls = Object.entries(spriteBlocks).filter(([, b]) => b.opcode === 'procedures_call' && b.mutation && b.mutation.proccode === p.proto.proccode);
    if (calls.length === 0) fail(`Procedure "${p.proto.proccode}" is never called`);
    for (const [callId, call] of calls) {
      const m = call.mutation || {};
      if (m.proccode !== p.proto.proccode) fail(`${callId}: proccode mismatch`);
      if (m.warp !== p.proto.warp) fail(`${callId}: warp mismatch`);
      if (m.argumentids !== p.proto.argumentids) fail(`${callId}: argumentids mismatch`);
      try {
        for (const argId of JSON.parse(m.argumentids)) {
          if (!(argId in call.inputs)) fail(`${callId}: missing argument input ${argId}`);
        }
      } catch {
        fail(`${callId}: argumentids is not valid JSON`);
      }
    }
  }

  // Game-data sanity checks.
  const spriteLists = stage.lists || {};
  const listLengths = Object.fromEntries(Object.entries(spriteLists).map(([id, def]) => [def[0], def[1].length]));
  for (const name of ['ex1', 'ey1', 'ez1', 'ex2', 'ey2', 'ez2', 'ecol']) {
    if (listLengths[name] !== EDGES.length) fail(`Stage list ${name} has ${listLengths[name]} items, expected ${EDGES.length}`);
  }
  if (EDGES.length > 150) fail(`Edge count ${EDGES.length} is above 150`);
  const code = Object.values(sprite.blocks).map(b => b.opcode);
  for (const needed of ['procedures_definition', 'procedures_call', 'pen_clear', 'pen_penDown', 'motion_gotoxy', 'sensing_keypressed', 'sensing_keyoptions']) {
    if (!code.includes(needed)) fail(`Sprite blocks are missing ${needed}`);
  }

  // Useful summary numbers.
  const summary = {
    files: [...files.keys()],
    blocks: totalBlocks,
    spriteBlocks: Object.keys(sprite.blocks).length,
    edges: EDGES.length,
    buildings: BUILDINGS.length,
    lists: Object.keys(stage.lists).length,
    variables: Object.keys(stage.variables).length,
    procedures: procedures.map(p => ({
      proccode: p.proto.proccode,
      warp: p.proto.warp,
      argumentids: p.proto.argumentids,
      argumentnames: p.proto.argumentnames,
      argumentdefaults: p.proto.argumentdefaults
    }))
  };

  return { errors, summary, project, files };
}

// ---------------------------------------------------------------------------
// 9. Main
// ---------------------------------------------------------------------------

function main() {
  const { project, assets } = buildProject();
  const projectJson = Buffer.from(JSON.stringify(project), 'utf8');
  const zipBuffer = zipWrite([
    { name: 'project.json', data: projectJson },
    ...assets
  ]);

  const result = validateSb3(zipBuffer);
  if (result.errors.length) {
    console.error('Validation FAILED:');
    for (const e of result.errors) console.error(' - ' + e);
    process.exit(1);
  }

  writeFileSync(OUTPUT, zipBuffer);

  const s = result.summary;
  console.log(`Wrote ${OUTPUT}`);
  console.log(`  size          : ${zipBuffer.length} bytes`);
  console.log(`  zip entries   : ${s.files.join(', ')}`);
  console.log(`  targets       : Stage + Pen sprite`);
  console.log(`  blocks        : ${s.blocks} (${s.spriteBlocks} on the Pen sprite)`);
  console.log(`  variables     : ${s.variables} on the Stage`);
  console.log(`  lists         : ${s.lists} on the Stage`);
  console.log(`  buildings     : ${s.buildings} boxes`);
  console.log(`  wireframe     : ${s.edges} edges in the buffer; limit ${CAM_CAR.edges} while driving, ${CAM_FOOT.edges} on foot`);
  for (const p of s.procedures) {
    console.log(`  procedure     : "${p.proccode}" warp=${p.warp} argumentids=${p.argumentids} argumentnames=${p.argumentnames} argumentdefaults=${p.argumentdefaults}`);
  }
  console.log('  validation    : zip, assets, md5, parent/next links, inputs, stage data and procedure mutation OK');
}

main();
