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

// Shapes: heights are in ticks so a thin slab and a full wall share one grid.
const SHAPES = {
  wall: { h: 10 },
  slab: { h: 2 },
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
const geos = {};
const edgeGeos = {};
for (const [shape, s] of Object.entries(SHAPES)) {
  geos[shape] = new THREE.BoxGeometry(1, s.h * TICK, 1);
  edgeGeos[shape] = new THREE.EdgesGeometry(geos[shape]);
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
}

function addBlock(data, { animate = true, record = true } = {}) {
  const b = {
    shape: data.shape,
    material: data.material,
    color: data.color.toLowerCase(),
    x: data.x, z: data.z, base: data.base,
    h: SHAPES[data.shape].h,
  };
  b.mesh = makeMesh(b);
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
  return { shape: b.shape, material: b.material, color: b.color, x: b.x, z: b.z, base: b.base };
}

function findBlock(data) {
  const k = cellKey(data);
  return blocks.find(b => cellKey(b) === k);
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
// Ghost preview (shows the chosen color; red when the spot is blocked)
// ---------------------------------------------------------------------------
const ghostMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.5, depthWrite: false });
const ghostEdgeMat = new THREE.LineBasicMaterial({ color: 0xff7a45 });
const ghost = new THREE.Mesh(geos.wall, ghostMat);
const ghostEdges = new THREE.LineSegments(edgeGeos.wall, ghostEdgeMat);
ghost.add(ghostEdges);
ghost.renderOrder = 2;
ghost.visible = false;
scene.add(ghost);

const GHOST_EDGE = 0xff7a45;
const GHOST_BAD = 0xe5484d;

function updateGhost(event) {
  if (!event || dragging) { ghost.visible = false; return; }

  if (tool === 'erase') {
    const b = blockUnder(event);
    if (!b) { ghost.visible = false; return; }
    ghost.geometry = geos[b.shape];
    ghostEdges.geometry = edgeGeos[b.shape];
    positionMesh(ghost, b);
    ghost.scale.setScalar(1.06);
    setGhost(GHOST_BAD, GHOST_BAD, 0.35);
    ghost.visible = true;
    return;
  }

  const t = placementTarget(event, tool);
  if (!t) { ghost.visible = false; return; }
  ghost.geometry = geos[tool];
  ghostEdges.geometry = edgeGeos[tool];
  positionMesh(ghost, t);
  ghost.scale.setScalar(1.001);
  if (t.ok) setGhost(color, GHOST_EDGE, material === 'glass' ? 0.3 : 0.6);
  else setGhost(GHOST_BAD, GHOST_BAD, 0.35);
  ghost.visible = true;
}

function setGhost(fill, edge, opacity) {
  ghostMat.color.set(fill);
  ghostMat.opacity = opacity;
  ghostEdgeMat.color.set(edge);
}

// ---------------------------------------------------------------------------
// Input
// ---------------------------------------------------------------------------
let tool = 'wall';          // 'wall' | 'slab' | 'erase'
let lastShape = 'wall';
let material = 'brick';
let color = MATERIALS.brick.color;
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
    if (t && t.ok) addBlock({ shape: tool, material, color, x: t.x, z: t.z, base: t.base });
  }
  updateGhost(e);
});

// Toolbar: shapes
const toolbar = document.querySelector('.toolbar');
const toolButtons = document.querySelectorAll('.tool');
function setTool(name) {
  tool = name;
  if (name !== 'erase') lastShape = name;
  toolButtons.forEach(btn => btn.classList.toggle('active', btn.dataset.tool === name));
  updateGhost(lastPointer);
}
toolButtons.forEach(btn => btn.addEventListener('click', () => setTool(btn.dataset.tool)));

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
  '3': () => setTool('erase'),
  'e': () => setTool('erase'),
  'b': () => setMaterial('brick'),
  'c': () => setMaterial('concrete'),
  'w': () => setMaterial('wood'),
  'g': () => setMaterial('glass'),
};

window.addEventListener('keydown', e => {
  if (e.target instanceof HTMLInputElement) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    undo();
    return;
  }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  const action = KEYS[e.key.toLowerCase()];
  if (action) action();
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
      if (canPlace(item.x, item.z, item.base, SHAPES[item.shape].h)) addBlock(item, { record: false });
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
  return valid ? data : null;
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
  controls.update();
  renderer.render(scene, camera);
});

setMaterial('brick');
load();
changed();
fadeHint();
