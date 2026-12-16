// Local HTTP API bridge (faster and non-blocking on WebView2)
async function callLocalApi(method, args) {
  const res = await fetch('/local-api/' + method, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args)
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || 'An error occurred');
  return data.result;
}

const LOCAL_BRIDGE = Object.fromEntries(
  ['start', 'auth', 'check', 'logout', 'list', 'friends', 'ws_ticket', 'load', 'save', 'publish', 'auto', 'rename', 'duplicate', 'delete', 'skin', 'import_old', 'settings_get', 'settings_set']
    .map((method) => [method, (...args) => callLocalApi(method, args)])
);

const bridge = () => (location.protocol.startsWith('http') ? LOCAL_BRIDGE : api());

// Home, Templates, Project Management, Saving System, and Roblox-style Avatar Editor

function makePart(name, pos, size, color, extra = {}) {
  return {
    id: crypto.randomUUID(),
    type: 'Part',
    name,
    p: pos,
    r: [0, 0, 0],
    s: size,
    color,
    mat: 'Plastic',
    alpha: 0,
    visible: true,
    anchored: true,
    collide: true,
    ...extra
  };
}

const makeFloor = (color = '#5d9150', size = 128) =>
  makePart('Baseplate', [0, -2, 0], [size, 4, size], color, { mat: 'Grass', locked: true });

const makeSpawn = (y = 0.1) =>
  makePart('SpawnLocation', [0, y, 0], [5, 0.2, 5], '#e8eaee', { type: 'Spawn' });

const makeHouse = (x, z, wallColor) => [
  makePart('House', [x, 2, z], [6, 4, 6], wallColor, { mat: 'Wood' }),
  makePart('Roof', [x, 4.75, z], [7, 1.5, 7], '#9b4a35')
];

const TEMPLATES = {
  baseplate: [
    'Baseplate',
    'Flat surface with spawn location',
    () => [makeFloor('#6e7682'), makeSpawn()]
  ],
  flat: [
    'Flat Terrain',
    'Wide grassy field',
    () => [makeFloor('#5d9150', 256), makeSpawn()]
  ],
  village: [
    'Village',
    'Four wooden houses',
    () => [
      makeFloor(),
      makeSpawn(),
      ...makeHouse(-12, -10, '#c89b66'),
      ...makeHouse(12, -10, '#d8c29a'),
      ...makeHouse(-12, 12, '#b98457'),
      ...makeHouse(12, 12, '#cdb083')
    ]
  ],
  city: [
    'City',
    'Buildings around a central plaza',
    () => [
      makeFloor('#4a505c'),
      makeSpawn(),
      ...[-30, -15, 15, 30].flatMap((x, i) =>
        [-30, -15, 15, 30].map((z, j) => {
          const height = 8 + ((i * 7 + j * 5) % 17);
          const palette = ['#9fb4cc', '#6f87a8', '#c4ccd8'];
          return makePart('Building', [x, height / 2, z], [8, height, 8], palette[(i + j) % 3], {
            mat: 'Concrete'
          });
        })
      )
    ]
  ],
  obby: [
    'Obby',
    'Jump across floating platforms',
    () => [
      makeFloor('#3f6f9e', 60),
      makeSpawn(),
      ...[1, 2, 3, 4, 5, 6, 7, 8].map((step) =>
        makePart(
          `Platform ${step}`,
          [(step % 2) * 3 - 1.5, step * 0.9, -step * 6],
          [4, 0.6, 4],
          step % 2 ? '#f2a93b' : '#e4574c'
        )
      )
    ]
  ],
  empty: ['Empty World', 'No objects', () => []]
};

let currentPid = null;
let currentName = '';
let currentTemplate = 'baseplate';
let lastSavedSnapshot = '';
let isSavingProject = false;
let saveQueue = Promise.resolve(true);
let autosaveTimer = null;
const templatePreviews = {};
let previewsReady = false;

function el(tag, className = '', text = '', onClick = null) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  if (onClick) node.onclick = onClick;
  return node;
}

const setStatus = (text) => {
  $('status').textContent = text;
};

function hasUnsavedChanges() {
  if (!document.body.classList.contains('in-editor')) return false;
  if (currentPid) return json() !== lastSavedSnapshot;
  return typeof objs !== 'undefined' && objs.length > 0;
}

async function runAction(fn, label) {
  try {
    if (!bridge()) throw new Error('Only available in the OnxO Studio app');
    await fn();
    return true;
  } catch (err) {
    expired(err);
    const msg = `${label} failed: ${err.message}`;
    log(msg);
    await showDialog(msg);
    return false;
  }
}

function showDialog(title, defaultValue) {
  return new Promise((resolve) => {
    const dialog = el('dialog');
    const input = el('input');
    const isPrompt = defaultValue !== undefined;

    input.value = defaultValue ?? '';
    input.hidden = !isPrompt;
    input.maxLength = 60;
    input.onkeydown = (e) => {
      if (e.key === 'Enter') dialog.close('ok');
    };

    const actions = el('div', 'dialog-actions');
    actions.append(
      el('button', '', 'Cancel', () => dialog.close()),
      el('button', 'primary', 'OK', () => dialog.close('ok'))
    );

    dialog.append(el('p', '', title), input, actions);
    dialog.onclose = () => {
      dialog.remove();
      resolve(dialog.returnValue === 'ok' ? (!isPrompt || input.value.trim()) : null);
    };

    document.body.append(dialog);
    dialog.showModal();
    if (isPrompt) input.select();
  });
}

function captureThumbnail() {
  const savedPos = cam.position.clone();
  const savedQuat = cam.quaternion.clone();
  const prevOutlines = typeof selectionOutlines !== 'undefined' ? selectionOutlines.map((h) => h.visible) : [];
  if (typeof selectionOutlines !== 'undefined') {
    for (const h of selectionOutlines) h.visible = false;
  }
  const gizmoHelper = gizmo.getHelper();
  const prevGizmo = gizmoHelper.visible;

  cam.position.set(46, 26, 56);
  cam.lookAt(0, 5, 0);
  gizmoHelper.visible = false;
  R.render(scene, cam);

  const canvas = el('canvas');
  canvas.width = 320;
  canvas.height = 180;
  const src = R.domElement;
  const cropW = Math.min(src.width, (src.height * 16) / 9);
  const cropH = (cropW * 9) / 16;

  canvas.getContext('2d').drawImage(
    src,
    (src.width - cropW) / 2,
    (src.height - cropH) / 2,
    cropW,
    cropH,
    0,
    0,
    320,
    180
  );

  cam.position.copy(savedPos);
  cam.quaternion.copy(savedQuat);
  if (typeof selectionOutlines !== 'undefined') {
    selectionOutlines.forEach((h, idx) => { h.visible = !!prevOutlines[idx]; });
  }
  gizmoHelper.visible = prevGizmo;

  return canvas.toDataURL('image/jpeg', 0.8);
}

function changed(data) {
  if (!currentPid) return;
  setStatus('Unsaved changes');
  bridge().auto(currentPid, data).catch((err) => setStatus('Auto-save failed: ' + err.message));
  clearTimeout(autosaveTimer);
  autosaveTimer = setTimeout(() => {
    if (!isSavingProject && hasUnsavedChanges()) save(false);
  }, 20000);
}

function save(saveAs, silent = false) {
  saveQueue = saveQueue.then(async () => {
    if (window.__onxProjectRole === 'Tester') {
      setStatus('Tester (Read-Only)');
      if (!silent) await showDialog('Tester access is play-test only. Ask the owner for Dev access to save.');
      return false;
    }
    let pid = currentPid;
    let name = currentName;

    if (saveAs) {
      name = await showDialog('Save Project As', `${currentName} 2`);
      if (!name) return false;
      pid = null;
    }

    clearTimeout(autosaveTimer);
    isSavingProject = true;
    setStatus('Saving...');
    const snapshot = json();
    let ok = false;

    try {
      if (!bridge()) throw new Error('Only available in the OnxO Studio app');
      currentPid = await bridge().save(pid, name, snapshot, captureThumbnail(), currentTemplate);
      currentName = name;
      lastSavedSnapshot = snapshot;
      $('title').textContent = `${name} - OnxO Studio`;
      log(`Saved to cloud: ${name}`);
      ok = true;
    } catch (err) {
      expired(err);
      const msg = `Save failed: ${err.message}`;
      log(msg);
      if (!silent) await showDialog(msg);
      ok = false;
    } finally {
      isSavingProject = false;
    }

    if (ok) {
      setStatus(snapshot === json() ? 'Saved' : 'Unsaved changes');
    } else {
      setStatus('Save failed');
    }
    return ok;
  });
  return saveQueue;
}

let isPublishingProject = false;
async function publishProject() {
  if (isPublishingProject || isSavingProject) return;
  if (window.__onxProjectRole && window.__onxProjectRole !== 'Owner') {
    await showDialog('Only the project owner can publish this game.');
    return;
  }
  const name = await showDialog('Publish Game to OnxO', currentName || 'My Game');
  if (!name) return;

  isPublishingProject = true;
  setStatus('Publishing to OnxO...');
  const snapshot = json();
  try {
    if (!bridge()) throw new Error('Only available in the OnxO Studio app');
    const res = await bridge().publish(currentPid, name, snapshot, captureThumbnail(), currentTemplate);
    currentPid = res?.id || (typeof res === 'string' ? res : currentPid);
    currentName = name;
    lastSavedSnapshot = snapshot;
    $('title').textContent = `${name} - OnxO Studio`;
    setStatus('Published to OnxO');
    log(`Published to OnxO Charts: ${name}`);
    await showDialog('Published to OnxO!');
  } catch (err) {
    expired(err);
    const msg = `Publish failed: ${err.message}`;
    setStatus('Publish failed');
    log(msg);
    await showDialog(msg);
  } finally {
    isPublishingProject = false;
  }
}

function saveProjectWithDialog() {
  return new Promise((resolve) => {
    const dialog = el('dialog', 'save-modal');
    const head = el('div', 'save-head');
    const spinner = el('div', 'save-spinner');
    const title = el('h3', '', 'Saving Project');
    head.append(spinner, title);

    const sub = el('p', '', 'Please wait while we save your project data...');
    const projName = el('div', 'save-proj-name', `Project: ${currentName || 'Untitled Project'}`);
    const barBg = el('div', 'save-bar-bg');
    const barFill = el('div', 'save-bar-fill');
    barBg.append(barFill);

    const statusEl = el('div', 'save-status', 'Preparing project...');
    const errEl = el('div', 'save-err');
    errEl.hidden = true;

    const actions = el('div', 'dialog-actions');
    actions.hidden = true;

    let doneResult = false;

    const setStep = (pct, msg) => {
      barFill.style.width = `${pct}%`;
      statusEl.textContent = msg;
    };

    const runSaveFlow = async () => {
      errEl.hidden = true;
      actions.hidden = true;
      spinner.className = 'save-spinner';

      const steps = [
        [15, 'Preparing project...'],
        [35, 'Saving scene...'],
        [55, 'Saving scripts...'],
        [72, 'Saving assets...'],
        [85, 'Saving project settings...']
      ];

      for (const [pct, msg] of steps) {
        setStep(pct, msg);
        await new Promise((r) => setTimeout(r, 70));
      }

      setStep(92, 'Finalizing...');
      const snapshotBefore = json();
      const ok = await save(false, true);

      if (ok && lastSavedSnapshot === snapshotBefore) {
        spinner.className = 'save-spinner done';
        setStep(100, 'Save completed.');
        await new Promise((r) => setTimeout(r, 260));
        doneResult = true;
        dialog.close('ok');
      } else {
        spinner.className = 'save-spinner err';
        setStep(92, 'Save failed.');
        errEl.textContent = 'Could not save your project to the server. Your unsaved changes are still preserved in the editor.';
        errEl.hidden = false;
        actions.hidden = false;
      }
    };

    const retryBtn = el('button', 'primary', 'Retry', () => runSaveFlow());
    const returnBtn = el('button', '', 'Return to Editor', () => {
      doneResult = false;
      dialog.close('cancel');
    });
    actions.append(returnBtn, retryBtn);

    dialog.oncancel = (e) => {
      e.preventDefault();
    };
    dialog.onclose = () => {
      dialog.remove();
      resolve(doneResult);
    };

    dialog.append(head, sub, projName, barBg, statusEl, errEl, actions);
    document.body.append(dialog);
    dialog.showModal();
    runSaveFlow();
  });
}

function enterEditor() {
  $('home').hidden = true;
  document.body.classList.add('in-editor');
  $('title').textContent = `${currentName} - OnxO Studio`;
  if (typeof editorCam !== 'undefined') { editorCam.reset(); } else { cam.position.set(18, 9, 24); orbit.target.set(0, 4, 0); }
}

function openProject(pid) {
  return runAction(async () => {
    const doc = await bridge().load(pid);
    noBase = doc.template === 'empty';
    window.__onxProjectRole = doc.role || 'Owner';
    window.__onxProjectOwner = doc.owner || '';
    load(JSON.stringify(doc.data));
    currentPid = pid;
    currentName = doc.name;
    currentTemplate = doc.template;
    lastSavedSnapshot = doc.recovered ? '' : json();
    setStatus(doc.role === 'Tester' ? 'Tester (Read-Only)' : (doc.recovered ? 'Unsaved changes' : 'Saved'));
    enterEditor();
    window.startTeamCreate?.(pid);
    if (doc.role === 'Tester') {
      log('Opened as Tester (play-test only).');
    } else if (doc.recovered) {
      log('Recovered unsaved changes. Press Ctrl+S to save to cloud.');
    }
  }, 'Open Project');
}

async function createProject(templateKey) {
  const tpl = TEMPLATES[templateKey];
  const name = await showDialog(`Name your project (${tpl[0]})`, 'My Game');
  if (!name) return;

  noBase = templateKey === 'empty';
  window.__onxProjectRole = 'Owner';
  window.__onxProjectOwner = '';
  currentPid = null;
  currentName = name;
  currentTemplate = templateKey;
  load(JSON.stringify({ objects: tpl[2]() }));
  enterEditor();
  if (await save(false) && currentPid) {
    window.startTeamCreate?.(currentPid);
  }
}

function makePreviews() {
  if (previewsReady) return;
  const previousObjs = objs;
  for (const key of Object.keys(TEMPLATES)) {
    objs = TEMPLATES[key][2]();
    sync();
    templatePreviews[key] = captureThumbnail();
  }
  objs = previousObjs;
  sync();
  previewsReady = true;
}

function createCard(imgSrc, title, subtitle, onOpen) {
  const cardEl = el('div', 'card');
  const img = el('img');
  if (imgSrc) img.src = imgSrc;
  img.onclick = onOpen;
  cardEl.append(img, el('b', '', title), el('small', '', subtitle));
  return cardEl;
}

async function page(tab = 'home') {
  const container = $('page');
  container.replaceChildren();

  document.querySelectorAll('[data-p]').forEach((btnEl) => {
    btnEl.classList.toggle('on', btnEl.dataset.p === tab);
  });

  if (tab === 'help') {
    container.append(
      el('h2', '', 'Getting Started'),
      el(
        'p',
        'pre',
        '1. Select objects from the Toolbox on the left to insert them into your scene.\n' +
        '2. Use Select (Ctrl+1), Move (Ctrl+2), Scale (Ctrl+3), and Rotate (Ctrl+4) tools to position parts.\n' +
        '3. Hold Right-Click to rotate the camera and use WASD / QE to fly (hold Shift for fine movement).\n' +
        '4. Press F5 to Play, Shift+F5 to Stop, and Ctrl+S to Save your project.'
      )
    );
    return;
  }

  if (tab === 'skin') {
    renderSkinPage(container);
    return;
  }

  if (tab === 'templates') {
    makePreviews();
    container.append(el('h2', '', 'Choose a Starting Template'));
    const grid = el('div', 'cards');
    container.append(grid);
    for (const key of Object.keys(TEMPLATES)) {
      const [title, desc] = TEMPLATES[key];
      grid.append(createCard(templatePreviews[key], title, desc, () => createProject(key)));
    }
    return;
  }

  if (tab === 'all') {
    container.append(
      el('button', '', 'Import Local Projects to This Account', async () => {
        await runAction(async () => {
          const count = await bridge().import_old();
          await showDialog(`Imported ${count} project(s)`);
        }, 'Import');
        page(tab);
      })
    );
  }

  if (tab === 'home') {
    container.append(
      el('h1', '', 'Welcome to OnxO Studio'),
      el('p', 'lead', 'Build and play 3D worlds and games instantly.'),
      el('button', 'primary', 'Create New Project', () => page('templates'))
    );
  }

  await runAction(async () => {
    let items = await bridge().list();
    if (tab === 'friends') items = items.filter((it) => it.shared);
    else if (tab === 'all') items = items.filter((it) => !it.shared);
    else items = items.slice(0, 4);

    const heading = tab === 'friends' ? "Friends' Games" : (tab === 'all' ? 'My Projects' : 'Recent Projects');
    container.append(el('h2', '', heading));
    const grid = el('div', 'cards');
    container.append(grid);

    if (!items.length) {
      const emptyMsg = tab === 'friends' ? 'No shared games from friends yet.' : 'No projects yet. Click "Create New Project" to get started.';
      grid.append(el('p', 'lead', emptyMsg));
      return;
    }

    for (const item of items) {
      const updatedText = (item.shared ? `Shared by ${item.owner} (${item.role}) • ` : '') + 'Updated ' + new Date(item.updated * 1000).toLocaleString('en-US');
      const cardEl = createCard(item.thumb, item.name, updatedText, () => openProject(item.id));
      const actions = el('div', 'card-actions');

      const addAction = (label, fn, isPrimary = false) =>
        el('button', isPrimary ? 'primary' : '', label, async () => {
          if (await runAction(fn, label)) page(tab);
        });

      actions.append(el('button', 'primary', item.role === 'Tester' ? 'Test' : 'Open', () => openProject(item.id)));
      if (!item.shared) {
        actions.append(
          addAction('Rename', async () => {
            const nextName = await showDialog('Enter new project name', item.name);
            if (nextName) await bridge().rename(item.id, nextName);
          }),
          addAction('Duplicate', () => bridge().duplicate(item.id)),
          addAction('Delete', async () => {
            if (await showDialog(`Permanently delete "${item.name}"?`)) {
              await bridge().delete(item.id);
            }
          })
        );
      }

      cardEl.append(actions);
      grid.append(cardEl);
    }
  }, 'Load projects');
}

const fresh = () => goHome('templates');
const openFile = () => goHome('all');

async function goHome(tab) {
  if (isSavingProject) return;
  if (playing) setPlay(false);
  if (hasUnsavedChanges()) {
    const savedOk = await saveProjectWithDialog();
    if (!savedOk) return;
  }
  clearTimeout(autosaveTimer);
  window.stopTeamCreate?.();
  document.body.classList.remove('in-editor');
  $('home').hidden = false;
  page(tab);
}

// =========================================================================
// ROBLOX-STYLE 3D AVATAR EDITOR
// =========================================================================
const PART_MAP = {
  Cylinder: 'head',
  Cube002: 'torso',
  Cube004: 'larm',
  Cube003: 'rarm',
  Cube001: 'lleg',
  Cube: 'rleg'
};

const DEFAULT = Object.fromEntries(Object.values(PART_MAP).map((part) => [part, '#c9c9c9']));

const DEFAULT_AVATAR_CONFIG = () => ({
  colors: { ...DEFAULT },
  rigType: 'R6',
  scale: { height: 1, width: 1, overall: 1 },
  anim: 'idle',
  emote: ''
});

const BODY_PALETTES = {
  Basic: ['#ffffff', '#cbd5e1', '#94a3b8', '#334155', '#ef4444', '#f97316', '#f0c33c', '#4ade80', '#38bdf8', '#1d4ed8', '#8b5cf6', '#ec4899'],
  'Light tones': ['#fde2c8', '#f5cba7', '#f8c8dc', '#fef08a', '#d9f99d', '#bbf7d0', '#bae6fd', '#c7d2fe', '#e9d5ff', '#fbcfe8', '#e5e7eb', '#f3f4f6'],
  'Dark tones': ['#4a3525', '#7c4d2b', '#7f1d1d', '#78350f', '#4d7c0f', '#14532d', '#164e63', '#1e3a8a', '#312e81', '#581c87', '#374151', '#111827'],
  Special: ['#f43f5e', '#fb923c', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#a855f7', '#ec4899', '#a3e635', '#2dd4bf', '#60a5fa', '#e879f9']
};

const AVATAR_ANIMS = [
  { id: 'idle', label: 'Idle' },
  { id: 'walk', label: 'Walk' },
  { id: 'run', label: 'Run' },
  { id: 'jump', label: 'Jump' },
  { id: 'fall', label: 'Fall' }
];

const AVATAR_EMOTES = [
  { id: 'wave', label: 'Wave' },
  { id: 'cheer', label: 'Cheer' },
  { id: 'point', label: 'Point' },
  { id: 'dance', label: 'Dance' }
];

const AVATAR_CATS = [
  { id: 'all', label: 'All' },
  { id: 'skin', label: 'Skin' },
  { id: 'outfits', label: 'Outfits' },
  { id: 'accessories', label: 'Accessories' },
  { id: 'animations', label: 'Animations' }
];

let skin = { ...DEFAULT };
let avatarConfig = DEFAULT_AVATAR_CONFIG();
let activeAvatarCat = 'all';
let avatarSearchQuery = '';
let selectedBodyPart = 'head';
let selectedInvItemId = null;
let avatarLoading = false;
let previewRenderer, previewScene, previewCam, previewModel, previewRigWrap;
let previewAnim = 'idle';
let previewYaw = -Math.PI / 2;
let previewPitch = 0.14;
let previewDist = 4.2;
let previewDrag = false;
let previewLastX = 0;
let previewLastY = 0;

function getAvatarStorageKey(account) {
  return `onxo_avatar_${account || window.__onxAccount || 'guest'}`;
}

function loadAvatarConfig(account, serverColors, serverAvatarConfig) {
  let cfg = DEFAULT_AVATAR_CONFIG();
  try {
    const raw = localStorage.getItem(getAvatarStorageKey(account));
    if (raw) {
      const parsed = JSON.parse(raw);
      cfg = {
        ...cfg,
        ...parsed,
        rigType: 'R6',
        colors: { ...DEFAULT, ...(parsed.colors || {}) },
        scale: { ...cfg.scale, ...(parsed.scale || {}) }
      };
    }
  } catch (_) {}
  if (serverAvatarConfig && typeof serverAvatarConfig === 'object') {
    cfg = {
      ...cfg,
      ...serverAvatarConfig,
      rigType: 'R6',
      colors: { ...cfg.colors, ...(serverAvatarConfig.colors || {}) },
      scale: { ...cfg.scale, ...(serverAvatarConfig.scale || {}) }
    };
  }
  if (serverColors && typeof serverColors === 'object') {
    cfg.colors = { ...cfg.colors, ...serverColors };
  }
  avatarConfig = cfg;
  skin = { ...cfg.colors };
  previewAnim = cfg.emote || cfg.anim || 'idle';
  saveAvatarLocal(account);
  if (typeof avatar !== 'undefined') applyAvatarConfig(avatar);
  return avatarConfig;
}

function saveAvatarLocal(account) {
  try {
    localStorage.setItem(getAvatarStorageKey(account), JSON.stringify(avatarConfig));
  } catch (_) {}
}

function paint(root) {
  if (!root) return;
  root.traverse((obj) => {
    if (obj.isMesh && obj.name in PART_MAP) {
      if (!obj.userData._avMatCloned) {
        obj.material = obj.material.clone();
        obj.userData._avMatCloned = true;
      }
      obj.material.color.set(skin[PART_MAP[obj.name]]);
    }
  });
}

function clearAvatarExtras(root) {
  const toRemove = [];
  root.traverse((obj) => {
    if (obj.userData?.__avExtra) toRemove.push(obj);
  });
  for (const obj of toRemove) {
    obj.parent?.remove(obj);
  }
}

function applyAvatarConfig(root) {
  if (!root) return;
  skin = { ...avatarConfig.colors };
  paint(root);
  clearAvatarExtras(root);

  const sc = avatarConfig.scale || { height: 1, width: 1, overall: 1 };
  const sx = Number(sc.width || 1) * Number(sc.overall || 1);
  const sy = Number(sc.height || 1) * Number(sc.overall || 1);
  root.scale.set(sx, sy, sx);
}

function syncAvatarToWorld() {
  if (typeof avatar !== 'undefined') applyAvatarConfig(avatar);
  if (previewModel) applyAvatarConfig(previewModel);
  if (typeof sync === 'function') sync();
}

function buildAvatarCatalog() {
  const items = [];
  const svgWrap = (inner) => `<svg viewBox="0 0 48 48" width="44" height="44" fill="none">${inner}</svg>`;

  for (const an of AVATAR_ANIMS) {
    items.push({
      id: `anim:${an.id}`,
      cat: 'animations',
      catLabel: 'Animation',
      name: an.label,
      thumb: svgWrap(`<circle cx="24" cy="12" r="4" fill="#38bdf8"/><path d="M24 17v12l-6 9M24 29l6 9M16 22h16" stroke="#38bdf8" stroke-width="2.5" stroke-linecap="round"/>`),
      isEquipped: () => avatarConfig.anim === an.id && !avatarConfig.emote,
      equip: () => {
        avatarConfig.anim = an.id;
        avatarConfig.emote = '';
        previewAnim = an.id;
      },
      unequip: () => {
        avatarConfig.anim = 'idle';
        avatarConfig.emote = '';
        previewAnim = 'idle';
      }
    });
  }

  for (const em of AVATAR_EMOTES) {
    items.push({
      id: `emote:${em.id}`,
      cat: 'animations',
      catLabel: 'Emote',
      name: em.label,
      thumb: svgWrap(`<circle cx="24" cy="13" r="4" fill="#a855f7"/><path d="M24 18v11l-5 9M24 29l5 9M15 17l9 5 9-7" stroke="#c084fc" stroke-width="2.5" stroke-linecap="round"/>`),
      isEquipped: () => avatarConfig.emote === em.id,
      equip: () => {
        avatarConfig.emote = em.id;
        previewAnim = em.id;
      },
      unequip: () => {
        avatarConfig.emote = '';
        previewAnim = avatarConfig.anim || 'idle';
      }
    });
  }

  return items;
}

function renderSkinPage(container) {
  if (!previewRenderer) {
    previewRenderer = new T.WebGLRenderer({ antialias: true, alpha: true });
    previewRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    previewRenderer.setSize(480, 520);
    previewScene = new T.Scene();
    previewCam = new T.PerspectiveCamera(35, 480 / 520, 0.1, 50);

    const dirLight = new T.DirectionalLight('#fff', 1.7);
    dirLight.position.set(2.5, 4, 4);
    const rimLight = new T.DirectionalLight('#7cc0ff', 0.75);
    rimLight.position.set(-3, 2, -3);
    previewScene.add(new T.HemisphereLight('#fff', '#1e293b', 1.55), dirLight, rimLight);

    const pedestal = new T.Mesh(
      new T.CylinderGeometry(1.18, 1.24, 0.1, 40),
      new T.MeshStandardMaterial({ color: '#142038', roughness: 0.45, metalness: 0.25 })
    );
    pedestal.position.set(0, -1.08, 0);
    const ring = new T.Mesh(
      new T.RingGeometry(1.18, 1.29, 48),
      new T.MeshBasicMaterial({ color: '#38bdf8', side: T.DoubleSide })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(0, -1.02, 0);
    previewScene.add(pedestal, ring);

    previewRigWrap = new T.Group();
    previewScene.add(previewRigWrap);

    const dom = previewRenderer.domElement;
    dom.addEventListener('pointerdown', (e) => {
      previewDrag = true;
      previewLastX = e.clientX;
      previewLastY = e.clientY;
      dom.setPointerCapture?.(e.pointerId);
    });
    dom.addEventListener('pointermove', (e) => {
      if (!previewDrag) return;
      const dx = e.clientX - previewLastX;
      const dy = e.clientY - previewLastY;
      previewLastX = e.clientX;
      previewLastY = e.clientY;
      previewYaw += dx * 0.012;
      previewPitch = Math.max(-0.45, Math.min(0.75, previewPitch + dy * 0.01));
    });
    const stopDrag = () => { previewDrag = false; };
    dom.addEventListener('pointerup', stopDrag);
    dom.addEventListener('pointercancel', stopDrag);
    dom.addEventListener('wheel', (e) => {
      e.preventDefault();
      previewDist = Math.max(2.3, Math.min(7.2, previewDist + e.deltaY * 0.003));
    }, { passive: false });

    previewRenderer.setAnimationLoop((timeMs) => {
      if (previewModel && previewRenderer.domElement.isConnected) {
        pose(previewModel, previewAnim, timeMs / 1000, 0.016);
        previewRigWrap.rotation.y = previewYaw;
        previewCam.position.set(
          0,
          0.15 + Math.sin(previewPitch) * previewDist * 0.7,
          Math.cos(previewPitch) * previewDist
        );
        previewCam.lookAt(0, 0.05, 0);
        previewRenderer.render(previewScene, previewCam);
      }
    });
  }

  if (previewModel) previewRigWrap.remove(previewModel);
  previewModel = avatar.clone();
  previewModel.position.set(0, 0, 0);
  previewModel.rotation.set(0, 0, 0);
  previewRigWrap.add(previewModel);
  applyAvatarConfig(previewModel);

  const shell = el('div', 'av-shell');
  const header = el('div', 'av-header');
  const titleRow = el('div', 'av-title-row');
  titleRow.append(el('h2', '', 'Avatar Editor'));
  header.append(titleRow);

  const actions = el('div', 'av-actions');
  actions.append(
    el('button', '', 'Reset Avatar', () => {
      avatarConfig = DEFAULT_AVATAR_CONFIG();
      previewAnim = avatarConfig.anim;
      selectedInvItemId = null;
      syncAvatarToWorld();
      page('skin');
    }),
    el('button', '', 'Apply Changes', () => {
      syncAvatarToWorld();
      showDialog('Avatar changes applied to your character.');
    }),
    el('button', 'primary', 'Save Avatar', async () => {
      syncAvatarToWorld();
      saveAvatarLocal();
      if (await runAction(() => bridge().skin(skin, avatarConfig), 'Save Avatar')) {
        await showDialog('Avatar saved successfully.');
      }
    })
  );
  header.append(actions);

  const layout = el('div', 'av-layout');
  const stageCard = el('div', 'av-stage-card');
  const stageWrap = el('div', 'av-stage-wrap');

  const camTools = el('div', 'av-cam-tools');
  const resetView = () => {
    previewYaw = -Math.PI / 2;
    previewPitch = 0.14;
    previewDist = 4.2;
  };
  camTools.append(
    el('button', '', '+', () => { previewDist = Math.max(2.3, previewDist - 0.45); }),
    el('button', '', '-', () => { previewDist = Math.min(7.2, previewDist + 0.45); }),
    el('button', '', '⌖', resetView),
    el('button', '', '↻', () => {
      avatarConfig.emote = '';
      avatarConfig.anim = 'idle';
      previewAnim = 'idle';
      resetView();
      page('skin');
    })
  );
  camTools.children[0].title = 'Zoom In';
  camTools.children[1].title = 'Zoom Out';
  camTools.children[2].title = 'Reset Camera';
  camTools.children[3].title = 'Reset Pose';

  stageWrap.append(previewRenderer.domElement, camTools, el('div', 'av-stage-hint', 'Drag to rotate • Scroll to zoom'));

  const stageBar = el('div', 'av-stage-bar');
  const animSelect = el('select');
  AVATAR_ANIMS.forEach((a) => animSelect.add(new Option(`Animation: ${a.label}`, a.id)));
  AVATAR_EMOTES.forEach((em) => animSelect.add(new Option(`Emote: ${em.label}`, em.id)));
  animSelect.value = previewAnim;
  animSelect.onchange = () => {
    previewAnim = animSelect.value;
    if (AVATAR_EMOTES.some((em) => em.id === previewAnim)) {
      avatarConfig.emote = previewAnim;
    } else {
      avatarConfig.emote = '';
      avatarConfig.anim = previewAnim;
    }
    page('skin');
  };
  stageBar.append(
    animSelect,
    el('button', '', 'Reset Camera', resetView)
  );
  stageCard.append(stageWrap, stageBar);

  const panel = el('div', 'av-panel');
  const cats = el('div', 'av-cats');
  AVATAR_CATS.forEach((c) => {
    cats.append(el('button', c.id === activeAvatarCat ? 'av-cat on' : 'av-cat', c.label, () => {
      activeAvatarCat = c.id;
      page('skin');
    }));
  });
  panel.append(cats);

  const toolbar = el('div', 'av-toolbar');
  const searchInp = el('input', 'av-search');
  searchInp.type = 'search';
  searchInp.placeholder = 'Search animations, emotes...';
  searchInp.value = avatarSearchQuery;
  searchInp.oninput = () => {
    avatarSearchQuery = searchInp.value;
    renderPanelScroll();
  };
  const clearSearch = el('button', '', 'Clear', () => {
    avatarSearchQuery = '';
    searchInp.value = '';
    renderPanelScroll();
  });
  toolbar.append(searchInp, clearSearch);
  panel.append(toolbar);

  const scrollArea = el('div', 'av-scroll');
  const detailBar = el('div', 'av-detail-bar');
  panel.append(scrollArea, detailBar);

  const catalog = buildAvatarCatalog();

  function renderDetailBar() {
    detailBar.replaceChildren();
    const selItem = catalog.find((it) => it.id === selectedInvItemId);
    if (!selItem) {
      detailBar.append(
        el('span', '', 'Select an item to preview or equip.'),
        el('small', '', `Rig: ${avatarConfig.rigType}`)
      );
      return;
    }
    const eq = selItem.isEquipped();
    const info = el('div', '', '');
    info.append(el('b', '', selItem.name), el('small', '', ` • ${selItem.catLabel}`));
    const btn = el('button', eq ? 'av-inv-btn eq' : 'av-inv-btn', eq ? 'Unequip' : 'Equip', () => {
      if (eq) selItem.unequip(); else selItem.equip();
      syncAvatarToWorld();
      page('skin');
    });
    btn.style.padding = '0 14px';
    detailBar.append(info, btn);
  }

  function renderBodyCustomization(target) {
    const bodySec = el('div', 'av-sec');
    bodySec.append(el('div', 'av-sec-title', 'Body Part & Skin Colors'));

    const partNames = {
      head: 'Head',
      torso: 'Torso',
      larm: 'Left Arm',
      rarm: 'Right Arm',
      lleg: 'Left Leg',
      rleg: 'Right Leg'
    };

    const bodyBox = el('div', 'av-body-box');
    const doll = el('div', 'av-doll');
    const dollRects = [
      ['head', 'left:37px;top:4px;width:36px;height:30px;'],
      ['larm', 'left:8px;top:38px;width:22px;height:44px;'],
      ['torso', 'left:33px;top:38px;width:44px;height:44px;'],
      ['rarm', 'left:80px;top:38px;width:22px;height:44px;'],
      ['lleg', 'left:33px;top:85px;width:20px;height:38px;'],
      ['rleg', 'left:57px;top:85px;width:20px;height:38px;']
    ];
    for (const [pk, css] of dollRects) {
      const partBtn = el('button', selectedBodyPart === pk ? 'on' : '', '', () => {
        selectedBodyPart = pk;
        renderPanelScroll();
      });
      partBtn.style.cssText = css + `background:${avatarConfig.colors[pk]};`;
      partBtn.title = partNames[pk];
      doll.append(partBtn);
    }

    const partInfo = el('div', 'av-palette-group');
    partInfo.append(
      el('div', 'av-palette-label', `Editing: ${partNames[selectedBodyPart]} (${avatarConfig.colors[selectedBodyPart]})`),
      (() => {
        const row = el('div', 'av-actions');
        row.append(
          el('button', '', 'Reset this part', () => {
            avatarConfig.colors[selectedBodyPart] = DEFAULT[selectedBodyPart];
            syncAvatarToWorld();
            renderPanelScroll();
          }),
          el('button', '', 'Reset all colors', () => {
            avatarConfig.colors = { ...DEFAULT };
            syncAvatarToWorld();
            renderPanelScroll();
          })
        );
        return row;
      })(),
      (() => {
        const customRow = el('div', 'av-actions');
        const picker = el('input');
        picker.type = 'color';
        picker.value = avatarConfig.colors[selectedBodyPart];
        picker.oninput = () => {
          avatarConfig.colors[selectedBodyPart] = picker.value;
          syncAvatarToWorld();
          renderPanelScroll();
        };
        customRow.append(el('span', 'av-palette-label', 'Custom color:'), picker);
        return customRow;
      })()
    );
    bodyBox.append(doll, partInfo);
    bodySec.append(bodyBox);

    for (const [palName, colors] of Object.entries(BODY_PALETTES)) {
      const grp = el('div', 'av-palette-group');
      grp.append(el('div', 'av-palette-label', palName));
      const swWrap = el('div', 'av-swatches');
      for (const hex of colors) {
        const sw = el('button', avatarConfig.colors[selectedBodyPart].toLowerCase() === hex.toLowerCase() ? 'av-swatch-btn on' : 'av-swatch-btn', '', () => {
          avatarConfig.colors[selectedBodyPart] = hex;
          syncAvatarToWorld();
          renderPanelScroll();
        });
        sw.style.background = hex;
        sw.title = hex;
        swWrap.append(sw);
      }
      grp.append(swWrap);
      bodySec.append(grp);
    }

    const scaleSec = el('div', 'av-sec');
    scaleSec.append(el('div', 'av-sec-title', 'Body Proportions & Scale'));
    for (const [k, label, min, max] of [
      ['height', 'Height', 0.75, 1.35],
      ['width', 'Width', 0.75, 1.35],
      ['overall', 'Proportions', 0.75, 1.35]
    ]) {
      const row = el('div', 'av-slider-row');
      const slider = el('input');
      slider.type = 'range';
      slider.min = min;
      slider.max = max;
      slider.step = 0.01;
      slider.value = avatarConfig.scale[k];
      const val = el('span', '', `${Number(avatarConfig.scale[k]).toFixed(2)}x`);
      slider.oninput = () => {
        avatarConfig.scale[k] = Number(slider.value);
        val.textContent = `${Number(slider.value).toFixed(2)}x`;
        syncAvatarToWorld();
      };
      row.append(el('span', '', label), slider, val);
      scaleSec.append(row);
    }

    target.append(bodySec, scaleSec);
  }

  function renderPanelScroll() {
    scrollArea.replaceChildren();
    if (avatarLoading) {
      scrollArea.append(el('div', 'av-empty', 'Loading avatar inventory...'));
      renderDetailBar();
      return;
    }

    if (activeAvatarCat === 'all' || activeAvatarCat === 'skin') {
      renderBodyCustomization(scrollArea);
    }

    if (activeAvatarCat === 'outfits' || activeAvatarCat === 'accessories') {
      const label = activeAvatarCat === 'outfits' ? 'Outfits' : 'Accessories';
      scrollArea.append(el('div', 'av-empty', `No ${label.toLowerCase()} yet — get items at OnxO Market or add your own items.`));
    }

    const q = avatarSearchQuery.trim().toLowerCase();
    const showAnims = activeAvatarCat === 'all' || activeAvatarCat === 'animations' || q.length > 0;
    if (showAnims) {
      const filtered = catalog.filter((it) => {
        if (activeAvatarCat !== 'all' && activeAvatarCat !== 'animations' && !q) return false;
        if (q && !it.name.toLowerCase().includes(q) && !it.catLabel.toLowerCase().includes(q)) return false;
        return true;
      });

      if (filtered.length) {
        const invSec = el('div', 'av-sec');
        invSec.append(el('div', 'av-sec-title', `Animations (${filtered.length})`));
        const grid = el('div', 'av-inv-grid');
        for (const item of filtered) {
          const eq = item.isEquipped();
          const sel = selectedInvItemId === item.id;
          const card = el('div', `av-inv-card${eq ? ' equipped' : ''}${sel ? ' selected' : ''}`, '', () => {
            selectedInvItemId = item.id;
            renderPanelScroll();
          });
          const thumb = el('div', 'av-thumb');
          thumb.innerHTML = item.thumb;
          if (eq) thumb.append(el('span', 'av-badge', 'Equipped'));
          const actBtn = el('button', eq ? 'av-inv-btn eq' : 'av-inv-btn', eq ? 'Unequip' : 'Equip', (e) => {
            e.stopPropagation();
            selectedInvItemId = item.id;
            if (eq) item.unequip(); else item.equip();
            syncAvatarToWorld();
            page('skin');
          });
          card.append(thumb, el('div', 'av-inv-name', item.name), el('div', 'av-inv-cat', item.catLabel), actBtn);
          grid.append(card);
        }
        invSec.append(grid);
        scrollArea.append(invSec);
      } else if (activeAvatarCat === 'animations' || q) {
        scrollArea.append(el('div', 'av-empty', `No items found matching "${avatarSearchQuery}".`));
      }
    }

    renderDetailBar();
  }

  renderPanelScroll();
  layout.append(stageCard, panel);
  shell.append(header, layout);
  container.append(shell);
}

document.querySelectorAll('[data-p]').forEach((btnEl) => {
  btnEl.onclick = () => page(btnEl.dataset.p);
});
