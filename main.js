import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const GRID = 24;              // grid is GRID x GRID cells
const HALF = GRID / 2;
const TICK = 0.1;             // vertical snap unit (world units)
const MAX_HEIGHT = 300;       // in ticks (30 world units)
const STORAGE_KEY = 'blockbuild:v1';

// Shapes: each fills one grid cell. Heights are in ticks so thin and tall
// pieces share one grid. `rotates` shapes face a direction (R key).
const SHAPES = {
  wall:    { h: 10 },
  slab:    { h: 2 },
  door:    { h: 10, rotates: true, arrow: true },   // arrow = show facing on the preview
  stairs:  { h: 10, rotates: true, arrow: true },
  flatroof:  { h: 3 },
  pitchroof: { h: 5, rotates: true },
};

// Material presets. `color` is the default tint picked with the preset.
const MATERIALS = {
  brick:    { color: '#b5523b', roughness: 0.9 },
  concrete: { color: '#b9bcbf', roughness: 0.95 },
  wood:     { color: '#b0773f', roughness: 0.7 },
  glass:    { color: '#9ad8ff' },
};

const HEX = /^#[0-9a-f]{6}$/i;

// ---------------------------------------------------------------------------
// Scene setup
// ---------------------------------------------------------------------------
const container = document.getElementById('app');
const SKY = 0xcfe3f1;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(SKY);
scene.fog = new THREE.Fog(SKY, 45, 110);

const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 500);
const HOME = new THREE.Vector3(15, 13, 15);
camera.position.copy(HOME);

const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.dampingFactor = 0.08;
controls.minDistance = 4;
controls.maxDistance = 70;
controls.maxPolarAngle = Math.PI / 2 - 0.04;
controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: null };
controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_PAN };   // pinch zooms, two fingers pan
controls.target.set(0, 0, 0);
controls.update();

// Lights. `sun` is the shadow-casting key light: the sun by day, the moon by
// night (see the Day / night section, which moves and recolors it).
const hemi = new THREE.HemisphereLight(0xffffff, 0xb9c7b0, 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight(0xfff4e5, 2.2);
sun.position.set(14, 24, 9);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -20;
sun.shadow.camera.right = 20;
sun.shadow.camera.top = 20;
sun.shadow.camera.bottom = -20;
sun.shadow.camera.far = 80;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.02;
scene.add(sun);

// Ground: a buildable pad on top of a wide surrounding field.
const field = new THREE.Mesh(
  new THREE.PlaneGeometry(400, 400),
  new THREE.MeshStandardMaterial({ color: 0xd7e4d0, roughness: 1 })
);
field.rotation.x = -Math.PI / 2;
field.position.y = -0.02;
field.receiveShadow = true;
scene.add(field);

const ground = new THREE.Mesh(
  new THREE.PlaneGeometry(GRID, GRID),
  new THREE.MeshStandardMaterial({ color: 0xf3f6ef, roughness: 0.95 })
);
ground.rotation.x = -Math.PI / 2;
ground.receiveShadow = true;
scene.add(ground);

const grid = new THREE.GridHelper(GRID, GRID, 0xb6c4b8, 0xd3ddd2);
grid.position.y = 0.003;
grid.material.transparent = true;   // dimmed at night
scene.add(grid);

// ---------------------------------------------------------------------------
// Procedural textures (light grey patterns, tinted by the block color)
// ---------------------------------------------------------------------------
function canvasTexture(draw) {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}

const shade = v => `rgb(${v},${v},${v})`;
const rand = (a, b) => a + Math.random() * (b - a);

const TEXTURES = {
  brick: canvasTexture((g, s) => {
    const rows = 4, rowH = s / rows, brickW = s / 2, mortar = 4;
    g.fillStyle = shade(150);
    g.fillRect(0, 0, s, s);
    for (let r = 0; r < rows; r++) {
      const offset = r % 2 ? brickW / 2 : 0;
      for (let x = -brickW; x < s + brickW; x += brickW) {
        g.fillStyle = shade(Math.round(rand(225, 255)));
        g.fillRect(x + offset + mortar / 2, r * rowH + mortar / 2, brickW - mortar, rowH - mortar);
      }
    }
  }),

  concrete: canvasTexture((g, s) => {
    g.fillStyle = shade(242);
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 1400; i++) {
      g.fillStyle = shade(Math.round(rand(195, 255)));
      g.fillRect(rand(0, s), rand(0, s), rand(1, 2), rand(1, 2));
    }
    for (let i = 0; i < 14; i++) {
      g.fillStyle = shade(170);
      g.beginPath();
      g.arc(rand(0, s), rand(0, s), rand(0.8, 1.8), 0, Math.PI * 2);
      g.fill();
    }
  }),

  wood: canvasTexture((g, s) => {
    const planks = 4, w = s / planks;
    for (let p = 0; p < planks; p++) {
      g.fillStyle = shade(Math.round(rand(228, 250)));
      g.fillRect(p * w, 0, w, s);
      // grain: wavy vertical lines
      for (let i = 0; i < 7; i++) {
        const x0 = p * w + rand(3, w - 3);
        const amp = rand(0.6, 2), freq = rand(0.03, 0.08), phase = rand(0, 6);
        g.strokeStyle = `rgba(0,0,0,${rand(0.06, 0.16).toFixed(2)})`;
        g.lineWidth = rand(0.6, 1.4);
        g.beginPath();
        for (let y = 0; y <= s; y += 4) {
          const x = x0 + Math.sin(y * freq + phase) * amp;
          y === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
        }
        g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,0.28)';
      g.fillRect(p * w, 0, 1.5, s);
    }
  }),
};

// ---------------------------------------------------------------------------
// Geometry (per shape) & materials (cached per material + color)
// ---------------------------------------------------------------------------
// Every geometry is centred on the origin and fits a 1 x h x 1 cell.

function box(w, h, d, x = 0, y = 0, z = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// Build flat-shaded geometry from convex polygons (vertices CCW seen from outside).
// UVs are planar-projected so textures keep a sensible scale on slopes.
function polyGeometry(faces) {
  const pos = [], nor = [], uv = [];
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  for (const f of faces) {
    const n = e1.subVectors(f[1], f[0]).cross(e2.subVectors(f[2], f[0])).normalize().clone();
    const ax = Math.abs(n.x), ay = Math.abs(n.y), az = Math.abs(n.z);
    const project = p => (ay >= ax && ay >= az) ? [p.x + 0.5, p.z + 0.5]
      : (ax >= az) ? [p.z + 0.5, p.y + 0.5] : [p.x + 0.5, p.y + 0.5];
    for (let i = 1; i < f.length - 1; i++) {
      for (const p of [f[0], f[i], f[i + 1]]) {
        pos.push(p.x, p.y, p.z);
        nor.push(n.x, n.y, n.z);
        uv.push(...project(p));
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  return g;
}

const BUILDERS = {
  wall: h => box(1, h, 1),
  slab: h => box(1, h, 1),

  // Frame (two posts + lintel) with a thin door panel and a knob; faces +z.
  door: h => mergeGeometries([
    box(0.1, h, 0.22, -0.45, 0, 0),
    box(0.1, h, 0.22, 0.45, 0, 0),
    box(0.8, 0.1, 0.22, 0, h / 2 - 0.05, 0),
    box(0.8, h - 0.1, 0.08, 0, -0.05, 0),
    box(0.07, 0.07, 0.16, 0.28, -0.08, 0),
  ]),

  // Four steps climbing toward +z.
  stairs: h => {
    const n = 4, d = 1 / n;
    const steps = [];
    for (let i = 0; i < n; i++) {
      const sh = (h * (i + 1)) / n;
      steps.push(box(1, sh, d, 0, -h / 2 + sh / 2, -0.5 + d / 2 + i * d));
    }
    return mergeGeometries(steps);
  },

  // A thin plate with bevelled edges, so tiled roofs read as panels.
  flatroof: h => {
    const b = 0.5, t = 0.46, y0 = -h / 2, y1 = h / 2;
    const B = [V(-b, y0, -b), V(b, y0, -b), V(b, y0, b), V(-b, y0, b)];
    const T = [V(-t, y1, t), V(t, y1, t), V(t, y1, -t), V(-t, y1, -t)];
    return polyGeometry([
      T,                                // top
      B,                                // bottom
      [B[3], B[2], T[1], T[0]],         // +z
      [B[1], B[0], T[3], T[2]],         // -z
      [B[2], B[1], T[2], T[1]],         // +x
      [B[0], B[3], T[0], T[3]],         // -x
    ]);
  },

  // Gable: ridge runs along x, so pieces in a row join into one roof.
  pitchroof: h => {
    const y0 = -h / 2, y1 = h / 2;
    const A = V(-0.5, y0, -0.5), B = V(0.5, y0, -0.5), C = V(0.5, y0, 0.5), D = V(-0.5, y0, 0.5);
    const R1 = V(-0.5, y1, 0), R2 = V(0.5, y1, 0);
    return polyGeometry([
      [D, C, R2, R1],   // south slope
      [B, A, R1, R2],   // north slope
      [A, D, R1],       // west gable
      [C, B, R2],       // east gable
      [A, B, C, D],     // bottom
    ]);
  },
};

const geos = {};
const edgeGeos = {};
for (const [shape, s] of Object.entries(SHAPES)) {
  geos[shape] = BUILDERS[shape](s.h * TICK);
  edgeGeos[shape] = new THREE.EdgesGeometry(geos[shape], 20);
}

const matCache = new Map();
const edgeCache = new Map();

function surfaceMaterial(material, color) {
  const k = `${material}|${color}`;
  if (matCache.has(k)) return matCache.get(k);
  let m;
  if (material === 'glass') {
    m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: 0.05,
      metalness: 0.1,
      transparent: true,
      opacity: 0.35,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    styleGlass(m);   // windows glow if it's night
  } else {
    m = new THREE.MeshStandardMaterial({
      color,
      map: TEXTURES[material],
      roughness: MATERIALS[material].roughness,
    });
  }
  matCache.set(k, m);
  return m;
}

function edgeMaterial(material, color) {
  const k = `${material}|${color}`;
  if (edgeCache.has(k)) return edgeCache.get(k);
  const glass = material === 'glass';
  const m = new THREE.LineBasicMaterial({
    color: new THREE.Color(color).multiplyScalar(glass ? 0.55 : 0.5),
    transparent: true,
    opacity: glass ? 0.95 : 0.45,
  });
  edgeCache.set(k, m);
  return m;
}

// ---------------------------------------------------------------------------
// World state
// ---------------------------------------------------------------------------
/** @type {{shape:string,material:string,color:string,x:number,z:number,base:number,h:number,mesh:THREE.Mesh}[]} */
let blocks = [];
const pickables = [];   // meshes the raycaster can hit (live blocks only)
const animating = new Set();
const history = [];     // undo stack

function cellKey(b) { return `${b.x}:${b.z}:${b.base}`; }

function overlaps(x, z, base, h) {
  return blocks.some(b => b.x === x && b.z === z && base < b.base + b.h && b.base < base + h);
}

function canPlace(x, z, base, h) {
  return x >= -HALF && x < HALF && z >= -HALF && z < HALF &&
    base >= 0 && base + h <= MAX_HEIGHT && !overlaps(x, z, base, h);
}

function makeMesh(b) {
  const glass = b.material === 'glass';
  const mesh = new THREE.Mesh(geos[b.shape], surfaceMaterial(b.material, b.color));
  mesh.castShadow = !glass;
  mesh.receiveShadow = true;
  if (glass) mesh.renderOrder = 1;
  mesh.add(new THREE.LineSegments(edgeGeos[b.shape], edgeMaterial(b.material, b.color)));
  return mesh;
}

function positionMesh(mesh, b) {
  mesh.position.set(b.x + 0.5, (b.base + b.h / 2) * TICK, b.z + 0.5);
  mesh.rotation.y = (b.rot || 0) * (Math.PI / 2);
}

function addBlock(data, { animate = true, record = true, delay = 0 } = {}) {
  const b = {
    shape: data.shape,
    material: data.material,
    color: data.color.toLowerCase(),
    rot: data.rot || 0,
    x: data.x, z: data.z, base: data.base,
    h: SHAPES[data.shape].h,
  };
  b.mesh = makeMesh(b);
  b.mesh.userData.block = b;
  positionMesh(b.mesh, b);
  scene.add(b.mesh);
  blocks.push(b);
  pickables.push(b.mesh);
  if (animate) startAnim(b.mesh, 'in', delay);
  if (record) history.push({ op: 'add', items: [serialize(b)] });
  changed();
  return b;
}

function removeBlock(b, { animate = true, record = true } = {}) {
  blocks = blocks.filter(o => o !== b);
  pickables.splice(pickables.indexOf(b.mesh), 1);
  if (animate) startAnim(b.mesh, 'out');
  else scene.remove(b.mesh);
  if (record) history.push({ op: 'remove', items: [serialize(b)] });
  changed();
}

function serialize(b) {
  return { shape: b.shape, material: b.material, color: b.color, rot: b.rot, x: b.x, z: b.z, base: b.base };
}

function findBlock(data) {
  const k = cellKey(data);
  return blocks.find(b => cellKey(b) === k);
}

// ---------------------------------------------------------------------------
// Pop-in / pop-out animation
// ---------------------------------------------------------------------------
const DUR_IN = 0.28, DUR_OUT = 0.16;

// `delay` (seconds) starts t below zero, so templates can rise floor by floor.
function startAnim(mesh, mode, delay = 0) {
  mesh.userData.anim = { t: -delay / DUR_IN, mode };
  animating.add(mesh);
  if (mode === 'in') mesh.scale.setScalar(0.01);
}

function easeOutBack(t) {
  const c1 = 1.9, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
}

function tickAnims(dt) {
  for (const mesh of animating) {
    const a = mesh.userData.anim;
    a.t = Math.min(1, a.t + dt / (a.mode === 'in' ? DUR_IN : DUR_OUT));
    const p = Math.max(0, a.t);
    if (a.mode === 'in') {
      mesh.scale.setScalar(p === 0 ? 0.01 : Math.max(0.01, easeOutBack(p)));
    } else {
      mesh.scale.setScalar(Math.max(0.01, 1 - p * p));
    }
    if (a.t >= 1) {
      animating.delete(mesh);
      if (a.mode === 'out') scene.remove(mesh);
      else {
        mesh.scale.setScalar(1);
        updateGhost(lastPointer); // block is now full-size, so re-aim the preview
      }
    }
  }
}

// ---------------------------------------------------------------------------
// Picking
// ---------------------------------------------------------------------------
const raycaster = new THREE.Raycaster();
const pointer = new THREE.Vector2();

function castFrom(event, objects) {
  const rect = renderer.domElement.getBoundingClientRect();
  pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
  pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
  raycaster.setFromCamera(pointer, camera);
  return raycaster.intersectObjects(objects, false)[0] || null;
}

/** Where would a block of `shape` go if placed under the pointer? */
function placementTarget(event, shape) {
  const hit = castFrom(event, [ground, ...pickables]);
  if (!hit) return null;
  const h = SHAPES[shape].h;

  if (hit.object === ground) {
    const x = Math.floor(hit.point.x);
    const z = Math.floor(hit.point.z);
    return { x, z, base: 0, h, ok: canPlace(x, z, 0, h) };
  }

  const b = hit.object.userData.block;
  // Face normal in world space (pieces can be rotated; slopes count as "top").
  const n = hit.face.normal.clone().transformDirection(hit.object.matrixWorld);
  let x = b.x, z = b.z, base;

  if (n.y > 0.5) base = b.base + b.h;           // top face: stack on top
  else if (n.y < -0.5) base = b.base - h;       // bottom face: hang below
  else {                                        // side face: neighbour cell
    x += Math.round(n.x);
    z += Math.round(n.z);
    base = b.base;
  }
  return { x, z, base, h, ok: canPlace(x, z, base, h) };
}

function blockUnder(event) {
  const hit = castFrom(event, pickables);
  return hit ? hit.object.userData.block : null;
}

// ---------------------------------------------------------------------------
// Ghost preview: the selected piece in its real material and color, lit and
// half see-through, with an outline that shows through other blocks and a
// tinted footprint on the cell. Everything turns red when the spot is blocked.
// ---------------------------------------------------------------------------
const GHOST_EDGE = 0xff7a45;
const GHOST_BAD = 0xe5484d;

const ghostMat = new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false, roughness: 0.85 });
const ghostEdgeMat = new THREE.LineBasicMaterial({
  color: GHOST_EDGE, transparent: true, opacity: 0.95, depthTest: false,
});
const ghost = new THREE.Mesh(geos.wall, ghostMat);
const ghostEdges = new THREE.LineSegments(edgeGeos.wall, ghostEdgeMat);
ghostEdges.renderOrder = 3;
ghost.add(ghostEdges);
ghost.renderOrder = 2;
ghost.visible = false;
scene.add(ghost);

const footprintMat = new THREE.MeshBasicMaterial({
  color: GHOST_EDGE, transparent: true, opacity: 0.25, depthWrite: false,
});
const footprint = new THREE.Mesh(new THREE.PlaneGeometry(0.96, 0.96), footprintMat);
footprint.rotation.x = -Math.PI / 2;
footprint.renderOrder = 1;
footprint.visible = false;
scene.add(footprint);

// Facing arrow drawn on the footprint for doors and stairs (points toward +z at rot 0).
const arrowShape = new THREE.Shape();
arrowShape.moveTo(-0.07, -0.3);
arrowShape.lineTo(0.07, -0.3);
arrowShape.lineTo(0.07, 0.1);
arrowShape.lineTo(0.2, 0.1);
arrowShape.lineTo(0, 0.38);
arrowShape.lineTo(-0.2, 0.1);
arrowShape.lineTo(-0.07, 0.1);
arrowShape.closePath();
const arrowGeo = new THREE.ShapeGeometry(arrowShape);
arrowGeo.rotateX(Math.PI / 2);   // lie flat, tip toward +z
const arrowMat = new THREE.MeshBasicMaterial({
  color: GHOST_EDGE, transparent: true, opacity: 0.9, depthWrite: false, depthTest: false,
  side: THREE.DoubleSide,
});
const arrow = new THREE.Mesh(arrowGeo, arrowMat);
arrow.renderOrder = 4;   // drawn over the ghost so it's never hidden under the piece
arrow.visible = false;
scene.add(arrow);

let ghostOpacity = 0.5;   // base opacity; the render loop pulses around it

function hideGhost() {
  ghost.visible = false;
  footprint.visible = false;
  arrow.visible = false;
}

// Red "this one goes" highlight around an existing block (eraser, long-press).
function ghostOnBlock(b) {
  ghost.geometry = geos[b.shape];
  ghostEdges.geometry = edgeGeos[b.shape];
  positionMesh(ghost, b);
  ghost.scale.setScalar(1.06);
  styleGhost(null, GHOST_BAD, 0.35);
  ghost.visible = true;
  footprint.visible = false;
  arrow.visible = false;
}

function updateGhost(event) {
  if (!event || dragging) { hideGhost(); return; }

  if (tool === 'erase') {
    const b = blockUnder(event);
    if (b) ghostOnBlock(b);
    else hideGhost();
    return;
  }

  const t = placementTarget(event, tool);
  if (!t) { hideGhost(); return; }
  ghost.geometry = geos[tool];
  ghostEdges.geometry = edgeGeos[tool];
  positionMesh(ghost, { ...t, rot });
  ghost.scale.setScalar(1.001);
  if (t.ok) styleGhost(material, color, material === 'glass' ? 0.35 : 0.55);
  else styleGhost(null, GHOST_BAD, 0.35);

  footprint.position.set(t.x + 0.5, t.base * TICK + 0.006, t.z + 0.5);
  footprintMat.color.set(t.ok ? GHOST_EDGE : GHOST_BAD);
  ghost.visible = true;
  footprint.visible = true;

  arrow.visible = !!SHAPES[tool].arrow;
  arrow.position.set(t.x + 0.5, t.base * TICK + 0.01, t.z + 0.5);
  arrow.rotation.y = rot * (Math.PI / 2);
  arrowMat.color.set(t.ok ? GHOST_EDGE : GHOST_BAD);
}

/** mat = a MATERIALS key for a real preview, or null for the plain red "no" look. */
function styleGhost(mat, fill, opacity) {
  const map = (mat && TEXTURES[mat]) || null;
  if (ghostMat.map !== map) {
    ghostMat.map = map;
    ghostMat.needsUpdate = true;   // texture on/off changes the shader
  }
  ghostMat.color.set(fill);
  ghostMat.roughness = mat === 'glass' ? 0.05 : 0.85;
  ghostEdgeMat.color.set(mat ? GHOST_EDGE : GHOST_BAD);
  ghostOpacity = opacity;
}

function pulseGhost(time) {
  if (ghost.visible) ghostMat.opacity = ghostOpacity * (0.8 + 0.2 * Math.sin(time * 4));
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
let tool = 'wall';          // a SHAPES key, or 'erase'
let lastShape = 'wall';
let rot = 0;                // quarter turns, 0-3
let material = 'brick';
let color = MATERIALS.brick.color;
let down = null;
let dragging = false;
let lastPointer = null;

const canvas = renderer.domElement;

canvas.addEventListener('contextmenu', e => e.preventDefault());

// Mouse: click places, right-click removes, hover shows the preview.
// Touch: tap places (the preview shows under your finger while it's down),
// long-press removes, one-finger drag orbits, two fingers pinch-zoom and pan.
const TOUCH_SLOP = 10;        // px a finger may wobble and still count as a tap
const HOLD_HINT = 250;        // ms before the long-press target turns red
const LONG_PRESS = 550;       // ms to remove
const activePointers = new Set();
let holdTimers = [];
let longPressed = false;

function clearHold() {
  holdTimers.forEach(clearTimeout);
  holdTimers = [];
}

function endTouchPreview() {
  lastPointer = null;
  hideGhost();
}

canvas.addEventListener('pointerdown', e => {
  if (walking) return;
  activePointers.add(e.pointerId);
  if (activePointers.size > 1) {        // second finger: this is a pinch/pan, not a tap
    down = null;
    clearHold();
    hideGhost();
    return;
  }
  down = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey, touch: e.pointerType === 'touch' };
  dragging = false;
  longPressed = false;

  if (down.touch) {
    lastPointer = e;
    updateGhost(e);
    const at = { clientX: e.clientX, clientY: e.clientY };
    holdTimers.push(setTimeout(() => {
      if (!down || dragging) return;
      const b = blockUnder(at);
      if (b) ghostOnBlock(b);           // "keep holding to remove this"
    }, HOLD_HINT));
    holdTimers.push(setTimeout(() => {
      if (!down || dragging) return;
      longPressed = true;
      const b = blockUnder(at);
      hideGhost();
      if (b) {
        removeBlock(b);
        if (navigator.vibrate) navigator.vibrate(25);
      }
    }, LONG_PRESS));
  }
});

canvas.addEventListener('pointermove', e => {
  if (walking) {
    // No pointer lock (e.g. inside some embeds): drag to look instead.
    if (!locked && (e.buttons & 1)) look(e.movementX, e.movementY);
    return;
  }
  if (e.pointerType === 'touch' && !down) return;   // stray finger during a pinch
  lastPointer = e;
  const slop = e.pointerType === 'touch' ? TOUCH_SLOP : 5;
  if (down && !dragging && Math.hypot(e.clientX - down.x, e.clientY - down.y) > slop) {
    dragging = true;
    clearHold();
  }
  if (!longPressed) updateGhost(e);
  fadeHint();
});

canvas.addEventListener('pointerleave', () => { hideGhost(); lastPointer = null; });

canvas.addEventListener('pointercancel', e => {
  activePointers.delete(e.pointerId);
  clearHold();
  down = null;
  dragging = false;
  hideGhost();
});

canvas.addEventListener('pointerup', e => {
  activePointers.delete(e.pointerId);
  clearHold();
  if (!down) {
    if (e.pointerType === 'touch') endTouchPreview();
    return;
  }
  const wasClick = !dragging && !longPressed;
  const { button, shift, touch } = down;
  down = null;
  dragging = false;

  if (wasClick && !shift) {
    if (button === 2 || (button === 0 && tool === 'erase')) {
      const b = blockUnder(e);
      if (b) removeBlock(b);
    } else if (button === 0) {
      const t = placementTarget(e, tool);
      if (t && t.ok) addBlock({ shape: tool, material, color, rot, x: t.x, z: t.z, base: t.base });
    }
  }
  if (touch) endTouchPreview();         // no hover on touch, so don't leave a ghost behind
  else updateGhost(e);
});

// Toolbar: shapes
const toolbar = document.querySelector('.toolbar');
const toolButtons = document.querySelectorAll('.tool[data-tool]');
function setTool(name) {
  tool = name;
  if (name !== 'erase') lastShape = name;
  toolButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.tool === name));
  // Dim Rotate for pieces that look the same at every angle.
  const rotates = !!(SHAPES[name] && SHAPES[name].rotates);
  toolbar.classList.toggle('rotate-off', !rotates);
  updateGhost(lastPointer);
}
toolButtons.forEach(btn => btn.addEventListener('click', () => setTool(btn.dataset.tool)));

// Phone bottom sheet: the handle folds it down to just the shape row.
const sheetHandle = document.getElementById('sheet-handle');
sheetHandle.addEventListener('click', () => {
  const collapsed = toolbar.classList.toggle('collapsed');
  sheetHandle.setAttribute('aria-expanded', String(!collapsed));
});

// Rotation
const rotateBtn = document.getElementById('rotate');
const rotateDeg = document.getElementById('rotate-deg');
let turns = 0;              // unbounded, so the icon always spins the way you pressed
function rotate(dir = 1) {
  rot = (rot + dir + 4) % 4;
  turns += dir;
  rotateDeg.textContent = `${rot * 90}°`;
  rotateBtn.style.setProperty('--turn', `${turns * 90}deg`);
  if (tool === 'erase') setTool(lastShape);
  updateGhost(lastPointer);
}
rotateBtn.addEventListener('click', e => rotate(e.shiftKey ? -1 : 1));

// Toolbar: materials + color
const materialButtons = document.querySelectorAll('.material');
const colorInput = document.getElementById('color');
const colorHex = document.getElementById('color-hex');

function setMaterial(name) {
  material = name;
  materialButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.material === name));
  toolbar.classList.toggle('glass-pick', name === 'glass');
  setColor(MATERIALS[name].color);
}

function setColor(hex) {
  color = hex.toLowerCase();
  colorInput.value = color;
  colorHex.textContent = color.toUpperCase();
  document.documentElement.style.setProperty('--pick', color);
  if (tool === 'erase') setTool(lastShape); // picking a look means you want to build
  updateGhost(lastPointer);
}

materialButtons.forEach(btn => btn.addEventListener('click', () => setMaterial(btn.dataset.material)));
colorInput.addEventListener('input', () => setColor(colorInput.value));

// Keyboard
const KEYS = {
  '1': () => setTool('wall'),
  '2': () => setTool('slab'),
  '3': () => setTool('door'),
  '4': () => setTool('stairs'),
  '5': () => setTool('flatroof'),
  '6': () => setTool('pitchroof'),
  'e': () => setTool('erase'),
  'r': e => rotate(e.shiftKey ? -1 : 1),
  'n': () => setNight(!nightTarget),
  'f': e => enterWalk(e),
  'p': () => takeScreenshot(),
  '?': () => openHelp(),
  'b': () => setMaterial('brick'),
  'c': () => setMaterial('concrete'),
  'w': () => setMaterial('wood'),
  'g': () => setMaterial('glass'),
};

window.addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement) return;
  if (welcome.open) return;             // the dialog handles its own keys (Esc closes)
  if (walking) {                        // walk mode has its own keys
    const k = e.key.toLowerCase();
    if (k === 'n') setNight(!nightTarget);
    if (k === 'p') takeScreenshot();    // first-person shots work too
    return;
  }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const action = KEYS[e.key.toLowerCase()];
  if (action) action(e);
});

document.getElementById('undo').addEventListener('click', undo);
document.getElementById('clear').addEventListener('click', () => {
  if (!blocks.length) return;
  if (!confirm(`Remove all ${blocks.length} blocks?`)) return;
  history.push({ op: 'clear', items: blocks.map(serialize) });
  [...blocks].forEach(b => removeBlock(b, { record: false }));
});
function resetView() {
  camera.position.copy(HOME);
  controls.target.set(0, 0, 0);
  controls.update();
}
document.getElementById('reset-view').addEventListener('click', resetView);

function undo() {
  const last = history.pop();
  if (!last) return;
  if (last.op === 'add') {
    for (const item of last.items) {
      const b = findBlock(item);
      if (b) removeBlock(b, { record: false });
    }
  } else if (last.op === 'replace') {
    // Undo a template: put back whatever was there before.
    [...blocks].forEach(b => removeBlock(b, { record: false }));
    for (const item of last.before) addBlock(item, { record: false });
  } else {
    for (const item of last.items) {
      if (canPlace(item.x, item.z, item.base, SHAPES[item.shape].h)) addBlock(item, { record: false });
    }
  }
  updateGhost(lastPointer);
}

// ---------------------------------------------------------------------------
// Templates: one-click starter buildings (centred on the grid)
// ---------------------------------------------------------------------------
const GLASS = MATERIALS.glass.color;

function templateBuilder() {
  const items = [];
  const put = (shape, material, color, x, z, base, rot = 0) =>
    items.push({ shape, material, color, x, z, base, rot });
  return { items, put };
}

// Brick cottage, 5 x 3, two storeys of wall, gable roof and a chimney.
function buildHouse() {
  const { items, put } = templateBuilder();
  const BRICK = '#b5523b';
  const x0 = -2, x1 = 2, z0 = -1, z1 = 1;
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;   // walls only on the edge
      for (const base of [0, 10]) {
        if (base === 0 && x === 0 && z === z1) { put('door', 'wood', '#7a4b2a', x, z, 0, 0); continue; }
        const frontBack = (z === z0 || z === z1) && (x === -1 || x === 1);
        const side = (x === x0 || x === x1) && z === 0;
        if (frontBack || (side && base === 0)) put('wall', 'glass', GLASS, x, z, base);
        else put('wall', 'brick', BRICK, x, z, base);
      }
    }
  }
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) put('flatroof', 'concrete', '#6b5249', x, z, 20);
    put('pitchroof', 'brick', '#7a3b2e', x, 0, 23, 0);
  }
  put('wall', 'brick', '#8e4535', 1, -1, 23);         // chimney
  put('slab', 'concrete', '#b9bcbf', 0, 2, 0);        // front step
  return items;
}

// Corner shop, 6 x 4: glass storefront, sign band, striped awning, flat roof.
function buildShop() {
  const { items, put } = templateBuilder();
  const WALL = '#efe6d8', SIGN = '#2f6f9f';
  const x0 = -3, x1 = 2, z0 = -2, z1 = 1;
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) {
      if (x !== x0 && x !== x1 && z !== z0 && z !== z1) continue;
      const front = z === z1;
      // ground floor
      if (front && x === -1) put('door', 'wood', SIGN, x, z, 0, 0);
      else if (front) put('wall', 'glass', GLASS, x, z, 0);
      else put('wall', 'concrete', WALL, x, z, 0);
      // upper floor: sign band in front, windows on the sides
      if (front) put('wall', 'concrete', SIGN, x, z, 10);
      else if ((x === x0 || x === x1) && z === -1) put('wall', 'glass', GLASS, x, z, 10);
      else put('wall', 'concrete', WALL, x, z, 10);
    }
  }
  for (let x = x0; x <= x1; x++) {
    for (let z = z0; z <= z1; z++) put('flatroof', 'concrete', '#7d8790', x, z, 20);
    put('slab', 'concrete', x % 2 === 0 ? '#d94f3d' : '#f6f1e7', x, z1 + 1, 8);   // awning
  }
  return items;
}

// 3 x 3 tower, five floors: slab, glass walls with concrete corners, stairs in the core.
function buildTower() {
  const { items, put } = templateBuilder();
  const STORY = 12;   // slab (2) + wall (10)
  for (let s = 0; s < 5; s++) {
    const b = s * STORY;
    for (let x = -1; x <= 1; x++) {
      for (let z = -1; z <= 1; z++) {
        put('slab', 'concrete', '#9aa3ad', x, z, b);
        if (x === 0 && z === 0) { put('stairs', 'wood', '#b0773f', x, z, b + 2, s % 4); continue; }
        if (s === 0 && x === 0 && z === 1) { put('door', 'wood', '#3d332c', x, z, b + 2, 0); continue; }
        const corner = x !== 0 && z !== 0;
        if (corner) put('wall', 'concrete', '#5c6670', x, z, b + 2);
        else put('wall', 'glass', GLASS, x, z, b + 2);
      }
    }
  }
  for (let x = -1; x <= 1; x++) {
    for (let z = -1; z <= 1; z++) put('flatroof', 'concrete', '#4a525a', x, z, 5 * STORY);
  }
  return items;
}

const TEMPLATES = {
  house: { name: 'small house', build: buildHouse },
  shop:  { name: 'shop', build: buildShop },
  tower: { name: '5-story tower', build: buildTower },
};

function loadTemplate(key) {
  const t = TEMPLATES[key];
  if (!t) return;
  if (blocks.length &&
      !confirm(`Replace your current build (${blocks.length} blocks) with the ${t.name}? You can undo this.`)) return;
  const before = blocks.map(serialize);
  [...blocks].forEach(b => removeBlock(b, { record: false }));
  const after = t.build();
  // Pop in from the ground up, with a little jitter so it feels built.
  for (const item of after) {
    addBlock(item, { record: false, delay: item.base * 0.014 + Math.random() * 0.08 });
  }
  history.push({ op: 'replace', before, after });
  resetView();
}

const tplBtn = document.getElementById('templates-btn');
const tplMenu = document.getElementById('templates-menu');

function setMenu(open) {
  tplMenu.hidden = !open;
  tplBtn.setAttribute('aria-expanded', String(open));
}

tplBtn.addEventListener('click', () => setMenu(tplMenu.hidden));
tplMenu.querySelectorAll('[data-template]').forEach(btn =>
  btn.addEventListener('click', () => { setMenu(false); loadTemplate(btn.dataset.template); }));
document.addEventListener('pointerdown', e => {
  if (!tplMenu.hidden && !e.target.closest('.templates')) setMenu(false);
});
window.addEventListener('keydown', e => { if (e.key === 'Escape') setMenu(false); });

// ---------------------------------------------------------------------------
// Day / night: a gradient sky, the key light swinging from sun to moon,
// stars, and glass that glows warm from inside at night. Switching blends
// everything over ~1 second.
// ---------------------------------------------------------------------------
const SKY_RADIUS = 300;
const skyUniforms = { top: { value: new THREE.Color() }, bottom: { value: new THREE.Color() } };
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(SKY_RADIUS, 32, 16),
  new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: `
      varying float vY;
      void main() {
        vY = normalize(position).y;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 top;
      uniform vec3 bottom;
      varying float vY;
      void main() {
        float h = clamp(vY * 2.2, 0.0, 1.0);
        gl_FragColor = vec4(mix(bottom, top, pow(h, 0.6)), 1.0);
        #include <colorspace_fragment>
      }`,
  })
);
sky.renderOrder = -1;
scene.add(sky);

// Stars: random points on the upper part of the sky dome.
const starPositions = [];
for (let i = 0; i < 700; i++) {
  const y = 0.08 + 0.92 * Math.random();
  const r = Math.sqrt(1 - y * y), a = Math.random() * Math.PI * 2, d = SKY_RADIUS - 10;
  starPositions.push(Math.cos(a) * r * d, y * d, Math.sin(a) * r * d);
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3));
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
  color: 0xffffff, size: 1.6, sizeAttenuation: false,
  transparent: true, opacity: 0, depthWrite: false, fog: false,
}));
scene.add(stars);

function skyDisc(color, radius) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(radius, 24, 12),
    new THREE.MeshBasicMaterial({ color, transparent: true, depthWrite: false, fog: false })
  );
}

const LOOK = {
  day: {
    top: '#5b9fe0', bottom: '#d6e8f4',
    hemiSky: '#ffffff', hemiGround: '#b9c7b0', hemi: 1.1,
    key: '#fff1dc', keyI: 2.3, keyPos: new THREE.Vector3(14, 24, 9),
  },
  night: {
    top: '#040814', bottom: '#15213a',
    hemiSky: '#7d93c8', hemiGround: '#1a2132', hemi: 0.5,
    // Low moon in front of the default camera, so facades catch moonlight
    // and shadows stretch long behind the buildings.
    key: '#a9c0ff', keyI: 1.0, keyPos: new THREE.Vector3(-6, 15, 18),
  },
};
for (const look of Object.values(LOOK)) {
  for (const k of ['top', 'bottom', 'hemiSky', 'hemiGround', 'key']) look[k] = new THREE.Color(look[k]);
}
// The build pad and field darken a little at night so lit buildings stand out.
const GROUND_DAY = ground.material.color.clone(), GROUND_NIGHT = new THREE.Color('#9aa6bb');
const FIELD_DAY = field.material.color.clone(), FIELD_NIGHT = new THREE.Color('#7f8fa3');

const sunDisc = skyDisc(0xfff3c4, 9);
sunDisc.position.copy(LOOK.day.keyPos).normalize().multiplyScalar(SKY_RADIUS - 30);
const moonDisc = skyDisc(0xe9eefc, 7);
moonDisc.position.copy(LOOK.night.keyPos).normalize().multiplyScalar(SKY_RADIUS - 30);
scene.add(sunDisc, moonDisc);

const WINDOW_GLOW = new THREE.Color('#ffb85c');
let nightE = 0;            // eased 0 (day) .. 1 (night), what the scene shows now
let nightK = 0;            // linear progress of the blend
let nightTarget = 0;

function styleGlass(m) {
  m.emissive.copy(WINDOW_GLOW).multiplyScalar(nightE);
  m.emissiveIntensity = 1.6;
  m.opacity = 0.35 + 0.5 * nightE;   // lit windows read as solid light
}

function applyLighting(k) {
  const e = k * k * (3 - 2 * k);    // smoothstep
  nightE = e;
  const { day: D, night: N } = LOOK;
  skyUniforms.top.value.lerpColors(D.top, N.top, e);
  skyUniforms.bottom.value.lerpColors(D.bottom, N.bottom, e);
  scene.background.copy(skyUniforms.bottom.value);
  scene.fog.color.copy(skyUniforms.bottom.value);

  hemi.color.lerpColors(D.hemiSky, N.hemiSky, e);
  hemi.groundColor.lerpColors(D.hemiGround, N.hemiGround, e);
  hemi.intensity = THREE.MathUtils.lerp(D.hemi, N.hemi, e);

  // The key light dips to dusk in the middle of the blend, then comes back as moonlight.
  sun.color.lerpColors(D.key, N.key, e);
  sun.intensity = THREE.MathUtils.lerp(D.keyI, N.keyI, e) * (1 - 0.6 * Math.sin(Math.PI * e));
  sun.position.lerpVectors(D.keyPos, N.keyPos, e);

  sunDisc.material.opacity = 1 - e;
  moonDisc.material.opacity = e;
  stars.material.opacity = e * e;
  grid.material.opacity = 1 - 0.65 * e;
  ground.material.color.lerpColors(GROUND_DAY, GROUND_NIGHT, e);
  field.material.color.lerpColors(FIELD_DAY, FIELD_NIGHT, e);

  for (const [key, m] of matCache) if (key.startsWith('glass|')) styleGlass(m);
}

const MODE_KEY = 'blockbuild:mode';
const dayNightBtn = document.getElementById('daynight');

function setNight(on, instant = false) {
  nightTarget = on ? 1 : 0;
  document.documentElement.classList.toggle('night', on);
  dayNightBtn.setAttribute('aria-checked', String(on));
  if (instant) {
    nightK = nightTarget;
    applyLighting(nightK);
  }
  try { localStorage.setItem(MODE_KEY, on ? 'night' : 'day'); } catch { /* ignore */ }
}

function tickDayNight(dt) {
  if (nightK === nightTarget) return;
  const step = dt / 1.1;
  nightK = nightTarget > nightK ? Math.min(nightTarget, nightK + step) : Math.max(nightTarget, nightK - step);
  applyLighting(nightK);
}

dayNightBtn.addEventListener('click', () => setNight(!nightTarget));

function savedNight() {
  try { return localStorage.getItem(MODE_KEY) === 'night'; } catch { return false; }
}

// ---------------------------------------------------------------------------
// Walk mode: first person at street level. WASD/arrows move, the mouse looks
// (pointer lock; drag-to-look if the browser refuses the lock), Shift runs,
// Space jumps, Esc exits. A wall is 1 unit tall, so the walker is toy-sized.
// ---------------------------------------------------------------------------
const WALK = {
  eye: 0.68,        // eye height above the feet
  height: 0.8,      // head clearance
  radius: 0.2,
  step: 0.36,       // highest ledge you can step onto (slabs, stair steps)
  speed: 2.6,
  run: 5,
  jump: 4.2,
  gravity: 14,
  look: 0.0022,     // radians per pixel of mouse movement
  bound: HALF + 6,  // how far past the build pad you may wander
};

let walking = false;
let locked = false;
let yaw = 0, pitch = 0;
const walker = { x: 0, z: 0, y: 0, vy: 0, grounded: true };
const walkKeys = new Set();
const saved = { pos: new THREE.Vector3(), target: new THREE.Vector3(), fov: camera.fov };
const walkUI = document.getElementById('walk-ui');

// Top surface of a block at world point (x, z): stairs follow their steps.
function solidTop(b, x, z) {
  const bottom = b.base * TICK;
  if (b.shape !== 'stairs') return bottom + b.h * TICK;
  const dx = x - (b.x + 0.5), dz = z - (b.z + 0.5);
  const a = (b.rot || 0) * (Math.PI / 2);
  const lz = dx * Math.sin(a) + dz * Math.cos(a);            // world -> piece space
  const i = THREE.MathUtils.clamp(Math.floor((lz + 0.5) * 4), 0, 3);
  return bottom + (b.h * TICK * (i + 1)) / 4;
}

// Blocks whose cell touches the walker's circle at (x, z), with the closest
// point of that cell (used to sample stairs).
function blocksNear(x, z) {
  const r = WALK.radius, out = [];
  for (const b of blocks) {
    if (b.shape === 'door') continue;                          // doors stand open
    const px = THREE.MathUtils.clamp(x, b.x, b.x + 1);
    const pz = THREE.MathUtils.clamp(z, b.z, b.z + 1);
    if ((px - x) ** 2 + (pz - z) ** 2 < r * r) out.push({ b, px, pz });
  }
  return out;
}

function blockedAt(x, z, feet) {
  if (Math.abs(x) > WALK.bound || Math.abs(z) > WALK.bound) return true;
  for (const { b, px, pz } of blocksNear(x, z)) {
    const bottom = b.base * TICK;
    if (solidTop(b, px, pz) > feet + WALK.step && bottom < feet + WALK.height) return true;
  }
  return false;
}

// Highest surface you could be standing on (ground or a low enough block).
function supportAt(x, z, feet) {
  let best = 0;
  for (const { b, px, pz } of blocksNear(x, z)) {
    const top = solidTop(b, px, pz);
    if (top <= feet + WALK.step + 1e-4 && top > best) best = top;
  }
  return best;
}

// Lowest block bottom above your head (stops jumps at ceilings).
function ceilingAt(x, z, feet) {
  let best = Infinity;
  for (const { b } of blocksNear(x, z)) {
    const bottom = b.base * TICK;
    if (bottom >= feet + WALK.height - 0.05 && bottom < best) best = bottom;
  }
  return best;
}

let entryEvent = null;   // the key event that opened walk mode (so it doesn't also close it)

function enterWalk(e = null) {
  if (walking) return;
  entryEvent = e;
  setMenu(false);
  saved.pos.copy(camera.position);
  saved.target.copy(controls.target);
  saved.fov = camera.fov;

  // Start on the side of the build the orbit camera was looking from, facing it.
  let dx = camera.position.x - controls.target.x, dz = camera.position.z - controls.target.z;
  const len = Math.hypot(dx, dz) || 1;
  dx /= len; dz /= len;
  let reach = 0;
  for (const b of blocks) reach = Math.max(reach, Math.hypot(b.x + 0.5, b.z + 0.5) + 0.8);
  let d = THREE.MathUtils.clamp(Math.max(reach + 2.5, 6), 0, WALK.bound - 1);
  while (d < WALK.bound - 1 && blockedAt(dx * d, dz * d, 0)) d += 0.5;
  walker.x = dx * d;
  walker.z = dz * d;
  walker.y = supportAt(walker.x, walker.z, 0);
  walker.vy = 0;
  yaw = Math.atan2(dx, dz);   // face back toward the centre
  pitch = -0.08;

  walking = true;
  walkKeys.clear();
  controls.enabled = false;
  hideGhost();
  camera.fov = 70;
  camera.updateProjectionMatrix();
  document.documentElement.classList.add('walking');
  walkUI.hidden = false;
  placeWalkCamera();

  try {
    const p = canvas.requestPointerLock();
    if (p && p.catch) p.catch(() => {});      // falls back to drag-to-look
  } catch { /* ignore */ }
}

function exitWalk() {
  if (!walking) return;
  walking = false;
  walkKeys.clear();
  if (document.pointerLockElement) document.exitPointerLock();
  camera.fov = saved.fov;
  camera.updateProjectionMatrix();
  camera.position.copy(saved.pos);
  controls.target.copy(saved.target);
  controls.enabled = true;
  controls.update();
  document.documentElement.classList.remove('walking');
  walkUI.hidden = true;
}

function placeWalkCamera() {
  camera.position.set(walker.x, walker.y + WALK.eye, walker.z);
  camera.rotation.set(pitch, yaw, 0, 'YXZ');
}

function look(mx, my) {
  yaw -= mx * WALK.look;
  pitch = THREE.MathUtils.clamp(pitch - my * WALK.look, -1.45, 1.45);
}

document.addEventListener('pointerlockchange', () => {
  const nowLocked = document.pointerLockElement === canvas;
  if (locked && !nowLocked && walking) exitWalk();   // Esc released the lock
  locked = nowLocked;
});

document.addEventListener('mousemove', e => {
  if (walking && locked) look(e.movementX, e.movementY);
});

const WALK_CODES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight',
  'ShiftLeft', 'ShiftRight', 'Space']);

window.addEventListener('keydown', e => {
  if (!walking || e === entryEvent) return;
  if (WALK_CODES.has(e.code)) {
    e.preventDefault();
    walkKeys.add(e.code);
    if (e.code === 'Space' && walker.grounded) { walker.vy = WALK.jump; walker.grounded = false; }
  }
  if (e.key === 'Escape' || e.code === 'KeyF') exitWalk();
});
window.addEventListener('keyup', e => walkKeys.delete(e.code));
window.addEventListener('blur', () => walkKeys.clear());

function tickWalk(dt) {
  const k = c => walkKeys.has(c);
  const f = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
  const s = (k('KeyD') || k('ArrowRight') ? 1 : 0) - (k('KeyA') || k('ArrowLeft') ? 1 : 0);
  if (f || s) {
    const speed = (k('ShiftLeft') || k('ShiftRight') ? WALK.run : WALK.speed) * dt;
    // forward = (-sin yaw, -cos yaw), right = (cos yaw, -sin yaw)
    let mx = -Math.sin(yaw) * f + Math.cos(yaw) * s;
    let mz = -Math.cos(yaw) * f - Math.sin(yaw) * s;
    const n = Math.hypot(mx, mz);
    mx = (mx / n) * speed;
    mz = (mz / n) * speed;
    // Move one axis at a time so you slide along walls instead of sticking.
    if (!blockedAt(walker.x + mx, walker.z, walker.y)) walker.x += mx;
    if (!blockedAt(walker.x, walker.z + mz, walker.y)) walker.z += mz;
  }

  // Step up onto low ledges, otherwise fall under gravity.
  const support = supportAt(walker.x, walker.z, walker.y);
  if (walker.vy <= 0 && support >= walker.y - 1e-4) {
    walker.y = support;
    walker.vy = 0;
    walker.grounded = true;
  } else {
    walker.vy -= WALK.gravity * dt;
    let next = walker.y + walker.vy * dt;
    const ceil = ceilingAt(walker.x, walker.z, walker.y);
    if (next + WALK.height > ceil) { next = ceil - WALK.height; walker.vy = 0; }
    if (next <= support) { next = support; walker.vy = 0; walker.grounded = true; }
    else walker.grounded = false;
    walker.y = next;
  }
  placeWalkCamera();
}

document.getElementById('walk-btn').addEventListener('click', () => enterWalk());

// ---------------------------------------------------------------------------
// HUD + persistence
// ---------------------------------------------------------------------------
const countEl = document.getElementById('count');
const hintEl = document.getElementById('hint');
let saveTimer = null;

// Stats: block count, floors (storeys of walls/doors/stairs, grouping starts
// less than 0.8 of a wall apart so a wall on a slab is the same floor; pieces
// standing on a roof, like chimneys, don't count), and footprint (grid cells
// covered seen from above, plus overall width x depth).
const statEls = {
  blocks: document.getElementById('stat-blocks'),
  floors: document.getElementById('stat-floors'),
  area: document.getElementById('stat-area'),
  dims: document.getElementById('stat-dims'),
};
const STOREY_PIECES = new Set(['wall', 'door', 'stairs']);

function computeStats() {
  const cells = new Set();
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  const starts = new Set();
  const roofTops = new Set();
  for (const b of blocks) {
    if (b.shape === 'flatroof' || b.shape === 'pitchroof') roofTops.add(`${b.x}:${b.z}:${b.base + b.h}`);
  }
  for (const b of blocks) {
    cells.add(`${b.x}:${b.z}`);
    minX = Math.min(minX, b.x); maxX = Math.max(maxX, b.x);
    minZ = Math.min(minZ, b.z); maxZ = Math.max(maxZ, b.z);
    if (STOREY_PIECES.has(b.shape) && !roofTops.has(`${b.x}:${b.z}:${b.base}`)) starts.add(b.base);
  }
  let floors = 0, floorStart = -Infinity;
  for (const base of [...starts].sort((a, b) => a - b)) {
    if (base >= floorStart + 8) { floors++; floorStart = base; }
  }
  return {
    blocks: blocks.length,
    floors,
    area: cells.size,
    width: blocks.length ? maxX - minX + 1 : 0,
    depth: blocks.length ? maxZ - minZ + 1 : 0,
  };
}

function setStat(el, value) {
  const text = String(value);
  if (el.textContent === text) return;
  el.textContent = text;
  el.classList.remove('bump');
  void el.offsetWidth;        // restart the little bump animation
  el.classList.add('bump');
}

function updateStats() {
  const s = computeStats();
  setStat(statEls.blocks, s.blocks);
  setStat(statEls.floors, s.floors);
  setStat(statEls.area, s.area);
  statEls.dims.textContent = s.area ? `cells · ${s.width} × ${s.depth}` : 'cells';
}

// Screenshot: render one clean frame (no hover preview) and download it as PNG.
const flashEl = document.getElementById('flash');
const toastEl = document.getElementById('toast');
let toastTimer = null;

function showToast(text) {
  toastEl.textContent = text;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), 1800);
}

function timestamp() {
  const d = new Date(), p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function takeScreenshot() {
  const was = [ghost.visible, footprint.visible, arrow.visible];
  hideGhost();
  renderer.render(scene, camera);          // the canvas still holds this frame below
  renderer.domElement.toBlob(blob => {
    [ghost.visible, footprint.visible, arrow.visible] = was;
    if (!blob) { showToast('Screenshot failed'); return; }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `blockbuild-${timestamp()}.png`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
    showToast('Screenshot saved');
  }, 'image/png');
  flashEl.classList.remove('go');
  void flashEl.offsetWidth;
  flashEl.classList.add('go');
}

document.getElementById('shot-btn').addEventListener('click', takeScreenshot);

// Welcome / help: opens by itself on the first visit, then with "?" any time.
const welcome = document.getElementById('welcome');
const WELCOME_KEY = 'blockbuild:welcomed';

function openHelp() {
  if (walking || welcome.open) return;
  setMenu(false);
  hideGhost();
  welcome.showModal();
}

function closeHelp() {
  if (welcome.open) welcome.close();
}

welcome.addEventListener('close', () => {
  try { localStorage.setItem(WELCOME_KEY, '1'); } catch { /* ignore */ }
});
// A click on the dialog element itself (not its card) is a click on the backdrop.
welcome.addEventListener('click', e => { if (e.target === welcome) closeHelp(); });
document.getElementById('welcome-start').addEventListener('click', closeHelp);
welcome.querySelectorAll('[data-start]').forEach(btn =>
  btn.addEventListener('click', () => { closeHelp(); loadTemplate(btn.dataset.start); }));
document.getElementById('help-btn').addEventListener('click', openHelp);

function firstVisit() {
  try { return !localStorage.getItem(WELCOME_KEY); } catch { return true; }
}

function changed() {
  countEl.textContent =`${blocks.length} block${blocks.length === 1 ? '' : 's'}`;
  updateStats();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(blocks.map(serialize))); } catch { /* ignore */ }
}

// v1 saves stored { type: 'wall' | 'slab' | 'glass' }; map them onto shape + material + color.
const V1_TYPES = {
  wall:  { shape: 'wall', material: 'concrete', color: '#efe3d1' },
  slab:  { shape: 'slab', material: 'concrete', color: '#a4acb5' },
  glass: { shape: 'wall', material: 'glass',    color: '#9ad8ff' },
};

function normalize(item) {
  if (!item || typeof item !== 'object') return null;
  const data = item.type ? { ...V1_TYPES[item.type], x: item.x, z: item.z, base: item.base } : item;
  const valid = SHAPES[data.shape] && MATERIALS[data.material] && HEX.test(data.color) &&
    [data.x, data.z, data.base].every(Number.isInteger);
  if (!valid) return null;
  return { ...data, rot: Number.isInteger(data.rot) ? ((data.rot % 4) + 4) % 4 : 0 };
}

function load() {
  let data = [];
  try { data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { data = []; }
  if (!Array.isArray(data)) return;
  for (const raw of data) {
    const item = normalize(raw);
    if (item && canPlace(item.x, item.z, item.base, SHAPES[item.shape].h)) {
      addBlock(item, { animate: false, record: false });
    }
  }
}

let hintTimer = null;
function fadeHint() {
  hintEl.classList.remove('faded');
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => hintEl.classList.add('faded'), 6000);
}

// ---------------------------------------------------------------------------
// Loop
// ---------------------------------------------------------------------------
window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

const clock = new THREE.Clock();
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  tickAnims(dt);
  tickDayNight(dt);
  pulseGhost(clock.elapsedTime);
  if (walking) tickWalk(dt);
  else controls.update();   // (OrbitControls would fight the walk camera)
  renderer.render(scene, camera);
});

setTool('wall');
setMaterial('brick');
setNight(savedNight(), true);
load();
changed();
fadeHint();
if (firstVisit()) openHelp();
