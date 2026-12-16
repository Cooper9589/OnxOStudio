const $ = (id) => document.getElementById(id);
const api = () => window.pywebview && pywebview.api;

let outputFilter = 'all';
const log = (message) => {
  const msg = String(message);
  const isErr = /error|exception|failed/i.test(msg);
  const isWarn = !isErr && /warn/i.test(msg);
  const kind = isErr ? 'err' : isWarn ? 'warn' : 'info';
  const line = document.createElement('div');
  line.className = 'out-line ' + kind;
  line.dataset.kind = kind;
  const ts = document.createElement('span');
  ts.className = 'ts';
  ts.textContent = new Date().toLocaleTimeString('en-GB', { hour12: false });
  const badge = document.createElement('span');
  badge.className = 'out-badge';
  badge.textContent = isErr ? 'ERR' : isWarn ? 'WARN' : 'INFO';
  const textEl = document.createElement('span');
  textEl.textContent = msg;
  line.append(ts, badge, textEl);
  if (outputFilter !== 'all' && kind !== outputFilter) line.hidden = true;
  $('out')?.append(line);
  if ($('out')) $('out').scrollTop = 1e9;
};

onerror = (message) => log('Error: ' + message);

const view = $('vp-stage') || $('view');
const R = new T.WebGLRenderer({ antialias: true });
const scene = new T.Scene();
const cam = new T.PerspectiveCamera(60, 1, 0.1, 2000);
view.prepend(R.domElement);

// Procedural Shader Sky
const sky = new T.Mesh(
  new T.SphereGeometry(1, 48, 24),
  new T.ShaderMaterial({
    side: T.BackSide,
    depthWrite: false,
    depthTest: false,
    vertexShader:
      'varying vec3 d;void main(){d=position;gl_Position=(projectionMatrix*viewMatrix*vec4(position*10.+cameraPosition,1.)).xyww;}',
    fragmentShader: `varying vec3 d;
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
#define H(v) fract(sin(dot(v,vec2(127.1,311.7)))*43758.5)
return mix(mix(H(i),H(i+vec2(1,0)),f.x),mix(H(i+vec2(0,1)),H(i+1.),f.x),f.y);}
void main(){vec3 v=normalize(d);float y=max(v.y,0.);
vec3 c=mix(vec3(.75,.87,.98),vec3(.16,.42,.82),pow(y,.55));
vec2 p=v.xz/(y+.15)*1.6;float f=0.,a=.5;for(int i=0;i<5;i++){f+=a*n(p);p*=2.1;a*=.5;}
float k=smoothstep(.42,.7,f)*smoothstep(0.,.07,v.y);c=mix(c,mix(vec3(.82,.86,.93),vec3(1),smoothstep(.6,.9,f)),k);
float s=max(dot(v,normalize(vec3(.4,.55,-.7))),0.);c+=vec3(1.,.88,.62)*(pow(s,900.)*1.4+pow(s,12.)*.18);
gl_FragColor=vec4(mix(c,vec3(.45,.58,.74),smoothstep(0.,-.4,v.y)),1);}`
  })
);
sky.renderOrder = -1;
sky.frustumCulled = false;
scene.add(sky);

const hemiLight = new T.HemisphereLight('#cfe4ff', '#20283a', 1.5);
const sun = new T.DirectionalLight('#fff', 2);
const world = new T.Group();
scene.add(hemiLight, sun, world);

R.shadowMap.enabled = true;
sun.castShadow = true;
sun.position.set(30, 45, -20);
sun.shadow.mapSize.set(2048, 2048);
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, far: 160 });
sun.shadow.bias = -0.0005;

const gizmo = new T.TransformControls(cam, R.domElement);
gizmo.setSize(0.85);
function styleRobloxGizmo() {
  const helper = gizmo.getHelper();
  if (!helper) return;
  helper.traverse((ch) => {
    if (!ch.isMesh && !ch.isLine) return;
    const n = ch.name || '';
    if (n === 'XY' || n === 'YZ' || n === 'XZ' || n === 'XYZ' || n === 'E') {
      if (ch.material) { ch.material.opacity = 0; ch.material.transparent = true; }
      ch.visible = false;
    }
  });
}
styleRobloxGizmo();
scene.add(gizmo.getHelper());

const selectionOutlines = [];
function setSelectionOutlines(meshList, extraBoxes = []) {
  for (const h of selectionOutlines) h.visible = false;
  if (playing) return;
  let idx = 0;
  for (const m of meshList) {
    let h = selectionOutlines[idx];
    if (!h) {
      h = new T.BoxHelper(m, '#00a2ff');
      selectionOutlines.push(h);
      scene.add(h);
    }
    h.setFromObject(m);
    h.visible = true;
    idx++;
  }
  for (const bx of extraBoxes) {
    if (bx.isEmpty()) continue;
    let h = selectionOutlines[idx];
    if (!h) {
      h = new T.BoxHelper(world, '#00a2ff');
      selectionOutlines.push(h);
      scene.add(h);
    }
    h.box.copy(bx);
    h.visible = true;
    idx++;
  }
}

let baseplateStudTex = null;
function getBaseplateStudTexture() {
  if (baseplateStudTex) return baseplateStudTex;
  const cv = document.createElement('canvas');
  cv.width = 128; cv.height = 128;
  const ctx = cv.getContext('2d');
  ctx.fillStyle = '#6f747c';
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = 'rgba(0,0,0,0.16)';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, 126, 126);
  ctx.beginPath();
  ctx.arc(64, 64, 34, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.08)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = 'rgba(0,0,0,0.22)';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(62, 62, 31, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(255,255,255,0.14)';
  ctx.lineWidth = 2;
  ctx.stroke();
  const tex = new T.CanvasTexture(cv);
  tex.wrapS = tex.wrapT = T.RepeatWrapping;
  tex.anisotropy = 4;
  baseplateStudTex = tex;
  return tex;
}

const wedgeGeometry = () => {
  const shape = new T.Shape().moveTo(-0.5, -0.5).lineTo(0.5, -0.5).lineTo(-0.5, 0.5);
  return new T.ExtrudeGeometry(shape, { depth: 1, bevelEnabled: false }).translate(0, 0, -0.5);
};

const GEO = {
  Part: () => new T.BoxGeometry(),
  MeshPart: () => new T.BoxGeometry(),
  Sphere: () => new T.SphereGeometry(0.5, 32, 16),
  Cylinder: () => new T.CylinderGeometry(0.5, 0.5, 1, 32),
  Wedge: wedgeGeometry,
  Plane: () => new T.BoxGeometry(1, 0.02, 1),
  Spawn: () => new T.BoxGeometry()
};
const geos = {};
for (const k in GEO) geos[k] = GEO[k]();

const NON_MESH_TYPES = new Set([
  'Model',
  'Folder',
  'Script',
  'LocalScript',
  'ModuleScript',
  'Sound',
  'Attachment',
  'Texture',
  'Decal',
  'Humanoid'
]);

const MAT = {
  Plastic: [0.6, 0],
  Wood: [0.85, 0],
  Metal: [0.3, 0.85],
  Glass: [0.05, 0],
  Concrete: [1, 0],
  Grass: [1, 0],
  Stone: [0.9, 0.05],
  Water: [0.1, 0.2]
};

let noBase = false;
let tool = 'select';
let clip = null;
let objs = [];
let guiItems = [];
let sel = null;
let selGui = null;
let selSpecial = null; // e.g. 'svc:Players', 'svc:Lighting', 'player:local', 'player:char', 'player:gui', 'ws:Camera', 'ws:Terrain'
const selectedIds = new Set();
const collapsedNodes = new Set([
  'svc:MaterialService',
  'svc:NetworkClient',
  'svc:ReplicatedFirst',
  'svc:ReplicatedStorage',
  'svc:ServerScriptService',
  'svc:ServerStorage'
]);
let explorerFilter = '';

let guiPreview = true;
let guiViewportMode = 'desktop';
let playing = false;
let undo = [];
let redo = [];
let last = '';

const cur = () => objs.find((o) => o.id === sel);
const curGui = () => guiItems.find((g) => g.id === selGui);
const meshOf = (id) => world.children.find((m) => m.userData.id === id);
const json = () => JSON.stringify({ version: 2, objects: objs, gui: guiItems, assets: typeof exportAllAssets === 'function' ? exportAllAssets() : [], lighting: { brightness: lightingService.brightness, ambient: lightingService.ambient }, players: { maxPlayers: playersService.maxPlayers }, gameMeta: { ...gameMeta, backgrounds: [...(gameMeta.backgrounds || [])] }, settings: { ...settings } });

/* =========================================================================
 * CENTRALIZED COLORFUL VECTOR ICON SYSTEM (Pure SVG, Zero Emoji)
 * ========================================================================= */
const OBJ_ICONS = {
  Workspace: '<rect x="3" y="4" width="18" height="16" rx="2" fill="#166534" stroke="#4ade80"/><path d="M3 9h18M9 9v11" stroke="#4ade80"/>',
  Camera: '<rect x="3" y="7" width="13" height="10" rx="2" fill="#0c4a6e" stroke="#38bdf8"/><path d="M16 10l5-3v10l-5-3z" fill="#38bdf8" stroke="#38bdf8"/>',
  Terrain: '<path d="M3 18l6-9 4 5 3-4 5 8z" fill="#15803d" stroke="#4ade80"/>',
  Part: '<path d="M12 3l8 4v10l-8 4-8-4V7z" fill="#334155" stroke="#cbd5e1"/><path d="M4 7l8 4 8-4M12 11v10" stroke="#94a3b8"/>',
  MeshPart: '<path d="M12 3l8 4v10l-8 4-8-4V7z" fill="#0c4a6e" stroke="#38bdf8"/><path d="M4 7l8 4 8-4M12 11v10M8 5l8 14" stroke="#7dd3fc"/>',
  Sphere: '<circle cx="12" cy="12" r="8" fill="#334155" stroke="#cbd5e1"/><path d="M4 12q8 4 16 0" stroke="#94a3b8"/>',
  Cylinder: '<ellipse cx="12" cy="6" rx="7" ry="2.5" fill="#475569" stroke="#cbd5e1"/><path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6" fill="#334155" stroke="#cbd5e1"/>',
  Wedge: '<path d="M4 19h16L4 6z" fill="#334155" stroke="#cbd5e1"/>',
  Plane: '<path d="M6 9h14l-4 7H2z" fill="#334155" stroke="#cbd5e1"/>',
  Spawn: '<rect x="4" y="16" width="16" height="4" rx="1" fill="#166534" stroke="#4ade80"/><path d="M12 4v9M8 9l4 4 4-4" stroke="#4ade80"/>',
  SpawnLocation: '<rect x="4" y="16" width="16" height="4" rx="1" fill="#166534" stroke="#4ade80"/><path d="M12 4v9M8 9l4 4 4-4" stroke="#4ade80"/>',
  Model: '<rect x="4" y="4" width="7" height="7" rx="1" fill="#2563eb" stroke="#93c5fd"/><rect x="13" y="4" width="7" height="7" rx="1" fill="#d97706" stroke="#fcd34d"/><rect x="8.5" y="13" width="7" height="7" rx="1" fill="#059669" stroke="#6ee7b7"/>',
  Folder: '<path d="M3 6h6l2 2h10v10H3z" fill="#b45309" stroke="#fbbf24"/>',
  Script: '<path d="M6 3h9l4 4v14H6z" fill="#14532d" stroke="#4ade80"/><path d="M9 12l2 2-2 2M13 16h3" stroke="#86efac"/>',
  LocalScript: '<path d="M6 3h9l4 4v14H6z" fill="#1e3a8a" stroke="#60a5fa"/><path d="M9 12l2 2-2 2M13 16h3" stroke="#93c5fd"/>',
  ModuleScript: '<path d="M12 3l7 4v10l-7 4-7-4V7z" fill="#4c1d95" stroke="#c084fc"/><circle cx="12" cy="12" r="2.5" fill="#e9d5ff" stroke="none"/>',
  Players: '<circle cx="9" cy="8" r="3" fill="#0284c7" stroke="#7dd3fc"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5" fill="#0369a1" stroke="#38bdf8"/><circle cx="16.5" cy="9" r="2.2" fill="#0284c7" stroke="#7dd3fc"/><path d="M14.5 18.5c.4-2.2 2-3.5 4.2-3.5 1.3 0 2.3.5 3 1.4" stroke="#38bdf8"/>',
  Player: '<circle cx="12" cy="8" r="3.5" fill="#1d4ed8" stroke="#93c5fd"/><path d="M5 20c0-3.8 3.1-6 7-6s7 2.2 7 6" fill="#1e40af" stroke="#60a5fa"/>',
  Character: '<circle cx="12" cy="6" r="2.5" fill="#0f766e" stroke="#5eead4"/><rect x="8.5" y="9.5" width="7" height="7" rx="1" fill="#115e59" stroke="#2dd4bf"/><path d="M9.5 16.5v4.5M14.5 16.5v4.5" stroke="#5eead4"/>',
  Lighting: '<circle cx="12" cy="12" r="4.5" fill="#ca8a04" stroke="#fde047"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M18.4 5.6L17 7M7 17l-1.4 1.4" stroke="#facc15"/>',
  MaterialService: '<circle cx="12" cy="12" r="7.5" fill="#9a3412" stroke="#fb923c"/><path d="M7 9.5q5 3 10 0M6.5 14q5.5 3 11 0" stroke="#fdba74"/>',
  NetworkClient: '<circle cx="12" cy="6" r="2.2" fill="#312e81" stroke="#818cf8"/><circle cx="6" cy="17" r="2.2" fill="#312e81" stroke="#818cf8"/><circle cx="18" cy="17" r="2.2" fill="#312e81" stroke="#818cf8"/><path d="M11 8l-4 7M13 8l4 7M8.2 17h7.6" stroke="#a5b4fc"/>',
  ReplicatedFirst: '<path d="M5 6h14v12H5z" fill="#164e63" stroke="#22d3ee"/><path d="M9 9l5 3-5 3z" fill="#67e8f9" stroke="none"/>',
  ReplicatedStorage: '<rect x="4" y="5" width="16" height="6" rx="1.5" fill="#155e75" stroke="#38bdf8"/><rect x="4" y="13" width="16" height="6" rx="1.5" fill="#155e75" stroke="#38bdf8"/>',
  ServerScriptService: '<rect x="4" y="4" width="16" height="16" rx="2" fill="#14532d" stroke="#4ade80"/><path d="M8 9h8M8 13h5" stroke="#86efac"/>',
  ServerStorage: '<path d="M4 7l8-3 8 3v10l-8 3-8-3z" fill="#334155" stroke="#94a3b8"/><path d="M4 7l8 3 8-3M12 10v10" stroke="#cbd5e1"/>',
  StarterGui: '<rect x="3" y="5" width="18" height="14" rx="2" fill="#4c1d95" stroke="#a78bfa"/><path d="M3 9h18M8 9v10" stroke="#c4b5fd"/>',
  PlayerGui: '<rect x="3" y="5" width="18" height="14" rx="2" fill="#3b0764" stroke="#c084fc"/><path d="M3 9h18M9 13h6" stroke="#d8b4fe"/>',
  ScreenGui: '<rect x="3" y="5" width="18" height="14" rx="2" fill="#4c1d95" stroke="#c084fc"/><rect x="6" y="10" width="5" height="5" fill="#a78bfa" stroke="none"/>',
  Frame: '<rect x="4" y="5" width="16" height="14" rx="1.5" fill="#3b0764" stroke="#a78bfa"/>',
  Panel: '<rect x="4" y="5" width="16" height="14" rx="2" fill="#4c1d95" stroke="#c4b5fd"/><path d="M4 9h16" stroke="#c4b5fd"/>',
  TextLabel: '<rect x="4" y="5" width="16" height="14" rx="1.5" fill="#3b0764" stroke="#a78bfa"/><path d="M8 10h8M12 10v6" stroke="#e9d5ff"/>',
  TextButton: '<rect x="4" y="6" width="16" height="12" rx="3" fill="#5b21b6" stroke="#c084fc"/><path d="M8 12h8" stroke="#f3e8ff"/>',
  ImageLabel: '<rect x="4" y="5" width="16" height="14" rx="1.5" fill="#3b0764" stroke="#a78bfa"/><path d="M6 16l4-5 3 3 2-2 3 4z" fill="#c084fc" stroke="none"/>',
  Texture: '<rect x="4" y="4" width="16" height="16" rx="2" fill="#0f766e" stroke="#2dd4bf"/><path d="M4 10h16M4 16h16M10 4v16M16 4v16" stroke="#5eead4"/>',
  Decal: '<rect x="4" y="4" width="16" height="16" rx="2" fill="#0369a1" stroke="#38bdf8"/><circle cx="9" cy="9" r="1.5" fill="#bae6fd" stroke="none"/><path d="M6 17l4-5 3 3 2-2 3 4z" fill="#7dd3fc" stroke="none"/>',
  Humanoid: '<circle cx="12" cy="6.5" r="2.5" fill="#0f766e" stroke="#5eead4"/><rect x="8.5" y="10" width="7" height="6.5" rx="1" fill="#115e59" stroke="#2dd4bf"/><path d="M9.5 16.5v4.5M14.5 16.5v4.5" stroke="#5eead4"/>',
  Sound: '<path d="M5 10v4h4l5 4V6l-5 4z" fill="#581c87" stroke="#c084fc"/><path d="M17 9a4 4 0 0 1 0 6M19.5 7a7 7 0 0 1 0 10" stroke="#d8b4fe"/>',
  Attachment: '<circle cx="12" cy="12" r="3" fill="#c2410c" stroke="#fb923c"/><path d="M12 4v3M12 17v3M4 12h3M17 12h3" stroke="#fdba74"/>'
};

const MODEL_ICON_URL = 'data:image/png;base64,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';

function renderClassIcon(className) {
  if (className === 'Model') {
    return `<img class="ic-img" src="${MODEL_ICON_URL}" alt="" style="width:18px;height:18px;object-fit:contain;flex:none;">`;
  }
  const inner = OBJ_ICONS[className] || OBJ_ICONS.Part;
  return `<svg viewBox="0 0 24 24" aria-hidden="true">${inner}</svg>`;
}

/* =========================================================================
 * SERVICES & PLAYERS SERVICE
 * ========================================================================= */
const lightingService = {
  className: 'Lighting',
  brightness: 2.0,
  ambient: '#cfe4ff',
  outdoorAmbient: '#20283a'
};

const playersService = {
  className: 'Players',
  maxPlayers: 10,
  localPlayer: null
};

let gameMeta = {
  description: '',
  icon: '',
  backgrounds: [],
  walkSpeed: 8.5,
  jumpPower: 12.5,
  maxHealth: 100,
  collaborators: []
};

function hashUid(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (Math.abs(h) % 900000) + 100000;
}

function createLocalPlayer(name) {
  return {
    id: 'local-player',
    className: 'Player',
    name,
    displayName: name,
    userId: hashUid(name),
    characterAppearance: 'OnxO Rig',
    walkSpeed: MOVE_SPEED
  };
}

let modelProxy = null;
let characterTemplate = null;

function getDescendantIds(rootId) {
  const ids = new Set([rootId]);
  let added = true;
  while (added) {
    added = false;
    for (const x of objs) {
      if (x.parentId && ids.has(x.parentId) && !ids.has(x.id)) {
        ids.add(x.id);
        added = true;
      }
    }
  }
  return ids;
}

function resolveViewportPick(rawId, altKey = false) {
  if (!rawId) return null;
  if (altKey) return rawId;
  let curObj = objs.find((x) => x.id === rawId);
  let topModel = null;
  while (curObj && curObj.parentId) {
    const p = objs.find((x) => x.id === curObj.parentId);
    if (!p) break;
    if (p.type === 'Model') topModel = p;
    curObj = p;
  }
  return topModel ? topModel.id : rawId;
}

function sync() {
  if (modelProxy) {
    scene.remove(modelProxy);
    modelProxy = null;
  }
  world.children.forEach((m) => {
    if (Array.isArray(m.material)) m.material.forEach((mt) => mt?.dispose?.());
    else m.material?.dispose?.();
  });
  world.clear();
  gizmo.detach();

  const FACE_IDX = { Right: 0, Left: 1, Top: 2, Bottom: 3, Front: 4, Back: 5 };
  const isBoxType = (t) => t === 'Part' || t === 'MeshPart' || t === 'Spawn' || t === 'Plane';
  const childTexByParent = new Map();
  for (const c of objs) {
    if ((c.type === 'Texture' || c.type === 'Decal') && c.parentId && c.texture) {
      if (!childTexByParent.has(c.parentId)) childTexByParent.set(c.parentId, []);
      childTexByParent.get(c.parentId).push(c);
    }
  }

  for (const o of objs) {
    if (NON_MESH_TYPES.has(o.type) || !GEO[o.type]) continue;
    const [rough, metal] = MAT[o.mat] || MAT.Plastic;
    const alpha = o.mat === 'Glass' || o.mat === 'Water' ? Math.max(o.alpha, 0.5) : o.alpha;
    let partTexMap = (o.textureId && typeof getThreeTexture === 'function') ? getThreeTexture(o.textureId) : null;
    const kidsTex = childTexByParent.get(o.id) || [];
    if (!partTexMap && !kidsTex.length && o.name === 'Baseplate' && o.type === 'Part') {
      partTexMap = getBaseplateStudTexture().clone();
      partTexMap.needsUpdate = true;
      partTexMap.repeat.set(Math.max(1, o.s?.[0] || 128), Math.max(1, o.s?.[2] || 128));
    }

    const mkMat = (mapTex, tintColor = o.color, extraAlpha = 0) => {
      const effAlpha = Math.min(1, Math.max(alpha, extraAlpha));
      return new T.MeshStandardMaterial({
        color: mapTex && tintColor === o.color && o.type === 'Spawn' ? '#ffffff' : tintColor,
        map: mapTex || null,
        roughness: rough,
        metalness: metal,
        transparent: effAlpha > 0,
        opacity: 1 - effAlpha
      });
    };

    let material;
    if (isBoxType(o.type) && (kidsTex.length > 0 || o.type === 'Spawn')) {
      const faceMaps = [partTexMap, partTexMap, partTexMap, partTexMap, partTexMap, partTexMap];
      const faceAlphas = [0, 0, 0, 0, 0, 0];
      if (o.type === 'Spawn' && !partTexMap && typeof getSpawnDecalTexture === 'function') {
        faceMaps[2] = getSpawnDecalTexture();
      }
      for (const kt of kidsTex) {
        const rawMap = typeof getThreeTexture === 'function' ? getThreeTexture(kt.texture) : null;
        if (!rawMap) continue;
        let finalMap = rawMap;
        if (kt.type === 'Texture') {
          finalMap = rawMap.clone();
          finalMap.needsUpdate = true;
          const u = Math.max(0.1, Number(kt.studsPerTileU) || 2);
          const v = Math.max(0.1, Number(kt.studsPerTileV) || 2);
          const sx = o.s?.[0] || 1, sy = o.s?.[1] || 1, sz = o.s?.[2] || 1;
          const face = kt.face || 'Top';
          const repX = (face === 'Left' || face === 'Right') ? sz / u : sx / u;
          const repY = (face === 'Top' || face === 'Bottom') ? sz / v : sy / v;
          finalMap.repeat.set(Math.max(0.25, repX), Math.max(0.25, repY));
        }
        const f = kt.face || 'Top';
        const ktAlpha = Math.max(0, Math.min(1, Number(kt.transparency) || 0));
        if (f === 'All') {
          for (let i = 0; i < 6; i++) { faceMaps[i] = finalMap; faceAlphas[i] = ktAlpha; }
        } else if (FACE_IDX[f] !== undefined) {
          const idx = FACE_IDX[f];
          faceMaps[idx] = finalMap;
          faceAlphas[idx] = ktAlpha;
        }
      }
      material = faceMaps.map((mp, idx) => mkMat(mp, o.color, faceAlphas[idx]));
    } else {
      let singleMap = partTexMap;
      if (!singleMap && kidsTex.length > 0 && typeof getThreeTexture === 'function') {
        singleMap = getThreeTexture(kidsTex[0].texture);
      }
      material = mkMat(singleMap);
    }

    const mesh = new T.Mesh(geos[o.type], material);
    mesh.position.fromArray(o.p);
    mesh.rotation.set(...o.r.map(T.MathUtils.degToRad));
    mesh.scale.fromArray(o.s);
    mesh.visible = o.visible;
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.id = o.id;
    world.add(mesh);
  }

  // Render My Character Rigs using the exact in-game CHARACTER GLB template
  for (const m of objs) {
    if (m.type === 'Model' && m.rigStyle === 'mychar' && characterTemplate) {
      const clone = characterTemplate.clone(true);
      if (typeof applyAvatarConfig === 'function') applyAvatarConfig(clone);
      clone.position.set(m.p?.[0] || 0, (m.p?.[1] || 0) + 1.0, m.p?.[2] || 0);
      clone.rotation.set(...(m.r || [0, 0, 0]).map(T.MathUtils.degToRad));
      clone.scale.set(...(m.s || [1, 1, 1]));
      clone.userData.id = m.id;
      clone.traverse((nd) => {
        nd.userData.id = m.id;
        if (nd.isMesh) { nd.castShadow = nd.receiveShadow = true; }
      });
      world.add(clone);
    }
  }

  const activeIds = selectedIds.size ? [...selectedIds] : (sel ? [sel] : []);
  const outlineMeshes = [];
  const outlineBoxes = [];
  const combinedBox = new T.Box3();
  let anyUnlocked = false;

  for (const id of activeIds) {
    const o = objs.find((x) => x.id === id);
    if (!o) continue;
    if (!o.locked) anyUnlocked = true;
    const m = meshOf(id);
    if (m) {
      outlineMeshes.push(m);
      combinedBox.expandByObject(m);
    } else if (o.type === 'Model') {
      const descIds = getDescendantIds(o.id);
      const boxM = new T.Box3();
      for (const ch of world.children) {
        if (descIds.has(ch.userData.id)) boxM.expandByObject(ch);
      }
      if (!boxM.isEmpty()) {
        outlineBoxes.push(boxM);
        combinedBox.union(boxM);
      }
    }
  }

  let attachTarget = null;
  if (activeIds.length === 1) {
    const singleObj = objs.find((x) => x.id === activeIds[0]);
    const singleMesh = meshOf(activeIds[0]);
    if (singleMesh && !singleObj?.locked) {
      attachTarget = singleMesh;
    } else if (!singleMesh && singleObj?.type === 'Model' && !singleObj.locked && !combinedBox.isEmpty()) {
      const center = new T.Vector3();
      combinedBox.getCenter(center);
      modelProxy = new T.Object3D();
      modelProxy.position.copy(center);
      modelProxy.userData.multiIds = [singleObj.id];
      scene.add(modelProxy);
      attachTarget = modelProxy;
    }
  } else if (activeIds.length > 1 && anyUnlocked && !combinedBox.isEmpty()) {
    const center = new T.Vector3();
    combinedBox.getCenter(center);
    modelProxy = new T.Object3D();
    modelProxy.position.copy(center);
    modelProxy.userData.multiIds = activeIds.filter((id) => !objs.find((x) => x.id === id)?.locked);
    scene.add(modelProxy);
    attachTarget = modelProxy;
  }

  if (attachTarget && !playing && tool !== 'select') {
    gizmo.attach(attachTarget);
  }
  setSelectionOutlines(outlineMeshes, outlineBoxes);

  renderGuiStage();
}

function commit() {
  const now = json();
  if (now !== last) {
    if (last) undo.push(last);
    redo = [];
    last = now;
    changed(now);
    if (!isApplyingRemoteSync) broadcastTeamSync(now);
  }
  sync();
  ui();
}

function load(text) {
  const d = JSON.parse(text);
  const validVec = (a) => Array.isArray(a) && a.length === 3 && a.every(Number.isFinite);
  const isValidObj = (o) =>
    (GEO[o.type] || NON_MESH_TYPES.has(o.type)) &&
    (!GEO[o.type] || (MAT[o.mat] && validVec(o.p) && validVec(o.r) && validVec(o.s)));

  if (!Array.isArray(d.objects) || !d.objects.every(isValidObj)) {
    throw Error('Invalid project file');
  }
  objs = d.objects;
  guiItems = Array.isArray(d.gui) ? d.gui.map(normalizeGuiItem) : [];
  if (Array.isArray(d.assets) && typeof importAssetsList === 'function') importAssetsList(d.assets);
  if (d.lighting && typeof d.lighting === 'object') {
    if (Number.isFinite(d.lighting.brightness)) {
      lightingService.brightness = Math.max(0, Math.min(5, d.lighting.brightness));
      sun.intensity = lightingService.brightness;
    }
    if (typeof d.lighting.ambient === 'string') {
      lightingService.ambient = d.lighting.ambient;
      hemiLight.color.set(d.lighting.ambient);
    }
  }
  if (d.players && Number.isFinite(d.players.maxPlayers)) {
    playersService.maxPlayers = Math.max(1, Math.min(100, Math.round(d.players.maxPlayers)));
  } else {
    playersService.maxPlayers = 10;
  }
  gameMeta = {
    description: typeof d.gameMeta?.description === 'string' ? d.gameMeta.description : '',
    icon: typeof d.gameMeta?.icon === 'string' ? d.gameMeta.icon : '',
    backgrounds: Array.isArray(d.gameMeta?.backgrounds) ? d.gameMeta.backgrounds.filter((x) => typeof x === 'string').slice(0, 11) : [],
    walkSpeed: Number.isFinite(d.gameMeta?.walkSpeed) ? d.gameMeta.walkSpeed : 8.5,
    jumpPower: Number.isFinite(d.gameMeta?.jumpPower) ? d.gameMeta.jumpPower : 12.5,
    maxHealth: Number.isFinite(d.gameMeta?.maxHealth) ? d.gameMeta.maxHealth : 100,
    collaborators: Array.isArray(d.gameMeta?.collaborators) ? d.gameMeta.collaborators.filter((c) => c && c.account).slice(0, 20) : []
  };
  if (d.settings && typeof d.settings === 'object') {
    settings = { ...DEFAULT_SETTINGS, ...d.settings };
  }
  if (!noBase && !objs.some((o) => o.name === 'Baseplate')) objs.unshift(base());
  sel = null;
  selGui = null;
  selSpecial = null;
  selectedIds.clear();
  undo = [];
  redo = [];
  last = json();
  sync();
  ui();
}

const base = () => ({
  id: crypto.randomUUID(),
  type: 'Part',
  name: 'Baseplate',
  p: [0, -0.5, 0],
  r: [0, 0, 0],
  s: [128, 1, 128],
  color: '#6b7078',
  mat: 'Plastic',
  alpha: 0,
  visible: true,
  anchored: true,
  collide: true,
  locked: true,
  parentId: null
});

function add(type, extra = {}) {
  const target = editorCam.target;
  const isScript = type === 'Script' || type === 'LocalScript' || type === 'ModuleScript';
  const isVal = type === 'IntValue' || type === 'NumberValue' || type === 'StringValue' || type === 'BoolValue';
  const isTex = type === 'Texture' || type === 'Decal';
  const defaultSrc = type === 'ModuleScript'
    ? 'local Module = {}\n\nfunction Module.Greet(name)\n  return "Hello, " .. tostring(name)\nend\n\nreturn Module\n'
    : 'print("Hello world!")\n';
  const defaultVal = type === 'StringValue' ? '' : type === 'BoolValue' ? false : 0;
  const o = {
    id: crypto.randomUUID(),
    type,
    name: type,
    p: [Math.round(target.x), 0.5, Math.round(target.z)],
    r: [0, 0, 0],
    s: [1, 1, 1],
    color: '#4d9be8',
    mat: 'Plastic',
    alpha: 0,
    visible: true,
    anchored: true,
    collide: true,
    parentId: extra.parentId ?? null,
    ...(isScript ? { source: defaultSrc, disabled: false } : {}),
    ...(isVal ? { value: defaultVal } : {}),
    ...(isTex ? { texture: '', face: 'Top', transparency: 0, ...(type === 'Texture' ? { studsPerTileU: 2, studsPerTileV: 2 } : {}) } : {}),
    ...extra
  };
  objs.push(o);
  selectSingleObject(o.id);
  commit();
  if (isScript && typeof openScriptEditor === 'function') {
    openScriptEditor(o.id);
  }
}

function selectSingleObject(id) {
  sel = id;
  selGui = null;
  selSpecial = null;
  selectedIds.clear();
  if (id) selectedIds.add(id);
}

/* =========================================================================
 * GUI SYSTEM (ScreenGui, Frame, Panel, TextLabel, TextButton, ImageLabel)
 * ========================================================================= */
const GUI_TYPES = ['ScreenGui', 'Frame', 'Panel', 'TextLabel', 'TextButton', 'ImageLabel'];
const GUI_FONTS = ['Segoe UI', 'Consolas', 'Tahoma', 'Georgia', 'Impact'];

function normalizeGuiItem(raw) {
  return {
    id: raw.id || crypto.randomUUID(),
    type: GUI_TYPES.includes(raw.type) ? raw.type : 'Frame',
    name: String(raw.name || raw.type || 'GuiItem').slice(0, 40),
    xScale: Number.isFinite(+raw.xScale) ? +raw.xScale : 0.5,
    yScale: Number.isFinite(+raw.yScale) ? +raw.yScale : 0.5,
    xOffset: Number.isFinite(+raw.xOffset) ? +raw.xOffset : 0,
    yOffset: Number.isFinite(+raw.yOffset) ? +raw.yOffset : 0,
    wScale: Number.isFinite(+raw.wScale) ? +raw.wScale : 0.2,
    hScale: Number.isFinite(+raw.hScale) ? +raw.hScale : 0.12,
    wOffset: Number.isFinite(+raw.wOffset) ? +raw.wOffset : 0,
    hOffset: Number.isFinite(+raw.hOffset) ? +raw.hOffset : 0,
    anchorX: Number.isFinite(+raw.anchorX) ? +raw.anchorX : 0.5,
    anchorY: Number.isFinite(+raw.anchorY) ? +raw.anchorY : 0.5,
    bgColor: /^#[0-9a-f]{6}$/i.test(raw.bgColor || '') ? raw.bgColor : '#1b263b',
    textColor: /^#[0-9a-f]{6}$/i.test(raw.textColor || '') ? raw.textColor : '#f1f5f9',
    text: String(raw.text ?? (raw.type === 'TextButton' ? 'Button' : raw.type === 'TextLabel' ? 'Label' : '')),
    image: String(raw.image || ''),
    font: GUI_FONTS.includes(raw.font) ? raw.font : 'Segoe UI',
    fontSize: Number.isFinite(+raw.fontSize) ? Math.max(8, Math.min(96, +raw.fontSize)) : 14,
    alpha: Number.isFinite(+raw.alpha) ? Math.max(0, Math.min(1, +raw.alpha)) : 0,
    zIndex: Number.isFinite(+raw.zIndex) ? Math.round(+raw.zIndex) : 1,
    visible: raw.visible !== false
  };
}

function addGui(type) {
  const defaults = {
    ScreenGui: { xScale: 0, yScale: 0, wScale: 1, hScale: 1, anchorX: 0, anchorY: 0, alpha: 1, zIndex: 0 },
    Frame: { wScale: 0.24, hScale: 0.18, bgColor: '#1a2335', alpha: 0.1 },
    Panel: { wScale: 0.3, hScale: 0.28, bgColor: '#131b2b', alpha: 0.05 },
    TextLabel: { wScale: 0.24, hScale: 0.08, bgColor: '#1a2335', text: 'TextLabel', alpha: 0.2 },
    TextButton: { wScale: 0.18, hScale: 0.08, bgColor: '#2374d9', text: 'Button', alpha: 0 },
    ImageLabel: { wScale: 0.2, hScale: 0.2, bgColor: '#1e293b', text: '', alpha: 0 }
  };
  const item = normalizeGuiItem({
    id: crypto.randomUUID(),
    type,
    name: type,
    zIndex: guiItems.length + 1,
    ...(defaults[type] || {})
  });
  guiItems.push(item);
  sel = null;
  selSpecial = null;
  selectedIds.clear();
  selGui = item.id;
  commit();
}

function deleteGui(id = selGui) {
  if (!id) return;
  guiItems = guiItems.filter((g) => g.id !== id);
  if (selGui === id) selGui = null;
  commit();
}

function shiftGuiLayer(id, delta) {
  const item = guiItems.find((g) => g.id === id);
  if (!item) return;
  item.zIndex = Math.max(0, item.zIndex + delta);
  commit();
}

function setGuiViewport(mode) {
  guiViewportMode = mode;
  renderGuiStage();
}

function renderGuiStage() {
  const stage = $('gui-stage');
  if (!stage) return;
  stage.replaceChildren();

  const shouldShow = playing || guiPreview;
  stage.hidden = !shouldShow;
  if (!shouldShow) return;

  if (!playing && guiViewportMode === 'tablet') {
    stage.style.width = 'min(100%, 768px)';
    stage.style.height = 'min(100%, 560px)';
    stage.classList.add('device-frame');
  } else if (!playing && guiViewportMode === 'mobile') {
    stage.style.width = 'min(100%, 390px)';
    stage.style.height = 'min(100%, 640px)';
    stage.classList.add('device-frame');
  } else {
    stage.style.width = '100%';
    stage.style.height = '100%';
    stage.classList.remove('device-frame');
  }

  const ordered = [...guiItems].sort((a, b) => a.zIndex - b.zIndex);
  for (const g of ordered) {
    if (!g.visible || g.type === 'ScreenGui') continue;

    const tag = g.type === 'TextButton' ? 'button' : 'div';
    const node = document.createElement(tag);
    node.className = 'gui-node' + (!playing && g.id === selGui ? ' selected' : '');
    node.style.left = `calc(${g.xScale * 100}% + ${g.xOffset}px)`;
    node.style.top = `calc(${g.yScale * 100}% + ${g.yOffset}px)`;
    node.style.width = `calc(${g.wScale * 100}% + ${g.wOffset}px)`;
    node.style.height = `calc(${g.hScale * 100}% + ${g.hOffset}px)`;
    node.style.transform = `translate(${-g.anchorX * 100}%, ${-g.anchorY * 100}%)`;
    node.style.zIndex = String(g.zIndex);
    node.style.opacity = String(1 - g.alpha);
    node.style.background = g.bgColor;
    node.style.color = g.textColor;
    node.style.fontFamily = g.font;
    node.style.fontSize = `${g.fontSize}px`;
    node.style.borderRadius = g.type === 'Panel' || g.type === 'TextButton' ? '4px' : '2px';
    node.style.border = g.type === 'Panel' ? '1px solid #334155' : 'none';

    if (g.type === 'ImageLabel' && g.image) {
      const img = document.createElement('img');
      img.src = typeof resolveAssetUrl === 'function' ? resolveAssetUrl(g.image) : g.image;
      img.alt = g.name;
      node.append(img);
    } else if (g.text) {
      node.textContent = g.text;
    }

    if (!playing) {
      node.onclick = (e) => {
        e.stopPropagation();
        sel = null;
        selSpecial = null;
        selectedIds.clear();
        selGui = g.id;
        sync();
        ui();
      };
    } else if (g.type === 'TextButton') {
      node.onclick = (e) => {
        e.stopPropagation();
        log(`[GUI] Button clicked: ${g.name}`);
      };
    }

    stage.append(node);
  }
}

/* =========================================================================
 * CAMERA & HUD SETTINGS
 * ========================================================================= */
const SETTINGS_KEY = 'onxo_studio_settings_v2';
const DEFAULT_SETTINGS = {
  sensitivity: 1.0,
  camSpeed: 22,
  zoomSpeed: 1.0,
  panSpeed: 1.0,
  invertY: false,
  camCollision: true,
  hudVisible: true,
  hudScale: 1.0,
  hudPosition: 'top-right',
  camSens: 1.0,
  camMode: 'classic',
  zoom: 10,
  shiftLockEnabled: true,
  shiftLockDefault: false,
  walkSpeed: 1.0,
  jumpPower: 1.0,
  arrowKeys: false,
  gfxQuality: 2,
  renderDist: 2000,
  shadowQuality: 2,
  fxQuality: 2,
  volMaster: 0.8,
  volSfx: 0.8,
  uiScale: 1.0
};

function loadSettings() {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') };
  } catch (_) {
    return { ...DEFAULT_SETTINGS };
  }
}

let settings = loadSettings();
let settingsSaveTimer = 0;
function saveSettings() {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch (_) {}
  // Save to user account settings
  if (typeof changed === 'function' && typeof json === 'function' && typeof currentPid !== 'undefined' && currentPid && !playing) {
    changed(json());
  }
  clearTimeout(settingsSaveTimer);
  settingsSaveTimer = setTimeout(() => {
    try {
      bridge()
        .settings_set({ ...settings })
        ?.catch?.(() => {});
    } catch (_) {}
  }, 350);
}

function openSettingsDialog() {
  const dialog = document.createElement('dialog');
  const title = document.createElement('h3');
  title.textContent = 'Camera & HUD Settings';
  title.style.margin = '0 0 12px';
  title.style.background = 'none';
  title.style.padding = '0';

  const grid = document.createElement('div');
  grid.className = 'cam-grid';

  const makeSlider = (labelText, key, min, max, step, fmt = (v) => v.toFixed(1)) => {
    const lbl = document.createElement('span');
    lbl.textContent = labelText;
    const range = document.createElement('input');
    range.type = 'range';
    range.min = min;
    range.max = max;
    range.step = step;
    range.value = settings[key];
    const val = document.createElement('span');
    val.className = 'val';
    val.textContent = fmt(Number(range.value));
    range.oninput = () => {
      settings[key] = Number(range.value);
      val.textContent = fmt(settings[key]);
      saveSettings();
      updatePlayerHud();
    };
    grid.append(lbl, range, val);
    return () => {
      range.value = settings[key];
      val.textContent = fmt(settings[key]);
    };
  };

  const makeCheck = (labelText, key) => {
    const lbl = document.createElement('span');
    lbl.textContent = labelText;
    const chk = document.createElement('input');
    chk.type = 'checkbox';
    chk.checked = !!settings[key];
    chk.onchange = () => {
      settings[key] = chk.checked;
      saveSettings();
      updatePlayerHud();
    };
    grid.append(lbl, chk, document.createElement('span'));
    return () => {
      chk.checked = !!settings[key];
    };
  };

  const refreshers = [
    makeSlider('Mouse Sensitivity', 'sensitivity', 0.2, 2.5, 0.1),
    makeSlider('Editor Camera Speed', 'camSpeed', 6, 60, 2, (v) => String(Math.round(v))),
    makeSlider('Zoom Speed', 'zoomSpeed', 0.3, 2.5, 0.1),
    makeSlider('Pan Speed', 'panSpeed', 0.3, 2.5, 0.1),
    makeCheck('Invert Y Axis', 'invertY'),
    makeCheck('Play Mode Camera Collision', 'camCollision'),
    makeCheck('Show Player HUD', 'hudVisible'),
    makeSlider('HUD Scale', 'hudScale', 0.7, 1.5, 0.1)
  ];

  const posLbl = document.createElement('span');
  posLbl.textContent = 'HUD Position';
  const posSel = document.createElement('select');
  [
    ['top-right', 'Top Right'],
    ['top-left', 'Top Left'],
    ['bottom-right', 'Bottom Right'],
    ['bottom-left', 'Bottom Left']
  ].forEach(([v, t]) => posSel.add(new Option(t, v)));
  posSel.value = settings.hudPosition;
  posSel.onchange = () => {
    settings.hudPosition = posSel.value;
    saveSettings();
    updatePlayerHud();
  };
  grid.append(posLbl, posSel, document.createElement('span'));

  const actions = document.createElement('div');
  actions.className = 'dialog-actions';

  const resetBtn = document.createElement('button');
  resetBtn.type = 'button';
  resetBtn.textContent = 'Reset Defaults';
  resetBtn.onclick = () => {
    settings = { ...DEFAULT_SETTINGS };
    saveSettings();
    refreshers.forEach((fn) => fn());
    posSel.value = settings.hudPosition;
    updatePlayerHud();
  };

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'primary';
  closeBtn.textContent = 'Done';
  closeBtn.onclick = () => dialog.close();

  actions.append(resetBtn, closeBtn);
  dialog.append(title, grid, actions);
  dialog.onclose = () => {
    Input.clear();
    dialog.remove();
  };

  Input.clear();
  document.body.append(dialog);
  dialog.showModal();
}

/* =========================================================================
 * INPUT CONTROLLER
 * ========================================================================= */
const Input = {
  keys: new Set(),
  rightDrag: false,
  midDrag: false,
  lastX: 0,
  lastY: 0,

  isTyping() {
    if (!$('auth').hidden || !$('home').hidden || document.querySelector('dialog[open]')) {
      return true;
    }
    const active = document.activeElement;
    return !!(
      active &&
      (active.matches('input, select, textarea') || active.isContentEditable)
    );
  },

  axis(posCode, negCode) {
    return (this.keys.has(posCode) ? 1 : 0) - (this.keys.has(negCode) ? 1 : 0);
  },

  clear() {
    this.keys.clear();
    this.rightDrag = false;
    this.midDrag = false;
  }
};

/* =========================================================================
 * PLAY MODE CAMERA COLLISION HELPER
 * ========================================================================= */
const _camRay = new T.Raycaster();
const _tmpVec = new T.Vector3();
const _tmpDir = new T.Vector3();

function resolvePlayCameraCollision(origin, desiredPos, minDistance = 0.8) {
  if (!settings.camCollision) return desiredPos;
  _tmpDir.copy(desiredPos).sub(origin);
  const fullDist = _tmpDir.length();
  if (fullDist <= minDistance) return desiredPos;

  _tmpDir.divideScalar(fullDist);
  _camRay.set(origin, _tmpDir);
  _camRay.near = 0.1;
  _camRay.far = fullDist;

  const collidables = [];
  for (let i = 0; i < world.children.length; i++) {
    const mesh = world.children[i];
    const obj = objs.find((o) => o.id === mesh.userData.id);
    if (mesh.visible && obj && obj.collide !== false) {
      collidables.push(mesh);
    }
  }

  const hits = _camRay.intersectObjects(collidables, false);
  if (hits.length > 0 && hits[0].distance < fullDist) {
    const safeDist = Math.max(minDistance, hits[0].distance - 0.35);
    return _tmpVec.copy(origin).addScaledVector(_tmpDir, safeDist).clone();
  }
  return desiredPos;
}

function shortestAngleDiff(current, target) {
  return Math.atan2(Math.sin(target - current), Math.cos(target - current));
}

/* =========================================================================
 * A. EDITOR CAMERA (Roblox Studio Free-Look Style: Rotate In Place)
 * ========================================================================= */
const editorCam = {
  pos: new T.Vector3(14, 13, 20),
  target: new T.Vector3(0, 4, 0),
  yaw: 0.62,
  pitch: 0.36,
  distance: 12,

  reset() {
    this.pos.set(14, 13, 20);
    this.yaw = 0.62;
    this.pitch = 0.36;
    this.distance = 12;
    this.target.copy(this.pos).addScaledVector(this._forwardVec(), this.distance);
  },

  focusObject(objId) {
    const box = new T.Box3();
    const targetIds = selectedIds.size > 1 ? [...selectedIds] : (objId ? [objId] : []);
    for (const id of targetIds) {
      const mesh = meshOf(id);
      if (mesh) box.expandByObject(mesh);
      else {
        const desc = getDescendantIds(id);
        for (const ch of world.children) {
          if (desc.has(ch.userData.id)) box.expandByObject(ch);
        }
      }
    }
    if (box.isEmpty()) return;
    const center = new T.Vector3();
    box.getCenter(center);
    const sphere = box.getBoundingSphere(new T.Sphere());
    const dist = Math.max(3.5, Math.min(240, sphere.radius * 2.5));
    this.pos.copy(center).addScaledVector(this._forwardVec(), -dist);
    this.target.copy(center);
  },

  onDrag(dx, dy, button) {
    if (gizmo.dragging) return;
    if (button === 2) {
      // Roblox Studio Free-Look: rotate camera in place
      const sens = 0.0045 * settings.sensitivity;
      const ySign = settings.invertY ? -1 : 1;
      this.yaw -= dx * sens;
      this.pitch = T.MathUtils.clamp(this.pitch + dy * sens * ySign, -1.48, 1.48);
    } else if (button === 1) {
      const panFactor = 0.025 * settings.panSpeed;
      const right = new T.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const up = new T.Vector3().crossVectors(right, this._forwardVec()).normalize();
      this.pos.addScaledVector(right, -dx * panFactor);
      this.pos.addScaledVector(up, dy * panFactor);
    }
  },

  onWheel(deltaY) {
    const slow = Input.keys.has('ShiftLeft') || Input.keys.has('ShiftRight') ? 0.25 : 1.0;
    const stepDist = -Math.sign(deltaY) * Math.min(18, Math.max(1.5, Math.abs(deltaY) * 0.022)) * settings.zoomSpeed * slow;
    this.pos.addScaledVector(this._forwardVec(), stepDist);
  },

  _forwardVec() {
    const cosP = Math.cos(this.pitch);
    return new T.Vector3(-Math.sin(this.yaw) * cosP, -Math.sin(this.pitch), -Math.cos(this.yaw) * cosP).normalize();
  },

  update(dt) {
    const moveFwd = Input.axis('KeyW', 'KeyS') || Input.axis('ArrowUp', 'ArrowDown');
    const moveRight = Input.axis('KeyD', 'KeyA') || Input.axis('ArrowRight', 'ArrowLeft');
    const moveUp = Input.axis('KeyE', 'KeyQ');

    const fwd = this._forwardVec();
    if (moveFwd || moveRight || moveUp) {
      const right = new T.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
      const moveDir = new T.Vector3()
        .addScaledVector(fwd, moveFwd)
        .addScaledVector(right, moveRight);
      moveDir.y += moveUp;
      if (moveDir.lengthSq() > 0) {
        moveDir.normalize();
        // Roblox Studio: Hold Shift for fine slow camera movement
        const isShift = Input.keys.has('ShiftLeft') || Input.keys.has('ShiftRight');
        const speed = settings.camSpeed * (isShift ? 0.25 : 1.0);
        this.pos.addScaledVector(moveDir, speed * dt);
      }
    }

    cam.position.copy(this.pos);
    this.target.copy(this.pos).addScaledVector(fwd, this.distance);
    cam.lookAt(this.target);
    if (typeof updateLiveProperties === 'function' && selSpecial === 'ws:Camera') updateLiveProperties();
  }
};

const orbit = {
  target: editorCam.target,
  enabled: true
};

/* =========================================================================
 * B. PLAYER CAMERA & SHIFT LOCK
 * ========================================================================= */
const playerCam = {
  yaw: 0,
  pitch: 0.32,
  distance: 10,
  shoulder: 0,
  target: new T.Vector3(),
  shiftLock: false,

  init(spawnPos) {
    this.yaw = 0;
    this.pitch = 0.32;
    this.distance = settings.zoom;
    this.shoulder = 0;
    this.target.copy(spawnPos).add(new T.Vector3(0, 0.75, 0));
    this.setShiftLock(false);
  },

  setShiftLock(enabled) {
    this.shiftLock = enabled;
    const uiEl = $('shiftlock-ui');
    if (uiEl) uiEl.hidden = !enabled;

    if (enabled) {
      if (playing) faceCamera();
      if (!menuOpen) {
        try {
          R.domElement.requestPointerLock?.();
        } catch (_) {}
      }
    } else {
      unlockPointer();
    }
  },

  toggleShiftLock() {
    if (menuOpen || (!this.shiftLock && !settings.shiftLockEnabled)) return;
    this.setShiftLock(!this.shiftLock);
  },

  onMouseMove(dx, dy) {
    if (menuOpen) return;
    const sens = 0.0045 * settings.sensitivity * settings.camSens;
    const ySign = settings.invertY ? -1 : 1;
    this.yaw -= dx * sens;
    this.pitch = T.MathUtils.clamp(this.pitch + dy * sens * ySign, -1.25, 1.35);
    // Shift Lock: Character faces camera direction immediately
    if (this.shiftLock && playing) faceCamera();
  },

  onWheel(deltaY) {
    const factor = Math.exp(deltaY * 0.0011 * settings.zoomSpeed);
    this.distance = T.MathUtils.clamp(this.distance * factor, 3.0, 26.0);
    settings.zoom = this.distance;
  },

  getForwardXZ() {
    return new T.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)).normalize();
  },

  update(dt, heroPos) {
    this.target.set(heroPos.x, heroPos.y + 0.75, heroPos.z);
    const shoulderGoal = this.shiftLock ? 1.55 : 0;
    this.shoulder += (shoulderGoal - this.shoulder) * Math.min(1, dt * 20);

    const right = new T.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const focusPoint = this.target.clone().addScaledVector(right, this.shoulder);

    const cosP = Math.cos(this.pitch);
    const offset = new T.Vector3(
      Math.sin(this.yaw) * cosP,
      Math.sin(this.pitch),
      Math.cos(this.yaw) * cosP
    ).multiplyScalar(this.distance);

    const desiredPos = focusPoint.clone().add(offset);
    const safePos = resolvePlayCameraCollision(focusPoint, desiredPos, 0.8);
    cam.position.copy(safePos);
    cam.lookAt(focusPoint);
  }
};

/* =========================================================================
 * PLAYER HEALTH, STATUS & REAL-TIME HUD
 * ========================================================================= */
const playerStatus = {
  name: 'Player',
  hp: 100,
  maxHp: 100,
  status: 'Alive',
  stamina: 100,
  energy: 100,
  shield: 0,
  level: 1
};

function setPlayerHealth(nextHp) {
  playerStatus.hp = Math.max(0, Math.min(playerStatus.maxHp, Math.round(nextHp)));
  const ratio = playerStatus.maxHp > 0 ? playerStatus.hp / playerStatus.maxHp : 0;
  playerStatus.status = playerStatus.hp <= 0 ? 'Down' : ratio <= 0.25 ? 'Low HP' : 'Alive';
  updatePlayerHud();
  if (selSpecial === 'player:local' || selSpecial === 'player:char') {
    ui();
  }
}

function damagePlayer(amount) {
  if (!playing || amount <= 0) return;
  setPlayerHealth(playerStatus.hp - amount);
  if (playerStatus.hp <= 0) {
    log('Character defeated. Respawning...');
    respawnPlayer();
  }
}

function healPlayer(amount) {
  if (!playing || amount <= 0) return;
  setPlayerHealth(playerStatus.hp + amount);
}

function updatePlayerHud() {
  updateLeaderboard();
  const hud = $('player-hud');
  if (!hud) return;

  const visible = playing && settings.hudVisible;
  hud.hidden = !visible;
  if (!visible) return;

  hud.className = `pos-${settings.hudPosition}`;
  hud.style.transform = `scale(${settings.hudScale * settings.uiScale})`;

  $('hud-name').textContent = playersService.localPlayer?.displayName || playerStatus.name;
  $('hud-status').textContent = playerStatus.status;
  $('hud-hp-text').textContent = `${playerStatus.hp} / ${playerStatus.maxHp}`;

  const pct = playerStatus.maxHp > 0 ? (playerStatus.hp / playerStatus.maxHp) * 100 : 0;
  const bar = $('hud-hp-bar');
  bar.style.width = `${pct}%`;
  bar.classList.toggle('low', pct <= 25);
  bar.classList.toggle('mid', pct > 25 && pct <= 50);
}

/* =========================================================================
 * LEADERBOARD (Press Tab in Play Mode to toggle)
 * ========================================================================= */
let leaderboardOpen = false;

// Roblox: Without leaderstats, show player names only
// Add stats like Coins here: { label: 'Coins', get: () => coins }
const LB_COLUMNS = [];

function activeLeaderboardCols() {
  const luaCols = Array.isArray(window.__luaLeaderstats) ? window.__luaLeaderstats : [];
  if (luaCols.length > 0) {
    return luaCols.map((c) => ({ label: String(c.name || 'Stat'), value: c.value }));
  }
  return LB_COLUMNS.map((c) => ({ label: c.label, value: c.get() }));
}

function leaderboardEntries(cols) {
  const lp = playersService.localPlayer;
  if (!lp) return [];
  return [{
    name: lp.displayName || lp.name || playerStatus.name,
    stats: cols.map((c) => c.value),
    me: true
  }];
}

function updateLeaderboard() {
  const box = $('leaderboard');
  if (!box) return;
  const show = playing && leaderboardOpen && !!playersService.localPlayer;
  box.hidden = !show;
  if (!show) return;

  box.style.transform = `scale(${settings.uiScale})`;
  // Avoid overlapping HUD when HUD is top-right
  box.classList.toggle('below-hud', settings.hudVisible && settings.hudPosition === 'top-right');

  const cols = activeLeaderboardCols();
  const grid = ['minmax(115px, 1fr)', ...cols.map(() => '56px')].join(' ');
  const head = $('lb-cols');
  head.hidden = cols.length === 0;
  head.textContent = '';
  head.style.gridTemplateColumns = grid;
  if (cols.length) {
    const pHead = document.createElement('span');
    pHead.textContent = 'Player';
    head.append(pHead);
    for (const c of cols) {
      const t = document.createElement('span');
      t.textContent = c.label;
      head.append(t);
    }
  }

  const entries = leaderboardEntries(cols).sort((a, b) => (Number(b.stats[0]) || 0) - (Number(a.stats[0]) || 0));
  const titleText = $('lb-title-text');
  if (titleText) titleText.textContent = `Players (${entries.length})`;

  const rows = $('lb-rows');
  rows.textContent = '';
  for (const en of entries) {
    const row = document.createElement('div');
    row.className = 'lb-row' + (en.me ? ' me' : '');
    row.style.gridTemplateColumns = grid;

    const playerCell = document.createElement('div');
    playerCell.className = 'lb-player';
    const av = document.createElement('span');
    av.className = 'lb-avatar';
    av.textContent = (en.name || 'P')[0].toUpperCase();
    const nm = document.createElement('span');
    nm.className = 'lb-name';
    nm.textContent = en.name;
    const dot = document.createElement('span');
    dot.className = 'lb-dot';
    playerCell.append(av, nm, dot);

    row.append(playerCell);
    for (const v of en.stats) {
      const c = document.createElement('span');
      c.textContent = v;
      row.append(c);
    }
    rows.append(row);
  }
}

function toggleLeaderboard() {
  if (!playing) return;
  leaderboardOpen = !leaderboardOpen;
  updateLeaderboard();
}

/* =========================================================================
 * RIBBON, EXPLORER TREE, CONTEXT MENU & PROPERTIES
 * ========================================================================= */
const ICON = {
  new: '<path d="M6 3h8l4 4v14H6z"/><path class="a" d="M14 3v4h4M12 11v6M9 14h6"/>',
  open: '<path d="M3 7a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1z"/><path class="a" d="M3 11h18"/>',
  save: '<path d="M4 4h13l3 3v13H4z"/><path class="a" d="M8 4v5h7V4"/><path d="M8 20v-6h8v6"/>',
  select: '<path d="M6 3l12 9.5h-6.5L8.5 19z"/><path class="a" d="M12 14l3 5.5"/>',
  move: '<path d="M12 3v18M3 12h18"/><path class="a" d="M9 6l3-3 3 3M9 18l3 3 3-3M6 9l-3 3 3 3M18 9l3 3-3 3"/>',
  scale: '<rect x="4" y="11" width="9" height="9" rx="1"/><path class="a" d="M11 13L20 4M14 4h6v6"/>',
  rotate: '<path d="M19 12a7 7 0 1 1-2.2-5.1"/><path class="a" d="M19 4v4h-4"/>',
  Part: '<path d="M12 3l8 4v10l-8 4-8-4V7z"/><path class="a" d="M4 7l8 4 8-4M12 11v10"/>',
  Sphere: '<circle cx="12" cy="12" r="8.5"/><path class="a" d="M3.5 12c2.5 3.2 14.5 3.2 17 0M12 3.5c-3.5 4-3.5 13 0 17"/>',
  Cylinder: '<path d="M5 6v12c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V6"/><ellipse class="a" cx="12" cy="6" rx="7" ry="2.5"/>',
  Wedge: '<path d="M4 19h16L4 6z"/><path class="a" d="M4 19L20 19M4 6l5 13"/>',
  Plane: '<path d="M7 8h14l-4 8H3z"/><path class="a" d="M10 8l-2.7 8M14 8l-2.7 8"/>',
  Spawn: '<path d="M4 19h16"/><path class="a" d="M12 4v10M8 10l4 4 4-4"/>',
  Gui: '<rect x="3" y="5" width="18" height="14" rx="2"/><path class="a" d="M3 9h18"/>',
  play: '<path class="f" d="M8 5l11 7-11 7z"/>',
  pause: '<rect class="f" x="7" y="5" width="3.5" height="14" rx="1"/><rect class="f" x="13.5" y="5" width="3.5" height="14" rx="1"/>',
  stop: '<rect class="f" x="6" y="6" width="12" height="12" rx="1.5"/>',
  dup: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path class="a" d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/><path class="a" d="M14 11v6M11 14h6"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="1.5"/><path class="a" d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>',
  paste: '<path d="M8 5H6a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1h-2"/><rect class="a" x="8" y="3" width="8" height="4" rx="1"/>',
  del: '<path d="M6 7l1 13h10l1-13"/><path class="a" d="M4 7h16M9 7V4h6v3M10 11v6M14 11v6"/>',
  undo: '<path d="M9 6L4 11l5 5"/><path class="a" d="M4 11h9a6 6 0 0 1 0 12"/>',
  redo: '<path d="M15 6l5 5-5 5"/><path class="a" d="M20 11h-9a6 6 0 0 0 0 12"/>',
  home: '<path d="M4 11l8-7 8 7v9H4z"/><path class="a" d="M10 20v-6h4v6"/>',
  snap: '<path d="M4 4h16v16H4z"/><path class="a" d="M4 12h16M12 4v16"/>',
  'panel-l': '<rect x="3" y="4" width="18" height="16" rx="2"/><path class="a" d="M9 4v16"/>',
  'panel-r': '<rect x="3" y="4" width="18" height="16" rx="2"/><path class="a" d="M15 4v16"/>',
  'panel-b': '<rect x="3" y="4" width="18" height="16" rx="2"/><path class="a" d="M3 15h18"/>',
  focus: '<path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"/><circle class="a" cx="12" cy="12" r="2.5"/>',
  reset: '<path d="M4 12a8 8 0 0 1 14-5.3"/><path d="M20 12a8 8 0 0 1-14 5.3"/><path class="a" d="M19 3v4h-4M5 21v-4h4"/>',
  settings: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle class="a" cx="16" cy="7" r="2"/><circle class="a" cx="8" cy="17" r="2"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3.5 19c0-3 2.5-5 5.5-5s5.5 2 5.5 5"/><circle class="a" cx="16.5" cy="9" r="2.2"/><path class="a" d="M14.5 18.5c.4-2.2 2-3.5 4.2-3.5 1.3 0 2.3.5 3 1.4"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle class="a" cx="12" cy="12" r="2.8"/>',
  help: '<circle cx="12" cy="12" r="9"/><path class="a" d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.7.4-1 .9-1 1.7M12 17v.01"/>',
  menu: '<path d="M4 7h16M4 17h16"/><path class="a" d="M4 12h16"/>',
  resume: '<circle cx="12" cy="12" r="9"/><path class="f" d="M10 8.5l5.5 3.5-5.5 3.5z"/>',
  respawn: '<circle cx="12" cy="7" r="2.8"/><path d="M6.5 14.5c1-1.5 2.8-2.5 5.5-2.5"/><path class="a" d="M19 14a6.5 6.5 0 1 1-2.2-4.9M19 6v4h-4"/>',
  video: '<rect x="3" y="7" width="13" height="10" rx="2"/><path class="a" d="M16 10.5l5-3v9l-5-3z"/>',
  monitor: '<rect x="3" y="4" width="18" height="12" rx="2"/><path class="a" d="M8 20h8M12 16v4"/>',
  audio: '<path d="M5 10v4h4l5 4V6l-5 4z"/><path class="a" d="M17 9a4 4 0 0 1 0 6M19.5 7a7 7 0 0 1 0 10"/>',
  logout: '<path d="M10 4H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h5"/><path class="a" d="M15 8l4 4-4 4M19 12H9"/>'
};
const HOME_ICON_URL = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAACgAAAAkCAYAAAD7PHgWAAAEWElEQVR42sWYO4gdZRTHf2dm9u7dXcOGNYmLxAhRkCBKmoigiCDioxIthBQ2FklhKTYGAwk2FhZqY22nhZ0WgorYqKgkJo3B+IjGaLK4wX3exxyb/yeHYebeu3dfH1xm5vtm5vznPP7n/13YwuHumbsXOjd3z9jtISC5u1uYuyWcF3Ftp4EVlblj7v6Wu19290/d/WhYy3cSXB7OZ9z9hLt/6e7X3P2Cu7+n6wV3f93d2yEFNgTUNgrMzPo6PwCcAI4De4AfgJ+AVaANrAN7gceBf4EzZvZ+AgpgZuWWANQLzcz6yqeXgZeAHvAt8BuQA5NABpQ69gT4CPAAcBF4w8w+TvlpZr2xAQpMFrz2BHAWOAh8BlwFWvoBeM37TSAB7tfva+AVM7uYHNDkTRsxnEeB14BHgO+A8wGY1wBrsrMqTz8I3AW8DZw1s7LJm9YQTvTQPHAGeAb4BfgK6AJTDR4bNaWWgDngSeB34KSZfa+IWfSmDfDaSeBVJfgXeum0nvFNEkGmD11Tbt4HvAOcNjOPOCK5FmbWc/c7gXeBY8AnwBVgRqEpN1hk3nCeQBqwDMwCTwO/AsfN7HLKS0vFIOTPAm8CfwCfA4UoI1WmV4w15Z9ViiTTB6bRlwfTeqr2x4BDwFNmdsHds9QvM+A0cAo4B/wsbgPoAIvAhIoiE/BCtJLmcxmb0FoCles6D+nhwDUdbwsfsQQcVtSOACvJg7PAh/qKUkWQwjklaigDXZTBC115oC+Daa7UfE/XnQCuJSAHgReBFd33j0LeAy79H+IRiPob4E8R8kQw5A3cVxdmq4R4EnjIzO4ZZLuodouKoVJ0sB+4JG9mQ4pklArP9a7C3eeAm8EesQ0W1YkIWFx4hwplKXiPMXmQmuLqpxZqZl7HR8NIdU7H3m7ozVEAzitnyt0AWIxwz75QgaN0ERsjJzcFcL+03SBA/UpVJ48XQelsG8BDKpA675WBN1sqokm1xr3AgkSGbQdADx5cqqGXvoA8rLU1EfKqgJ2XWlkQjeRbCjCpCeBW4HqNgQ5wt+TSc+oAq2bWCVT1EXAAuCFbvh0hzgZUsAHXzexqhUNbeuYGcO9mGCAbIPXT7m0yKA+vgOsCe2r2xqXU8TnxqI+bh9kI6/kASdUFWuoAZegE6XhFxTO2yB0GsKU06NV4IOm4tnK2DsCibGQ1BZir0Hqb9WBdDqaQdYC2u0/E1AhjOWi9OsGQJNvYAGfEbd2ae5MHC91TN/o13SWpllas+oYINFZxypkp3dOvMRI1XvpLw9zddY06kAeKsvDuafHjwH3xMJqZ1QvXA495UMvJ4ErFQNoZ/i3vr4R7c5F5S7J/4OarGNLw98mLbR2TXG/LA9NqhS+4+2JFRbuevx14NIR2Wd3lMPDjuAA9bLCX9Y9Cpvn1YOSmdoDPN6gYBz6Qx9bEqfPakP2lLcRAxTOUPN19JnyIK7G7O6UHx1YZG/ifr8mzPqh60/gP0usUf3QtFDIAAAAASUVORK5CYII=';
const HELP_ICON_URL = 'data:image/png;base64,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';
const icon = (n) => {
  if (n === 'home') return `<img class="ic-img" src="${HOME_ICON_URL}" alt="" style="width:20px;height:20px;object-fit:contain;flex:none;">`;
  if (n === 'help') return `<img class="ic-img" src="${HELP_ICON_URL}" alt="" style="width:20px;height:20px;object-fit:contain;flex:none;">`;
  return ICON[n] ? `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICON[n]}</svg>` : renderClassIcon(n);
};
const NAME = {
  Part: 'Part',
  MeshPart: 'MeshPart',
  Sphere: 'Sphere',
  Cylinder: 'Cylinder',
  Wedge: 'Wedge',
  Plane: 'Plane',
  Spawn: 'SpawnLocation'
};

function btn(id, ic, text, fn, title = '') {
  const b = document.createElement('button');
  if (id) b.id = id;
  b.innerHTML = icon(ic);
  b.append(text);
  b.title = title;
  b.onclick = fn;
  return b;
}

function field(label, el) {
  const l = document.createElement('label');
  const s = document.createElement('span');
  s.textContent = label;
  l.append(s, el);
  $('props').append(l);
}

const head = (t) => $('props').append(Object.assign(document.createElement('h4'), { textContent: t }));

function input(type, value, set, commitNow = true) {
  const i = document.createElement('input');
  i.type = type;
  i[type === 'checkbox' ? 'checked' : 'value'] = value;
  i.onchange = () => {
    set(type === 'checkbox' ? i.checked : i.value);
    if (commitNow) commit();
  };
  return i;
}

function readonlyText(value) {
  const s = document.createElement('span');
  s.textContent = value;
  s.style.color = '#94a3b8';
  return s;
}

function renderSpecialProperties() {
  if (selSpecial === 'svc:Players') {
    head('Players Service');
    field('ClassName', readonlyText('Players'));
    field(
      'MaxPlayers',
      input(
        'number',
        playersService.maxPlayers,
        (v) => (playersService.maxPlayers = Math.max(1, Math.min(100, Math.round(+v || 20)))),
        false
      )
    );
    field('LocalPlayer', readonlyText(playersService.localPlayer ? playersService.localPlayer.name : '(None)'));
    return true;
  }

  if (selSpecial === 'player:local' && playersService.localPlayer) {
    const p = playersService.localPlayer;
    head('Player Instance');
    field('Name', readonlyText(p.name));
    field(
      'DisplayName',
      input(
        'text',
        p.displayName,
        (v) => {
          p.displayName = v.trim() || p.name;
          updatePlayerHud();
        },
        false
      )
    );
    field('UserId', readonlyText(String(p.userId)));
    field('Character', readonlyText(p.name));
    field('Appearance', readonlyText(p.characterAppearance));
    field('Health', readonlyText(`${playerStatus.hp} / ${playerStatus.maxHp}`));
    return true;
  }

  if (selSpecial === 'player:char' && playersService.localPlayer) {
    head('Character Model');
    field('Name', readonlyText(playersService.localPlayer.name));
    field('ClassName', readonlyText('Model'));
    field('PrimaryPart', readonlyText('HumanoidRootPart'));
    field('Position', readonlyText(hero.position.toArray().map((n) => n.toFixed(2)).join(', ')));
    return true;
  }

  if (selSpecial === 'player:humanoid' && playersService.localPlayer) {
    head('Humanoid');
    field('ClassName', readonlyText('Humanoid'));
    field('Health', input('number', playerStatus.hp, (v) => setPlayerHealth(Math.max(0, Math.min(playerStatus.maxHp, +v || 0))), false));
    field('MaxHealth', input('number', playerStatus.maxHp, (v) => {
      playerStatus.maxHp = Math.max(1, Math.round(+v || 100));
      setPlayerHealth(Math.min(playerStatus.hp, playerStatus.maxHp));
    }, false));
    field('WalkSpeed', input('number', Math.round(16 * settings.walkSpeed * 10) / 10, (v) => {
      settings.walkSpeed = Math.max(0.1, (+v || 16) / 16);
    }, false));
    field('JumpPower', input('number', Math.round(50 * settings.jumpPower), (v) => {
      settings.jumpPower = Math.max(0.1, (+v || 50) / 50);
    }, false));
    field('JumpHeight', readonlyText((Math.pow(12.5 * settings.jumpPower, 2) / 64).toFixed(2)));
    field('Sit', input('checkbox', !!humanoidState.sit, (v) => (humanoidState.sit = v), false));
    field('AutoRotate', input('checkbox', humanoidState.autoRotate !== false, (v) => (humanoidState.autoRotate = v), false));
    field('State', readonlyText(humanoidState.state || 'Running'));
    return true;
  }

  if (selSpecial && selSpecial.startsWith('player:part:') && playersService.localPlayer) {
    const partName = selSpecial.slice('player:part:'.length);
    head(partName + ' (BasePart)');
    field('Name', readonlyText(partName));
    field('ClassName', readonlyText('Part'));
    field('Position', readonlyText(hero.position.toArray().map((n) => n.toFixed(2)).join(', ')));
    field('Anchored', readonlyText('false'));
    field('CanCollide', readonlyText(partName === 'HumanoidRootPart' ? 'true' : 'false'));
    return true;
  }

  if (selSpecial === 'player:gui') {
    head('PlayerGui');
    field('ClassName', readonlyText('PlayerGui'));
    field('GUI Count', readonlyText(String(guiItems.length)));
    return true;
  }

  if (selSpecial === 'svc:Lighting') {
    head('Lighting Service');
    field('ClassName', readonlyText('Lighting'));
    field(
      'Brightness',
      input(
        'number',
        lightingService.brightness,
        (v) => {
          lightingService.brightness = Math.max(0, Math.min(5, +v || 0));
          sun.intensity = lightingService.brightness;
        },
        false
      )
    );
    field('Ambient', input('color', lightingService.ambient, (v) => {
      lightingService.ambient = v;
      hemiLight.color.set(v);
    }, false));
    return true;
  }

  if (selSpecial && selSpecial.startsWith('svc:')) {
    const svcName = selSpecial.slice(4);
    head(svcName);
    field('ClassName', readonlyText(svcName));
    return true;
  }

  if (selSpecial === 'ws:Camera') {
    head('Camera (Workspace)');
    field('ClassName', readonlyText('Camera'));
    field('FieldOfView', readonlyText(String(cam.fov)));
    const camPosEl = readonlyText(cam.position.toArray().map((n) => n.toFixed(1)).join(', '));
    camPosEl.id = 'live-cam-pos';
    field('Position', camPosEl);
    return true;
  }

  if (selSpecial === 'ws:Terrain') {
    head('Terrain');
    field('ClassName', readonlyText('Terrain'));
    return true;
  }

  return false;
}

function renderGuiProperties(g) {
  head('General GUI');
  field('Name', input('text', g.name, (v) => (g.name = v || g.type)));
  field('Type', readonlyText(g.type));
  field('Visible', input('checkbox', g.visible, (v) => (g.visible = v)));

  const layerRow = document.createElement('div');
  const zInput = input('number', g.zIndex, (v) => (g.zIndex = Math.max(0, Math.round(+v || 0))));
  const downBtn = document.createElement('button');
  downBtn.textContent = '▼';
  downBtn.onclick = () => shiftGuiLayer(g.id, -1);
  const upBtn = document.createElement('button');
  upBtn.textContent = '▲';
  upBtn.onclick = () => shiftGuiLayer(g.id, 1);
  layerRow.append(zInput, downBtn, upBtn);
  field('ZIndex', layerRow);

  head('Position & Size (Responsive)');
  const numPair = (k1, k2, stepVal = 0.05) => {
    const d = document.createElement('div');
    [k1, k2].forEach((k) => {
      const inp = input('number', g[k], (v) => {
        if (v !== '' && isFinite(v)) g[k] = +v;
      });
      inp.step = String(stepVal);
      d.append(inp);
    });
    return d;
  };
  field('Scale X / Y', numPair('xScale', 'yScale', 0.05));
  field('Offset X / Y', numPair('xOffset', 'yOffset', 4));
  field('Size Scale', numPair('wScale', 'hScale', 0.05));
  field('Size Offset', numPair('wOffset', 'hOffset', 4));
  field('Anchor X / Y', numPair('anchorX', 'anchorY', 0.5));

  head('Appearance & Text');
  field('BackgroundColor3', input('color', g.bgColor, (v) => (g.bgColor = v)));
  field('Transparency', input('number', g.alpha, (v) => (g.alpha = Math.min(1, Math.max(0, +v || 0)))));
  field('TextColor3', input('color', g.textColor, (v) => (g.textColor = v)));
  if (g.type === 'TextLabel' || g.type === 'TextButton') {
    field('Text', input('text', g.text, (v) => (g.text = v)));
    const fontSel = document.createElement('select');
    GUI_FONTS.forEach((f) => fontSel.add(new Option(f, f)));
    fontSel.value = g.font;
    fontSel.onchange = () => {
      g.font = fontSel.value;
      commit();
    };
    field('Font', fontSel);
    field('TextSize', input('number', g.fontSize, (v) => (g.fontSize = Math.max(8, Math.min(96, +v || 14)))));
  }
  if (g.type === 'ImageLabel') {
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:4px;align-items:center;';
    const inp = input('text', g.image, (v) => (g.image = v.trim()));
    inp.placeholder = 'onxoasset://... or URL';
    inp.style.flex = '1';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.textContent = 'Assets / Upload';
    pick.onclick = () => openAssetManager({
      defaultKind: 'Image',
      onSelect: (asset) => {
        g.image = 'onxoasset://' + asset.id;
        commit();
      }
    });
    row.append(inp, pick);
    field('Image / Asset ID', row);
  }

  head('Actions');
  const delBtn = document.createElement('button');
  delBtn.textContent = 'Delete GUI';
  delBtn.onclick = () => deleteGui(g.id);
  field('Action', delBtn);
}

/* =========================================================================
 * EXPLORER CONTEXT MENU & DRAG-DROP
 * ========================================================================= */
function hideContextMenu() {
  const menu = $('ctx-menu');
  if (menu) menu.hidden = true;
}

function showContextMenu(x, y, targetObj) {
  if (playing) return;
  const menu = $('ctx-menu');
  if (!menu) return;
  menu.replaceChildren();

  const addItem = (label, shortcut, fn) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.append(document.createTextNode(label));
    if (shortcut) {
      const sc = document.createElement('small');
      sc.textContent = shortcut;
      b.append(sc);
    }
    b.onclick = () => {
      hideContextMenu();
      fn();
    };
    menu.append(b);
  };
  const sep = () => menu.append(Object.assign(document.createElement('div'), { className: 'ctx-sep' }));

  const parentId = targetObj ? targetObj.id : null;
  if (targetObj) {
    addItem('Cut', 'Ctrl+X', () => { copy(); del(); });
    addItem('Copy', 'Ctrl+C', () => { clip = structuredClone(targetObj); log('Copied ' + clip.name); });
    if (clip) addItem('Paste Into', 'Ctrl+V', () => dup({ ...clip, parentId: targetObj.id }));
    addItem('Duplicate', 'Ctrl+D', () => dup(targetObj));
    addItem('Delete', 'Del', () => del());
    addItem('Rename', '', () => {
      const next = prompt('Rename Object:', targetObj.name);
      if (next && next.trim()) { targetObj.name = next.trim(); commit(); }
    });
    if (targetObj.type === 'Model') {
      addItem('Ungroup', 'Ctrl+U', () => {
        const kids = objs.filter((x) => x.parentId === targetObj.id);
        for (const ch of kids) ch.parentId = targetObj.parentId ?? null;
        objs = objs.filter((x) => x.id !== targetObj.id);
        selectSingleObject(kids[0]?.id ?? null);
        commit();
      });
    } else {
      addItem('Group as Model', 'Ctrl+G', () => {
        const mdl = { id: crypto.randomUUID(), type: 'Model', name: 'Model', p: [0,0,0], r: [0,0,0], s: [1,1,1], color: '#4d9be8', mat: 'Plastic', alpha: 0, visible: true, anchored: true, collide: true, parentId: targetObj.parentId ?? null };
        objs.push(mdl); targetObj.parentId = mdl.id; selectSingleObject(mdl.id); commit();
      });
    }
    if (GEO[targetObj.type] || targetObj.type === 'Model') {
      addItem('Focus Camera', 'F', () => editorCam.focusObject(targetObj.id));
      addItem(targetObj.locked ? 'Unlock' : 'Lock', 'Alt+L', () => { targetObj.locked = !targetObj.locked; commit(); });
    }
    sep();
  } else if (clip) {
    addItem('Paste', 'Ctrl+V', () => dup(clip));
    sep();
  }
  addItem('Insert Part', '', () => add('Part', { parentId }));
  addItem('Insert Model', '', () => add('Model', { parentId }));
  addItem('Insert Folder', '', () => add('Folder', { parentId }));
  addItem('Insert Script', '', () => add('Script', { parentId }));
  addItem('Insert LocalScript', '', () => add('LocalScript', { parentId }));
  addItem('Insert ModuleScript', '', () => add('ModuleScript', { parentId }));
  addItem('Insert Texture', '', () => add('Texture', { parentId }));
  addItem('Insert Decal', '', () => add('Decal', { parentId }));
  addItem('Insert IntValue', '', () => add('IntValue', { parentId }));
  addItem('Insert StringValue', '', () => add('StringValue', { parentId }));
  addItem('Insert BoolValue', '', () => add('BoolValue', { parentId }));
  addItem('Insert Sound', '', () => add('Sound', { parentId }));

  menu.hidden = false;
  menu.style.left = `${Math.min(x, window.innerWidth - 195)}px`;
  menu.style.top = `${Math.min(y, window.innerHeight - 280)}px`;
}

addEventListener('pointerdown', (e) => {
  const menu = $('ctx-menu');
  if (menu && !menu.hidden && !menu.contains(e.target)) {
    hideContextMenu();
  }
});

let dragSourceId = null;

function createTreeRow({ key, label, iconClass, depth, hasChildren, isExpanded, isSelected, isHidden, isLocked, isDisabled, draggableId, dropTargetId, onClick, onDblClick, onContext }) {
  const rowEl = document.createElement('div');
  rowEl.className = 'row';
  if (isSelected) rowEl.classList.add('on');
  if (isHidden) rowEl.classList.add('is-hidden');
  if (isDisabled) rowEl.classList.add('is-disabled');
  rowEl.style.paddingLeft = `${6 + depth * 14}px`;

  const arrow = document.createElement('span');
  arrow.className = 'exp-arrow';
  if (hasChildren) {
    arrow.innerHTML = isExpanded
      ? '<svg viewBox="0 0 12 12"><path d="M2.5 4.5L6 8l3.5-3.5" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>'
      : '<svg viewBox="0 0 12 12"><path d="M4.5 2.5L8 6l-3.5 3.5" stroke="currentColor" stroke-width="1.5" fill="none"/></svg>';
    arrow.onclick = (e) => {
      e.stopPropagation();
      if (collapsedNodes.has(key)) collapsedNodes.delete(key);
      else collapsedNodes.add(key);
      ui();
    };
  }

  const iconEl = document.createElement('span');
  iconEl.className = 'exp-icon';
  iconEl.innerHTML = renderClassIcon(iconClass);

  const labelEl = document.createElement('span');
  labelEl.className = 'exp-label';
  labelEl.textContent = label;

  rowEl.append(arrow, iconEl, labelEl);

  if (isLocked) {
    const lockEl = document.createElement('span');
    lockEl.className = 'exp-lock';
    lockEl.title = 'Locked';
    lockEl.innerHTML =
      '<svg viewBox="0 0 16 16"><rect x="3" y="7" width="10" height="7" rx="1" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" fill="none" stroke="currentColor" stroke-width="1.4"/></svg>';
    rowEl.append(lockEl);
  }

  rowEl.onclick = onClick;
  if (onDblClick) rowEl.ondblclick = onDblClick;
  if (onContext) {
    rowEl.oncontextmenu = (e) => {
      e.preventDefault();
      e.stopPropagation();
      onContext(e);
    };
  }

  if (draggableId && !playing) {
    rowEl.draggable = true;
    rowEl.ondragstart = (e) => {
      dragSourceId = draggableId;
      e.dataTransfer.effectAllowed = 'move';
    };
    rowEl.ondragend = () => {
      dragSourceId = null;
    };
  }

  if (dropTargetId !== undefined && !playing) {
    rowEl.ondragover = (e) => {
      if (dragSourceId && dragSourceId !== dropTargetId) {
        e.preventDefault();
        rowEl.classList.add('drop-target');
      }
    };
    rowEl.ondragleave = () => rowEl.classList.remove('drop-target');
    rowEl.ondrop = (e) => {
      e.preventDefault();
      rowEl.classList.remove('drop-target');
      if (!dragSourceId || dragSourceId === dropTargetId) return;
      const dragged = objs.find((o) => o.id === dragSourceId);
      if (dragged) {
        dragged.parentId = dropTargetId || null;
        commit();
      }
      dragSourceId = null;
    };
  }

  return rowEl;
}

function ui() {
  const q = explorerFilter.trim().toLowerCase();
  const rows = [];

  const matchesFilter = (name, type = '') =>
    !q || name.toLowerCase().includes(q) || type.toLowerCase().includes(q);

  // 1. Workspace Service
  const wsExpanded = q || !collapsedNodes.has('svc:Workspace');
  const childMap = new Map();
  for (const o of objs) {
    const pid = o.parentId || null;
    if (!childMap.has(pid)) childMap.set(pid, []);
    childMap.get(pid).push(o);
  }

  const hasSubMatch = (o) => {
    if (matchesFilter(o.name, o.type)) return true;
    return (childMap.get(o.id) || []).some(hasSubMatch);
  };

  rows.push(
    createTreeRow({
      key: 'svc:Workspace',
      label: 'Workspace',
      iconClass: 'Workspace',
      depth: 0,
      hasChildren: true,
      isExpanded: wsExpanded,
      isSelected: selSpecial === 'svc:Workspace',
      dropTargetId: null,
      onClick: () => {
        selectSingleObject(null);
        selSpecial = 'svc:Workspace';
        sync();
        ui();
      },
      onContext: (e) => showContextMenu(e.clientX, e.clientY, null)
    })
  );

  if (wsExpanded) {
    if (matchesFilter('Camera', 'Camera')) {
      rows.push(
        createTreeRow({
          key: 'ws:Camera',
          label: 'Camera',
          iconClass: 'Camera',
          depth: 1,
          hasChildren: false,
          isSelected: selSpecial === 'ws:Camera',
          onClick: () => {
            selectSingleObject(null);
            selSpecial = 'ws:Camera';
            sync();
            ui();
          }
        })
      );
    }
    if (matchesFilter('Terrain', 'Terrain')) {
      rows.push(
        createTreeRow({
          key: 'ws:Terrain',
          label: 'Terrain',
          iconClass: 'Terrain',
          depth: 1,
          hasChildren: false,
          isSelected: selSpecial === 'ws:Terrain',
          onClick: () => {
            selectSingleObject(null);
            selSpecial = 'ws:Terrain';
            sync();
            ui();
          }
        })
      );
    }
  }

  const walkObjects = (parentId, depth) => {
    const list = childMap.get(parentId) || [];
    for (const o of list) {
      if (q && !hasSubMatch(o)) continue;
      const kids = childMap.get(o.id) || [];
      const nodeKey = 'obj:' + o.id;
      const isExpanded = q || !collapsedNodes.has(nodeKey);
      const isScript = o.type === 'Script' || o.type === 'LocalScript' || o.type === 'ModuleScript';

      rows.push(
        createTreeRow({
          key: nodeKey,
          label: o.name,
          iconClass: o.type === 'Spawn' ? 'SpawnLocation' : o.type,
          depth,
          hasChildren: kids.length > 0,
          isExpanded,
          isSelected: selectedIds.has(o.id),
          isHidden: o.visible === false,
          isLocked: !!o.locked,
          isDisabled: o.disabled === true,
          draggableId: o.id,
          dropTargetId: o.id,
          onClick: (e) => {
            selGui = null;
            selSpecial = null;
            if (e.ctrlKey || e.metaKey) {
              if (selectedIds.has(o.id)) selectedIds.delete(o.id);
              else selectedIds.add(o.id);
              sel = selectedIds.size ? [...selectedIds][selectedIds.size - 1] : null;
            } else {
              selectSingleObject(o.id);
            }
            sync();
            ui();
          },
          onDblClick: isScript ? () => openScriptEditor(o.id) : null,
          onContext: (e) => {
            selectSingleObject(o.id);
            sync();
            ui();
            showContextMenu(e.clientX, e.clientY, o);
          }
        })
      );

      if (kids.length > 0 && isExpanded) {
        walkObjects(o.id, depth + 1);
      }
    }
  };

  if (wsExpanded) {
    walkObjects(null, 1);
  }

  // 2. Players Service
  const lp = playersService.localPlayer;
  const playersExpanded = q || !collapsedNodes.has('svc:Players');
  rows.push(
    createTreeRow({
      key: 'svc:Players',
      label: 'Players',
      iconClass: 'Players',
      depth: 0,
      hasChildren: !!lp,
      isExpanded: playersExpanded,
      isSelected: selSpecial === 'svc:Players',
      onClick: () => {
        selectSingleObject(null);
        selSpecial = 'svc:Players';
        sync();
        ui();
      }
    })
  );

  if (lp && playersExpanded && matchesFilter(lp.name, 'Player')) {
    const pExpanded = q || !collapsedNodes.has('player:local');
    rows.push(
      createTreeRow({
        key: 'player:local',
        label: lp.name,
        iconClass: 'Player',
        depth: 1,
        hasChildren: true,
        isExpanded: pExpanded,
        isSelected: selSpecial === 'player:local',
        onClick: () => {
          selectSingleObject(null);
          selSpecial = 'player:local';
          sync();
          ui();
        }
      })
    );
    if (pExpanded) {
      const charExpanded = q || !collapsedNodes.has('player:char');
      rows.push(
        createTreeRow({
          key: 'player:char',
          label: 'Character',
          iconClass: 'Character',
          depth: 2,
          hasChildren: true,
          isExpanded: charExpanded,
          isSelected: selSpecial === 'player:char',
          onClick: () => {
            selectSingleObject(null);
            selSpecial = 'player:char';
            sync();
            ui();
          }
        })
      );
      if (charExpanded) {
        const charParts = [
          ['player:humanoid', 'Humanoid', 'Player'],
          ['player:part:HumanoidRootPart', 'HumanoidRootPart', 'Part'],
          ['player:part:Head', 'Head', 'Part'],
          ['player:part:Torso', 'Torso', 'Part'],
          ['player:part:Left Arm', 'Left Arm', 'Part'],
          ['player:part:Right Arm', 'Right Arm', 'Part'],
          ['player:part:Left Leg', 'Left Leg', 'Part'],
          ['player:part:Right Leg', 'Right Leg', 'Part']
        ];
        for (const [k, label, ic] of charParts) {
          if (q && !matchesFilter(label, ic)) continue;
          rows.push(
            createTreeRow({
              key: k,
              label,
              iconClass: ic,
              depth: 3,
              hasChildren: false,
              isSelected: selSpecial === k,
              onClick: () => {
                selectSingleObject(null);
                selSpecial = k;
                sync();
                ui();
              }
            })
          );
        }
      }
      if (Array.isArray(window.__luaLeaderstats) && window.__luaLeaderstats.length > 0) {
        const lsExpanded = q || !collapsedNodes.has('player:leaderstats');
        rows.push(
          createTreeRow({
            key: 'player:leaderstats',
            label: 'leaderstats',
            iconClass: 'Folder',
            depth: 2,
            hasChildren: true,
            isExpanded: lsExpanded,
            isSelected: selSpecial === 'player:leaderstats',
            onClick: () => {
              selectSingleObject(null);
              selSpecial = 'player:leaderstats';
              sync();
              ui();
            }
          })
        );
        if (lsExpanded) {
          for (const stat of window.__luaLeaderstats) {
            rows.push(
              createTreeRow({
                key: 'player:stat:' + stat.name,
                label: `${stat.name} (${stat.value})`,
                iconClass: 'IntValue',
                depth: 3,
                hasChildren: false,
                isSelected: false,
                onClick: () => {}
              })
            );
          }
        }
      }
      rows.push(
        createTreeRow({
          key: 'player:gui',
          label: 'PlayerGui',
          iconClass: 'PlayerGui',
          depth: 2,
          hasChildren: false,
          isSelected: selSpecial === 'player:gui',
          onClick: () => {
            selectSingleObject(null);
            selSpecial = 'player:gui';
            sync();
            ui();
          }
        })
      );
    }
  }

  // 3. Other Studio Services
  const services = [
    'Lighting',
    'MaterialService',
    'NetworkClient',
    'ReplicatedFirst',
    'ReplicatedStorage',
    'ServerScriptService',
    'ServerStorage',
    'StarterPlayer',
    'SoundService',
    'Teams'
  ];
  for (const svc of services) {
    const svcKey = 'svc:' + svc;
    const svcKids = childMap.get(svcKey) || [];
    if (q && !matchesFilter(svc, svc) && !svcKids.some(hasSubMatch)) continue;
    const svcExpanded = q || !collapsedNodes.has(svcKey);
    rows.push(
      createTreeRow({
        key: svcKey,
        label: svc,
        iconClass: svc,
        depth: 0,
        hasChildren: svcKids.length > 0,
        isExpanded: svcExpanded,
        isSelected: selSpecial === svcKey,
        dropTargetId: svcKey,
        onClick: () => {
          selectSingleObject(null);
          selSpecial = svcKey;
          sync();
          ui();
        },
        onContext: (e) => showContextMenu(e.clientX, e.clientY, { id: svcKey, name: svc })
      })
    );
    if (svcKids.length > 0 && svcExpanded) {
      walkObjects(svcKey, 1);
    }
  }

  // 4. StarterGui Service
  const sgExpanded = q || !collapsedNodes.has('svc:StarterGui');
  const sgScripts = childMap.get('svc:StarterGui') || [];
  const visibleGui = [...guiItems]
    .sort((a, b) => b.zIndex - a.zIndex)
    .filter((g) => matchesFilter(g.name, g.type));

  rows.push(
    createTreeRow({
      key: 'svc:StarterGui',
      label: 'StarterGui',
      iconClass: 'StarterGui',
      depth: 0,
      hasChildren: visibleGui.length + sgScripts.length > 0,
      isExpanded: sgExpanded,
      isSelected: selSpecial === 'svc:StarterGui',
      dropTargetId: 'svc:StarterGui',
      onClick: () => {
        selectSingleObject(null);
        selSpecial = 'svc:StarterGui';
        sync();
        ui();
      },
      onContext: (e) => showContextMenu(e.clientX, e.clientY, { id: 'svc:StarterGui', name: 'StarterGui' })
    })
  );

  if (sgExpanded) {
    walkObjects('svc:StarterGui', 1);
    for (const g of visibleGui) {
      rows.push(
        createTreeRow({
          key: 'gui:' + g.id,
          label: `${g.name} [${g.zIndex}]`,
          iconClass: g.type,
          depth: 1,
          hasChildren: false,
          isSelected: g.id === selGui,
          isHidden: !g.visible,
          onClick: () => {
            selectSingleObject(null);
            selGui = g.id;
            sync();
            ui();
          }
        })
      );
    }
  }

  $('tree').replaceChildren(...rows);
  $('props').replaceChildren();

  if (renderSpecialProperties()) return;

  const g = curGui();
  if (g) {
    renderGuiProperties(g);
    return;
  }

  const o = cur();
  if (!o) {
    $('props').textContent = 'Select an Object, Service, or GUI to view and edit properties.';
    return;
  }

  head('General');
  field('Name', input('text', o.name, (v) => (o.name = v || o.type)));
  field('ClassName', readonlyText(o.type));

  const parentSel = document.createElement('select');
  [
    ['', 'Workspace'],
    ['svc:ReplicatedFirst', 'ReplicatedFirst'],
    ['svc:ReplicatedStorage', 'ReplicatedStorage'],
    ['svc:ServerScriptService', 'ServerScriptService'],
    ['svc:ServerStorage', 'ServerStorage'],
    ['svc:StarterGui', 'StarterGui'],
    ['svc:StarterPlayer', 'StarterPlayer'],
    ['svc:Lighting', 'Lighting'],
    ['svc:SoundService', 'SoundService'],
    ['svc:Teams', 'Teams']
  ].forEach(([val, lbl]) => parentSel.add(new Option(lbl, val)));
  for (const cand of objs) {
    if (cand.id !== o.id && (cand.type === 'Model' || cand.type === 'Folder')) {
      parentSel.add(new Option(cand.name + ' (' + cand.type + ')', cand.id));
    }
  }
  parentSel.value = o.parentId || '';
  parentSel.onchange = () => {
    o.parentId = parentSel.value || null;
    commit();
  };
  field('Parent', parentSel);

  if (o.type === 'Texture' || o.type === 'Decal') {
    head(o.type === 'Texture' ? 'Texture (Tiled Surface)' : 'Decal (Image on Part)');
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;gap:4px;align-items:center;';
    const inp = input('text', o.texture || '', (v) => (o.texture = v.trim()));
    inp.placeholder = 'onxoasset://... or ID';
    inp.style.flex = '1';
    const pick = document.createElement('button');
    pick.type = 'button';
    pick.textContent = 'Assets / Upload';
    pick.onclick = () => openAssetManager({
      defaultKind: o.type === 'Texture' ? 'Texture' : 'Image',
      onSelect: (asset) => {
        o.texture = 'onxoasset://' + asset.id;
        commit();
      }
    });
    row.append(inp, pick);
    field('Texture (ID)', row);

    const faceSel = document.createElement('select');
    ['Top', 'Bottom', 'Front', 'Back', 'Left', 'Right', 'All'].forEach((f) => faceSel.add(new Option(f, f)));
    faceSel.value = o.face || 'Top';
    faceSel.onchange = () => { o.face = faceSel.value; commit(); };
    field('Face', faceSel);
    field('Transparency', input('number', o.transparency ?? 0, (v) => (o.transparency = Math.min(1, Math.max(0, +v || 0)))));
    if (o.type === 'Texture') {
      field('StudsPerTileU', input('number', o.studsPerTileU ?? 2, (v) => (o.studsPerTileU = Math.max(0.1, +v || 2))));
      field('StudsPerTileV', input('number', o.studsPerTileV ?? 2, (v) => (o.studsPerTileV = Math.max(0.1, +v || 2))));
    }
  }

  if (o.type === 'Humanoid') {
    head('Humanoid');
    field('Health', input('number', o.health ?? 100, (v) => (o.health = Math.max(0, +v || 0))));
    field('MaxHealth', input('number', o.maxHealth ?? 100, (v) => (o.maxHealth = Math.max(1, +v || 100))));
    field('WalkSpeed', input('number', o.walkSpeed ?? 16, (v) => (o.walkSpeed = Math.max(0, +v || 16))));
    field('JumpPower', input('number', o.jumpPower ?? 50, (v) => (o.jumpPower = Math.max(0, +v || 50))));
  }

  if (o.type === 'IntValue' || o.type === 'NumberValue' || o.type === 'StringValue' || o.type === 'BoolValue') {
    head('Value (ValueBase)');
    if (o.type === 'BoolValue') {
      field('Value', input('checkbox', !!o.value, (v) => (o.value = v)));
    } else if (o.type === 'StringValue') {
      field('Value', input('text', o.value ?? '', (v) => (o.value = v)));
    } else {
      field('Value', input('number', o.value ?? 0, (v) => (o.value = o.type === 'IntValue' ? Math.round(+v || 0) : (+v || 0))));
    }
  }

  if (o.type === 'Script' || o.type === 'LocalScript' || o.type === 'ModuleScript') {
    head('Script (Lua)');
    field('Disabled', input('checkbox', !!o.disabled, (v) => (o.disabled = v)));
    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'primary';
    editBtn.textContent = 'Edit Script';
    editBtn.onclick = () => openScriptEditor(o.id);
    field('Source', editBtn);
  }

  if (GEO[o.type]) {
    head('Transform (X Y Z)');
    for (const [k, n] of [
      ['p', 'Position'],
      ['r', 'Orientation'],
      ['s', 'Size']
    ]) {
      const d = document.createElement('div');
      o[k].forEach((x, i) => {
        const inp = input('number', +x.toFixed(2), (v) => {
          if (v !== '' && isFinite(v)) o[k][i] = k === 's' ? Math.max(0.05, +v) : +v;
        });
        inp.dataset.liveProp = `${k}:${i}`;
        d.append(inp);
      });
      field(n, d);
    }

    head('Appearance');
    field('Color', input('color', o.color, (v) => (o.color = v)));
    field(
      'Hex Color',
      input('text', o.color, (v) => {
        if (/^#[0-9a-f]{6}$/i.test(v)) o.color = v;
      })
    );

    const s = document.createElement('select');
    Object.keys(MAT).forEach((k) => s.add(new Option(k, k)));
    s.value = o.mat;
    s.onchange = () => {
      o.mat = s.value;
      commit();
    };
    field('Material', s);
    field('Transparency', input('number', o.alpha, (v) => (o.alpha = Math.min(1, Math.max(0, +v || 0)))));
    const texRow = document.createElement('div');
    texRow.style.cssText = 'display:flex;gap:4px;align-items:center;';
    const texInp = input('text', o.textureId || '', (v) => (o.textureId = v.trim()));
    texInp.placeholder = 'onxoasset://... or ID';
    texInp.style.flex = '1';
    const texPick = document.createElement('button');
    texPick.type = 'button';
    texPick.textContent = 'Browse/Upload';
    texPick.onclick = () => openAssetManager({
      defaultKind: 'Texture',
      onSelect: (asset) => {
        o.textureId = 'onxoasset://' + asset.id;
        commit();
      }
    });
    texRow.append(texInp, texPick);
    field('Texture ID', texRow);

    head('Behavior');
    for (const [k, n] of [
      ['visible', 'Visible'],
      ['anchored', 'Anchored'],
      ['collide', 'CanCollide'],
      ['locked', 'Locked']
    ]) {
      field(n, input('checkbox', !!o[k], (v) => (o[k] = v)));
    }
  }
}

$('tree-search')?.addEventListener('input', (e) => {
  explorerFilter = e.target.value;
  ui();
});
$('tree-clear')?.addEventListener('click', () => {
  explorerFilter = '';
  if ($('tree-search')) $('tree-search').value = '';
  ui();
});

for (const k in GEO) {
  const b = btn('', k, NAME[k] || k, () =>
    add(
      k,
      k === 'Spawn'
        ? {
            s: [4, 0.2, 4],
            p: [Math.round(editorCam.target.x), 0.1, Math.round(editorCam.target.z)],
            color: '#e8eaee'
          }
        : {}
    )
  );
  b.querySelector('svg').outerHTML = renderClassIcon(k);
  $('add').append(b);
}

let modelDragBase = null;
function applyModelProxyTransform() {
  if (!modelProxy || !modelDragBase) return;
  const dp = modelProxy.position.clone().sub(modelDragBase.startPos);
  const dq = modelProxy.quaternion.clone().multiply(modelDragBase.startQuat.clone().invert());
  const ds = modelProxy.scale.clone().divide(modelDragBase.startScale);
  for (const item of modelDragBase.items) {
    const rel = item.startP.clone().sub(modelDragBase.startPos);
    rel.multiply(ds).applyQuaternion(dq);
    const np = modelDragBase.startPos.clone().add(rel).add(dp);
    item.o.p = np.toArray();
    const q = dq.clone().multiply(item.startQ);
    const eu = new T.Euler().setFromQuaternion(q);
    item.o.r = [T.MathUtils.radToDeg(eu.x), T.MathUtils.radToDeg(eu.y), T.MathUtils.radToDeg(eu.z)];
    if (item.o.type !== 'Model') {
      item.o.s = [
        Math.max(0.05, item.startS[0] * ds.x),
        Math.max(0.05, item.startS[1] * ds.y),
        Math.max(0.05, item.startS[2] * ds.z)
      ];
    }
    const cm = meshOf(item.o.id);
    if (cm) {
      cm.position.fromArray(item.o.p);
      cm.rotation.set(...item.o.r.map(T.MathUtils.degToRad));
      cm.scale.fromArray(item.o.s);
    }
  }
}

let marquee = null;
function hideMarquee() {
  const el = $('sel-marquee');
  if (el) el.hidden = true;
}

gizmo.addEventListener('dragging-changed', (e) => {
  orbit.enabled = !e.value;
  const m = gizmo.object;
  if (e.value) {
    selectDrag = null;
    marquee = null;
    hideMarquee();
    if (!m) { modelDragBase = null; return; }
    if (m === modelProxy) {
      const rootIds = m.userData.multiIds || (cur() ? [cur().id] : []);
      const descIds = new Set();
      for (const rid of rootIds) {
        for (const d of getDescendantIds(rid)) descIds.add(d);
      }
      const items = objs.filter((x) => descIds.has(x.id) && !x.locked && (GEO[x.type] || x.type === 'Model')).map((x) => {
        const q = new T.Quaternion().setFromEuler(new T.Euler(...(x.r || [0,0,0]).map(T.MathUtils.degToRad)));
        return { o: x, startP: new T.Vector3(...(x.p || [0,0,0])), startQ: q, startS: [...(x.s || [1,1,1])] };
      });
      modelDragBase = { startPos: m.position.clone(), startQuat: m.quaternion.clone(), startScale: m.scale.clone(), items };
    }
    return;
  }
  if (!m) { modelDragBase = null; return; }
  if (m === modelProxy) {
    applyModelProxyTransform();
    modelDragBase = null;
    commit();
    return;
  }
  const o = cur();
  if (!o) return;
  o.p = m.position.toArray();
  o.r = m.rotation.toArray().slice(0, 3).map(T.MathUtils.radToDeg);
  o.s = m.scale.toArray().map((x) => Math.max(0.05, Math.abs(x)));
  commit();
});

function updateLiveProperties() {
  if (selSpecial === 'ws:Camera') {
    const el = document.getElementById('live-cam-pos');
    if (el) el.textContent = cam.position.toArray().map((n) => n.toFixed(1)).join(', ');
    return;
  }
  const o = cur();
  if (!o || !GEO[o.type]) return;
  for (const k of ['p', 'r', 's']) {
    for (let i = 0; i < 3; i++) {
      const el = document.querySelector(`#props input[data-live-prop="${k}:${i}"]`);
      if (el && document.activeElement !== el) {
        el.value = +Number(o[k][i]).toFixed(2);
      }
    }
  }
}

gizmo.addEventListener('objectChange', () => {
  const m = gizmo.object;
  if (!m) return;
  if (m === modelProxy && modelDragBase) {
    applyModelProxyTransform();
  } else {
    const o = cur();
    if (o && GEO[o.type]) {
      o.p = m.position.toArray();
      o.r = m.rotation.toArray().slice(0, 3).map(T.MathUtils.radToDeg);
      o.s = m.scale.toArray().map((x) => Math.max(0.05, Math.abs(x)));
    }
  }
  for (const h of selectionOutlines) { if (h.visible && h.object && h.object !== world) h.update(); }
  updateLiveProperties();
});

// Mouse Events
R.domElement.addEventListener('contextmenu', (e) => e.preventDefault());

let pointerDownPos = [0, 0];
let rightDownPos = [0, 0];
let rightDragMoved = 0;
let selectDrag = null;

function raycastViewport(clientX, clientY) {
  const b = R.domElement.getBoundingClientRect();
  const ray = new T.Raycaster();
  ray.setFromCamera(
    new T.Vector2(((clientX - b.left) / b.width) * 2 - 1, 1 - ((clientY - b.top) / b.height) * 2),
    cam
  );
  const hit = ray.intersectObjects(world.children, true).find((h) => {
    let obj = h.object;
    while (obj && !obj.userData.id && obj.parent) obj = obj.parent;
    const id = obj?.userData?.id;
    if (!id) return false;
    const o = objs.find((x) => x.id === id);
    return h.object.visible && o && !o.locked;
  });
  if (!hit) return null;
  let obj = hit.object;
  while (obj && !obj.userData.id && obj.parent) obj = obj.parent;
  return { id: obj.userData.id, point: hit.point.clone(), ray };
}

R.domElement.addEventListener('pointerdown', (e) => {
  pointerDownPos = [e.clientX, e.clientY];
  Input.lastX = e.clientX;
  Input.lastY = e.clientY;
  if (e.button === 2) {
    rightDownPos = [e.clientX, e.clientY];
    rightDragMoved = 0;
    Input.rightDrag = true;
    selectDrag = null;
    marquee = null;
    hideMarquee();
  }
  if (e.button === 1) {
    e.preventDefault();
    Input.midDrag = true;
    selectDrag = null;
    marquee = null;
    hideMarquee();
  }
  if (!playing && e.button === 0 && !gizmo.axis && !gizmo.dragging) {
    const hit = raycastViewport(e.clientX, e.clientY);
    if (hit) {
      const pickedId = resolveViewportPick(hit.id, e.altKey);
      const pickedObj = objs.find((x) => x.id === pickedId);
      if (pickedObj && !pickedObj.locked) {
        if (e.shiftKey || e.ctrlKey || e.metaKey) {
          if (selectedIds.has(pickedId)) selectedIds.delete(pickedId);
          else selectedIds.add(pickedId);
          sel = selectedIds.size ? [...selectedIds][selectedIds.size - 1] : null;
          selGui = null; selSpecial = null;
          sync();
          ui();
        } else if (tool === 'select') {
          if (!selectedIds.has(pickedId)) {
            selectSingleObject(pickedId);
            sync();
            ui();
          }
          const dragRoots = selectedIds.size ? [...selectedIds] : [pickedId];
          const descIds = new Set();
          for (const rid of dragRoots) {
            for (const d of getDescendantIds(rid)) descIds.add(d);
          }
          const targets = objs.filter((x) => descIds.has(x.id) && !x.locked && (GEO[x.type] || x.type === 'Model')).map((x) => ({
            o: x,
            startP: new T.Vector3(...(x.p || [0, 0, 0]))
          }));
          selectDrag = {
            plane: new T.Plane(new T.Vector3(0, 1, 0), -hit.point.y),
            startHit: hit.point.clone(),
            targets,
            moved: false
          };
        }
      }
    } else {
      marquee = {
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        active: false,
        additive: e.shiftKey || e.ctrlKey || e.metaKey
      };
    }
  }
  if (playing && playerCam.shiftLock && !menuOpen && document.pointerLockElement !== R.domElement) {
    try {
      R.domElement.requestPointerLock?.();
    } catch (_) {}
  }
  if (e.button === 1 || e.button === 2) {
    try {
      R.domElement.requestPointerLock?.();
    } catch (_) {}
  }
});

const releaseDragLock = () => {
  if (!(playing && playerCam.shiftLock)) unlockPointer();
};
addEventListener('blur', () => {
  Input.rightDrag = false;
  Input.midDrag = false;
  selectDrag = null;
  marquee = null;
  hideMarquee();
  releaseDragLock();
});

addEventListener('pointermove', (e) => {
  if (Input.isTyping()) return;
  if (menuOpen) return;

  if (marquee && !playing && !Input.rightDrag && !Input.midDrag) {
    marquee.curX = e.clientX;
    marquee.curY = e.clientY;
    if (!marquee.active && Math.hypot(marquee.curX - marquee.startX, marquee.curY - marquee.startY) > 5) {
      marquee.active = true;
    }
    if (marquee.active) {
      const stageRect = $('vp-stage').getBoundingClientRect();
      const x1 = Math.max(0, Math.min(marquee.startX, marquee.curX) - stageRect.left);
      const y1 = Math.max(0, Math.min(marquee.startY, marquee.curY) - stageRect.top);
      const x2 = Math.min(stageRect.width, Math.max(marquee.startX, marquee.curX) - stageRect.left);
      const y2 = Math.min(stageRect.height, Math.max(marquee.startY, marquee.curY) - stageRect.top);
      const el = $('sel-marquee');
      if (el) {
        el.hidden = false;
        el.style.left = x1 + 'px';
        el.style.top = y1 + 'px';
        el.style.width = Math.max(1, x2 - x1) + 'px';
        el.style.height = Math.max(1, y2 - y1) + 'px';
      }
    }
    return;
  }

  if (selectDrag && !playing && !Input.rightDrag) {
    const b = R.domElement.getBoundingClientRect();
    const ray = new T.Raycaster();
    ray.setFromCamera(
      new T.Vector2(((e.clientX - b.left) / b.width) * 2 - 1, 1 - ((e.clientY - b.top) / b.height) * 2),
      cam
    );
    const pt = new T.Vector3();
    if (ray.ray.intersectPlane(selectDrag.plane, pt)) {
      const delta = pt.sub(selectDrag.startHit);
      if (snap && studSnap > 0) {
        delta.x = Math.round(delta.x / studSnap) * studSnap;
        delta.z = Math.round(delta.z / studSnap) * studSnap;
      }
      if (delta.lengthSq() > 0.0001) selectDrag.moved = true;
      for (const t of selectDrag.targets) {
        t.o.p = [t.startP.x + delta.x, t.startP.y, t.startP.z + delta.z];
        const cm = meshOf(t.o.id);
        if (cm) cm.position.fromArray(t.o.p);
      }
      for (const h of selectionOutlines) { if (h.visible && h.object && h.object !== world) h.update(); }
      updateLiveProperties();
    }
    return;
  }

  const locked = document.pointerLockElement === R.domElement;
  const dx = locked ? e.movementX || 0 : e.clientX - Input.lastX;
  const dy = locked ? e.movementY || 0 : e.clientY - Input.lastY;

  if (playing) {
    if (locked || Input.rightDrag) playerCam.onMouseMove(dx, dy);
  } else if (Input.rightDrag) {
    rightDragMoved += Math.hypot(dx, dy);
    editorCam.onDrag(dx, dy, 2);
  } else if (Input.midDrag) editorCam.onDrag(dx, dy, 1);

  if (!locked) {
    Input.lastX = e.clientX;
    Input.lastY = e.clientY;
  }
});

addEventListener('pointerup', (e) => {
  if (e.button === 2) {
    Input.rightDrag = false;
    releaseDragLock();
    if (!playing && e.target === R.domElement && rightDragMoved <= 5 && Math.hypot(e.clientX - rightDownPos[0], e.clientY - rightDownPos[1]) <= 5) {
      const hit = raycastViewport(e.clientX, e.clientY);
      if (hit) {
        const pickedId = resolveViewportPick(hit.id, e.altKey);
        if (!selectedIds.has(pickedId)) selectSingleObject(pickedId);
        sync();
        ui();
      }
      showContextMenu(e.clientX, e.clientY, cur());
    }
    return;
  }
  if (e.button === 1) {
    Input.midDrag = false;
    releaseDragLock();
  }

  if (marquee && e.button === 0) {
    const mState = marquee;
    marquee = null;
    hideMarquee();
    if (mState.active && !playing) {
      const xMin = Math.min(mState.startX, mState.curX);
      const xMax = Math.max(mState.startX, mState.curX);
      const yMin = Math.min(mState.startY, mState.curY);
      const yMax = Math.max(mState.startY, mState.curY);
      const b = R.domElement.getBoundingClientRect();
      if (!mState.additive) selectedIds.clear();
      const v = new T.Vector3();
      for (const ch of world.children) {
        const rawId = ch.userData?.id;
        if (!rawId) continue;
        const pickedId = resolveViewportPick(rawId, e.altKey);
        const o = objs.find((x) => x.id === pickedId);
        if (!o || o.locked || !ch.visible) continue;
        ch.getWorldPosition(v);
        v.project(cam);
        if (v.z > 1) continue;
        const sx = b.left + (v.x * 0.5 + 0.5) * b.width;
        const sy = b.top + (-v.y * 0.5 + 0.5) * b.height;
        if (sx >= xMin && sx <= xMax && sy >= yMin && sy <= yMax) {
          selectedIds.add(pickedId);
        }
      }
      sel = selectedIds.size ? [...selectedIds][selectedIds.size - 1] : null;
      selGui = null; selSpecial = null;
      sync();
      ui();
      return;
    }
  }

  if (selectDrag && e.button === 0) {
    const moved = selectDrag.moved;
    selectDrag = null;
    if (moved) { commit(); return; }
  }

  if (
    playing ||
    gizmo.axis ||
    e.button !== 0 ||
    e.target !== R.domElement ||
    Math.hypot(e.clientX - pointerDownPos[0], e.clientY - pointerDownPos[1]) > 4
  ) {
    return;
  }

  const hit = raycastViewport(e.clientX, e.clientY);
  const pickedId = hit ? resolveViewportPick(hit.id, e.altKey) : null;
  if (e.shiftKey || e.ctrlKey || e.metaKey) {
    if (pickedId) {
      if (selectedIds.has(pickedId)) selectedIds.delete(pickedId);
      else selectedIds.add(pickedId);
      sel = selectedIds.size ? [...selectedIds][selectedIds.size - 1] : null;
      selGui = null; selSpecial = null;
    }
  } else {
    selectSingleObject(pickedId);
  }
  sync();
  ui();
});

R.domElement.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    if (Input.isTyping() || menuOpen) return;
    if (playing) playerCam.onWheel(e.deltaY);
    else editorCam.onWheel(e.deltaY);
  },
  { passive: false }
);

const step = (from, to) => {
  if (from.length) {
    to.push(last);
    last = from.pop();
    const parsed = JSON.parse(last);
    objs = parsed.objects || [];
    guiItems = Array.isArray(parsed.gui) ? parsed.gui.map(normalizeGuiItem) : [];
    changed(last);
    sync();
    ui();
  }
};

let snap = true;
let studSnap = 1;
let rotSnapDeg = 15;
const setSnap = () => {
  gizmo.setTranslationSnap(snap && studSnap > 0 ? studSnap : null);
  gizmo.setRotationSnap(snap && rotSnapDeg > 0 ? T.MathUtils.degToRad(rotSnapDeg) : null);
  gizmo.setScaleSnap(snap && studSnap > 0 ? studSnap : null);
};
setSnap();

function setTool(t) {
  tool = t;
  if (t !== 'select') {
    gizmo.setMode(t);
    styleRobloxGizmo();
  }
  for (const n of ['select', 'translate', 'scale', 'rotate']) {
    $(n)?.classList.toggle('on', n === t);
  }
  sync();
}

const dup = (o = cur()) => {
  if (o) {
    const c = structuredClone(o);
    add(c.type, {
      ...c,
      id: crypto.randomUUID(),
      locked: false,
      p: Array.isArray(c.p) ? [c.p[0] + 1, c.p[1], c.p[2] + 1] : [0, 0.5, 0]
    });
  }
};
const copy = () => {
  if (cur()) {
    clip = structuredClone(cur());
    log('Copied ' + clip.name);
  }
};
const del = () => {
  if (selGui) return deleteGui(selGui);
  const toDelete = new Set();
  if (selectedIds.size > 1) {
    for (const id of selectedIds) {
      const target = objs.find((x) => x.id === id);
      if (target && !target.locked) {
        for (const dId of getDescendantIds(id)) toDelete.add(dId);
      }
    }
  } else {
    const o = cur();
    if (!o) return;
    if (o.locked) return log(o.name + ' is locked. Unlock in Properties before deleting.');
    for (const dId of getDescendantIds(o.id)) toDelete.add(dId);
  }
  if (!toDelete.size) return;
  objs = objs.filter((x) => !toDelete.has(x.id));
  selectSingleObject(null);
  commit();
};

const G = (tabName, ...items) => {
  const d = document.createElement('div');
  d.className = 'group';
  d.dataset.tab = tabName;
  d.append(...items);
  $('ribbon').append(d);
};

const playBtns = () => [
  btn('play', 'play', 'Play (F5)', () => setPlay(true)),
  btn('pause', 'pause', 'Pause', () => togglePause()),
  btn('resetchar', 'reset', 'Reset', () => resetCharacter()),
  btn('stop', 'stop', 'Stop', () => setPlay(false), 'Shift+F5')
];

G(
  'file',
  btn('new', 'new', 'New', () => fresh()),
  btn('open', 'open', 'Open', () => openFile()),
  btn('save', 'save', 'Save', () => save(false), 'Ctrl+S'),
  btn('saveas', 'save', 'Save As', () => save(true)),
  btn('publish', 'play', 'Publish to OnxO', () => { if (typeof publishProject === 'function') publishProject(); }, 'Alt+P')
);
G(
  'home model',
  btn('select', 'select', 'Select', () => setTool('select'), 'Ctrl+1'),
  btn('translate', 'move', 'Move', () => setTool('translate'), 'Ctrl+2'),
  btn('scale', 'scale', 'Scale', () => setTool('scale'), 'Ctrl+3'),
  btn('rotate', 'rotate', 'Rotate', () => setTool('rotate'), 'Ctrl+4')
);
G(
  'home',
  btn('part', 'Part', 'Part', () => add('Part')),
  btn('addscript', 'Script', 'Script', () => {
    collapsedNodes.delete('svc:ServerScriptService');
    add('Script', { parentId: 'svc:ServerScriptService' });
  }),
  btn('addlocalscript', 'LocalScript', 'LocalScript', () => {
    collapsedNodes.delete('svc:StarterPlayer');
    add('LocalScript', { parentId: 'svc:StarterPlayer' });
  }),
  btn('addmodulescript', 'ModuleScript', 'ModuleScript', () => {
    collapsedNodes.delete('svc:ReplicatedStorage');
    add('ModuleScript', { parentId: 'svc:ReplicatedStorage' });
  }),
  btn('uploadasset', 'ImageLabel', 'Asset Manager', () => openAssetManager({ defaultKind: 'Texture' })),
  btn('rigbuilder', 'Character', 'Rig', () => openRigBuilder())
);
const studSnapWrap = document.createElement('div');
studSnapWrap.style.cssText = 'display:flex;align-items:center;gap:4px;margin-left:4px;font-size:11px;color:var(--text-2);';
const studSnapInput = document.createElement('input');
studSnapInput.type = 'number';
studSnapInput.min = '0';
studSnapInput.step = '0.1';
studSnapInput.value = '1';
studSnapInput.title = 'Enter Stud Snap increment (0 = Off)';
studSnapInput.style.cssText = 'width:54px;height:24px;text-align:center;background:var(--field);border:1px solid var(--border-hi);border-radius:3px;';
const applyStudInput = () => {
  const val = parseFloat(studSnapInput.value);
  studSnap = Number.isFinite(val) && val > 0 ? val : 0;
  snap = studSnap > 0;
  setSnap();
  $('snap')?.classList.toggle('on', snap);
};
studSnapInput.oninput = applyStudInput;
studSnapInput.onchange = applyStudInput;
const studLabel = document.createElement('span');
studLabel.textContent = 'Studs';
studSnapWrap.append(studSnapInput, studLabel);

G(
  'model',
  btn('dup', 'dup', 'Duplicate', () => dup(), 'Ctrl+D'),
  btn('copy', 'copy', 'Copy', copy, 'Ctrl+C'),
  btn('pasteb', 'paste', 'Paste', () => dup(clip), 'Ctrl+V'),
  btn('del', 'del', 'Delete', del, 'Delete'),
  btn('snap', 'snap', 'Stud Snap', () => {
    snap = !snap;
    setSnap();
    $('snap').classList.toggle('on', snap);
  }),
  studSnapWrap
);
G(
  'gui',
  btn('addscreengui', 'ScreenGui', 'ScreenGui', () => addGui('ScreenGui')),
  btn('addframe', 'Frame', 'Frame', () => addGui('Frame')),
  btn('addpanel', 'Panel', 'Panel', () => addGui('Panel')),
  btn('addtext', 'TextLabel', 'TextLabel', () => addGui('TextLabel')),
  btn('addbtn', 'TextButton', 'TextButton', () => addGui('TextButton')),
  btn('addimg', 'ImageLabel', 'ImageLabel', () => addGui('ImageLabel'))
);
const previewSelect = document.createElement('select');
previewSelect.title = 'Preview Viewport Size';
[
  ['desktop', 'Desktop (Full)'],
  ['tablet', 'Tablet (768px)'],
  ['mobile', 'Mobile (390px)']
].forEach(([val, label]) => previewSelect.add(new Option(label, val)));
previewSelect.onchange = () => setGuiViewport(previewSelect.value);

G(
  'gui',
  btn('guiprev', 'eye', 'Preview', () => {
    guiPreview = !guiPreview;
    $('guiprev').classList.toggle('on', guiPreview);
    renderGuiStage();
  }),
  previewSelect,
  btn('delgui', 'del', 'Delete GUI', () => deleteGui(selGui))
);
G(
  'home file model',
  btn('undo', 'undo', 'Undo', () => step(undo, redo), 'Ctrl+Z'),
  btn('redo', 'redo', 'Redo', () => step(redo, undo), 'Ctrl+Y')
);
for (const [id, n] of [
  ['toolbox', 'Toolbox'],
  ['right', 'Explorer'],
  ['footer', 'Output']
]) {
  G('view', btn('v' + id, { toolbox: 'panel-l', right: 'panel-r', footer: 'panel-b' }[id], n, () => {
    const el = document.querySelector(id === 'footer' ? id : '#' + id);
    el.hidden = !el.hidden;
  }));
}
G(
  'view',
  btn('focusobj', 'focus', 'Focus', () => { if (sel) editorCam.focusObject(sel); }, 'F'),
  btn('resetcam', 'reset', 'Reset Camera', () => editorCam.reset()),
  btn('camset', 'settings', 'Camera / HUD Settings', openSettingsDialog)
);
G('home model view file gui', btn('gohome', 'home', 'Home', () => goHome()), btn('gamesettings', 'settings', 'Game Settings', () => openGameManagement('game')), btn('collaborate', 'users', 'Collaborate', () => openGameManagement('collaborate')), ...playBtns());

const tab = (t) => {
  for (const g of $('ribbon').children) g.hidden = !g.dataset.tab.split(' ').includes(t);
  document.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b.dataset.t === t));
};
document.querySelectorAll('[data-t]').forEach((b) => (b.onclick = () => tab(b.dataset.t)));
tab('home');
setTool('select');
$('snap').classList.add('on');
$('guiprev')?.classList.add('on');
$('stop').disabled = true;
if ($('pause')) $('pause').disabled = true;
if ($('resetchar')) $('resetchar').disabled = true;

const EDITOR_HINT = 'Right-Drag: Rotate   Middle-Drag: Pan   WASD/QE: Fly (Shift: Slow)   Scroll: Zoom   F: Focus   Right-Click: Menu';
const PLAY_HINT = 'WASD: Move   Space: Jump   Right-Drag: Camera   Shift: Shift Lock   Tab: Leaderboard   Esc: Menu';
$('hint').textContent = EDITOR_HINT;

/* =========================================================================
 * PLAY MODE: 360° VECTOR MOVEMENT, PHYSICS & CHARACTER ROTATION
 * ========================================================================= */
const hero = new T.Mesh(new T.BoxGeometry(1, 2, 1), new T.MeshStandardMaterial({ visible: false }));
const avatar = new T.Group();
const humanoidState = { sit: false, autoRotate: true, state: 'Idle' };
let paused = false;

new T.GLTFLoader().parse(
  Uint8Array.from(atob(CHARACTER), (c) => c.charCodeAt(0)).buffer,
  '',
  (g) => {
    const m = g.scene;
    m.traverse((o) => {
      if (o.isMesh && /^(Cube|Cylinder)/.test(o.name)) {
        o.material = new T.MeshStandardMaterial({ color: '#c9c9c9', roughness: 0.8 });
      }
    });
    m.updateMatrixWorld(true);
    for (const [mesh, n] of [
      ['Cube004', 'larm'],
      ['Cube003', 'rarm'],
      ['Cube001', 'lleg'],
      ['Cube', 'rleg']
    ]) {
      const o = m.getObjectByName(mesh);
      const bb = new T.Box3().setFromObject(o);
      const j = new T.Group();
      j.name = 'j_' + n;
      bb.getCenter(j.position);
      j.position.y = bb.max.y;
      m.add(j);
      j.updateMatrixWorld();
      j.attach(o);
    }
    const b = new T.Box3().setFromObject(m);
    const k = 2 / (b.max.y - b.min.y);
    m.scale.setScalar(k);
    m.position.copy(b.getCenter(new T.Vector3())).multiplyScalar(-k);
    const tplWrap = new T.Group();
    tplWrap.add(m.clone(true));
    characterTemplate = tplWrap;
    avatar.add(m);
    if (typeof applyAvatarConfig === 'function') applyAvatarConfig(avatar);
    if (typeof sync === 'function') sync();
  },
  (e) => log('Failed to load character: ' + e.message)
);

let landing = 0;
let clock = 0;
let vy = 0;
let velX = 0;
let velZ = 0;
let ground = false;
let falling = [];
let savedEditorState = null;

function respawnPlayer() {
  const sp = objs.find((o) => o.type === 'Spawn');
  hero.position.set(...(sp ? [sp.p[0], sp.p[1] + 3, sp.p[2]] : [0, 5, 0]));
  vy = 0;
  velX = 0;
  velZ = 0;
  ground = false;
  landing = 0;
  humanoidState.sit = false;
  humanoidState.state = 'Idle';
  setPlayerHealth(playerStatus.maxHp);
  window.__onxLuaFireCharacterAdded?.();
}

function togglePause() {
  if (!playing) return;
  paused = !paused;
  document.querySelectorAll('#pause').forEach((b) => b.classList.toggle('on', paused));
  window.LuaEngine?.setPaused?.(paused);
  log(paused ? 'Game Paused' : 'Game Resumed');
}

function resetCharacter() {
  if (!playing) return;
  respawnPlayer();
  avatar.position.copy(hero.position);
  log('Character Reset');
}

function setPlay(on) {
  playing = on;
  paused = false;
  gizmo.enabled = !on; // Prevent TransformControls setPointerCapture error in Play Mode
  document.querySelectorAll('#play').forEach((b) => (b.disabled = on));
  document.querySelectorAll('#stop').forEach((b) => (b.disabled = !on));
  document.querySelectorAll('#pause').forEach((b) => { b.disabled = !on; b.classList.remove('on'); });
  document.querySelectorAll('#resetchar').forEach((b) => (b.disabled = !on));
  Input.clear();
  hideContextMenu();

  document.querySelectorAll('.group button:not(#stop):not(#pause):not(#resetchar),#toolbox,nav').forEach((e) => {
    e.inert = on;
  });
  $('hint').textContent = on ? PLAY_HINT : EDITOR_HINT;
  sync();

  if (on) {
    document.activeElement.blur();
    savedEditorState = {
      pos: editorCam.pos.clone(),
      target: editorCam.target.clone(),
      yaw: editorCam.yaw,
      pitch: editorCam.pitch,
      distance: editorCam.distance
    };

    const acctName = $('me')?.textContent?.trim() || 'Player';
    playerStatus.name = acctName;
    playersService.localPlayer = createLocalPlayer(acctName);
    collapsedNodes.delete('svc:Players');
    respawnPlayer();

    scene.add(hero, avatar);
    avatar.position.copy(hero.position);
    avatar.rotation.y = Math.PI / 2;

    falling = objs.filter((o) => !o.anchored && GEO[o.type]).map((o) => ({ m: meshOf(o.id), v: 0 }));
    playerCam.init(hero.position);
    faceCamera();
    applyAllSettings();
    $('gm-icon').hidden = false;
    if (settings.shiftLockDefault && settings.shiftLockEnabled) playerCam.setShiftLock(true);
    if (typeof switchViewportTab === 'function') switchViewportTab('game');
    else closeScriptEditor();
    leaderboardOpen = true;
    window.LuaEngine?.startAll();
    updatePlayerHud();
    ui();
    log('Play started');
  } else {
    window.LuaEngine?.stopAll();
    window.__onxMoveDir = [0, 0, 0];
    window.__onxLuaMoveVec = null;
    closeMenu(true);
    $('gm-icon').hidden = true;
    playerCam.setShiftLock(false);
    playersService.localPlayer = null;
    leaderboardOpen = false;
    if (selSpecial && selSpecial.startsWith('player:')) {
      selSpecial = null;
    }
    scene.remove(hero, avatar);
    sync();
    updatePlayerHud();
    ui();
    if (savedEditorState) {
      if (savedEditorState.pos) editorCam.pos.copy(savedEditorState.pos);
      editorCam.target.copy(savedEditorState.target);
      editorCam.yaw = savedEditorState.yaw;
      editorCam.pitch = savedEditorState.pitch;
      editorCam.distance = savedEditorState.distance;
    }
  }
}

const box = (m) => new T.Box3().setFromObject(m);
const hits = (me) =>
  world.children
    .filter((m) => m !== me && objs.find((o) => o.id === m.userData.id)?.collide)
    .map(box);

function move(m, axis, d, others) {
  if (!d) return false;
  m.position[axis] += d;
  const a = box(m);
  let hit = false;
  for (const b of others) {
    if (['x', 'y', 'z'].some((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) < 1e-4)) {
      continue;
    }
    m.position[axis] += d > 0 ? b.min[axis] - a.max[axis] : b.max[axis] - a.min[axis];
    a.setFromObject(m);
    hit = true;
  }
  return hit;
}

const STEP_HEIGHT = 1.15;

function overlapsAny(a, others) {
  for (const b of others) {
    if (!['x', 'y', 'z'].some((k) => Math.min(a.max[k], b.max[k]) - Math.max(a.min[k], b.min[k]) < 1e-4)) {
      return true;
    }
  }
  return false;
}

function moveWithStep(m, axis, d, others, canStep) {
  if (!d) return false;
  const startAxis = m.position[axis];
  const startY = m.position.y;

  const hit = move(m, axis, d, others);
  if (!hit || !canStep) return hit;

  const movedBeforeStep = Math.abs(m.position[axis] - startAxis);
  m.position.y = startY + STEP_HEIGHT;
  if (overlapsAny(box(m), others)) {
    m.position.y = startY;
    return true;
  }

  m.position[axis] = startAxis;
  const hitAtStep = move(m, axis, d, others);
  const movedAfterStep = Math.abs(m.position[axis] - startAxis);

  if (movedAfterStep > movedBeforeStep + 1e-4) {
    move(m, 'y', -STEP_HEIGHT, others);
    return hitAtStep;
  }

  m.position.y = startY;
  m.position[axis] = startAxis;
  return move(m, axis, d, others);
}

const MOVE_SPEED = 8.5;
const MOVE_ACCEL = 22;
const MOVE_DECEL = 18;

function tick(dt) {
  for (const f of falling) {
    if (!f.m) continue;
    f.v -= 30 * dt;
    if (move(f.m, 'y', f.v * dt, [...hits(f.m), box(hero)])) f.v = 0;
  }

  const colliders = hits(hero);
  const fwd = playerCam.getForwardXZ();
  const right = new T.Vector3(Math.cos(playerCam.yaw), 0, -Math.sin(playerCam.yaw));

  const inputFwd = menuOpen ? 0 : Input.axis('KeyW', 'KeyS');
  const inputRight = menuOpen ? 0 : Input.axis('KeyD', 'KeyA');
  const wishDir = new T.Vector3()
    .addScaledVector(fwd, inputFwd)
    .addScaledVector(right, inputRight);

  if (wishDir.lengthSq() === 0 && Array.isArray(window.__onxLuaMoveVec)) {
    const [mx, , mz] = window.__onxLuaMoveVec;
    if (mx || mz) wishDir.set(mx, 0, mz);
  }
  if (wishDir.lengthSq() > 0) {
    wishDir.normalize();
  }
  window.__onxMoveDir = [wishDir.x, 0, wishDir.z];

  const targetVX = wishDir.x * MOVE_SPEED * settings.walkSpeed;
  const targetVZ = wishDir.z * MOVE_SPEED * settings.walkSpeed;
  const rate = wishDir.lengthSq() > 0 ? MOVE_ACCEL : MOVE_DECEL;
  const blend = 1 - Math.exp(-rate * dt);

  velX += (targetVX - velX) * blend;
  velZ += (targetVZ - velZ) * blend;
  if (Math.abs(velX) < 0.01 && wishDir.x === 0) velX = 0;
  if (Math.abs(velZ) < 0.01 && wishDir.z === 0) velZ = 0;

  if (moveWithStep(hero, 'x', velX * dt, colliders, ground)) velX = 0;
  if (moveWithStep(hero, 'z', velZ * dt, colliders, ground)) velZ = 0;

  const wasGround = ground;
  if (ground && !menuOpen && Input.keys.has('Space')) {
    vy = 12.5 * settings.jumpPower;
  }
  const prevVy = vy;
  vy -= 32 * dt;
  const hitY = move(hero, 'y', vy * dt, colliders);
  ground = hitY && vy < 0;

  if (ground && !wasGround && prevVy < -22) {
    damagePlayer(Math.round((Math.abs(prevVy) - 20) * 3));
  }
  if (hitY) vy = 0;

  if (hero.position.y < -50) {
    damagePlayer(playerStatus.maxHp);
  }

  avatar.position.copy(hero.position);
  const horizSpeed = Math.hypot(velX, velZ);

  if (playerCam.shiftLock) {
    faceCamera();
  } else if (humanoidState.autoRotate !== false && horizSpeed > 0.35) {
    const moveYaw = Math.atan2(-velZ, velX);
    avatar.rotation.y += shortestAngleDiff(avatar.rotation.y, moveYaw) * Math.min(1, dt * 16);
  }

  if (settings.camMode === 'follow' && !playerCam.shiftLock && !Input.rightDrag && inputFwd > 0 && horizSpeed > 0.35) {
    const behind = Math.atan2(-velX, -velZ);
    playerCam.yaw += shortestAngleDiff(playerCam.yaw, behind) * Math.min(1, dt * 1.6);
  }

  clock += dt;
  landing = ground && !wasGround ? 0.18 : Math.max(0, landing - dt);
  const animState = humanoidState.sit
    ? 'idle'
    : !ground
      ? vy > 0
        ? 'jump'
        : 'fall'
      : landing > 0
        ? 'land'
        : horizSpeed > 0.5
          ? 'walk'
          : 'idle';
  humanoidState.state = humanoidState.sit ? 'Seated' : animState[0].toUpperCase() + animState.slice(1);
  pose(avatar, animState, clock, dt);

  playerCam.update(dt, hero.position);
  window.LuaEngine?.step(dt, hero);
}

/* =========================================================================
 * KEYBOARD LISTENERS
 * ========================================================================= */
addEventListener('keydown', (e) => {
  const isSave = e.ctrlKey && e.code === 'KeyS';

  if (!$('auth').hidden || !$('home').hidden || document.querySelector('dialog[open]')) {
    if (e.code === 'F5' || isSave) e.preventDefault();
    return;
  }

  if (isSave) {
    e.preventDefault();
    document.activeElement.blur();
    save(e.shiftKey);
    return;
  }

  if (e.code === 'F5') {
    e.preventDefault();
    if (e.repeat) return;
    if (e.shiftKey) {
      if (playing) setPlay(false);
    } else if (!playing) {
      document.activeElement.blur();
      setPlay(true);
    }
    return;
  }

  if (Input.isTyping()) return;

  if (playing && e.code === 'Tab') {
    e.preventDefault();
    if (!e.repeat && !menuOpen) toggleLeaderboard();
    return;
  }

  if (!playing && e.altKey && e.code === 'KeyP') {
    e.preventDefault();
    if (typeof publishProject === 'function') publishProject();
    return;
  }

  if (!playing && e.altKey && e.code === 'KeyL') {
    e.preventDefault();
    const o = cur();
    if (o) { o.locked = !o.locked; commit(); }
    return;
  }

  if ((e.ctrlKey || e.metaKey) && !playing) {
    e.preventDefault();
    if (e.shiftKey && e.code === 'KeyZ') { step(redo, undo); return; }
    ({
      KeyA: () => {
        selectedIds.clear();
        for (const o of objs) {
          if (!o.locked && !o.parentId && (GEO[o.type] || o.type === 'Model')) selectedIds.add(o.id);
        }
        sel = selectedIds.size ? [...selectedIds][selectedIds.size - 1] : null;
        selGui = null; selSpecial = null;
        sync(); ui();
      },
      KeyZ: () => step(undo, redo),
      KeyY: () => step(redo, undo),
      KeyD: () => {
        if (selectedIds.size > 1) {
          const ids = [...selectedIds];
          const newIds = [];
          for (const id of ids) {
            const src = objs.find((x) => x.id === id);
            if (!src || src.locked) continue;
            const c = structuredClone(src);
            c.id = crypto.randomUUID();
            if (Array.isArray(c.p)) c.p = [c.p[0] + 1, c.p[1], c.p[2] + 1];
            objs.push(c);
            newIds.push(c.id);
          }
          selectedIds.clear();
          for (const nid of newIds) selectedIds.add(nid);
          sel = newIds[newIds.length - 1] || null;
          commit();
        } else dup();
      },
      KeyC: copy,
      KeyX: () => { copy(); del(); },
      KeyV: () => dup(clip),
      KeyS: () => save(e.shiftKey),
      KeyG: () => {
        const ids = selectedIds.size ? [...selectedIds] : (sel ? [sel] : []);
        if (!ids.length) return;
        const mdl = { id: crypto.randomUUID(), type: 'Model', name: 'Model', p: [0, 0, 0], r: [0, 0, 0], s: [1, 1, 1], color: '#4d9be8', mat: 'Plastic', alpha: 0, visible: true, anchored: true, collide: true, parentId: null };
        objs.push(mdl);
        for (const id of ids) { const ch = objs.find((x) => x.id === id); if (ch && !ch.locked) ch.parentId = mdl.id; }
        selectSingleObject(mdl.id);
        commit();
      },
      KeyU: () => {
        const m = cur();
        if (!m || m.type !== 'Model') return;
        const kids = objs.filter((x) => x.parentId === m.id);
        for (const ch of kids) ch.parentId = m.parentId ?? null;
        objs = objs.filter((x) => x.id !== m.id);
        selectSingleObject(kids[0]?.id ?? null);
        commit();
      },
      KeyR: () => {
        const o = cur();
        if (o && GEO[o.type] && !o.locked) { o.r[1] = (o.r[1] + 90) % 360; commit(); }
      },
      KeyT: () => {
        const o = cur();
        if (o && GEO[o.type] && !o.locked) { o.r[2] = (o.r[2] + 90) % 360; commit(); }
      },
      Digit1: () => setTool('select'),
      Digit2: () => setTool('translate'),
      Digit3: () => setTool('scale'),
      Digit4: () => setTool('rotate')
    })[e.code]?.();
    return;
  }

  if (playing && menuOpen) return;
  const KM = { ArrowUp: 'KeyW', ArrowDown: 'KeyS', ArrowLeft: 'KeyA', ArrowRight: 'KeyD' };
  Input.keys.add(playing && settings.arrowKeys && KM[e.code] ? KM[e.code] : e.code);

  if (playing) {
    if (e.code === 'Space') e.preventDefault();
    if (!e.repeat) {
      const rbxKey = codeToRobloxKey(e.code);
      if (rbxKey) window.__onxLuaFireInput?.(true, rbxKey, 'Keyboard', false);
    }
    if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat) {
      e.preventDefault();
      playerCam.toggleShiftLock();
      return;
    }
    return;
  }

  if (e.code === 'Delete' || e.code === 'Backspace') del();
  if (e.code === 'KeyF' && sel) editorCam.focusObject(sel);
  if (e.code === 'Escape') {
    const am = document.getElementById('onxo-asset-backdrop');
    const rm = document.getElementById('onxo-rig-backdrop');
    if (am && !am.hidden) am.hidden = true;
    else if (rm && !rm.hidden) rm.hidden = true;
    else { selectSingleObject(null); selGui = null; selSpecial = null; sync(); ui(); }
  }
});

addEventListener('keyup', (e) => {
  Input.keys.delete(e.code);
  Input.keys.delete({ ArrowUp: 'KeyW', ArrowDown: 'KeyS', ArrowLeft: 'KeyA', ArrowRight: 'KeyD' }[e.code]);
  if (playing && !menuOpen) {
    const rbxKey = codeToRobloxKey(e.code);
    if (rbxKey) window.__onxLuaFireInput?.(false, rbxKey, 'Keyboard', false);
  }
});

function codeToRobloxKey(code) {
  if (!code) return null;
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  return {
    Space: 'Space', ShiftLeft: 'LeftShift', ShiftRight: 'RightShift', Enter: 'Return', Tab: 'Tab', Escape: 'Escape',
    ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
    Digit1: 'One', Digit2: 'Two', Digit3: 'Three', Digit4: 'Four', Digit5: 'Five',
    Digit6: 'Six', Digit7: 'Seven', Digit8: 'Eight', Digit9: 'Nine', Digit0: 'Zero'
  }[code] || null;
}

view.addEventListener('pointermove', (e) => {
  if (!playing) return;
  const rect = view.getBoundingClientRect();
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  const ny = -((e.clientY - rect.top) / rect.height) * 2 + 1;
  const rc = new T.Raycaster();
  rc.setFromCamera(new T.Vector2(nx, ny), cam);
  const hitsList = rc.intersectObjects(world.children, true);
  const hit = hitsList[0];
  window.__onxMouseState = {
    x: Math.round(e.clientX - rect.left),
    y: Math.round(e.clientY - rect.top),
    hitPos: hit ? [hit.point.x, hit.point.y, hit.point.z] : [0, 0, 0],
    targetId: hit?.object?.userData?.id || null
  };
});
view.addEventListener('pointerdown', (e) => {
  if (!playing || menuOpen) return;
  window.__onxLuaFireMouse?.(e.button, true);
});
view.addEventListener('pointerup', (e) => {
  if (!playing || menuOpen) return;
  window.__onxLuaFireMouse?.(e.button, false);
});

addEventListener('blur', () => Input.clear());
document.addEventListener('visibilitychange', () => {
  if (document.hidden) Input.clear();
});

new ResizeObserver(() => {
  const w = view.clientWidth;
  const h = view.clientHeight;
  R.setSize(w, h);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}).observe(view);

let prevTime = 0;
R.setAnimationLoop((timeMs) => {
  const dt = Math.min((timeMs - prevTime) / 1000, 0.05);
  prevTime = timeMs;
  if (playing) {
    if (!paused) tick(dt);
  } else {
    editorCam.update(dt);
  }
  updateTeamCreate(dt);
  R.render(scene, cam);
});

/* ===== UI chrome: icons, resizable & collapsible panels ===== */
document.querySelectorAll('[data-ic]').forEach((b) => b.insertAdjacentHTML('afterbegin', icon(b.dataset.ic)));

(() => {
  const root = document.documentElement;
  const KEY = 'onxo.layout';
  const lim = { '--tbw': [120, 360], '--rtw': [220, 560], '--fth': [60, 420], '--exr': [90, 900] };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(KEY) || '{}'); } catch (_) {}
  const apply = (k, v) => {
    const [lo, hi] = lim[k];
    root.style.setProperty(k, Math.min(hi, Math.max(lo, v)) + 'px');
  };
  Object.entries(saved).forEach(([k, v]) => lim[k] && apply(k, v));
  const store = (k) => {
    saved[k] = parseFloat(root.style.getPropertyValue(k));
    try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch (_) {}
  };
  // host, orientation, css var, drag direction
  const defs = [
    ['toolbox', 'v', '--tbw', 1, 'right:-3px', 176],
    ['right', 'v', '--rtw', -1, 'left:-3px', 300],
    ['footer', 'h', '--fth', -1, 'top:-3px', 112]
  ];
  const mk = (host, o, key, dir, pos, def, size) => {
    const h = document.createElement('div');
    h.className = 'split ' + o;
    h.style.cssText = pos;
    h.title = 'Drag to resize (Double-click to reset)';
    h.ondblclick = () => { apply(key, def); store(key); };
    h.onpointerdown = (e) => {
      e.preventDefault();
      h.setPointerCapture(e.pointerId);
      h.classList.add('drag');
      const start = o === 'v' ? e.clientX : e.clientY;
      const base = size();
      h.onpointermove = (m) => {
        const d = (o === 'v' ? m.clientX : m.clientY) - start;
        apply(key, base + d * dir);
      };
      h.onpointerup = () => { h.classList.remove('drag'); h.onpointermove = h.onpointerup = null; store(key); };
    };
    host.append(h);
  };
  const el = (id) => (id === 'footer' ? document.querySelector('footer > section') : $(id));
  const sizeOf = { '--tbw': () => $('toolbox').offsetWidth, '--rtw': () => $('right').offsetWidth, '--fth': () => document.querySelector('footer').offsetHeight };
  defs.forEach(([id, o, key, dir, pos, def]) => mk(el(id), o, key, dir, pos, def, sizeOf[key]));
  // Explorer / Properties divider
  const props = $('right').children[1];
  mk(props, 'h', '--exr', 1, 'top:-3px', 220, () => $('right').children[0].offsetHeight);

  // collapsible panels
  document.querySelectorAll('h3[data-collapse]').forEach((h) => {
    h.onclick = () => h.closest('section').classList.toggle('min');
  });
})();

/* =========================================================================
 * GAME MENU, GAME SETTINGS, AUDIO & EFFECTS (Play Mode)
 * ========================================================================= */
let menuOpen = false;
let menuToggledAt = 0;
let selfUnlock = false;

function unlockPointer() {
  if (document.pointerLockElement === R.domElement) {
    selfUnlock = true;
    try {
      document.exitPointerLock?.();
    } catch (_) {}
  }
}

// WebAudio: Master / SFX
const Snd = (() => {
  let ctx = null;
  let master, sfxBus;
  const ensure = () => {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      sfxBus = ctx.createGain();
      sfxBus.connect(master);
      master.connect(ctx.destination);
    }
    if (ctx.state === 'suspended') ctx.resume();
    apply();
    return true;
  };
  const apply = () => {
    if (!ctx) return;
    master.gain.value = settings.volMaster;
    sfxBus.gain.value = settings.volSfx;
  };
  const blip = (f0, f1, dur, type = 'sine', vol = 0.4) => {
    if (!ensure()) return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g);
    g.connect(sfxBus);
    o.start(t);
    o.stop(t + dur + 0.02);
  };
  return {
    apply,
    // Mute UI / ESC menu sounds as requested
    click: () => {},
    reset: () => {}
  };
})();

// Apply graphics / UI / audio settings immediately
function applyGraphics() {
  R.setPixelRatio([0.6, 1, Math.min(window.devicePixelRatio || 1, 2)][settings.gfxQuality] ?? 1);
  if (view.clientWidth > 0) R.setSize(view.clientWidth, view.clientHeight);
  cam.far = settings.renderDist;
  cam.updateProjectionMatrix();
  const sq = settings.shadowQuality;
  sun.castShadow = sq > 0;
  const size = sq === 1 ? 1024 : 2048;
  if (sun.shadow.mapSize.x !== size) {
    sun.shadow.map?.dispose();
    sun.shadow.map = null;
    sun.shadow.mapSize.set(size, size);
  }
}
function applyAllSettings() {
  applyGraphics();
  Snd.apply();
  view.style.setProperty('--ui', settings.uiScale);
  if (playing) {
    playerCam.distance = settings.zoom;
    if (!settings.shiftLockEnabled && playerCam.shiftLock) playerCam.setShiftLock(false);
  }
  updatePlayerHud();
}
async function loadAccountSettings() {
  let data = null;
  try {
    data = await bridge().settings_get();
  } catch (_) {}
  settings = { ...DEFAULT_SETTINGS };
  for (const k of Object.keys(DEFAULT_SETTINGS)) {
    if (data && typeof data[k] === typeof DEFAULT_SETTINGS[k]) settings[k] = data[k];
  }
  applyAllSettings();
}

// ---------- Menu UI ----------
// Custom game menu icons
const GM_PIC = {
  resume: 'data:image/png;base64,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',
  settings: 'data:image/png;base64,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',
  help: 'data:image/png;base64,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',
  respawn: 'data:image/png;base64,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',
  logout: 'data:image/png;base64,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',
  video: 'data:image/png;base64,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',
  monitor: 'data:image/png;base64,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',
  audio: 'data:image/png;base64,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',
  Gui: 'data:image/png;base64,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',
  back: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAEEAAABgCAYAAABCBx/WAAAFVElEQVR42u2cy2tcVRjAvzOZpKklmvpobU0ptU1DFaKhghsVN4qKuhVdFBeW0qWouBB1YfQfUJGgG900ah9SQSi+tQ+rtj4WKT5bUQwURTSiYmbm56Lfka+3M/eeEQTP5/0g3JuZucPc3/ne59wjUksttdRSSy21dJGQ+w0AQUQa5l4QkU4IAfejBzSAgbL33WqCjvxACKGl/18oIlMiMqoacVxEDoUQAII7jbCjC6wHHgd+5Ew5CGwy0HwBAIaBh4CfzU23gUX9a+trn+hngwsQ0faBFcCr5uZbQKeLJizq8SZ7fS9p5gAghNBW298nIpMisqi/vezmOiKyNsX3NTME0BKRwbLL9NgQkbnCa1mbwEcFNS9KW03Dmsd+YDBbn2AArASOJgCw8ifwCrAm2+hgosD5wJEKAC09fgPcC1wPTBZyimwBXAB8WAEgvv62+ozTEqp+Msb/VCaoqfAw8F4igHeAEb1+EBjI8uYNgOgHZhMBvAuck5IH5AZgOhHAfm8Agp4/mgjgILDcC4CGKYmfqkiDWx4BDJhiaDYxDH4AnOcFQFOPo8BbiYnQ98C67AEUHOAU8HEigN+Bqz0AsM2QrcCvBVUvA3CLBwBx9IeAmZKcv+gDTgLXeAAQ7X858EZFBLAA5oEr7HfkDmAioRKM1R/Ap8DGrDVA437MAW5UtS6z/4557wCwIncAA+b8bmP3rYRewNPA0mwB6OjH9HdzoRla5QB/Ae7qFklyiv1Nc34/8EeCA4y+4TNgKo5+dk2QQuy/DHizyyiXATgQmyHAYO6x/wHgt4TRbxvT2AGclaX9F1LfK4H3+xx9gIdztn+r/tuN7S+WjL4Nfz8AtxUdaVYaoMcR4JnE0bfv7QLGsw9/wJip/FqJoz8P3N4tj8i1A/R6Ib2tGv2dwNpiFplzFLgqQf0xDZA7sx/9LkXQdlXzsgZIB3gOWJXb6Kf+yDJP3tbveSSEsCWEMK+zyZ0QQscDhDilPacgGj0AISI3AOeq+nfEi8R5Ac0Mj5b4hZgJ7o0Jlde1QpdowtOuWCLzhAuHWBIlbq3IEiOI+7JvjVVEiidLWmU2UbrDHQhj60uAQxX+oa3t8ms9goj+YY2uDunVOWqbtHmdOx9h/MNmXVDZ6QEiaskccJFHENE/3FzIGHuBOAas9wxiW+Lq0s+9msagHh+rqDAjiK+BCVcgCt3m2QoQ0TS+NCW2KxANYJmZb6hacHEMWJ1lnzEhdC4DXutj7dFSryBGjEa0KkC8DAx5BbFEm6spGrFXPx/cgdDzVBAvmRXpfkDoDQ2bBm0ViD3atwgeTWPUzFRVgdgFNL2BiHXGmOYHKc5yp0fTiCAuBr5KBPFibNF5BDGuqXMKiBfMdW4yy5hebwBOJILYDYx6BTFhmjJVIA6b55ncgdjYB4gT8dmmLFe1VIDYBHxbAaJl5jgvjxrh5dHffwLiJLDFVrCeQFwKfNHH848zrpIqEwZXJzwGaOc1nneVSxgQZ2sNkboOeoe51oVpxFqjqflBvNmqBaH7gFWeNCKCGAKeTVga/PdDorZ6ddGzNOf36NrnssgRTWPGaJIPEMbWJ/uoQLfaqOOx3jheAiJGjQXgOlc9y0Lk2KDzmr18RHSgC2aCxyWIMfMkTbvEP0z3YxZZkNJ9VZohhO9EZJuc2lelI2fulRLk9A1lcANBQbQUxB4ReVBObYqzaG4UBWA3lPGzeKxoGvq3u+APOqbaXOlmk6mS8BnnP6eBn4yPOGzKbb8b0EUQcWM5YExExkVkQUSOuN14ripqdEu9+/I3TuqNuLSY/40G1FJLLbXUUsu/L38BBdEXJc7GQOMAAAAASUVORK5CYII='
};
const gmIcon = (n) => (GM_PIC[n] ? `<img class="gm-pic" src="${GM_PIC[n]}" alt="">` : icon(n));

const GM = (() => {
  const root = $('gm');
  const panel = root.querySelector('.gm-panel');
  const body = root.querySelector('.gm-body');
  const title = root.querySelector('.gm-title');
  const back = root.querySelector('.gm-back');
  const note = root.querySelector('.gm-note');
  let noteTimer = 0;
  let cat = 'camera';

  const mk = (tag, cls = '', text = '') => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  };
  const flash = () => {
    note.textContent = 'Saved to your account';
    note.classList.add('on');
    clearTimeout(noteTimer);
    noteTimer = setTimeout(() => note.classList.remove('on'), 1400);
  };
  const change = (key, v) => {
    settings[key] = v;
    applyAllSettings();
    saveSettings();
    flash();
  };

  const row = (label, ctrl, wide) => {
    const r = mk('div', 'gm-row' + (wide ? ' wide' : ''));
    r.append(mk('span', 'gm-label', label), ctrl);
    return r;
  };
  const slider = (label, key, min, max, step, fmt) => {
    const wrap = mk('div', 'gm-slider');
    const val = mk('span', 'gm-val');
    const rg = document.createElement('input');
    rg.type = 'range';
    rg.min = min;
    rg.max = max;
    rg.step = step;
    rg.value = settings[key];
    const show = () => {
      val.textContent = fmt(settings[key]);
      rg.style.setProperty('--p', ((rg.value - min) / (max - min)) * 100 + '%');
    };
    rg.oninput = () => {
      settings[key] = Number(rg.value);
      show();
      applyAllSettings();
    };
    rg.onchange = () => {
      saveSettings();
      flash();
      rg.blur();
    };
    show();
    wrap.append(val, rg);
    return row(label, wrap, true);
  };
  const toggle = (label, key) => {
    const b = mk('button', 'gm-switch');
    b.type = 'button';
    b.setAttribute('role', 'switch');
    const sync = () => {
      b.classList.toggle('on', !!settings[key]);
      b.setAttribute('aria-checked', String(!!settings[key]));
    };
    b.onclick = () => {
      Snd.click();
      change(key, !settings[key]);
      sync();
    };
    sync();
    return row(label, b);
  };
  const seg = (label, key, opts) => {
    const w = mk('div', 'gm-seg');
    opts.forEach(([v, t]) => {
      const b = mk('button', '', t);
      b.type = 'button';
      b.classList.toggle('on', settings[key] === v);
      b.onclick = () => {
        Snd.click();
        change(key, v);
        w.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
      };
      w.append(b);
    });
    return row(label, w);
  };
  const pct = (v) => Math.round(v * 100) + '%';

  const CATS = [
    ['camera', 'Camera', 'video'],
    ['graphics', 'Graphics', 'monitor'],
    ['audio', 'Audio', 'audio'],
    ['interface', 'Interface', 'Gui']
  ];
  const PANES = {
    camera: () => [
      slider('Mouse Sensitivity', 'sensitivity', 0.05, 2, 0.05, (v) => 'Sensitivity: ' + v.toFixed(2)),
      slider('Camera Sensitivity', 'camSens', 0.2, 2, 0.05, (v) => v.toFixed(2) + 'x'),
      toggle('Camera Invert Y', 'invertY'),
      seg('Camera Mode', 'camMode', [['classic', 'Classic'], ['follow', 'Follow']]),
      slider('Camera Zoom', 'zoom', 3, 26, 0.5, (v) => v.toFixed(1))
    ],
    movement: () => {
      const keys = mk('div', 'gm-keys');
      [['W A S D', 'Move'], ['Space', 'Jump'], ['Shift', 'Shift Lock'], ['Esc', 'Menu'], ['Right-drag', 'Rotate camera'], ['Wheel', 'Zoom']].forEach(([k, t]) => {
        keys.append(mk('kbd', '', k), mk('span', '', t));
      });
      return [
        toggle('Shift Lock', 'shiftLockEnabled'),
        toggle('Start with Shift Lock on', 'shiftLockDefault'),
        slider('Walk Speed', 'walkSpeed', 0.5, 2, 0.05, (v) => v.toFixed(2) + 'x'),
        slider('Jump Power', 'jumpPower', 0.5, 1.6, 0.05, (v) => v.toFixed(2) + 'x'),
        toggle('Arrow keys move', 'arrowKeys'),
        keys
      ];
    },
    graphics: () => [
      seg('Graphics Quality', 'gfxQuality', [[0, 'Low'], [1, 'Medium'], [2, 'High']]),
      slider('Render Distance', 'renderDist', 150, 2000, 50, (v) => Math.round(v) + ' studs'),
      seg('Shadow Quality', 'shadowQuality', [[0, 'Off'], [1, 'Low'], [2, 'High']]),
      seg('Effects Quality', 'fxQuality', [[0, 'Off'], [1, 'Low'], [2, 'High']])
    ],
    audio: () => [
      slider('Master Volume', 'volMaster', 0, 1, 0.05, pct),
      slider('Sound Effects Volume', 'volSfx', 0, 1, 0.05, pct)
    ],
    interface: () => [
      slider('UI Scale', 'uiScale', 0.8, 1.4, 0.05, pct),
      toggle('HUD Visibility', 'hudVisible'),
      seg('HUD Position', 'hudPosition', [['top-left', 'Top L'], ['top-right', 'Top R'], ['bottom-left', 'Btm L'], ['bottom-right', 'Btm R']]),
      slider('HUD Size', 'hudScale', 0.7, 1.5, 0.05, pct)
    ]
  };

  const item = (ic, text, hot, fn, cls = '') => {
    const b = mk('button', 'gm-item ' + cls);
    b.type = 'button';
    b.innerHTML = gmIcon(ic);
    b.append(mk('span', 'gm-item-t', text));
    if (hot) b.append(mk('kbd', '', hot));
    b.onclick = () => {
      Snd.click();
      fn();
    };
    return b;
  };

  const showMain = () => {
    panel.className = 'gm-panel';
    back.hidden = true;
    title.textContent = 'Menu';
    body.replaceChildren(
      item('resume', 'Resume', 'Esc', () => closeMenu(), 'primary'),
      item('settings', 'Settings', '', () => showSettings()),
      item('help', 'Help', '', () => showHelp()),
      item('respawn', 'Reset Character', '', () => {
        Snd.reset();
        respawnPlayer();
        faceCamera();
        closeMenu();
      }),
      mk('div', 'gm-gap'),
      item('logout', 'Leave Game', '', () => {
        closeMenu(true);
        setPlay(false);
        goHome();
      }, 'danger')
    );
    body.firstChild.focus();
  };
  const showSettings = (c = cat) => {
    cat = c;
    panel.className = 'gm-panel wide';
    back.hidden = false;
    title.textContent = 'Settings';
    const rail = mk('div', 'gm-rail');
    CATS.forEach(([id, t, ic]) => {
      const b = mk('button', 'gm-cat' + (id === cat ? ' on' : ''));
      b.type = 'button';
      b.innerHTML = gmIcon(ic);
      b.append(mk('span', '', t));
      b.onclick = () => showSettings(id);
      rail.append(b);
    });
    const pane = mk('div', 'gm-pane');
    pane.append(...PANES[cat]());
    const reset = mk('button', 'gm-reset', 'Reset to defaults');
    reset.type = 'button';
    reset.onclick = () => {
      settings = { ...DEFAULT_SETTINGS };
      applyAllSettings();
      saveSettings();
      showSettings(cat);
      flash();
    };
    pane.append(reset);
    body.replaceChildren(rail, pane);
  };
  const showHelp = () => {
    panel.className = 'gm-panel';
    back.hidden = false;
    title.textContent = 'Help';
    const keys = mk('div', 'gm-keys');
    [['W A S D', 'Walk in any direction'], ['Space', 'Jump'], ['Shift', 'Toggle Shift Lock'], ['Right-drag', 'Rotate the camera'], ['Wheel', 'Zoom in and out'], ['Esc', 'Open or close this menu']].forEach(([k, t]) => keys.append(mk('kbd', '', k), mk('span', '', t)));
    body.replaceChildren(keys);
  };
  back.onclick = () => {
    Snd.click();
    showMain();
  };
  root.querySelector('.gm-scrim').onclick = () => closeMenu();
  return { showMain };
})();

function faceCamera() {
  const f = playerCam.getForwardXZ();
  avatar.rotation.y = Math.atan2(-f.z, f.x);
}

let gmCloseTimer = 0;
function openMenu() {
  if (!playing || menuOpen) return;
  menuOpen = true;
  menuToggledAt = performance.now();
  Input.clear();
  unlockPointer();
  Input.rightDrag = false;
  clearTimeout(gmCloseTimer);
  $('gm').classList.remove('closing');
  $('gm').hidden = false;
  $('gm-icon').classList.add('on');
  GM.showMain();
  Snd.click();
}
function closeMenu(silent = false) {
  if (!menuOpen) return;
  menuOpen = false;
  menuToggledAt = performance.now();
  if (silent) {
    $('gm').hidden = true;
  } else {
    $('gm').classList.add('closing');
    clearTimeout(gmCloseTimer);
    gmCloseTimer = setTimeout(() => {
      $('gm').hidden = true;
      $('gm').classList.remove('closing');
    }, 150);
  }
  $('gm-icon').classList.remove('on');
  document.activeElement?.blur?.();
  Input.clear();
  saveSettings();
  if (!silent) {
    Snd.click();
    if (playing && playerCam.shiftLock) {
      try {
        R.domElement.requestPointerLock?.();
      } catch (_) {}
    }
  }
}
function toggleMenu() {
  menuOpen ? closeMenu() : openMenu();
}
$('gm-icon').innerHTML = '<img src="data:image/png;base64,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" alt="">';
$('gm-icon').onclick = toggleMenu;
document.querySelector('.gm-back').setAttribute('title', 'Back');
document.querySelector('.gm-back').innerHTML = gmIcon('back');

document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement === R.domElement) return;
  if (selfUnlock) {
    selfUnlock = false;
    return;
  }
  // User pressed ESC while pointer locked: open Menu
  if (playing && !menuOpen && (playerCam.shiftLock || Input.rightDrag)) {
    Input.rightDrag = false;
    openMenu();
  }
});

addEventListener('keydown', (e) => {
  if (!playing || e.repeat) return;
  if (e.code === 'Escape') {
    e.preventDefault();
    if (performance.now() - menuToggledAt > 200) toggleMenu();
  }
}, true);

/* =========================================================================
 * LUA SCRIPT EDITOR (Tabs, Line Numbers, Templates, Tab Indent)
 * ========================================================================= */
const LUA_TEMPLATES = {
  leaderstats: `game.Players.PlayerAdded:Connect(function(player)
  local leaderstats = Instance.new("Folder")
  leaderstats.Name = "leaderstats"
  leaderstats.Parent = player

  local coins = Instance.new("IntValue")
  coins.Name = "Coins"
  coins.Value = 0
  coins.Parent = leaderstats

  local level = Instance.new("IntValue")
  level.Name = "Level"
  level.Value = 1
  level.Parent = leaderstats

  while true do
    task.wait(2)
    coins.Value = coins.Value + 10
    if coins.Value >= level.Value * 100 then
      level.Value = level.Value + 1
    end
  end
end)`,
  colorloop: `local part = Instance.new("Part")
part.Name = "NeonBlock"
part.Position = Vector3.new(0, 2, -6)
part.Size = Vector3.new(4, 2, 4)
part.Anchored = true
part.Parent = workspace

while true do
  part.BrickColor = BrickColor.Random()
  part.Orientation = part.Orientation + Vector3.new(0, 30, 0)
  task.wait(0.5)
end`,
  touched: `game.Players.PlayerAdded:Connect(function(player)
  local ls = Instance.new("Folder", player)
  ls.Name = "leaderstats"
  local coins = Instance.new("IntValue", ls)
  coins.Name = "Coins"
  coins.Value = 0

  local pad = Instance.new("Part", workspace)
  pad.Name = "CoinPad"
  pad.Position = Vector3.new(0, 0.5, -8)
  pad.Size = Vector3.new(4, 0.5, 4)
  pad.Color = Color3.fromRGB(255, 200, 0)
  pad.Anchored = true

  pad.Touched:Connect(function(hit)
    local hum = hit.Parent:FindFirstChild("Humanoid")
    if hum then
      coins.Value = coins.Value + 1
      print(player.Name .. " collected a coin! Total: " .. coins.Value)
    end
  end)
end)`,
  damage: `local trap = Instance.new("Part", workspace)
trap.Name = "LavaTrap"
trap.Position = Vector3.new(6, 0.5, -6)
trap.Size = Vector3.new(5, 0.4, 5)
trap.Color = Color3.fromRGB(239, 68, 68)
trap.Anchored = true

trap.Touched:Connect(function(hit)
  local hum = hit.Parent:FindFirstChild("Humanoid")
  if hum then
    hum:TakeDamage(20)
    print("Hit trap! Health: " .. hum.Health)
  end
end)`,
  speed: `game.Players.PlayerAdded:Connect(function(player)
  local char = player.Character
  local hum = char:FindFirstChild("Humanoid")
  if hum then
    hum.WalkSpeed = 24
    hum.JumpPower = 70
    print("WalkSpeed set to " .. hum.WalkSpeed)
  end
end)`,
  module: `local Utils = {}

function Utils.AddCoins(player, amount)
  local ls = player:FindFirstChild("leaderstats")
  if ls and ls:FindFirstChild("Coins") then
    ls.Coins.Value = ls.Coins.Value + (amount or 1)
  end
end

return Utils`
};

let openScriptIds = [];
let activeScriptId = null;
let activeViewportTab = 'game';

const LUA_KEYWORDS = new Set(['and','break','do','else','elseif','end','false','for','function','goto','if','in','local','nil','not','or','repeat','return','then','true','until','while']);
const LUA_BUILTINS = new Set(['game','workspace','script','Instance','Vector3','Vector2','CFrame','UDim2','Color3','BrickColor','task','Players','LocalPlayer','Character','Humanoid','HumanoidRootPart','Workspace','ReplicatedStorage','ServerScriptService','ServerStorage','StarterGui','StarterPlayer','Lighting','RunService','SoundService','Teams','print','warn','error','require','pairs','ipairs','tostring','tonumber','type','typeof','math','string','table','wait','spawn','tick']);
const LUA_SUGGESTIONS = [
  ['game:GetService("Players")', 'Service'],
  ['game:GetService("Workspace")', 'Service'],
  ['game:GetService("ReplicatedStorage")', 'Service'],
  ['game:GetService("RunService")', 'Service'],
  ['game.Players.PlayerAdded:Connect(function(player)\n  \nend)', 'Event'],
  ['game.Players.LocalPlayer', 'Player'],
  ['Instance.new("Part")', 'Constructor'],
  ['Instance.new("Folder")', 'Constructor'],
  ['Instance.new("IntValue")', 'Constructor'],
  ['Vector3.new(0, 5, 0)', 'Type'],
  ['Color3.fromRGB(255, 255, 255)', 'Type'],
  ['CFrame.new(0, 5, 0)', 'Type'],
  ['UDim2.fromScale(0.5, 0.5)', 'Type'],
  ['task.wait(1)', 'Task'],
  ['task.spawn(function()\n  \nend)', 'Task'],
  ['Humanoid', 'Component'],
  ['HumanoidRootPart', 'Part'],
  ['WalkSpeed', 'Property'],
  ['JumpPower', 'Property'],
  ['TakeDamage(10)', 'Method'],
  ['FindFirstChild("Humanoid")', 'Method'],
  ['WaitForChild("leaderstats")', 'Method'],
  ['Touched:Connect(function(hit)\n  \nend)', 'Event'],
  ['require(game.ReplicatedStorage.ModuleScript)', 'Module']
];

function escHtml(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function highlightLua(code) {
  const re = /(--\[\[[\s\S]*?\]\]|--[^\n]*|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|\b\d+(?:\.\d+)?\b|\b[A-Za-z_][A-Za-z0-9_]*\b)/g;
  let out = '';
  let last = 0;
  let m;
  while ((m = re.exec(code)) !== null) {
    if (m.index > last) out += escHtml(code.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('--')) out += `<span class="hl-com">${escHtml(tok)}</span>`;
    else if (tok.startsWith('"') || tok.startsWith("'")) out += `<span class="hl-str">${escHtml(tok)}</span>`;
    else if (/^\d/.test(tok)) out += `<span class="hl-num">${escHtml(tok)}</span>`;
    else if (LUA_KEYWORDS.has(tok)) out += `<span class="hl-kw">${escHtml(tok)}</span>`;
    else if (LUA_BUILTINS.has(tok)) out += `<span class="hl-bi">${escHtml(tok)}</span>`;
    else out += escHtml(tok);
    last = re.lastIndex;
  }
  if (last < code.length) out += escHtml(code.slice(last));
  return out + (code.endsWith('\n') ? ' ' : '');
}

let diagTimer = null;
function checkLuaSyntax(code) {
  const diagEl = $('se-diag');
  if (!diagEl) return;
  clearTimeout(diagTimer);
  diagTimer = setTimeout(() => {
    if (!window.fengari) {
      diagEl.className = 'se-diag ok';
      diagEl.textContent = 'Lua Ready';
      return;
    }
    try {
      const luaSrc = window.__onxTranspileLuau ? window.__onxTranspileLuau(code || '') : (code || '');
      window.fengari.load(luaSrc);
      diagEl.className = 'se-diag ok';
      diagEl.textContent = '✓ Syntax OK';
    } catch (err) {
      diagEl.className = 'se-diag err';
      diagEl.textContent = String(err.message || err).replace(/^\[string "\?"\]:/, 'Line ');
    }
  }, 200);
}

function syncEditorVisuals() {
  const codeEl = $('se-code');
  const linesEl = $('se-lines');
  const hlEl = $('se-hl');
  if (!codeEl || !linesEl) return;
  const val = codeEl.value || '';
  const count = val.split('\n').length;
  let out = '';
  for (let i = 1; i <= count; i++) out += i + '\n';
  linesEl.textContent = out;
  if (hlEl) hlEl.innerHTML = highlightLua(val);
  linesEl.scrollTop = codeEl.scrollTop;
  if (hlEl) { hlEl.scrollTop = codeEl.scrollTop; hlEl.scrollLeft = codeEl.scrollLeft; }
  checkLuaSyntax(val);
}

let acIdx = 0;
let acMatches = [];
function hideAutocomplete() {
  if ($('se-ac')) $('se-ac').hidden = true;
  acMatches = [];
}
function applyAutocomplete(idx) {
  const ta = $('se-code');
  const item = acMatches[idx];
  if (!ta || !item) return;
  const pos = ta.selectionStart;
  const before = ta.value.slice(0, pos);
  const wordMatch = before.match(/[A-Za-z0-9_.:]+$/);
  const start = wordMatch ? pos - wordMatch[0].length : pos;
  ta.value = ta.value.slice(0, start) + item[0] + ta.value.slice(pos);
  ta.selectionStart = ta.selectionEnd = start + item[0].length;
  const o = objs.find((x) => x.id === activeScriptId);
  if (o) o.source = ta.value;
  hideAutocomplete();
  syncEditorVisuals();
  ta.focus();
}
function getDynamicSuggestions() {
  const extra = [
    ['game:GetService("TweenService")', 'Service'],
    ['game:GetService("UserInputService")', 'Service'],
    ['game:GetService("CollectionService")', 'Service'],
    ['game:GetService("Debris")', 'Service'],
    ['game:GetService("HttpService")', 'Service'],
    ['TweenInfo.new(1, Enum.EasingStyle.Quad, Enum.EasingDirection.Out)', 'Type'],
    ['Enum.HumanoidStateType.Running', 'Enum'],
    ['Enum.KeyCode.E', 'Enum'],
    ['Enum.Material.Neon', 'Enum'],
    ['task.defer(function()\n  \nend)', 'Task'],
    ['GetDescendants()', 'Method'],
    ['GetPropertyChangedSignal("Value")', 'Method']
  ];
  for (const o of objs) {
    if (o.name && /^[A-Za-z_][A-Za-z0-9_]*$/.test(o.name)) {
      extra.push([`workspace:WaitForChild("${o.name}")`, o.type || 'Object']);
    }
  }
  return [...LUA_SUGGESTIONS, ...extra];
}
function updateAutocomplete() {
  const ta = $('se-code');
  const ac = $('se-ac');
  if (!ta || !ac) return;
  const pos = ta.selectionStart;
  const before = ta.value.slice(0, pos);
  const m = before.match(/([A-Za-z_][A-Za-z0-9_.:]{1,})$/);
  if (!m) return hideAutocomplete();
  const q = m[1].toLowerCase();
  acMatches = getDynamicSuggestions().filter(([txt]) => txt.toLowerCase().includes(q)).slice(0, 8);
  if (!acMatches.length) return hideAutocomplete();
  acIdx = 0;
  ac.replaceChildren();
  acMatches.forEach(([txt, kind], i) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'se-ac-item' + (i === 0 ? ' on' : '');
    const sp = document.createElement('span');
    sp.textContent = txt.split('\n')[0];
    const sm = document.createElement('small');
    sm.textContent = kind;
    b.append(sp, sm);
    b.onmousedown = (e) => { e.preventDefault(); applyAutocomplete(i); };
    ac.append(b);
  });
  const linesBefore = before.split('\n');
  const top = Math.min(ta.clientHeight - 120, Math.max(24, linesBefore.length * 20 - ta.scrollTop + 12));
  const left = Math.min(ta.clientWidth - 220, Math.max(54, linesBefore[linesBefore.length - 1].length * 7.8 + 56));
  ac.style.top = top + 'px';
  ac.style.left = left + 'px';
  ac.hidden = false;
}

function switchViewportTab(tabId) {
  activeViewportTab = tabId || 'game';
  const gameBtn = document.querySelector('[data-vp="game"]');
  const ed = $('script-editor');
  if (activeViewportTab === 'game') {
    if (gameBtn) gameBtn.classList.add('on');
    if (ed) ed.hidden = true;
    hideAutocomplete();
    renderScriptTabs();
  } else {
    if (gameBtn) gameBtn.classList.remove('on');
    openScriptEditor(activeViewportTab);
  }
}

document.querySelector('[data-vp="game"]')?.addEventListener('click', () => switchViewportTab('game'));
$('vp-max')?.addEventListener('click', () => document.body.classList.toggle('vp-max'));
document.querySelectorAll('[data-hide-panel]').forEach((b) => {
  b.onclick = (e) => {
    e.stopPropagation();
    const target = b.dataset.hidePanel;
    const el = document.querySelector(target === 'footer' ? 'footer' : '#' + target);
    if (el) el.hidden = true;
  };
});
document.querySelectorAll('.out-filter[data-of]').forEach((b) => {
  b.onclick = () => {
    outputFilter = b.dataset.of;
    document.querySelectorAll('.out-filter[data-of]').forEach((x) => x.classList.toggle('on', x === b));
    document.querySelectorAll('#out .out-line').forEach((line) => {
      line.hidden = outputFilter !== 'all' && line.dataset.kind !== outputFilter;
    });
  };
});
$('out-clear')?.addEventListener('click', () => $('out')?.replaceChildren());

function renderScriptTabs() {
  const tabsEl = $('se-tabs');
  if (!tabsEl) return;
  tabsEl.replaceChildren();
  openScriptIds = openScriptIds.filter((id) => objs.some((o) => o.id === id));
  for (const id of openScriptIds) {
    const o = objs.find((x) => x.id === id);
    if (!o) continue;
    const tabBtn = document.createElement('button');
    tabBtn.type = 'button';
    tabBtn.className = 'vp-tab' + (activeViewportTab === id ? ' on' : '');
    tabBtn.innerHTML = renderClassIcon(o.type);
    const lbl = document.createElement('span');
    lbl.textContent = o.name;
    const closeX = document.createElement('span');
    closeX.className = 'vp-tab-x';
    closeX.textContent = '×';
    closeX.onclick = (e) => {
      e.stopPropagation();
      openScriptIds = openScriptIds.filter((x) => x !== id);
      if (activeViewportTab === id) {
        const nextId = openScriptIds[openScriptIds.length - 1] || 'game';
        switchViewportTab(nextId);
      } else {
        renderScriptTabs();
      }
    };
    tabBtn.append(lbl, closeX);
    tabBtn.onclick = () => switchViewportTab(id);
    tabsEl.append(tabBtn);
  }
}

function openScriptEditor(id) {
  const o = objs.find((x) => x.id === id);
  if (!o) return;
  if (!openScriptIds.includes(id)) openScriptIds.push(id);
  activeScriptId = id;
  activeViewportTab = id;
  document.querySelector('[data-vp="game"]')?.classList.remove('on');
  const ed = $('script-editor');
  const codeEl = $('se-code');
  if (!ed || !codeEl) return;
  ed.hidden = false;
  codeEl.value = o.source ?? 'print("Hello world!")\n';
  syncEditorVisuals();
  renderScriptTabs();
  codeEl.focus();
}

function closeScriptEditor() {
  switchViewportTab('game');
}

$('se-code')?.addEventListener('input', () => {
  const o = objs.find((x) => x.id === activeScriptId);
  if (o) o.source = $('se-code').value;
  syncEditorVisuals();
  updateAutocomplete();
});

$('se-code')?.addEventListener('scroll', () => {
  const ta = $('se-code');
  if ($('se-lines')) $('se-lines').scrollTop = ta.scrollTop;
  if ($('se-hl')) { $('se-hl').scrollTop = ta.scrollTop; $('se-hl').scrollLeft = ta.scrollLeft; }
});

function openFindBar() {
  const bar = $('se-find-bar');
  if (!bar) return;
  bar.hidden = false;
  $('se-find-in')?.focus();
  $('se-find-in')?.select();
}
$('se-find-btn')?.addEventListener('click', openFindBar);
$('se-find-close')?.addEventListener('click', () => { if ($('se-find-bar')) $('se-find-bar').hidden = true; $('se-code')?.focus(); });
$('se-find-next')?.addEventListener('click', () => {
  const ta = $('se-code');
  const q = $('se-find-in')?.value || '';
  if (!ta || !q) return;
  const val = ta.value;
  const from = ta.selectionEnd;
  let idx = val.indexOf(q, from);
  if (idx === -1) idx = val.indexOf(q, 0);
  if (idx !== -1) {
    ta.focus();
    ta.setSelectionRange(idx, idx + q.length);
  }
  const cnt = q ? (val.split(q).length - 1) : 0;
  if ($('se-find-count')) $('se-find-count').textContent = cnt ? `${cnt} found` : 'No matches';
});
$('se-rep-one')?.addEventListener('click', () => {
  const ta = $('se-code');
  const q = $('se-find-in')?.value || '';
  const r = $('se-rep-in')?.value ?? '';
  if (!ta || !q) return;
  if (ta.value.slice(ta.selectionStart, ta.selectionEnd) === q) {
    const s = ta.selectionStart;
    ta.value = ta.value.slice(0, s) + r + ta.value.slice(ta.selectionEnd);
    ta.setSelectionRange(s + r.length, s + r.length);
    const o = objs.find((x) => x.id === activeScriptId);
    if (o) o.source = ta.value;
    syncEditorVisuals();
  }
  $('se-find-next')?.click();
});
$('se-rep-all')?.addEventListener('click', () => {
  const ta = $('se-code');
  const q = $('se-find-in')?.value || '';
  const r = $('se-rep-in')?.value ?? '';
  if (!ta || !q) return;
  const cnt = ta.value.split(q).length - 1;
  if (cnt > 0) {
    ta.value = ta.value.split(q).join(r);
    const o = objs.find((x) => x.id === activeScriptId);
    if (o) o.source = ta.value;
    syncEditorVisuals();
  }
  if ($('se-find-count')) $('se-find-count').textContent = `Replaced ${cnt}`;
});

const PAIRS = { '(': ')', '[': ']', '{': '}', '"': '"', "'": "'" };
$('se-code')?.addEventListener('keydown', (e) => {
  const ta = $('se-code');
  if (e.ctrlKey && e.code === 'KeyF') {
    e.preventDefault();
    openFindBar();
    return;
  }
  const ac = $('se-ac');
  if (ac && !ac.hidden && acMatches.length) {
    if (e.key === 'ArrowDown') { e.preventDefault(); acIdx = (acIdx + 1) % acMatches.length; [...ac.children].forEach((c, i) => c.classList.toggle('on', i === acIdx)); return; }
    if (e.key === 'ArrowUp') { e.preventDefault(); acIdx = (acIdx - 1 + acMatches.length) % acMatches.length; [...ac.children].forEach((c, i) => c.classList.toggle('on', i === acIdx)); return; }
    if (e.key === 'Tab' || e.key === 'Enter') { e.preventDefault(); applyAutocomplete(acIdx); return; }
    if (e.key === 'Escape') { e.preventDefault(); hideAutocomplete(); return; }
  }
  if (e.key === 'Tab') {
    e.preventDefault();
    const start = ta.selectionStart, end = ta.selectionEnd;
    ta.value = ta.value.substring(0, start) + '  ' + ta.value.substring(end);
    ta.selectionStart = ta.selectionEnd = start + 2;
    const o = objs.find((x) => x.id === activeScriptId);
    if (o) o.source = ta.value;
    syncEditorVisuals();
    return;
  }
  if (e.key === 'Enter') {
    e.preventDefault();
    const pos = ta.selectionStart;
    const before = ta.value.slice(0, pos);
    const curLine = before.split('\n').pop() || '';
    const indentMatch = curLine.match(/^(\s*)/);
    let indent = indentMatch ? indentMatch[1] : '';
    const trimmed = curLine.trim();
    if (/\b(then|do|else|repeat)$/.test(trimmed) || (/\bfunction\b.*\)$/.test(trimmed) && !/\bend\b/.test(trimmed))) {
      indent += '  ';
    }
    const insert = '\n' + indent;
    ta.value = before + insert + ta.value.slice(ta.selectionEnd);
    ta.selectionStart = ta.selectionEnd = pos + insert.length;
    const o = objs.find((x) => x.id === activeScriptId);
    if (o) o.source = ta.value;
    syncEditorVisuals();
    return;
  }
  if (PAIRS[e.key] && ta.selectionStart === ta.selectionEnd) {
    const pos = ta.selectionStart;
    const next = ta.value[pos] || '';
    if (!next || /[\s)\]}.,;:]/.test(next)) {
      e.preventDefault();
      const close = PAIRS[e.key];
      ta.value = ta.value.slice(0, pos) + e.key + close + ta.value.slice(pos);
      ta.selectionStart = ta.selectionEnd = pos + 1;
      const o = objs.find((x) => x.id === activeScriptId);
      if (o) o.source = ta.value;
      syncEditorVisuals();
      return;
    }
  }
  if (e.key === 'Backspace' && ta.selectionStart === ta.selectionEnd && ta.selectionStart > 0) {
    const pos = ta.selectionStart;
    const prev = ta.value[pos - 1], next = ta.value[pos];
    if (PAIRS[prev] === next) {
      e.preventDefault();
      ta.value = ta.value.slice(0, pos - 1) + ta.value.slice(pos + 1);
      ta.selectionStart = ta.selectionEnd = pos - 1;
      const o = objs.find((x) => x.id === activeScriptId);
      if (o) o.source = ta.value;
      syncEditorVisuals();
      return;
    }
  }
});

$('se-tpl')?.addEventListener('change', (e) => {
  const key = e.target.value;
  if (!key || !LUA_TEMPLATES[key]) return;
  const o = objs.find((x) => x.id === activeScriptId);
  if (o) {
    o.source = LUA_TEMPLATES[key];
    $('se-code').value = o.source;
    syncEditorVisuals();
    commit();
  }
  e.target.value = '';
});

$('se-save')?.addEventListener('click', () => {
  const o = objs.find((x) => x.id === activeScriptId);
  if (o) {
    o.source = $('se-code').value;
    commit();
    log(`Saved script ${o.name}`);
  }
});

$('se-close')?.addEventListener('click', () => switchViewportTab('game'));

/* =========================================================================
 * ASSET MANAGER: TEXTURE & IMAGE UPLOAD + ID SYSTEM
 * ========================================================================= */
const ASSET_STORAGE_KEY = 'onxo.assets.v1';
const assetMap = new Map();
const threeTexCache = new Map();

function loadStoredAssets() {
  try {
    const raw = localStorage.getItem(ASSET_STORAGE_KEY);
    if (!raw) return;
    const list = JSON.parse(raw);
    if (Array.isArray(list)) {
      for (const a of list) {
        if (a && a.id && a.dataUrl) assetMap.set(String(a.id), a);
      }
    }
  } catch (_) {}
}

function persistAssets() {
  try {
    localStorage.setItem(ASSET_STORAGE_KEY, JSON.stringify([...assetMap.values()]));
  } catch (e) {
    log('Warning: Browser storage is full. Could not save more assets to localStorage.');
  }
}

function exportAllAssets() {
  return [...assetMap.values()];
}

function importAssetsList(list) {
  if (!Array.isArray(list)) return 0;
  let added = 0;
  for (const a of list) {
    if (a && a.id && a.dataUrl && !assetMap.has(String(a.id))) {
      assetMap.set(String(a.id), {
        id: String(a.id),
        name: String(a.name || 'Asset_' + a.id),
        kind: a.kind === 'Image' ? 'Image' : 'Texture',
        dataUrl: a.dataUrl,
        owner: String(a.owner || 'Shared'),
        createdAt: a.createdAt || Date.now()
      });
      added++;
    }
  }
  if (added > 0) persistAssets();
  return added;
}

function generateAssetId() {
  let id;
  do {
    id = String(Math.floor(10000000 + Math.random() * 89999999));
  } while (assetMap.has(id));
  return id;
}

function extractAssetId(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  const m = s.match(/^(?:onxoasset|rbxassetid):\/\/(\d+)$/i);
  if (m) return m[1];
  if (/^\d+$/.test(s)) return s;
  return '';
}

function resolveAssetUrl(raw) {
  if (!raw) return '';
  const s = String(raw).trim();
  if (/^(?:https?:|data:image\/|blob:)/i.test(s)) return s;
  const id = extractAssetId(s);
  if (id && assetMap.has(id)) {
    return assetMap.get(id).dataUrl;
  }
  return s;
}

function getThreeTexture(raw) {
  const url = resolveAssetUrl(raw);
  if (!url) return null;
  if (threeTexCache.has(url)) return threeTexCache.get(url);
  const loader = new T.TextureLoader();
  const tex = loader.load(url, () => {
    if (typeof R !== 'undefined' && typeof scene !== 'undefined' && typeof cam !== 'undefined') {
      R.render(scene, cam);
    }
  });
  tex.wrapS = T.RepeatWrapping;
  tex.wrapT = T.RepeatWrapping;
  tex.colorSpace = T.SRGBColorSpace;
  threeTexCache.set(url, tex);
  return tex;
}

let _spawnDecalTex = null;
function getSpawnDecalTexture() {
  if (_spawnDecalTex) return _spawnDecalTex;
  const cv = document.createElement('canvas');
  cv.width = 256;
  cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#c9cdd4';
  c.fillRect(0, 0, 256, 256);
  // Subtle border
  c.strokeStyle = '#9aa1ad';
  c.lineWidth = 8;
  c.strokeRect(4, 4, 248, 248);
  // Classic Roblox SpawnLocation white circle + 8-point starburst
  c.save();
  c.translate(128, 128);
  c.strokeStyle = '#ffffff';
  c.lineWidth = 14;
  c.beginPath();
  c.arc(0, 0, 74, 0, Math.PI * 2);
  c.stroke();
  c.fillStyle = '#ffffff';
  for (let i = 0; i < 4; i++) {
    c.save();
    c.rotate((i * Math.PI) / 2);
    c.beginPath();
    c.moveTo(0, -96);
    c.lineTo(14, -22);
    c.lineTo(-14, -22);
    c.closePath();
    c.fill();
    c.restore();
  }
  c.beginPath();
  c.arc(0, 0, 26, 0, Math.PI * 2);
  c.fill();
  c.restore();
  _spawnDecalTex = new T.CanvasTexture(cv);
  _spawnDecalTex.colorSpace = T.SRGBColorSpace;
  _spawnDecalTex.needsUpdate = true;
  return _spawnDecalTex;
}

window.__onxAssets = {
  resolve: resolveAssetUrl,
  getThreeTexture,
  getSpawnDecalTexture,
  extractId: extractAssetId,
  get: (raw) => {
    const id = extractAssetId(raw);
    return id ? assetMap.get(id) || null : null;
  },
  list: () => [...assetMap.values()],
  add: (name, kind, dataUrl) => {
    const id = generateAssetId();
    const acct = $('me')?.textContent?.trim() || 'Player';
    const item = {
      id,
      name: (name || 'Untitled').trim(),
      kind: kind === 'Image' ? 'Image' : 'Texture',
      dataUrl,
      owner: acct,
      createdAt: Date.now()
    };
    assetMap.set(id, item);
    persistAssets();
    return item;
  }
};

loadStoredAssets();

function ensureAssetModalStyle() {
  if (document.getElementById('onxo-asset-style')) return;
  const st = document.createElement('style');
  st.id = 'onxo-asset-style';
  st.textContent = `
    #onxo-asset-backdrop {
      position: fixed; inset: 0; z-index: 9999;
      background: rgba(8, 12, 20, 0.72); backdrop-filter: blur(4px);
      display: flex; align-items: center; justify-content: center;
      font-family: 'Segoe UI', Tahoma, sans-serif; color: #e2e8f0;
    }
    #onxo-asset-backdrop[hidden] { display: none; }
    .onx-am-box {
      width: min(760px, 94vw); max-height: 88vh;
      background: #131b2b; border: 1px solid #2b3b55; border-radius: 10px;
      box-shadow: 0 20px 50px rgba(0,0,0,0.6); display: flex; flex-direction: column; overflow: hidden;
    }
    .onx-am-head {
      display: flex; align-items: center; justify-content: space-between;
      padding: 12px 16px; background: #0f1623; border-bottom: 1px solid #233044;
    }
    .onx-am-head h3 { margin: 0; font-size: 15px; font-weight: 600; color: #f8fafc; }
    .onx-am-body { padding: 16px; overflow-y: auto; display: flex; flex-direction: column; gap: 14px; }
    .onx-am-upload {
      background: #1a2438; border: 1px solid #2b3b55; border-radius: 8px; padding: 12px;
      display: grid; grid-template-columns: 1fr 1fr auto; gap: 10px; align-items: end;
    }
    .onx-am-field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; color: #94a3b8; }
    .onx-am-field input, .onx-am-field select {
      background: #0d131f; border: 1px solid #334155; color: #f1f5f9;
      border-radius: 6px; padding: 7px 9px; font-size: 13px;
    }
    .onx-am-btn {
      background: #2374d9; color: #fff; border: none; border-radius: 6px;
      padding: 8px 14px; font-size: 13px; font-weight: 600; cursor: pointer;
    }
    .onx-am-btn:hover { background: #1d64be; }
    .onx-am-btn.sec { background: #263349; color: #e2e8f0; }
    .onx-am-btn.sec:hover { background: #334461; }
    .onx-am-btn.danger { background: #7f1d1d; color: #fecaca; }
    .onx-am-result {
      background: #0f291e; border: 1px solid #10b981; border-radius: 8px; padding: 12px 14px;
      display: flex; align-items: center; gap: 14px;
    }
    .onx-am-result img { width: 56px; height: 56px; object-fit: cover; border-radius: 6px; border: 1px solid #34d399; }
    .onx-am-result-info { flex: 1; font-size: 13px; line-height: 1.6; }
    .onx-am-result-info code {
      background: #064e3b; color: #6ee7b7; padding: 2px 6px; border-radius: 4px; font-family: Consolas, monospace;
    }
    .onx-am-grid {
      display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 10px;
    }
    .onx-am-card {
      background: #1a2438; border: 1px solid #2b3b55; border-radius: 8px; padding: 10px;
      display: flex; flex-direction: column; gap: 8px;
    }
    .onx-am-thumb {
      width: 100%; height: 105px; object-fit: cover; border-radius: 6px; background: #0d131f;
    }
    .onx-am-meta { font-size: 12px; color: #cbd5e1; line-height: 1.4; }
    .onx-am-meta b { color: #f8fafc; display: block; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .onx-am-actions { display: flex; gap: 6px; flex-wrap: wrap; }
    .onx-am-actions button { padding: 5px 8px; font-size: 11px; }
  `;
  document.head.appendChild(st);
}

function openAssetManager(opts = {}) {
  ensureAssetModalStyle();
  let backdrop = document.getElementById('onxo-asset-backdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'onxo-asset-backdrop';
    document.body.appendChild(backdrop);
  }
  backdrop.hidden = false;

  const box = document.createElement('div');
  box.className = 'onx-am-box';
  backdrop.replaceChildren(box);

  const headEl = document.createElement('div');
  headEl.className = 'onx-am-head';
  const titleEl = document.createElement('h3');
  titleEl.textContent = 'Texture & Image Assets (OnxO Asset ID)';
  const closeTop = document.createElement('button');
  closeTop.className = 'onx-am-btn sec';
  closeTop.textContent = 'Close';
  closeTop.onclick = () => { backdrop.hidden = true; };
  headEl.append(titleEl, closeTop);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'onx-am-body';

  // Upload form
  const upBox = document.createElement('div');
  upBox.className = 'onx-am-upload';

  const fileWrap = document.createElement('label');
  fileWrap.className = 'onx-am-field';
  fileWrap.style.gridColumn = '1 / -1';
  fileWrap.textContent = 'Choose Image File (PNG, JPG, WebP, GIF)';
  const fileInp = document.createElement('input');
  fileInp.type = 'file';
  fileInp.accept = 'image/*';
  fileWrap.append(fileInp);

  const nameWrap = document.createElement('label');
  nameWrap.className = 'onx-am-field';
  nameWrap.textContent = 'Asset Name';
  const nameInp = document.createElement('input');
  nameInp.type = 'text';
  nameInp.placeholder = 'e.g., BrickWall, GrassTop';
  nameWrap.append(nameInp);

  const kindWrap = document.createElement('label');
  kindWrap.className = 'onx-am-field';
  kindWrap.textContent = 'Asset Type';
  const kindSel = document.createElement('select');
  kindSel.add(new Option('Texture', 'Texture'));
  kindSel.add(new Option('Image', 'Image'));
  kindSel.value = opts.defaultKind === 'Image' ? 'Image' : 'Texture';
  kindWrap.append(kindSel);

  fileInp.onchange = () => {
    const f = fileInp.files?.[0];
    if (f && !nameInp.value.trim()) {
      nameInp.value = f.name.replace(/\.[^.]+$/, '');
    }
  };

  const upBtn = document.createElement('button');
  upBtn.className = 'onx-am-btn';
  upBtn.textContent = 'Upload';

  upBox.append(fileWrap, nameWrap, kindWrap, upBtn);

  const resultSlot = document.createElement('div');
  const listHeader = document.createElement('div');
  listHeader.style.cssText = 'display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;';
  const listTitle = document.createElement('div');
  listTitle.style.cssText = 'font-size:13px;font-weight:600;color:#cbd5e1;';
  listTitle.textContent = 'Saved Assets';

  const ioRow = document.createElement('div');
  ioRow.style.cssText = 'display:flex;gap:6px;';
  const exportBtn = document.createElement('button');
  exportBtn.className = 'onx-am-btn sec';
  exportBtn.style.cssText = 'padding:5px 10px;font-size:12px;';
  exportBtn.textContent = 'Export Pack (.json)';
  exportBtn.onclick = () => {
    const blob = new Blob([JSON.stringify(exportAllAssets(), null, 2)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'onxo_assets.json';
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const importInp = document.createElement('input');
  importInp.type = 'file';
  importInp.accept = '.json,application/json';
  importInp.hidden = true;
  importInp.onchange = () => {
    const f = importInp.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const arr = JSON.parse(String(reader.result || '[]'));
        const cnt = importAssetsList(arr);
        log(`Imported ${cnt} assets`);
        renderGrid();
      } catch (_) {
        alert('Invalid Asset Pack file');
      }
    };
    reader.readAsText(f);
  };
  const importBtn = document.createElement('button');
  importBtn.className = 'onx-am-btn sec';
  importBtn.style.cssText = 'padding:5px 10px;font-size:12px;';
  importBtn.textContent = 'Import Pack (.json)';
  importBtn.onclick = () => importInp.click();

  ioRow.append(exportBtn, importBtn, importInp);
  listHeader.append(listTitle, ioRow);

  const gridEl = document.createElement('div');
  gridEl.className = 'onx-am-grid';

  function showUploadResult(asset) {
    const res = document.createElement('div');
    res.className = 'onx-am-result';

    const img = document.createElement('img');
    img.src = asset.dataUrl;

    const info = document.createElement('div');
    info.className = 'onx-am-result-info';
    const fullId = 'onxoasset://' + asset.id;
    info.innerHTML = `
      <div><b>Name:</b> ${asset.name.replace(/[<>&]/g, '')}</div>
      <div><b>ID:</b> <code>${fullId}</code> <small style="color:#94a3b8">(or ${asset.id})</small></div>
      <div><b>Type:</b> ${asset.kind} &nbsp;|&nbsp; <small style="color:#94a3b8">Owner: ${asset.owner}</small></div>
    `;

    const btns = document.createElement('div');
    btns.style.cssText = 'display:flex;flex-direction:column;gap:6px;';
    const copyBtn = document.createElement('button');
    copyBtn.className = 'onx-am-btn';
    copyBtn.textContent = 'Copy';
    copyBtn.onclick = () => {
      navigator.clipboard?.writeText(fullId);
      copyBtn.textContent = 'Copied!';
      setTimeout(() => (copyBtn.textContent = 'Copy'), 1200);
    };
    const closeRes = document.createElement('button');
    closeRes.className = 'onx-am-btn sec';
    closeRes.textContent = 'Close';
    closeRes.onclick = () => {
      resultSlot.replaceChildren();
      backdrop.hidden = true;
    };
    btns.append(copyBtn, closeRes);

    res.append(img, info, btns);
    resultSlot.replaceChildren(res);
  }

  function renderGrid() {
    gridEl.replaceChildren();
    const list = [...assetMap.values()].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    listTitle.textContent = `Saved Assets (${list.length})`;
    if (!list.length) {
      const empty = document.createElement('div');
      empty.style.cssText = 'color:#64748b;font-size:13px;grid-column:1/-1;padding:12px 0;';
      empty.textContent = 'No uploaded textures or images yet — select a file above and click Upload.';
      gridEl.append(empty);
      return;
    }
    for (const a of list) {
      const card = document.createElement('div');
      card.className = 'onx-am-card';

      const thumb = document.createElement('img');
      thumb.className = 'onx-am-thumb';
      thumb.src = a.dataUrl;

      const fullId = 'onxoasset://' + a.id;
      const meta = document.createElement('div');
      meta.className = 'onx-am-meta';
      meta.innerHTML = `<b>${a.name.replace(/[<>&]/g, '')}</b>ID: ${a.id}<br>Type: ${a.kind} • by ${a.owner}`;

      const acts = document.createElement('div');
      acts.className = 'onx-am-actions';

      const cp = document.createElement('button');
      cp.className = 'onx-am-btn sec';
      cp.textContent = 'Copy ID';
      cp.onclick = () => {
        navigator.clipboard?.writeText(fullId);
        cp.textContent = 'Copied!';
        setTimeout(() => (cp.textContent = 'Copy ID'), 1000);
      };
      acts.append(cp);

      const selObj = cur();
      const selG = curGui();
      if (opts.onSelect) {
        const useBtn = document.createElement('button');
        useBtn.className = 'onx-am-btn';
        useBtn.textContent = 'Use';
        useBtn.onclick = () => {
          opts.onSelect(a);
          backdrop.hidden = true;
        };
        acts.append(useBtn);
      } else if ((selObj && GEO[selObj.type]) || (selG && selG.type === 'ImageLabel')) {
        const useBtn = document.createElement('button');
        useBtn.className = 'onx-am-btn';
        useBtn.textContent = 'Apply to Selection';
        useBtn.onclick = () => {
          if (selG && selG.type === 'ImageLabel') selG.image = fullId;
          else if (selObj && GEO[selObj.type]) selObj.textureId = fullId;
          commit();
          backdrop.hidden = true;
        };
        acts.append(useBtn);
      }

      const delBtn = document.createElement('button');
      delBtn.className = 'onx-am-btn danger';
      delBtn.textContent = 'Delete';
      delBtn.onclick = () => {
        assetMap.delete(a.id);
        persistAssets();
        renderGrid();
      };
      acts.append(delBtn);

      card.append(thumb, meta, acts);
      gridEl.append(card);
    }
  }

  upBtn.onclick = () => {
    const f = fileInp.files?.[0];
    if (!f) return alert('Please choose an image file before uploading.');
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const name = nameInp.value.trim() || f.name.replace(/\.[^.]+$/, '');
      const kind = kindSel.value;
      const asset = window.__onxAssets.add(name, kind, dataUrl);
      commit();
      showUploadResult(asset);
      renderGrid();
      if (opts.onSelect) opts.onSelect(asset);
      log(`Uploaded ${asset.kind} "${asset.name}" (ID: onxoasset://${asset.id})`);
    };
    reader.readAsDataURL(f);
  };

  bodyEl.append(upBox, resultSlot, listHeader, gridEl);
  box.append(headEl, bodyEl);
  backdrop.onclick = (e) => {
    if (e.target === backdrop) backdrop.hidden = true;
  };
  renderGrid();
}

/* =========================================================================
 * RIG BUILDER (Classic & My Character)
 * ========================================================================= */
function createRig(kind) {
  const cx = Math.round(editorCam.target.x);
  const cz = Math.round(editorCam.target.z);
  const isMyChar = kind === 'mychar';
  const rigModel = {
    id: crypto.randomUUID(),
    type: 'Model',
    name: 'Rig',
    rigStyle: isMyChar ? 'mychar' : 'classic',
    p: [cx, 0, cz],
    r: [0, 0, 0],
    s: [1, 1, 1],
    color: '#4d9be8',
    mat: 'Plastic',
    alpha: 0,
    visible: true,
    anchored: true,
    collide: true,
    parentId: null
  };

  const colors = isMyChar
    ? { head: '#c9c9c9', torso: '#c9c9c9', arm: '#c9c9c9', leg: '#c9c9c9' }
    : { head: '#f5cd30', torso: '#0d69ac', arm: '#f5cd30', leg: '#4b974b' };

  const mkPart = (name, p, s, color, alpha = 0, collide = true) => ({
    id: crypto.randomUUID(),
    type: 'Part',
    name,
    p: [cx + p[0], p[1], cz + p[2]],
    r: [0, 0, 0],
    s,
    color,
    mat: 'Plastic',
    alpha: isMyChar ? 1 : alpha,
    visible: !isMyChar,
    anchored: true,
    collide,
    parentId: rigModel.id
  });

  const parts = [
    mkPart('HumanoidRootPart', [0, 1.0, 0], [0.8, 0.8, 0.4], '#94a3b8', 1, false),
    mkPart('Torso', [0, 1.0, 0], [0.8, 0.8, 0.4], colors.torso, 0, true),
    mkPart('Head', [0, 1.64, 0], [0.48, 0.48, 0.48], colors.head, 0, true),
    mkPart('Left Arm', [-0.6, 1.0, 0], [0.4, 0.8, 0.4], colors.arm, 0, false),
    mkPart('Right Arm', [0.6, 1.0, 0], [0.4, 0.8, 0.4], colors.arm, 0, false),
    mkPart('Left Leg', [-0.2, 0.4, 0], [0.4, 0.8, 0.4], colors.leg, 0, false),
    mkPart('Right Leg', [0.2, 0.4, 0], [0.4, 0.8, 0.4], colors.leg, 0, false)
  ];

  const humanoid = {
    id: crypto.randomUUID(),
    type: 'Humanoid',
    name: 'Humanoid',
    p: [0, 0, 0],
    r: [0, 0, 0],
    s: [1, 1, 1],
    color: '#4d9be8',
    mat: 'Plastic',
    alpha: 0,
    visible: true,
    anchored: true,
    collide: false,
    health: 100,
    maxHealth: 100,
    walkSpeed: 16,
    jumpPower: 50,
    parentId: rigModel.id
  };

  objs.push(rigModel, ...parts, humanoid);
  collapsedNodes.delete('obj:' + rigModel.id);
  selectSingleObject(rigModel.id);
  commit();
  editorCam.focusObject(rigModel.id);
  const label = isMyChar ? ($('me')?.textContent?.trim() || 'My Character') : 'Classic';
  log(`Created Rig (${label}) named "${rigModel.name}"`);
}

function openRigBuilder() {
  ensureAssetModalStyle();
  let backdrop = document.getElementById('onxo-rig-backdrop');
  if (!backdrop) {
    backdrop = document.createElement('div');
    backdrop.id = 'onxo-rig-backdrop';
    backdrop.style.cssText = 'position:fixed;inset:0;z-index:9999;background:rgba(8,12,20,0.72);backdrop-filter:blur(4px);display:flex;align-items:center;justify-content:center;font-family:"Segoe UI",Tahoma,sans-serif;color:#e2e8f0;';
    document.body.appendChild(backdrop);
  }
  backdrop.hidden = false;

  const myName = $('me')?.textContent?.trim() || 'Player';
  const box = document.createElement('div');
  box.className = 'onx-am-box';
  box.style.width = 'min(480px, 92vw)';
  backdrop.replaceChildren(box);

  const headEl = document.createElement('div');
  headEl.className = 'onx-am-head';
  const titleEl = document.createElement('h3');
  titleEl.textContent = 'Rig';
  const closeBtn = document.createElement('button');
  closeBtn.className = 'onx-am-btn sec';
  closeBtn.textContent = 'Close';
  closeBtn.onclick = () => { backdrop.hidden = true; };
  headEl.append(titleEl, closeBtn);

  const bodyEl = document.createElement('div');
  bodyEl.className = 'onx-am-body';

  const grid = document.createElement('div');
  grid.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:12px;';

  const mkCard = (title, desc, badgeColor, onClick) => {
    const card = document.createElement('button');
    card.type = 'button';
    card.style.cssText = 'background:#1a2438;border:1px solid #2b3b55;border-radius:10px;padding:18px 14px;display:flex;flex-direction:column;align-items:center;gap:10px;cursor:pointer;color:#f8fafc;text-align:center;';
    card.onmouseenter = () => { card.style.borderColor = '#3b82f6'; card.style.background = '#212f48'; };
    card.onmouseleave = () => { card.style.borderColor = '#2b3b55'; card.style.background = '#1a2438'; };

    const preview = document.createElement('div');
    preview.style.cssText = `width:58px;height:58px;border-radius:12px;background:${badgeColor};display:flex;align-items:center;justify-content:center;`;
    preview.innerHTML = renderClassIcon('Character');
    const svg = preview.querySelector('svg');
    if (svg) svg.style.cssText = 'width:36px;height:36px;';

    const t = document.createElement('div');
    t.style.cssText = 'font-size:15px;font-weight:700;';
    t.textContent = title;

    const d = document.createElement('div');
    d.style.cssText = 'font-size:12px;color:#94a3b8;line-height:1.4;';
    d.textContent = desc;

    card.append(preview, t, d);
    card.onclick = () => {
      backdrop.hidden = true;
      onClick();
    };
    return card;
  };

  grid.append(
    mkCard('Classic', 'Default Starter Character (R6)', '#1e3a5f', () => createRig('classic')),
    mkCard('My Character', `Your Custom Avatar (${myName})`, '#1e463a', () => createRig('mychar'))
  );

  bodyEl.append(grid);
  box.append(headEl, bodyEl);
  backdrop.onclick = (e) => {
    if (e.target === backdrop) backdrop.hidden = true;
  };
}

/* =========================================================================
 * GAME SETTINGS & COLLABORATE MODAL
 * ========================================================================= */
function readImageAsDataUrl(file, maxW, maxH) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const scale = Math.min(1, maxW / img.width, maxH / img.height);
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const cv = document.createElement('canvas');
        cv.width = w;
        cv.height = h;
        const ctx = cv.getContext('2d');
        ctx.drawImage(img, 0, 0, w, h);
        resolve(cv.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

function openGameManagement(initialTab = 'game') {
  const dlg = document.createElement('dialog');
  dlg.className = 'gm-mgmt-dialog';

  const isOwner = !window.__onxProjectRole || window.__onxProjectRole === 'Owner';
  const isTester = window.__onxProjectRole === 'Tester';

  const draft = {
    name: (typeof currentName === 'string' && currentName) ? currentName : 'HOo',
    description: gameMeta.description || '',
    icon: gameMeta.icon || '',
    backgrounds: [...(gameMeta.backgrounds || [])],
    walkSpeed: Number.isFinite(gameMeta.walkSpeed) ? gameMeta.walkSpeed : 8.5,
    jumpPower: Number.isFinite(gameMeta.jumpPower) ? gameMeta.jumpPower : 12.5,
    maxHealth: Number.isFinite(gameMeta.maxHealth) ? gameMeta.maxHealth : 100,
    maxPlayers: Math.max(1, Math.min(100, Math.round(playersService.maxPlayers || 10))),
    collaborators: Array.isArray(gameMeta.collaborators) ? gameMeta.collaborators.map((c) => ({ account: c.account, role: c.role === 'Dev' ? 'Dev' : 'Tester' })) : []
  };

  let activeTab = initialTab;

  const head = document.createElement('div');
  head.className = 'gmm-head';
  const titleEl = document.createElement('h2');
  titleEl.textContent = 'Game Settings';
  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'gmm-close';
  closeBtn.textContent = '×';
  closeBtn.onclick = () => dlg.close();
  head.append(titleEl, closeBtn);

  const body = document.createElement('div');
  body.className = 'gmm-body';

  const nav = document.createElement('div');
  nav.className = 'gmm-nav';
  const pane = document.createElement('div');
  pane.className = 'gmm-pane';

  const TABS = [
    ['game', 'Basic Info'],
    ['player', 'Player'],
    ['server', 'Server'],
    ['collaborate', 'Collaborate']
  ];

  const navBtns = {};
  for (const [id, label] of TABS) {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.onclick = () => {
      activeTab = id;
      renderTab();
    };
    navBtns[id] = b;
    nav.append(b);
  }

  function pickImage(maxW, maxH, onPicked) {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = 'image/*';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      try {
        const url = await readImageAsDataUrl(f, maxW, maxH);
        onPicked(url);
      } catch (err) {
        alert(err.message);
      }
    };
    inp.click();
  }

  function renderTab() {
    for (const [id] of TABS) {
      navBtns[id].classList.toggle('on', id === activeTab);
    }
    pane.replaceChildren();

    if (activeTab === 'game') {
      const nameField = document.createElement('div');
      nameField.className = 'gmm-field';
      const nameLbl = document.createElement('label');
      nameLbl.className = 'gmm-label';
      nameLbl.textContent = 'Game Name';
      const nameInp = document.createElement('input');
      nameInp.className = 'gmm-input';
      nameInp.maxLength = 60;
      nameInp.value = draft.name;
      nameInp.placeholder = 'HOo';
      nameInp.oninput = () => { draft.name = nameInp.value; };
      nameField.append(nameLbl, nameInp);

      const descField = document.createElement('div');
      descField.className = 'gmm-field';
      const descLbl = document.createElement('label');
      descLbl.className = 'gmm-label';
      descLbl.textContent = 'Description';
      const descInp = document.createElement('textarea');
      descInp.className = 'gmm-textarea';
      descInp.maxLength = 2000;
      descInp.value = draft.description;
      descInp.placeholder = 'Tell players what your game is about...';
      descInp.oninput = () => { draft.description = descInp.value; };
      descField.append(descLbl, descInp);

      const iconField = document.createElement('div');
      iconField.className = 'gmm-field';
      const iconLbl = document.createElement('div');
      iconLbl.className = 'gmm-label';
      iconLbl.textContent = 'Game Icon';
      const iconRow = document.createElement('div');
      iconRow.className = 'gmm-icon-row';
      const iconBox = document.createElement('div');
      iconBox.className = 'gmm-icon-box';
      const iconImg = document.createElement('img');
      iconImg.src = draft.icon || 'logo.png';
      iconImg.alt = 'Game Icon';
      iconBox.append(iconImg);

      const iconBtns = document.createElement('div');
      iconBtns.style.cssText = 'display:flex;flex-direction:column;gap:8px;align-items:flex-start;';
      const iconImportBtn = document.createElement('button');
      iconImportBtn.type = 'button';
      iconImportBtn.className = 'gmm-btn';
      iconImportBtn.textContent = 'Import File';
      iconImportBtn.onclick = () => pickImage(512, 512, (url) => {
        draft.icon = url;
        iconImg.src = url;
        iconDelBtn.hidden = false;
      });
      const iconDelBtn = document.createElement('button');
      iconDelBtn.type = 'button';
      iconDelBtn.className = 'gmm-btn danger';
      iconDelBtn.textContent = 'Reset Default';
      iconDelBtn.hidden = !draft.icon;
      iconDelBtn.onclick = () => {
        draft.icon = '';
        iconImg.src = 'logo.png';
        iconDelBtn.hidden = true;
      };
      const iconHint = document.createElement('div');
      iconHint.className = 'gmm-sub';
      iconHint.textContent = 'Live preview shown on the left (1:1 square recommended).';
      iconBtns.append(iconImportBtn, iconDelBtn, iconHint);
      iconRow.append(iconBox, iconBtns);
      iconField.append(iconLbl, iconRow);

      const bgField = document.createElement('div');
      bgField.className = 'gmm-field';
      const bgLbl = document.createElement('div');
      bgLbl.className = 'gmm-label';
      bgLbl.textContent = 'Thumbnails & Backgrounds';
      const bgSub = document.createElement('div');
      bgSub.className = 'gmm-sub';
      bgSub.textContent = 'The first image is the main cover shown on the game page. Add up to 10 extra screenshots.';
      const bgGrid = document.createElement('div');
      bgGrid.className = 'gmm-bg-grid';

      const renderBgGrid = () => {
        bgGrid.replaceChildren();
        const mainCard = document.createElement('div');
        mainCard.className = 'gmm-bg-card primary-bg';
        if (draft.backgrounds[0]) {
          const im = document.createElement('img');
          im.src = draft.backgrounds[0];
          const tag = document.createElement('span');
          tag.className = 'gmm-bg-tag';
          tag.textContent = 'Main Cover';
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'gmm-bg-del';
          del.textContent = '×';
          del.title = 'Remove';
          del.onclick = () => {
            draft.backgrounds.splice(0, 1);
            renderBgGrid();
          };
          mainCard.style.cursor = 'pointer';
          im.onclick = () => pickImage(960, 540, (url) => { draft.backgrounds[0] = url; renderBgGrid(); });
          mainCard.append(im, tag, del);
        } else {
          mainCard.classList.add('gmm-bg-add');
          mainCard.innerHTML = '<b style="font-size:16px">+</b><span>Main Cover</span>';
          mainCard.onclick = () => pickImage(960, 540, (url) => { draft.backgrounds[0] = url; renderBgGrid(); });
        }
        bgGrid.append(mainCard);

        for (let i = 1; i < draft.backgrounds.length; i++) {
          const card = document.createElement('div');
          card.className = 'gmm-bg-card';
          const im = document.createElement('img');
          im.src = draft.backgrounds[i];
          const tag = document.createElement('span');
          tag.className = 'gmm-bg-tag';
          tag.textContent = `#${i}`;
          const del = document.createElement('button');
          del.type = 'button';
          del.className = 'gmm-bg-del';
          del.textContent = '×';
          del.onclick = () => {
            draft.backgrounds.splice(i, 1);
            renderBgGrid();
          };
          card.append(im, tag, del);
          bgGrid.append(card);
        }

        const secondaryCount = Math.max(0, draft.backgrounds.length - 1);
        if (secondaryCount < 10) {
          const addCard = document.createElement('button');
          addCard.type = 'button';
          addCard.className = 'gmm-bg-card gmm-bg-add';
          addCard.innerHTML = `<b style="font-size:18px">+</b><span>Add (${secondaryCount}/10)</span>`;
          addCard.onclick = () => pickImage(960, 540, (url) => {
            if (draft.backgrounds.length === 0) draft.backgrounds.push(url);
            else if (draft.backgrounds.length < 11) draft.backgrounds.push(url);
            renderBgGrid();
          });
          bgGrid.append(addCard);
        }
      };
      renderBgGrid();
      bgField.append(bgLbl, bgSub, bgGrid);

      const vidField = document.createElement('div');
      vidField.className = 'gmm-field';
      const vidLbl = document.createElement('div');
      vidLbl.className = 'gmm-label';
      vidLbl.textContent = 'Video Trailer';
      const vidBox = document.createElement('div');
      vidBox.className = 'gmm-video-box';
      const vidTxt = document.createElement('div');
      vidTxt.innerHTML = '<div style="color:var(--text);font-weight:600;margin-bottom:2px">1 video up to 7 minutes</div><div class="gmm-sub">Video thumbnails are not available yet.</div>';
      const vidBadge = document.createElement('span');
      vidBadge.className = 'gmm-badge-soon';
      vidBadge.textContent = 'Coming Soon';
      vidBox.append(vidTxt, vidBadge);
      vidField.append(vidLbl, vidBox);

      pane.append(nameField, descField, iconField, bgField, vidField);
    } else if (activeTab === 'player') {
      const rigField = document.createElement('div');
      rigField.className = 'gmm-field';
      rigField.innerHTML = '<div class="gmm-label">Character Rig</div><div class="gmm-sub">R6 only (uses each player\'s saved avatar automatically).</div>';

      const mkNum = (label, val, min, max, step, onChange) => {
        const f = document.createElement('div');
        f.className = 'gmm-field';
        const l = document.createElement('label');
        l.className = 'gmm-label';
        l.textContent = label;
        const inp = document.createElement('input');
        inp.type = 'number';
        inp.className = 'gmm-input';
        inp.min = String(min);
        inp.max = String(max);
        inp.step = String(step);
        inp.value = String(val);
        inp.oninput = () => onChange(parseFloat(inp.value) || val);
        f.append(l, inp);
        return f;
      };

      pane.append(
        rigField,
        mkNum('Walk Speed', draft.walkSpeed, 1, 100, 0.5, (v) => { draft.walkSpeed = v; }),
        mkNum('Jump Power', draft.jumpPower, 1, 100, 0.5, (v) => { draft.jumpPower = v; }),
        mkNum('Max Health', draft.maxHealth, 1, 10000, 10, (v) => { draft.maxHealth = v; })
      );
    } else if (activeTab === 'server') {
      const srvField = document.createElement('div');
      srvField.className = 'gmm-field';
      const srvLbl = document.createElement('label');
      srvLbl.className = 'gmm-label';
      srvLbl.textContent = 'Max Players per Server';
      const srvSub = document.createElement('div');
      srvSub.className = 'gmm-sub';
      srvSub.textContent = 'Default is 10 players. You can set between 1 and 100.';
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;gap:12px;';
      const range = document.createElement('input');
      range.type = 'range';
      range.min = '1';
      range.max = '100';
      range.value = String(draft.maxPlayers);
      range.style.flex = '1';
      const numInp = document.createElement('input');
      numInp.type = 'number';
      numInp.className = 'gmm-input';
      numInp.style.width = '90px';
      numInp.min = '1';
      numInp.max = '100';
      numInp.value = String(draft.maxPlayers);
      const syncMax = (v) => {
        const clamped = Math.max(1, Math.min(100, Math.round(Number(v) || 10)));
        draft.maxPlayers = clamped;
        range.value = String(clamped);
        numInp.value = String(clamped);
      };
      range.oninput = () => syncMax(range.value);
      numInp.onchange = () => syncMax(numInp.value);
      row.append(range, numInp);
      srvField.append(srvLbl, srvSub, row);
      pane.append(srvField);
    } else if (activeTab === 'collaborate') {
      const topInfo = document.createElement('div');
      topInfo.className = 'gmm-field';
      topInfo.innerHTML = `<div class="gmm-label">Team Create &amp; Permissions</div><div class="gmm-sub">Invite friends by username. <b>Dev</b> can edit and save this place. <b>Tester</b> can open and play-test only.</div>`;

      const ownerRow = document.createElement('div');
      ownerRow.style.cssText = 'display:flex;align-items:center;justify-content:space-between;padding:10px 12px;border:1px solid var(--border);border-radius:6px;background:var(--field);margin-bottom:14px;';
      const ownerName = document.createElement('span');
      ownerName.style.fontWeight = '600';
      ownerName.textContent = window.__onxProjectOwner || playersService.localPlayer?.name || 'Owner';
      const ownerTag = document.createElement('span');
      ownerTag.className = 'gmm-badge-soon';
      ownerTag.style.cssText = 'background:#17325c;color:#7cc0ff;border:1px solid #2d7be5;';
      ownerTag.textContent = 'Owner';
      ownerRow.append(ownerName, ownerTag);

      const listWrap = document.createElement('div');
      listWrap.style.cssText = 'display:grid;gap:8px;margin-top:12px;';

      const renderCollabs = () => {
        listWrap.replaceChildren();
        if (!draft.collaborators.length) {
          const empty = document.createElement('div');
          empty.className = 'gmm-sub';
          empty.textContent = 'No collaborators added yet.';
          listWrap.append(empty);
          return;
        }
        draft.collaborators.forEach((c, idx) => {
          const r = document.createElement('div');
          r.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px 12px;border:1px solid var(--border);border-radius:6px;background:var(--field);';
          const nm = document.createElement('span');
          nm.style.cssText = 'flex:1;font-weight:600;overflow:hidden;text-overflow:ellipsis;';
          nm.textContent = c.account;
          const selRole = document.createElement('select');
          selRole.className = 'gmm-input';
          selRole.style.width = '110px';
          selRole.disabled = !isOwner;
          selRole.innerHTML = '<option value="Dev">Dev</option><option value="Tester">Tester</option>';
          selRole.value = c.role === 'Dev' ? 'Dev' : 'Tester';
          selRole.onchange = () => { c.role = selRole.value; };
          r.append(nm, selRole);
          if (isOwner) {
            const rmBtn = document.createElement('button');
            rmBtn.type = 'button';
            rmBtn.className = 'gmm-btn danger';
            rmBtn.textContent = 'Remove';
            rmBtn.onclick = () => {
              draft.collaborators.splice(idx, 1);
              renderCollabs();
            };
            r.append(rmBtn);
          }
          listWrap.append(r);
        });
      };

      pane.append(topInfo, ownerRow);
      if (isOwner) {
        const addRow = document.createElement('div');
        addRow.style.cssText = 'display:flex;gap:8px;align-items:center;';
        const uInp = document.createElement('input');
        uInp.className = 'gmm-input';
        uInp.placeholder = 'Enter friend username...';
        uInp.maxLength = 32;
        const rSel = document.createElement('select');
        rSel.className = 'gmm-input';
        rSel.style.width = '110px';
        rSel.innerHTML = '<option value="Dev">Dev</option><option value="Tester">Tester</option>';
        const addCollab = (accName, roleVal) => {
          const acc = String(accName || '').trim().toLowerCase().replace(/^@/, '');
          if (!acc || acc.length < 3) return;
          const me = (playersService.localPlayer?.name || '').toLowerCase();
          if (acc === me) return alert('You are already the owner.');
          const existing = draft.collaborators.find((x) => x.account === acc);
          if (existing) existing.role = roleVal;
          else if (draft.collaborators.length < 20) draft.collaborators.push({ account: acc, role: roleVal });
          renderCollabs();
        };
        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'gmm-btn primary';
        addBtn.textContent = 'Add';
        addBtn.onclick = () => {
          addCollab(uInp.value, rSel.value);
          uInp.value = '';
        };
        addRow.append(uInp, rSel, addBtn);
        pane.append(addRow);

        const friendsWrap = document.createElement('div');
        friendsWrap.style.cssText = 'margin-top:10px;';
        if (typeof bridge === 'function' && bridge()?.friends) {
          bridge().friends().then((friends) => {
            if (!Array.isArray(friends) || !friends.length) return;
            const flbl = document.createElement('div');
            flbl.className = 'gmm-sub';
            flbl.style.marginBottom = '6px';
            flbl.textContent = 'Quick add from your Friends:';
            const fRow = document.createElement('div');
            fRow.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;';
            for (const fr of friends) {
              const fb = document.createElement('button');
              fb.type = 'button';
              fb.className = 'gmm-btn';
              fb.style.cssText = 'font-size:12px;padding:4px 10px;';
              fb.textContent = `+ ${fr.displayName || fr.account} (@${fr.account})`;
              fb.onclick = () => addCollab(fr.account, rSel.value);
              fRow.append(fb);
            }
            friendsWrap.append(flbl, fRow);
          }).catch(() => {});
        }
        pane.append(friendsWrap);
      }
      renderCollabs();
      pane.append(listWrap);
    }
  }

  const foot = document.createElement('div');
  foot.className = 'gmm-foot';
  const cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'gmm-btn';
  cancelBtn.textContent = 'Cancel';
  cancelBtn.onclick = () => dlg.close();
  const saveBtn = document.createElement('button');
  saveBtn.type = 'button';
  saveBtn.className = 'gmm-btn primary';
  saveBtn.textContent = isTester ? 'Read-Only (Tester)' : 'Save';
  saveBtn.disabled = isTester;
  saveBtn.onclick = () => {
    const cleanName = (draft.name || '').trim().slice(0, 60);
    if (cleanName && typeof currentName !== 'undefined') {
      currentName = cleanName;
      if ($('title')) $('title').textContent = `${cleanName} - OnxO Studio`;
    }
    gameMeta = {
      description: String(draft.description || '').slice(0, 2000),
      icon: draft.icon || '',
      backgrounds: draft.backgrounds.filter(Boolean).slice(0, 11),
      walkSpeed: Math.max(1, Math.min(100, Number(draft.walkSpeed) || 8.5)),
      jumpPower: Math.max(1, Math.min(100, Number(draft.jumpPower) || 12.5)),
      maxHealth: Math.max(1, Math.min(10000, Number(draft.maxHealth) || 100)),
      collaborators: isOwner ? draft.collaborators : (gameMeta.collaborators || [])
    };
    playersService.maxPlayers = Math.max(1, Math.min(100, Math.round(draft.maxPlayers || 10)));
    commit();
    dlg.close();
  };
  foot.append(cancelBtn, saveBtn);

  body.append(nav, pane);
  dlg.append(head, body, foot);
  dlg.onclose = () => dlg.remove();
  document.body.append(dlg);
  renderTab();
  dlg.showModal();
}

/* =========================================================================
 * REAL-TIME TEAM CREATE (Roblox Studio-style live collaboration)
 * ========================================================================= */
let isApplyingRemoteSync = false;
let teamWs = null;
let teamPid = null;
let teamReconnectTimer = null;
let teamPingTimer = null;
let teamCamAccum = 0;
let lastSentCamKey = '';
const teamPeers = new Map();
const teamPeerGroup = new T.Group();
teamPeerGroup.name = '__TeamCreatePeers';
scene.add(teamPeerGroup);

function updateTeamPill() {
  const pill = $('team-pill');
  if (!pill) return;
  if (!teamWs || teamWs.readyState !== 1) {
    pill.hidden = true;
    return;
  }
  const total = 1 + teamPeers.size;
  pill.hidden = false;
  pill.textContent = `Team: ${total} online`;
}

function makePeerLabelSprite(text, role) {
  const cv = document.createElement('canvas');
  cv.width = 512;
  cv.height = 96;
  const ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, cv.width, cv.height);

  ctx.font = 'bold 28px "Inter", "Segoe UI", sans-serif';
  const tw = Math.min(460, Math.ceil(ctx.measureText(text).width) + 36);
  const x = (cv.width - tw) / 2;
  const y = 16;
  const h = 58;
  const r = 14;

  ctx.fillStyle = 'rgba(11, 17, 28, 0.88)';
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + tw - r, y);
  ctx.quadraticCurveTo(x + tw, y, x + tw, y + r);
  ctx.lineTo(x + tw, y + h - r);
  ctx.quadraticCurveTo(x + tw, y + h, x + tw - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
  ctx.fill();

  const accent = role === 'Owner' ? '#fbbf24' : role === 'Dev' ? '#38bdf8' : '#94a3b8';
  ctx.strokeStyle = accent;
  ctx.lineWidth = 3;
  ctx.stroke();

  ctx.fillStyle = '#f8fafc';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, cv.width / 2, y + h / 2 + 1);

  const tex = new T.CanvasTexture(cv);
  tex.colorSpace = T.SRGBColorSpace;
  const mat = new T.SpriteMaterial({ map: tex, transparent: true, depthTest: false });
  const sp = new T.Sprite(mat);
  sp.scale.set(4.8, 0.9, 1);
  sp.position.set(0, 1.35, 0);
  sp.renderOrder = 10;
  return sp;
}

function addOrUpdateTeamPeer(peer) {
  if (!peer || !peer.id) return;
  let entry = teamPeers.get(peer.id);
  if (!entry) {
    const group = new T.Group();
    const roleColor = peer.role === 'Owner' ? '#fbbf24' : peer.role === 'Dev' ? '#38bdf8' : '#94a3b8';
    const headColor = peer.colors?.head || roleColor;

    const bodyMesh = new T.Mesh(
      new T.BoxGeometry(0.95, 0.95, 0.95),
      new T.MeshStandardMaterial({ color: headColor, roughness: 0.45, metalness: 0.1 })
    );
    const lensMesh = new T.Mesh(
      new T.ConeGeometry(0.32, 0.6, 12),
      new T.MeshStandardMaterial({ color: roleColor, emissive: roleColor, emissiveIntensity: 0.35 })
    );
    lensMesh.rotation.x = -Math.PI / 2;
    lensMesh.position.z = -0.68;

    const labelText = `${peer.displayName || peer.account} (${peer.role || 'Dev'})`;
    const sprite = makePeerLabelSprite(labelText, peer.role);
    group.add(bodyMesh, lensMesh, sprite);
    teamPeerGroup.add(group);

    const initPos = Array.isArray(peer.cam?.p) ? peer.cam.p : [0, 9, 24];
    group.position.set(initPos[0] || 0, initPos[1] || 9, initPos[2] || 24);
    entry = {
      id: peer.id,
      account: peer.account,
      role: peer.role,
      group,
      targetPos: new T.Vector3(initPos[0] || 0, initPos[1] || 9, initPos[2] || 24),
      targetRy: Number(peer.cam?.ry) || 0
    };
    teamPeers.set(peer.id, entry);
  }
  if (peer.cam && Array.isArray(peer.cam.p)) {
    entry.targetPos.set(peer.cam.p[0] || 0, peer.cam.p[1] || 9, peer.cam.p[2] || 24);
    entry.targetRy = Number(peer.cam.ry) || 0;
  }
  updateTeamPill();
}

function removeTeamPeer(id) {
  const entry = teamPeers.get(id);
  if (!entry) return;
  teamPeerGroup.remove(entry.group);
  entry.group.traverse((ch) => {
    ch.geometry?.dispose?.();
    if (ch.material) {
      ch.material.map?.dispose?.();
      ch.material.dispose?.();
    }
  });
  teamPeers.delete(id);
  updateTeamPill();
}

function clearTeamPeers() {
  for (const id of [...teamPeers.keys()]) removeTeamPeer(id);
}

function applyRemoteStudioSync(data, fromAccount) {
  if (!data || !Array.isArray(data.objects)) return;
  const prevSel = [...sel];
  isApplyingRemoteSync = true;
  try {
    objs = data.objects;
    guiItems = Array.isArray(data.gui) ? data.gui.map(normalizeGuiItem) : [];
    if (Array.isArray(data.assets) && typeof importAssetsList === 'function') importAssetsList(data.assets);
    if (data.lighting && typeof data.lighting === 'object') {
      if (Number.isFinite(data.lighting.brightness)) {
        lightingService.brightness = Math.max(0, Math.min(5, data.lighting.brightness));
        sun.intensity = lightingService.brightness;
      }
      if (typeof data.lighting.ambient === 'string') {
        lightingService.ambient = data.lighting.ambient;
        hemiLight.color.set(data.lighting.ambient);
      }
    }
    if (data.players && Number.isFinite(data.players.maxPlayers)) {
      playersService.maxPlayers = Math.max(1, Math.min(100, Math.round(data.players.maxPlayers)));
    }
    if (data.gameMeta && typeof data.gameMeta === 'object') {
      gameMeta = {
        ...gameMeta,
        description: typeof data.gameMeta.description === 'string' ? data.gameMeta.description : gameMeta.description,
        icon: typeof data.gameMeta.icon === 'string' ? data.gameMeta.icon : gameMeta.icon,
        backgrounds: Array.isArray(data.gameMeta.backgrounds) ? data.gameMeta.backgrounds : gameMeta.backgrounds,
        walkSpeed: Number.isFinite(data.gameMeta.walkSpeed) ? data.gameMeta.walkSpeed : gameMeta.walkSpeed,
        jumpPower: Number.isFinite(data.gameMeta.jumpPower) ? data.gameMeta.jumpPower : gameMeta.jumpPower,
        maxHealth: Number.isFinite(data.gameMeta.maxHealth) ? data.gameMeta.maxHealth : gameMeta.maxHealth,
        collaborators: Array.isArray(data.gameMeta.collaborators) ? data.gameMeta.collaborators : gameMeta.collaborators
      };
    }
    sel.clear();
    for (const id of prevSel) {
      if (objs.some((o) => o.id === id)) sel.add(id);
    }
    last = json();
    sync();
    ui();
    setStatus(`Synced (@${fromAccount})`);
  } finally {
    isApplyingRemoteSync = false;
  }
}

function broadcastTeamSync(snapshotText) {
  if (!teamWs || teamWs.readyState !== 1) return;
  if (window.__onxProjectRole === 'Tester') return;
  try {
    const parsed = JSON.parse(snapshotText || json());
    teamWs.send(JSON.stringify({ type: 'sync', data: parsed }));
  } catch (_) {}
}

function updateTeamCreate(dt) {
  for (const entry of teamPeers.values()) {
    entry.group.position.lerp(entry.targetPos, Math.min(1, dt * 12));
    entry.group.rotation.y = entry.targetRy;
  }
  if (!teamWs || teamWs.readyState !== 1 || playing) return;
  teamCamAccum += dt;
  if (teamCamAccum < 0.08) return;
  teamCamAccum = 0;

  const p = [
    Math.round(cam.position.x * 100) / 100,
    Math.round(cam.position.y * 100) / 100,
    Math.round(cam.position.z * 100) / 100
  ];
  const ry = Math.round(cam.rotation.y * 100) / 100;
  const rx = Math.round(cam.rotation.x * 100) / 100;
  const key = `${p[0]},${p[1]},${p[2]},${ry}`;
  if (key === lastSentCamKey) return;
  lastSentCamKey = key;
  try {
    teamWs.send(JSON.stringify({ type: 'cam', p, ry, rx }));
  } catch (_) {}
}

async function startTeamCreate(pid) {
  stopTeamCreate();
  if (!pid || !bridge()?.ws_ticket) return;
  teamPid = pid;
  try {
    const res = await bridge().ws_ticket(pid);
    if (teamPid !== pid || !res?.ticket) return;
    const ws = new WebSocket(`wss://onxo.cooperccertyuiop.workers.dev/ws/studio/${pid}?ticket=${res.ticket}`);
    teamWs = ws;

    ws.onopen = () => {
      updateTeamPill();
      clearInterval(teamPingTimer);
      teamPingTimer = setInterval(() => {
        if (ws.readyState === 1) {
          try { ws.send(JSON.stringify({ type: 'ping' })); } catch (_) {}
        }
      }, 20000);
    };

    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(String(ev.data || '')); } catch (_) { return; }
      if (!msg || typeof msg !== 'object') return;
      if (msg.type === 'studio_welcome') {
        clearTeamPeers();
        for (const p of (msg.peers || [])) addOrUpdateTeamPeer(p);
        updateTeamPill();
      } else if (msg.type === 'studio_join') {
        addOrUpdateTeamPeer(msg.peer);
        if (msg.peer?.account) log(`Team Create: @${msg.peer.account} (${msg.peer.role}) joined.`);
      } else if (msg.type === 'studio_leave') {
        removeTeamPeer(msg.id);
        if (msg.account) log(`Team Create: @${msg.account} left.`);
      } else if (msg.type === 'studio_cam') {
        const entry = teamPeers.get(msg.id);
        if (entry && msg.cam && Array.isArray(msg.cam.p)) {
          entry.targetPos.set(msg.cam.p[0] || 0, msg.cam.p[1] || 9, msg.cam.p[2] || 24);
          entry.targetRy = Number(msg.cam.ry) || 0;
        }
      } else if (msg.type === 'studio_sync') {
        applyRemoteStudioSync(msg.data, msg.account || 'Collaborator');
      }
    };

    ws.onclose = () => {
      clearInterval(teamPingTimer);
      teamPingTimer = null;
      if (teamWs === ws) teamWs = null;
      clearTeamPeers();
      updateTeamPill();
      if (teamPid === pid && document.body.classList.contains('in-editor')) {
        clearTimeout(teamReconnectTimer);
        teamReconnectTimer = setTimeout(() => {
          if (teamPid === pid) startTeamCreate(pid);
        }, 3000);
      }
    };
  } catch (err) {
    log('Team Create connection skipped: ' + (err?.message || err));
  }
}

function stopTeamCreate() {
  teamPid = null;
  clearTimeout(teamReconnectTimer);
  teamReconnectTimer = null;
  clearInterval(teamPingTimer);
  teamPingTimer = null;
  lastSentCamKey = '';
  if (teamWs) {
    try { teamWs.close(); } catch (_) {}
    teamWs = null;
  }
  clearTeamPeers();
  updateTeamPill();
}

window.startTeamCreate = startTeamCreate;
window.stopTeamCreate = stopTeamCreate;