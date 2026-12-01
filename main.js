import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const GRID = 24;              // grid is GRID x GRID cells
const HALF = GRID / 2;
const TICK = 0.1;             // vertical snap unit (world units)
const MAX_HEIGHT = 300;       // in ticks (30 world units)
const STORAGE_KEY = 'blockbuild:v1';

// Block heights are in ticks so a thin slab and a full wall share one grid.
const TYPES = {
  wall:  { h: 10, color: 0xefe3d1, edge: 0x9a8467 },
  slab:  { h: 2,  color: 0xa4acb5, edge: 0x5f6873 },
  glass: { h: 10, color: 0x9ad8ff, edge: 0x2f7fc1 },
};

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
controls.target.set(0, 0, 0);
controls.update();

// Lights
scene.add(new THREE.HemisphereLight(0xffffff, 0xb9c7b0, 1.1));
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
scene.add(grid);

// ---------------------------------------------------------------------------
// Block geometry & materials (shared)
// ---------------------------------------------------------------------------
const geos = {};
const edgeGeos = {};
const mats = {};
const edgeMats = {};

for (const [type, t] of Object.entries(TYPES)) {
  geos[type] = new THREE.BoxGeometry(1, t.h * TICK, 1);
  edgeGeos[type] = new THREE.EdgesGeometry(geos[type]);
  edgeMats[type] = new THREE.LineBasicMaterial({ color: t.edge, transparent: true, opacity: type === 'glass' ? 0.9 : 0.55 });
}

mats.wall = new THREE.MeshStandardMaterial({ color: TYPES.wall.color, roughness: 0.85 });
mats.slab = new THREE.MeshStandardMaterial({ color: TYPES.slab.color, roughness: 0.9 });
mats.glass = new THREE.MeshPhysicalMaterial({
  color: TYPES.glass.color,
  roughness: 0.05,
  metalness: 0.1,
  transparent: true,
  opacity: 0.35,
  depthWrite: false,
  side: THREE.DoubleSide,
});

// ---------------------------------------------------------------------------
// World state
// ---------------------------------------------------------------------------
/** @type {{type:string,x:number,z:number,base:number,h:number,mesh:THREE.Mesh}[]} */
let blocks = [];
const pickables = [];   // meshes the raycaster can hit (live blocks only)
const animating = new Set();
const history = [];     // undo stack

function key(b) { return `${b.type}:${b.x}:${b.z}:${b.base}`; }

function overlaps(x, z, base, h) {
  return blocks.some(b => b.x === x && b.z === z && base < b.base + b.h && b.base < base + h);
}

function canPlace(x, z, base, h) {
  return x >= -HALF && x < HALF && z >= -HALF && z < HALF &&
    base >= 0 && base + h <= MAX_HEIGHT && !overlaps(x, z, base, h);
}

function makeMesh(type) {
  const mesh = new THREE.Mesh(geos[type], mats[type]);
  mesh.castShadow = type !== 'glass';
  mesh.receiveShadow = true;
  if (type === 'glass') mesh.renderOrder = 1;
  mesh.add(new THREE.LineSegments(edgeGeos[type], edgeMats[type]));
  return mesh;
}

function positionMesh(mesh, b) {
  mesh.position.set(b.x + 0.5, (b.base + b.h / 2) * TICK, b.z + 0.5);
}

function addBlock(data, { animate = true, record = true } = {}) {
  const b = { type: data.type, x: data.x, z: data.z, base: data.base, h: TYPES[data.type].h };
  b.mesh = makeMesh(b.type);
  b.mesh.userData.block = b;
  positionMesh(b.mesh, b);
  scene.add(b.mesh);
  blocks.push(b);
  pickables.push(b.mesh);
  if (animate) startAnim(b.mesh, 'in');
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
  return { type: b.type, x: b.x, z: b.z, base: b.base };
}

function findBlock(data) {
  const k = key(data);
  return blocks.find(b => key(b) === k);
}

// ---------------------------------------------------------------------------
// Pop-in / pop-out animation
// ---------------------------------------------------------------------------
function startAnim(mesh, mode) {
  mesh.userData.anim = { t: 0, mode };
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
    a.t = Math.min(1, a.t + dt / (a.mode === 'in' ? 0.28 : 0.16));
    if (a.mode === 'in') {
      mesh.scale.setScalar(Math.max(0.01, easeOutBack(a.t)));
    } else {
      mesh.scale.setScalar(Math.max(0.01, 1 - a.t * a.t));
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

/** Where would a block of `type` go if placed under the pointer? */
function placementTarget(event, type) {
  const hit = castFrom(event, [ground, ...pickables]);
  if (!hit) return null;
  const h = TYPES[type].h;

  if (hit.object === ground) {
    const x = Math.floor(hit.point.x);
    const z = Math.floor(hit.point.z);
    return { x, z, base: 0, h, ok: canPlace(x, z, 0, h) };
  }

  const b = hit.object.userData.block;
  const n = hit.face.normal; // boxes aren't rotated, so local == world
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
// Ghost preview
// ---------------------------------------------------------------------------
const ghostMat = new THREE.MeshBasicMaterial({ color: 0xff7a45, transparent: true, opacity: 0.35, depthWrite: false });
const ghost = new THREE.Mesh(geos.wall, ghostMat);
const ghostEdges = new THREE.LineSegments(edgeGeos.wall, new THREE.LineBasicMaterial({ color: 0xff7a45 }));
ghost.add(ghostEdges);
ghost.renderOrder = 2;
ghost.visible = false;
scene.add(ghost);

const GHOST_OK = 0xff7a45;
const GHOST_BAD = 0xe5484d;

function updateGhost(event) {
  if (!event || dragging) { ghost.visible = false; return; }

  if (tool === 'erase') {
    const b = blockUnder(event);
    if (!b) { ghost.visible = false; return; }
    ghost.geometry = geos[b.type];
    ghostEdges.geometry = edgeGeos[b.type];
    positionMesh(ghost, b);
    ghost.scale.setScalar(1.06);
    setGhostColor(GHOST_BAD);
    ghost.visible = true;
    return;
  }

  const t = placementTarget(event, tool);
  if (!t) { ghost.visible = false; return; }
  ghost.geometry = geos[tool];
  ghostEdges.geometry = edgeGeos[tool];
  positionMesh(ghost, t);
  ghost.scale.setScalar(1.001);
  setGhostColor(t.ok ? GHOST_OK : GHOST_BAD);
  ghost.visible = true;
}

function setGhostColor(c) {
  ghostMat.color.setHex(c);
  ghostEdges.material.color.setHex(c);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
let tool = 'wall';
let down = null;
let dragging = false;
let lastPointer = null;

const canvas = renderer.domElement;

canvas.addEventListener('contextmenu', e => e.preventDefault());

canvas.addEventListener('pointerdown', e => {
  down = { x: e.clientX, y: e.clientY, button: e.button, shift: e.shiftKey };
  dragging = false;
});

canvas.addEventListener('pointermove', e => {
  lastPointer = e;
  if (down && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) dragging = true;
  updateGhost(e);
  fadeHint();
});

canvas.addEventListener('pointerleave', () => { ghost.visible = false; lastPointer = null; });

canvas.addEventListener('pointerup', e => {
  if (!down) return;
  const wasClick = !dragging;
  const { button, shift } = down;
  down = null;
  dragging = false;
  if (!wasClick || shift) { updateGhost(e); return; }

  if (button === 2 || (button === 0 && tool === 'erase')) {
    const b = blockUnder(e);
    if (b) removeBlock(b);
  } else if (button === 0) {
    const t = placementTarget(e, tool);
    if (t && t.ok) addBlock({ type: tool, x: t.x, z: t.z, base: t.base });
  }
  updateGhost(e);
});

// Toolbar
const toolButtons = document.querySelectorAll('.tool');
function setTool(name) {
  tool = name;
  toolButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.tool === name));
  updateGhost(lastPointer);
}
toolButtons.forEach(btn => btn.addEventListener('click', () => setTool(btn.dataset.tool)));

const TOOL_KEYS = { '1': 'wall', '2': 'slab', '3': 'glass', '4': 'erase', 'e': 'erase' };

window.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  const name = TOOL_KEYS[e.key.toLowerCase()];
  if (name) setTool(name);
});

document.getElementById('undo').addEventListener('click', undo);
document.getElementById('clear').addEventListener('click', () => {
  if (!blocks.length) return;
  if (!confirm(`Remove all ${blocks.length} blocks?`)) return;
  history.push({ op: 'clear', items: blocks.map(serialize) });
  [...blocks].forEach(b => removeBlock(b, { record: false }));
});
document.getElementById('reset-view').addEventListener('click', () => {
  camera.position.copy(HOME);
  controls.target.set(0, 0, 0);
  controls.update();
});

function undo() {
  const last = history.pop();
  if (!last) return;
  if (last.op === 'add') {
    for (const item of last.items) {
      const b = findBlock(item);
      if (b) removeBlock(b, { record: false });
    }
  } else {
    for (const item of last.items) {
      if (canPlace(item.x, item.z, item.base, TYPES[item.type].h)) addBlock(item, { record: false });
    }
  }
  updateGhost(lastPointer);
}

// ---------------------------------------------------------------------------
// HUD + persistence
// ---------------------------------------------------------------------------
const countEl = document.getElementById('count');
const hintEl = document.getElementById('hint');
let saveTimer = null;

function changed() {
  countEl.textContent = `${blocks.length} block${blocks.length === 1 ? '' : 's'}`;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(save, 250);
}

function save() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(blocks.map(serialize))); } catch { /* ignore */ }
}

function load() {
  let data = [];
  try { data = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]'); } catch { data = []; }
  if (!Array.isArray(data)) return;
  for (const item of data) {
    if (item && TYPES[item.type] && canPlace(item.x, item.z, item.base, TYPES[item.type].h)) {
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
  controls.update();
  renderer.render(scene, camera);
});

load();
changed();
fadeHint();
