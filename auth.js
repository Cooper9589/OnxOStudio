// ระบบเข้าสู่ระบบและท่าทางตัวละคร
let authMode = 'login';
let sessionCheckTimer = null;

function setBackgroundInert(locked) {
  document.querySelectorAll('body > :not(#auth):not(script):not(dialog)').forEach((el) => {
    el.inert = locked;
  });
}

function showStatus(message) {
  const statusEl = $('auth-status');
  const errEl = $('err');
  errEl.hidden = true;
  errEl.textContent = '';
  statusEl.textContent = message || '';
  statusEl.hidden = !message;
}

function showError(message) {
  const statusEl = $('auth-status');
  const errEl = $('err');
  statusEl.hidden = true;
  statusEl.textContent = '';
  errEl.textContent = message || '';
  errEl.hidden = !message;
}

function setMode(nextMode) {
  authMode = nextMode;
  const isLogin = nextMode === 'login';
  $('atitle').textContent = isLogin ? 'Sign In' : 'Create Account';
  $('go').textContent = isLogin ? 'Sign In' : 'Create Account';
  $('swap').textContent = isLogin ? 'Create Account' : 'Already have an account? Sign In';
  showError('');
}

$('swap').onclick = () => setMode(authMode === 'login' ? 'signup' : 'login');

$('eye').onclick = () => {
  const pwInput = $('pw');
  const shouldShow = pwInput.type === 'password';
  pwInput.type = shouldShow ? 'text' : 'password';
  $('eye').textContent = shouldShow ? 'Hide' : 'Show';
};

$('forgot').onclick = () => {
  showError('Automatic password reset is not available yet (no recovery email linked).');
};

async function signedIn(user) {
  window.__onxAccount = user.account;
  if (typeof loadAvatarConfig === 'function') {
    loadAvatarConfig(user.account, user.colors, user.avatarConfig);
  } else {
    skin = { ...DEFAULT, ...user.colors };
    paint(avatar);
  }
  document.body.classList.remove('in-editor');

  $('pw').value = '';
  $('auth').hidden = true;
  setBackgroundInert(false);
  $('me').textContent = user.account;

  showStatus('');
  if (typeof loadAccountSettings === 'function') await loadAccountSettings();
  page('home');

  // สร้างภาพพรีวิวเทมเพลตทีหลัง เพื่อไม่ให้หน้า Home หน่วงตอนเข้าสู่ระบบ
  setTimeout(() => {
    if (typeof makePreviews === 'function') makePreviews();
  }, 50);

  if (sessionCheckTimer) clearInterval(sessionCheckTimer);
  sessionCheckTimer = setInterval(() => {
    bridge().check().catch(expired);
  }, 5 * 60 * 1000);
}

function expired(err) {
  const msg = String(err?.message || '');
  if (msg.includes('เซสชันหมดอายุ') || msg.toLowerCase().includes('session expired')) {
    alert('Session expired. Please sign in again.');
    location.reload();
  }
}

async function submitAuth() {
  const account = $('acc').value.trim();
  const password = $('pw').value;

  if (!account) {
    showError('Please enter your username.');
    $('acc').focus();
    return;
  }
  if (!password) {
    showError('Please enter your password.');
    $('pw').focus();
    return;
  }
  if (authMode === 'signup' && password.length < 10) {
    showError('Password must be at least 10 characters long.');
    $('pw').focus();
    return;
  }

  $('go').disabled = true;
  showStatus(authMode === 'login' ? 'Signing in...' : 'Creating account...');

  try {
    const user = await bridge().auth(authMode, account, password, $('remember').checked);
    await signedIn(user);
  } catch (err) {
    showError(err.message || 'Unable to connect to server.');
  } finally {
    $('go').disabled = false;
  }
}

$('go').onclick = submitAuth;
$('auth').onkeydown = (e) => {
  if (e.key === 'Enter' && e.target.matches('input')) {
    submitAuth();
  }
};

$('logout').onclick = async () => {
  if (sessionCheckTimer) {
    clearInterval(sessionCheckTimer);
    sessionCheckTimer = null;
  }
  try {
    await bridge().logout();
  } catch (_) {
    // ปล่อยผ่านและรีโหลดกลับหน้าล็อกอิน
  }
  location.reload();
};

async function boot() {
  setBackgroundInert(true);
  showStatus('Checking session...');
  try {
    const user = await bridge().start();
    if (user) {
      await signedIn(user);
    } else {
      showStatus('');
    }
  } catch (err) {
    showError(err.message || 'Unable to connect to server.');
  }
}

// Character pose: [leftArm, rightArm, leftLeg, rightLeg]
const swingLimbs = (t, speed, amp) => {
  const val = Math.sin(t * speed) * amp;
  return [-val, val, val, -val];
};

const POSE = {
  idle: (t) => {
    const sway = Math.sin(t * 2) * 0.07;
    return [sway, -sway, 0, 0];
  },
  walk: (t) => swingLimbs(t, 9, 0.6),
  run: (t) => swingLimbs(t, 14, 1.15),
  jump: () => [2.7, 2.7, 0.5, -0.25],
  fall: () => [1.7, 1.7, 0.15, -0.3],
  land: () => [0.6, 0.6, 0.35, 0.35],
  dance: (t) => [
    1.8 + Math.sin(t * 7) * 0.7,
    1.8 - Math.sin(t * 7) * 0.7,
    Math.sin(t * 7) * 0.45,
    -Math.sin(t * 7) * 0.45
  ],
  wave: (t) => [2.5 + Math.sin(t * 8) * 0.45, -0.08, 0, 0],
  cheer: (t) => [2.6 + Math.sin(t * 9) * 0.35, 2.6 - Math.sin(t * 9) * 0.35, 0.12, -0.12],
  point: () => [0.08, 1.55, 0, 0]
};

function pose(root, state, t, dt) {
  const targets = POSE[state](t);
  const blend = Math.min(1, dt * 14);
  ['larm', 'rarm', 'lleg', 'rleg'].forEach((partName, idx) => {
    const joint = root.getObjectByName('j_' + partName);
    if (joint) {
      joint.rotation.z += (targets[idx] - joint.rotation.z) * blend;
    }
  });
}

if (location.protocol.startsWith('http') || window.pywebview?.api?.start) {
  boot();
} else {
  addEventListener('pywebviewready', boot);
}