/* =========================================================================
 * OnxO Studio — Real Lua 5.3 Scripting Engine (Fengari + Roblox-style API)
 * ========================================================================= */
(() => {
  let runToken = 0;
  let isPaused = false;
  let runtimeParts = new Map(); // id -> { obj, mesh, orig }
  let runtimeInstances = new Map(); // id -> { id, className, name, ... }
  let runtimeGuis = []; // DOM nodes created by Lua ScreenGui/Frame/TextLabel/TextButton
  let touchedState = new Set(); // "partId" currently overlapping player
  let pendingTimers = new Set();

  function clearTimers() {
    for (const tid of pendingTimers) clearTimeout(tid);
    pendingTimers.clear();
  }

  // Luau -> Lua 5.3 transpiler (outside strings and comments):
  // 1) Compound assignments: +=, -=, *=, /=, %=, ..=, ^=
  // 2) `continue` inside while / for loops via Lua 5.3 `goto`
  function transpileLuau(src) {
    if (typeof src !== 'string' || !src) return src || '';
    const tokens = [];
    const n = src.length;
    let i = 0;
    while (i < n) {
      const ch = src[i];
      // Line or block comment
      if (ch === '-' && src[i + 1] === '-') {
        if (src[i + 2] === '[') {
          let eq = 0, j = i + 3;
          while (j < n && src[j] === '=') { eq++; j++; }
          if (src[j] === '[') {
            const close = ']' + '='.repeat(eq) + ']';
            const end = src.indexOf(close, j + 1);
            const stop = end === -1 ? n : end + close.length;
            tokens.push({ t: 'com', v: src.slice(i, stop) });
            i = stop; continue;
          }
        }
        const nl = src.indexOf('\n', i);
        const stop = nl === -1 ? n : nl;
        tokens.push({ t: 'com', v: src.slice(i, stop) });
        i = stop; continue;
      }
      // Long string [[...]] or [=[...]=]
      if (ch === '[') {
        let eq = 0, j = i + 1;
        while (j < n && src[j] === '=') { eq++; j++; }
        if (src[j] === '[') {
          const close = ']' + '='.repeat(eq) + ']';
          const end = src.indexOf(close, j + 1);
          const stop = end === -1 ? n : end + close.length;
          tokens.push({ t: 'str', v: src.slice(i, stop) });
          i = stop; continue;
        }
      }
      // Quoted string
      if (ch === '"' || ch === "'") {
        let j = i + 1;
        while (j < n) {
          if (src[j] === '\\') { j += 2; continue; }
          if (src[j] === ch || src[j] === '\n') { if (src[j] === ch) j++; break; }
          j++;
        }
        tokens.push({ t: 'str', v: src.slice(i, j) });
        i = j; continue;
      }
      // Whitespace
      if (/\s/.test(ch)) {
        let j = i + 1;
        while (j < n && /\s/.test(src[j])) j++;
        tokens.push({ t: 'ws', v: src.slice(i, j) });
        i = j; continue;
      }
      // Identifier / keyword
      if (/[A-Za-z_]/.test(ch)) {
        let j = i + 1;
        while (j < n && /[A-Za-z0-9_]/.test(src[j])) j++;
        tokens.push({ t: 'id', v: src.slice(i, j) });
        i = j; continue;
      }
      // Compound assignment operators
      const three = src.slice(i, i + 3);
      const two = src.slice(i, i + 2);
      if (three === '..=') { tokens.push({ t: 'op', v: '..=' }); i += 3; continue; }
      if (two === '+=' || two === '-=' || two === '*=' || two === '/=' || two === '%=' || two === '^=') {
        tokens.push({ t: 'op', v: two }); i += 2; continue;
      }
      tokens.push({ t: 'sym', v: ch });
      i++;
    }

    // Pass 1: rewrite `continue` to `goto __onx_cont_N` and inject `::__onx_cont_N::` before loop `end`
    let contId = 0;
    const blockStack = []; // { kind: 'loop'|'other', label: string|null, used: boolean }
    const loopStack = [];
    for (let k = 0; k < tokens.length; k++) {
      const tk = tokens[k];
      if (tk.t !== 'id') continue;
      const w = tk.v;
      if (w === 'for' || w === 'while') {
        const lbl = '__onx_cont_' + (++contId);
        const blk = { kind: 'loop', label: lbl, used: false };
        blockStack.push(blk);
        loopStack.push(blk);
      } else if (w === 'repeat') {
        const lbl = '__onx_cont_' + (++contId);
        const blk = { kind: 'repeat', label: lbl, used: false };
        blockStack.push(blk);
        loopStack.push(blk);
      } else if (w === 'if' || w === 'function') {
        blockStack.push({ kind: 'other' });
      } else if (w === 'do') {
        // `do` belongs to `for`/`while` if top of stack is a loop awaiting `do`, else standalone `do..end`
        const top = blockStack[blockStack.length - 1];
        if (!top || top.kind !== 'loop' || top.hasDo) {
          blockStack.push({ kind: 'other' });
        } else {
          top.hasDo = true;
        }
      } else if (w === 'continue') {
        const curLoop = loopStack[loopStack.length - 1];
        if (curLoop) {
          curLoop.used = true;
          tk.v = 'goto ' + curLoop.label;
        }
      } else if (w === 'until') {
        const blk = blockStack.pop();
        if (blk && blk.kind === 'repeat') {
          loopStack.pop();
          if (blk.used) tk.v = '::' + blk.label + ':: until';
        }
      } else if (w === 'end') {
        const blk = blockStack.pop();
        if (blk && blk.kind === 'loop') {
          loopStack.pop();
          if (blk.used) tk.v = '::' + blk.label + ':: end';
        }
      }
    }

    let out = tokens.map((tk) => tk.v).join('');
    // Pass 2: rewrite compound assignments line-by-line (skipping lines inside strings/comments via simple token-aware regex on non-string/comment lines)
    // Rebuild from tokens so we never touch strings or comments!
    const compoundMap = { '+=': '+', '-=': '-', '*=': '*', '/=': '/', '%=': '%', '^=': '^', '..=': '..' };
    const lines = [];
    let curLine = [];
    for (const tk of tokens) {
      if (tk.t === 'ws' && tk.v.includes('\n')) {
        const parts = tk.v.split('\n');
        curLine.push({ t: 'ws', v: parts[0] });
        lines.push(curLine);
        for (let p = 1; p < parts.length - 1; p++) lines.push([{ t: 'ws', v: parts[p] }]);
        curLine = [{ t: 'ws', v: parts[parts.length - 1] }];
      } else {
        curLine.push(tk);
      }
    }
    lines.push(curLine);

    return lines.map((lineTks) => {
      const opIdx = lineTks.findIndex((tk) => tk.t === 'op' && compoundMap[tk.v]);
      if (opIdx === -1) return lineTks.map((tk) => tk.v).join('');
      const op = compoundMap[lineTks[opIdx].v];
      // Find start of statement on this line (after `;` or `do` or `then` or start of line)
      let lhsStart = 0;
      for (let idx = opIdx - 1; idx >= 0; idx--) {
        const tk = lineTks[idx];
        if ((tk.t === 'sym' && tk.v === ';') || (tk.t === 'id' && (tk.v === 'do' || tk.v === 'then' || tk.v === 'else'))) {
          lhsStart = idx + 1;
          break;
        }
      }
      const prefix = lineTks.slice(0, lhsStart).map((tk) => tk.v).join('');
      const lhs = lineTks.slice(lhsStart, opIdx).map((tk) => tk.v).join('').trim();
      const leadWs = (lineTks[lhsStart]?.t === 'ws' ? lineTks[lhsStart].v : '');
      // RHS runs until end of line or trailing comment
      let rhsEnd = lineTks.length;
      if (lineTks[rhsEnd - 1]?.t === 'com') rhsEnd--;
      const rhs = lineTks.slice(opIdx + 1, rhsEnd).map((tk) => tk.v).join('').trim();
      const trailCom = rhsEnd < lineTks.length ? ' ' + lineTks[rhsEnd].v : '';
      if (!lhs || !rhs) return lineTks.map((tk) => tk.v).join('');
      return `${prefix}${leadWs}${lhs} = ${lhs} ${op} (${rhs})${trailCom}`;
    }).join('\n');
  }
  window.__onxTranspileLuau = transpileLuau;

  function color3ToHex(r, g, b) {
    const c = (v) => Math.max(0, Math.min(255, Math.round((Number(v) || 0) * 255)))
      .toString(16)
      .padStart(2, '0');
    return '#' + c(r) + c(g) + c(b);
  }

  function hexToColor3(hex) {
    const clean = String(hex || '#ffffff').replace('#', '');
    const n = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16) || 0xffffff;
    return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  }

  function ensureRuntimeGuiStage() {
    const stage = $('gui-stage');
    if (!stage) return null;
    stage.hidden = false;
    return stage;
  }

  function createRuntimePart(id, name, className) {
    const type = className === 'SpawnLocation' ? 'Spawn' : 'Part';
    const [rough, metal] = MAT.Plastic;
    const mesh = new T.Mesh(
      geos[type] || geos.Part,
      new T.MeshStandardMaterial({
        color: '#a3a2a5',
        roughness: rough,
        metalness: metal,
        transparent: false,
        opacity: 1
      })
    );
    mesh.position.set(0, 2, 0);
    mesh.scale.set(4, 1, 2);
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.id = id;
    world.add(mesh);

    const obj = {
      id,
      type,
      name: name || className,
      p: [0, 2, 0],
      r: [0, 0, 0],
      s: [4, 1, 2],
      color: '#a3a2a5',
      mat: 'Plastic',
      alpha: 0,
      visible: true,
      anchored: true,
      collide: true,
      runtimeOnly: true
    };
    runtimeParts.set(id, { obj, mesh, orig: null });
    return obj;
  }

  const hostBridge = {
    log(msg) {
      log(String(msg));
    },
    warn(msg) {
      log('[Warn] ' + String(msg));
    },
    error(msg) {
      log('[Lua Error] ' + String(msg));
    },
    now() {
      return performance.now() / 1000;
    },
    getLocalPlayerInfo() {
      const lp = playersService.localPlayer;
      return lp
        ? JSON.stringify({ name: lp.name, displayName: lp.displayName, userId: lp.userId })
        : '';
    },
    getWorkspaceObjects() {
      return JSON.stringify(
        objs.map((o) => ({
          id: o.id,
          type: o.type,
          name: o.name,
          parentId: o.parentId || null,
          p: o.p || [0, 0, 0],
          r: o.r || [0, 0, 0],
          s: o.s || [1, 1, 1],
          color: o.color || '#4d9be8',
          mat: o.mat || 'Plastic',
          alpha: o.alpha || 0,
          visible: o.visible !== false,
          anchored: o.anchored !== false,
          collide: o.collide !== false,
          value: o.value,
          source: o.source
        }))
      );
    },
    createPart(id, name, className) {
      createRuntimePart(id, name, className);
    },
    destroyPart(id) {
      const entry = runtimeParts.get(id);
      if (!entry) return;
      if (entry.mesh) {
        entry.mesh.visible = false;
        if (entry.obj.runtimeOnly) {
          world.remove(entry.mesh);
          entry.mesh.material?.dispose?.();
          runtimeParts.delete(id);
        } else {
          entry.obj.collide = false;
          entry.obj.visible = false;
        }
      }
    },
    setPartProp(id, prop, a, b, c) {
      const entry = runtimeParts.get(id);
      if (!entry) return;
      const { obj, mesh } = entry;
      if (prop === 'Name') obj.name = String(a);
      else if (prop === 'Position') {
        obj.p = [+a || 0, +b || 0, +c || 0];
        mesh?.position.set(obj.p[0], obj.p[1], obj.p[2]);
      } else if (prop === 'Orientation') {
        obj.r = [+a || 0, +b || 0, +c || 0];
        mesh?.rotation.set(...obj.r.map(T.MathUtils.degToRad));
      } else if (prop === 'Size') {
        obj.s = [Math.max(0.05, +a || 1), Math.max(0.05, +b || 1), Math.max(0.05, +c || 1)];
        mesh?.scale.set(obj.s[0], obj.s[1], obj.s[2]);
      } else if (prop === 'Color') {
        obj.color = color3ToHex(a, b, c);
        if (mesh?.material) mesh.material.color.set(obj.color);
      } else if (prop === 'Transparency') {
        obj.alpha = Math.max(0, Math.min(1, +a || 0));
        if (mesh?.material) {
          mesh.material.transparent = obj.alpha > 0;
          mesh.material.opacity = 1 - obj.alpha;
          mesh.material.needsUpdate = true;
        }
      } else if (prop === 'Visible') {
        obj.visible = !!a;
        if (mesh) mesh.visible = obj.visible;
      } else if (prop === 'CanCollide') {
        obj.collide = !!a;
      } else if (prop === 'Anchored') {
        obj.anchored = !!a;
      } else if (prop === 'Material') {
        const matName = String(a);
        if (MAT[matName]) {
          obj.mat = matName;
          const [rough, metal] = MAT[matName];
          const mats = Array.isArray(mesh?.material) ? mesh.material : (mesh?.material ? [mesh.material] : []);
          for (const mt of mats) {
            mt.roughness = rough;
            mt.metalness = metal;
          }
        }
      } else if (prop === 'Texture') {
        const texId = String(a || '').trim();
        obj.textureId = texId;
        const tex = texId && window.__onxAssets?.getThreeTexture ? window.__onxAssets.getThreeTexture(texId) : null;
        const mats = Array.isArray(mesh?.material) ? mesh.material : (mesh?.material ? [mesh.material] : []);
        for (const mt of mats) {
          mt.map = tex || null;
          mt.needsUpdate = true;
        }
      }
    },
    getPartProp(id, prop) {
      const entry = runtimeParts.get(id);
      if (!entry) return null;
      const { obj, mesh } = entry;
      if (prop === 'Position') return JSON.stringify(mesh ? mesh.position.toArray() : obj.p);
      if (prop === 'Orientation') return JSON.stringify(obj.r);
      if (prop === 'Size') return JSON.stringify(mesh ? mesh.scale.toArray() : obj.s);
      if (prop === 'Color') return JSON.stringify(hexToColor3(obj.color));
      return null;
    },
    transpileLuau(src) {
      return transpileLuau(src);
    },
    getHumanoidProp(prop) {
      if (prop === 'Health') return playerStatus.hp;
      if (prop === 'MaxHealth') return playerStatus.maxHp;
      if (prop === 'WalkSpeed') return Math.round(16 * settings.walkSpeed * 10) / 10;
      if (prop === 'JumpPower') return Math.round(50 * settings.jumpPower);
      if (prop === 'JumpHeight') return Math.round((Math.pow(12.5 * settings.jumpPower, 2) / 64) * 100) / 100;
      if (prop === 'Sit') return typeof humanoidState !== 'undefined' ? !!humanoidState.sit : false;
      if (prop === 'AutoRotate') return typeof humanoidState !== 'undefined' ? humanoidState.autoRotate !== false : true;
      if (prop === 'MoveDirection') return JSON.stringify(window.__onxMoveDir || [0, 0, 0]);
      if (prop === 'State') return typeof humanoidState !== 'undefined' ? (humanoidState.state || 'Running') : 'Running';
      if (prop === 'RootPosition') return JSON.stringify(hero.position.toArray());
      if (prop === 'RootVelocity') return JSON.stringify([typeof velX === 'number' ? velX : 0, typeof vy === 'number' ? vy : 0, typeof velZ === 'number' ? velZ : 0]);
      return 0;
    },
    setHumanoidProp(prop, val, b, c) {
      if (prop === 'Health') {
        const next = Math.max(0, Math.min(playerStatus.maxHp, Math.round(+val || 0)));
        setPlayerHealth(next);
        if (next <= 0) {
          window.__onxLuaFireHumanoidDied?.();
          log('Character died. Respawning...');
          respawnPlayer();
        }
      } else if (prop === 'MaxHealth') {
        playerStatus.maxHp = Math.max(1, Math.round(+val || 100));
        setPlayerHealth(Math.min(playerStatus.hp, playerStatus.maxHp));
      } else if (prop === 'WalkSpeed') {
        settings.walkSpeed = Math.max(0.1, (+val || 16) / 16);
      } else if (prop === 'JumpPower') {
        settings.jumpPower = Math.max(0.1, (+val || 50) / 50);
      } else if (prop === 'Sit') {
        if (typeof humanoidState !== 'undefined') humanoidState.sit = !!val;
      } else if (prop === 'AutoRotate') {
        if (typeof humanoidState !== 'undefined') humanoidState.autoRotate = !!val;
      } else if (prop === 'TakeDamage') {
        const amt = Math.max(0, +val || 0);
        damagePlayer(amt);
        if (playerStatus.hp <= 0) window.__onxLuaFireHumanoidDied?.();
      } else if (prop === 'RootPosition' || prop === 'MoveTo') {
        hero.position.set(+val || 0, +b || 0, +c || 0);
        avatar.position.copy(hero.position);
      } else if (prop === 'RootVelocity') {
        if (typeof velX === 'number') velX = +val || 0;
        if (typeof vy === 'number') vy = +b || 0;
        if (typeof velZ === 'number') velZ = +c || 0;
        if ((+b || 0) > 0 && typeof ground === 'boolean') ground = false;
      } else if (prop === 'Move') {
        window.__onxLuaMoveVec = [+val || 0, +b || 0, +c || 0];
      } else if (prop === 'ChangeState') {
        const st = String(val || 'Running');
        if (typeof humanoidState !== 'undefined') humanoidState.state = st;
        if (st === 'Jumping' && typeof ground === 'boolean' && ground) {
          if (typeof vy === 'number') vy = 12.5 * settings.jumpPower;
          ground = false;
        } else if (st === 'Seated' && typeof humanoidState !== 'undefined') {
          humanoidState.sit = true;
        } else if (st === 'Dead') {
          setPlayerHealth(0);
          window.__onxLuaFireHumanoidDied?.();
          respawnPlayer();
        }
      }
    },
    kickPlayer(reason) {
      log('[Kick] ' + String(reason || 'Kicked from game by script'));
      setTimeout(() => { if (typeof playing !== 'undefined' && playing && typeof setPlay === 'function') setPlay(false); }, 0);
    },
    isKeyDown(keyName) {
      if (typeof Input === 'undefined' || !Input.keys) return false;
      const k = String(keyName || '');
      const code = k.length === 1 && /[A-Za-z]/.test(k) ? 'Key' + k.toUpperCase() : ({
        LeftShift: 'ShiftLeft', RightShift: 'ShiftRight', Return: 'Enter', LeftControl: 'ControlLeft', RightControl: 'ControlRight',
        Up: 'ArrowUp', Down: 'ArrowDown', Left: 'ArrowLeft', Right: 'ArrowRight',
        One: 'Digit1', Two: 'Digit2', Three: 'Digit3', Four: 'Digit4', Five: 'Digit5', Six: 'Digit6', Seven: 'Digit7', Eight: 'Digit8', Nine: 'Digit9', Zero: 'Digit0'
      }[k] || k);
      return Input.keys.has(code);
    },
    getMouseState() {
      const ms = window.__onxMouseState || { x: 0, y: 0, hitPos: [0, 0, 0], targetId: null };
      return JSON.stringify(ms);
    },
    setLighting(prop, a, b, c) {
      if (prop === 'Brightness') {
        lightingService.brightness = Math.max(0, Math.min(5, +a || 0));
        sun.intensity = lightingService.brightness;
      } else if (prop === 'Ambient') {
        lightingService.ambient = color3ToHex(a, b, c);
        hemiLight.color.set(lightingService.ambient);
      }
    },
    syncLeaderstats(jsonCols) {
      try {
        const cols = JSON.parse(jsonCols || '[]');
        window.__luaLeaderstats = Array.isArray(cols) ? cols : [];
        updateLeaderboard();
      } catch (_) {}
    },
    upsertGui(jsonGui) {
      try {
        const g = JSON.parse(jsonGui);
        const stage = ensureRuntimeGuiStage();
        if (!stage) return;
        let el = stage.querySelector(`[data-lua-gui="${g.id}"]`);
        if (!g.visible || !g.inPlayerGui || g.className === 'ScreenGui') {
          if (el) el.remove();
          return;
        }
        if (!el) {
          el = document.createElement(g.className === 'TextButton' ? 'button' : 'div');
          el.dataset.luaGui = g.id;
          el.className = 'gui-node';
          if (g.className === 'TextButton') {
            el.onclick = (e) => {
              e.stopPropagation();
              window.__onxLuaFireGuiClick?.(g.id);
            };
          }
          stage.append(el);
          runtimeGuis.push(el);
        }
        el.style.left = `calc(${g.xs * 100}% + ${g.xo}px)`;
        el.style.top = `calc(${g.ys * 100}% + ${g.yo}px)`;
        el.style.width = `calc(${g.ws * 100}% + ${g.wo}px)`;
        el.style.height = `calc(${g.hs * 100}% + ${g.ho}px)`;
        el.style.transform = `translate(${-g.ax * 100}%, ${-g.ay * 100}%)`;
        el.style.background = g.bg;
        el.style.color = g.tc;
        el.style.opacity = String(1 - g.alpha);
        el.style.fontSize = `${g.textSize}px`;
        el.style.borderRadius = '6px';
        if ((g.className === 'ImageLabel' || g.className === 'ImageButton') && g.image) {
          const resolved = window.__onxAssets?.resolve ? window.__onxAssets.resolve(g.image) : g.image;
          let img = el.querySelector('img');
          if (!img) {
            img = document.createElement('img');
            img.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;';
            el.replaceChildren(img);
          }
          img.src = resolved;
        } else {
          el.textContent = g.text || '';
        }
      } catch (_) {}
    },
    removeGui(id) {
      document.querySelectorAll(`[data-lua-gui="${id}"]`).forEach((el) => el.remove());
    },
    getRunToken() {
      return runToken;
    },
    scheduleResume(coId, delaySec, token) {
      if (token !== runToken || !playing) return;
      const ms = Math.max(0, (Number(delaySec) || 0) * 1000);
      const tid = setTimeout(() => {
        pendingTimers.delete(tid);
        if (token !== runToken || !playing) return;
        if (isPaused) { this.scheduleResume(coId, 0.05, token); return; }
        window.__onxLuaResumeCo?.(coId);
      }, ms);
      pendingTimers.add(tid);
    }
  };

  window.__OnxOLuaBridge = hostBridge;

  // Lua 5.3 Bootstrap implementing Roblox APIs cleanly inside Lua
  const LUA_BOOTSTRAP = `
local js = require("js")
local bridge = js.global.__OnxOLuaBridge

local function createRobloxEnv(a, b)
  local token = (type(b) == "number" and b) or (type(a) == "number" and a) or bridge:getRunToken()
  local env = {}
  for k, v in pairs(_G) do env[k] = v end

  local coroutines = {}
  local nextCoId = 0

  local function runCoroutine(co, ...)
    local ok, sig, arg = coroutine.resume(co, ...)
    if not ok then
      bridge:error(tostring(sig))
      return
    end
    if coroutine.status(co) == "suspended" and sig == "__WAIT__" then
      nextCoId = nextCoId + 1
      local cid = nextCoId
      coroutines[cid] = co
      bridge:scheduleResume(cid, tonumber(arg) or 0, token)
    end
  end

  js.global.__onxLuaResumeCo = function(_, cid)
    local co = coroutines[cid]
    if co then
      coroutines[cid] = nil
      runCoroutine(co, 0.016)
    end
  end

  env.print = function(...)
    local args = {...}
    local out = {}
    for i = 1, select("#", ...) do out[i] = tostring(args[i]) end
    bridge:log(table.concat(out, " "))
  end

  env.warn = function(...)
    local args = {...}
    local out = {}
    for i = 1, select("#", ...) do out[i] = tostring(args[i]) end
    bridge:warn(table.concat(out, " "))
  end

  env.tick = function() return bridge:now() end

  env.task = {
    wait = function(sec)
      return coroutine.yield("__WAIT__", tonumber(sec) or 0)
    end,
    spawn = function(fn, ...)
      local args = {...}
      local co = coroutine.create(function() fn(table.unpack(args)) end)
      runCoroutine(co)
    end,
    defer = function(fn, ...)
      local args = {...}
      local co = coroutine.create(function()
        coroutine.yield("__WAIT__", 0)
        fn(table.unpack(args))
      end)
      runCoroutine(co)
    end,
    delay = function(sec, fn, ...)
      local args = {...}
      local co = coroutine.create(function()
        coroutine.yield("__WAIT__", tonumber(sec) or 0)
        fn(table.unpack(args))
      end)
      runCoroutine(co)
    end
  }
  env.wait = env.task.wait
  env.spawn = env.task.spawn

  -- Enum
  local Enum = {}
  local function defEnum(typeName, items)
    local enumObj = { __type = "Enum", Name = typeName }
    local list = {}
    for idx, name in ipairs(items) do
      local item = setmetatable({ __type = "EnumItem", Name = name, Value = idx - 1, EnumType = enumObj }, {
        __tostring = function() return "Enum." .. typeName .. "." .. name end
      })
      enumObj[name] = item
      table.insert(list, item)
    end
    function enumObj:GetEnumItems() return list end
    Enum[typeName] = enumObj
  end
  defEnum("HumanoidStateType", { "Running", "Jumping", "Freefall", "Landed", "Seated", "Dead", "Idle", "Climbing", "Swimming", "Physics" })
  defEnum("Material", { "Plastic", "SmoothPlastic", "Wood", "Metal", "Neon", "Glass", "Grass", "Concrete", "Brick", "Cobblestone", "Ice", "Sand" })
  defEnum("KeyCode", { "W", "A", "S", "D", "Space", "LeftShift", "RightShift", "E", "Q", "F", "R", "T", "G", "Tab", "Return", "Escape", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Zero", "Up", "Down", "Left", "Right" })
  defEnum("UserInputType", { "Keyboard", "MouseButton1", "MouseButton2", "MouseMovement", "Touch" })
  defEnum("EasingStyle", { "Linear", "Sine", "Quad", "Cubic", "Quart", "Quint", "Exponential", "Circular", "Back", "Bounce", "Elastic" })
  defEnum("EasingDirection", { "In", "Out", "InOut" })
  defEnum("NormalId", { "Top", "Bottom", "Front", "Back", "Left", "Right" })
  env.Enum = Enum

  -- TweenInfo
  local TweenInfo = {}
  function TweenInfo.new(time, easingStyle, easingDirection, repeatCount, reverses, delayTime)
    return {
      __type = "TweenInfo",
      Time = tonumber(time) or 1,
      EasingStyle = easingStyle or Enum.EasingStyle.Quad,
      EasingDirection = easingDirection or Enum.EasingDirection.Out,
      RepeatCount = tonumber(repeatCount) or 0,
      Reverses = reverses == true,
      DelayTime = tonumber(delayTime) or 0
    }
  end
  env.TweenInfo = TweenInfo

  env.typeof = function(v)
    local t = type(v)
    if t == "table" and v.__type then return v.__type end
    return t
  end

  -- Signal (RBXScriptSignal)
  local function newSignal()
    local listeners = {}
    local sig = { __type = "RBXScriptSignal" }
    function sig:Connect(fn)
      local conn = { Connected = true, _fn = fn }
      function conn:Disconnect()
        self.Connected = false
      end
      table.insert(listeners, conn)
      return conn
    end
    function sig:Wait()
      local co = coroutine.running()
      local conn
      conn = sig:Connect(function(...)
        conn:Disconnect()
        runCoroutine(co, ...)
      end)
      return coroutine.yield()
    end
    function sig:_fire(...)
      local args = {...}
      for i = #listeners, 1, -1 do
        local c = listeners[i]
        if not c.Connected then
          table.remove(listeners, i)
        else
          local fn = c._fn
          local co = coroutine.create(function() fn(table.unpack(args)) end)
          runCoroutine(co)
        end
      end
    end
    return sig
  end

  -- Vector3
  local Vector3 = {}
  local v3mt = {}
  v3mt.__index = function(self, k)
    if k == "Magnitude" then return math.sqrt(self.X*self.X + self.Y*self.Y + self.Z*self.Z) end
    if k == "Unit" then
      local m = self.Magnitude
      if m == 0 then return Vector3.new(0, 0, 0) end
      return Vector3.new(self.X/m, self.Y/m, self.Z/m)
    end
    return Vector3[k]
  end
  v3mt.__add = function(a, b) return Vector3.new(a.X + b.X, a.Y + b.Y, a.Z + b.Z) end
  v3mt.__sub = function(a, b) return Vector3.new(a.X - b.X, a.Y - b.Y, a.Z - b.Z) end
  v3mt.__unm = function(a) return Vector3.new(-a.X, -a.Y, -a.Z) end
  v3mt.__mul = function(a, b)
    if type(a) == "number" then return Vector3.new(a*b.X, a*b.Y, a*b.Z) end
    if type(b) == "number" then return Vector3.new(a.X*b, a.Y*b, a.Z*b) end
    return Vector3.new(a.X*b.X, a.Y*b.Y, a.Z*b.Z)
  end
  v3mt.__div = function(a, b)
    if type(b) == "number" then return Vector3.new(a.X/b, a.Y/b, a.Z/b) end
    return Vector3.new(a.X/b.X, a.Y/b.Y, a.Z/b.Z)
  end
  v3mt.__tostring = function(a) return string.format("%g, %g, %g", a.X, a.Y, a.Z) end
  function Vector3.new(x, y, z)
    return setmetatable({ __type = "Vector3", X = x or 0, Y = y or 0, Z = z or 0 }, v3mt)
  end
  function Vector3:Lerp(goal, alpha)
    return self + (goal - self) * alpha
  end
  Vector3.zero = Vector3.new(0, 0, 0)
  Vector3.one = Vector3.new(1, 1, 1)
  env.Vector3 = Vector3

  -- Vector2 & UDim2
  local Vector2 = {}
  function Vector2.new(x, y) return { __type = "Vector2", X = x or 0, Y = y or 0 } end
  env.Vector2 = Vector2

  local UDim2 = {}
  function UDim2.new(xs, xo, ys, yo)
    return { __type = "UDim2", X = { Scale = xs or 0, Offset = xo or 0 }, Y = { Scale = ys or 0, Offset = yo or 0 } }
  end
  function UDim2.fromScale(xs, ys) return UDim2.new(xs, 0, ys, 0) end
  function UDim2.fromOffset(xo, yo) return UDim2.new(0, xo, 0, yo) end
  env.UDim2 = UDim2

  -- Color3
  local Color3 = {}
  local c3mt = { __tostring = function(c) return string.format("%g, %g, %g", c.R, c.G, c.B) end }
  function Color3.new(r, g, b)
    return setmetatable({ __type = "Color3", R = r or 0, G = g or 0, B = b or 0 }, c3mt)
  end
  function Color3.fromRGB(r, g, b)
    return Color3.new((r or 0)/255, (g or 0)/255, (b or 0)/255)
  end
  function Color3.fromHSV(h, s, v)
    local i = math.floor(h * 6)
    local f = h * 6 - i
    local p, q, t = v * (1 - s), v * (1 - f * s), v * (1 - (1 - f) * s)
    local m = i % 6
    if m == 0 then return Color3.new(v, t, p)
    elseif m == 1 then return Color3.new(q, v, p)
    elseif m == 2 then return Color3.new(p, v, t)
    elseif m == 3 then return Color3.new(p, q, v)
    elseif m == 4 then return Color3.new(t, p, v)
    else return Color3.new(v, p, q) end
  end
  env.Color3 = Color3

  -- BrickColor
  local BRICK_PALETTE = {
    ["White"] = {242, 243, 243}, ["Institutional white"] = {248, 248, 248},
    ["Black"] = {27, 42, 53}, ["Really black"] = {17, 17, 17},
    ["Bright red"] = {196, 40, 28}, ["Really red"] = {255, 0, 0},
    ["Bright blue"] = {13, 105, 172}, ["Really blue"] = {0, 0, 255},
    ["Bright green"] = {75, 151, 75}, ["Lime green"] = {0, 255, 0},
    ["Bright yellow"] = {245, 205, 48}, ["New Yeller"] = {255, 255, 0},
    ["Bright orange"] = {218, 133, 65}, ["Neon orange"] = {213, 115, 61},
    ["Bright violet"] = {107, 50, 124}, ["Hot pink"] = {255, 0, 191},
    ["Cyan"] = {4, 175, 236}, ["Toothpaste"] = {0, 255, 255},
    ["Medium stone grey"] = {163, 162, 165}, ["Dark stone grey"] = {99, 95, 98},
    ["Gold"] = {239, 184, 56}, ["Sand yellow"] = {149, 137, 136}
  }
  local BRICK_NAMES = {}
  for k, _ in pairs(BRICK_PALETTE) do table.insert(BRICK_NAMES, k) end

  local BrickColor = {}
  function BrickColor.new(name)
    local rgb = BRICK_PALETTE[name] or {math.random(60, 255), math.random(60, 255), math.random(60, 255)}
    return { __type = "BrickColor", Name = tostring(name or "Medium stone grey"), Color = Color3.fromRGB(rgb[1], rgb[2], rgb[3]) }
  end
  function BrickColor.Random()
    local name = BRICK_NAMES[math.random(1, #BRICK_NAMES)]
    return BrickColor.new(name)
  end
  env.BrickColor = BrickColor

  -- CFrame (position-focused)
  local CFrame = {}
  local cfmt = {}
  cfmt.__index = function(self, k)
    if k == "X" then return self.Position.X end
    if k == "Y" then return self.Position.Y end
    if k == "Z" then return self.Position.Z end
    return CFrame[k]
  end
  cfmt.__mul = function(a, b)
    if type(b) == "table" and b.__type == "Vector3" then return a.Position + b end
    if type(b) == "table" and b.__type == "CFrame" then return CFrame.new(a.Position + b.Position) end
    return a
  end
  function CFrame.new(x, y, z)
    local pos = (type(x) == "table" and x.__type == "Vector3") and x or Vector3.new(x or 0, y or 0, z or 0)
    return setmetatable({ __type = "CFrame", Position = pos }, cfmt)
  end
  env.CFrame = CFrame

  -- Instance tree & sync
  local instancesById = {}
  local partHitSignals = {}
  local guiClickSignals = {}
  local instanceCounter = 0

  local function jsonEscape(s)
    local b = string.char(92)
    local q = string.char(34)
    s = tostring(s)
      :gsub(b, b .. b)
      :gsub(q, b .. q)
      :gsub(string.char(10), b .. "n")
      :gsub(string.char(13), b .. "r")
      :gsub(string.char(9), b .. "t")
    return q .. s .. q
  end
  local function toJson(v)
    local t = type(v)
    if v == nil then return "null" end
    if t == "boolean" then return v and "true" or "false" end
    if t == "number" then return (v ~= v or v == math.huge or v == -math.huge) and "0" or tostring(v) end
    if t == "string" then return jsonEscape(v) end
    if t == "table" then
      local isArr = (#v > 0)
      if isArr then
        local parts = {}
        for i = 1, #v do parts[i] = toJson(v[i]) end
        return "[" .. table.concat(parts, ",") .. "]"
      else
        local parts = {}
        for k, val in pairs(v) do
          table.insert(parts, jsonEscape(k) .. ":" .. toJson(val))
        end
        return "{" .. table.concat(parts, ",") .. "}"
      end
    end
    return jsonEscape(tostring(v))
  end

  local function syncLeaderstatsIfNeeded(inst)
    local lp = env.game and env.game.Players and env.game.Players.LocalPlayer
    if not lp then return end
    local ls = lp:FindFirstChild("leaderstats")
    if not ls then
      bridge:syncLeaderstats("[]")
      return
    end
    local cols = {}
    for _, ch in ipairs(ls:GetChildren()) do
      if ch.ClassName == "IntValue" or ch.ClassName == "NumberValue" or ch.ClassName == "StringValue" or ch.ClassName == "BoolValue" then
        table.insert(cols, { name = ch.Name, value = ch.Value })
      end
    end
    bridge:syncLeaderstats(toJson(cols))
  end

  local function isUnderPlayerGui(inst)
    local p = rawget(inst, "_parent")
    while p do
      if p.ClassName == "PlayerGui" or p.ClassName == "StarterGui" then return true end
      p = rawget(p, "_parent")
    end
    return false
  end

  local function syncGuiElement(inst)
    local cls = rawget(inst, "ClassName")
    if cls ~= "ScreenGui" and cls ~= "Frame" and cls ~= "TextLabel" and cls ~= "TextButton" and cls ~= "ImageLabel" and cls ~= "ImageButton" then return end
    local props = rawget(inst, "_props")
    local pos = props.Position or UDim2.fromScale(0.5, 0.5)
    local sz = props.Size or UDim2.fromOffset(180, 50)
    local anc = props.AnchorPoint or Vector2.new(0.5, 0.5)
    local bg = props.BackgroundColor3 or Color3.fromRGB(25, 35, 55)
    local tc = props.TextColor3 or Color3.fromRGB(255, 255, 255)
    local hex = function(c)
      return string.format("#%02x%02x%02x", math.floor(c.R*255), math.floor(c.G*255), math.floor(c.B*255))
    end
    local payload = {
      id = rawget(inst, "_id"),
      className = cls,
      inPlayerGui = isUnderPlayerGui(inst),
      visible = props.Visible ~= false,
      xs = pos.X.Scale, xo = pos.X.Offset, ys = pos.Y.Scale, yo = pos.Y.Offset,
      ws = sz.X.Scale, wo = sz.X.Offset, hs = sz.Y.Scale, ho = sz.Y.Offset,
      ax = anc.X, ay = anc.Y,
      bg = hex(bg),
      tc = hex(tc),
      alpha = props.BackgroundTransparency or 0,
      text = tostring(props.Text or ""),
      textSize = tonumber(props.TextSize) or 14,
      image = tostring(props.Image or "")
    }
    bridge:upsertGui(toJson(payload))
  end

  local InstanceMethods = {}
  function InstanceMethods:GetChildren()
    local res = {}
    for _, ch in ipairs(self._children) do table.insert(res, ch) end
    return res
  end
  function InstanceMethods:FindFirstChild(name, recursive)
    for _, ch in ipairs(self._children) do
      if ch.Name == name then return ch end
    end
    if recursive then
      for _, ch in ipairs(self._children) do
        local found = ch:FindFirstChild(name, true)
        if found then return found end
      end
    end
    return nil
  end
  function InstanceMethods:FindFirstChildOfClass(className)
    for _, ch in ipairs(self._children) do
      if ch.ClassName == className then return ch end
    end
    return nil
  end
  function InstanceMethods:FindFirstChildWhichIsA(className)
    for _, ch in ipairs(self._children) do
      if ch:IsA(className) then return ch end
    end
    return nil
  end
  function InstanceMethods:WaitForChild(name, timeout)
    local found = self:FindFirstChild(name)
    if found then return found end
    local elapsed = 0
    local limit = tonumber(timeout) or 5
    while not found and elapsed < limit do
      local dt = env.task.wait(0.05)
      elapsed = elapsed + (tonumber(dt) or 0.05)
      found = self:FindFirstChild(name)
    end
    return found
  end
  function InstanceMethods:IsA(cls)
    if self.ClassName == cls then return true end
    if cls == "BasePart" and (self.ClassName == "Part" or self.ClassName == "SpawnLocation" or self.ClassName == "MeshPart" or self.ClassName == "Wedge" or self.ClassName == "Sphere" or self.ClassName == "Cylinder") then
      return true
    end
    return false
  end
  function InstanceMethods:GetDescendants()
    local res = {}
    local function walk(node)
      for _, ch in ipairs(node._children) do
        table.insert(res, ch)
        walk(ch)
      end
    end
    walk(self)
    return res
  end
  function InstanceMethods:GetPropertyChangedSignal(propName)
    local map = rawget(self, "_propSignals")
    if not map then map = {}; rawset(self, "_propSignals", map) end
    if not map[propName] then map[propName] = newSignal() end
    return map[propName]
  end
  local function firePropSignals(inst, propName, changedArg)
    local map = rawget(inst, "_propSignals")
    if map and map[propName] then map[propName]:_fire() end
    local ch = rawget(inst, "_changed")
    if ch then ch:_fire(changedArg ~= nil and changedArg or propName) end
  end
  function InstanceMethods:Destroy()
    for i = #self._children, 1, -1 do
      self._children[i]:Destroy()
    end
    local oldParent = rawget(self, "_parent")
    if oldParent then
      for i, ch in ipairs(oldParent._children) do
        if ch == self then table.remove(oldParent._children, i) break end
      end
      rawset(self, "_parent", nil)
      local cr = rawget(oldParent, "_childRemoved")
      if cr then cr:_fire(self) end
      local anc = rawget(self, "_ancestryChanged")
      if anc then anc:_fire(self, nil) end
    end
    if self:IsA("BasePart") then bridge:destroyPart(self._id) end
    bridge:removeGui(self._id)
    syncLeaderstatsIfNeeded(self)
  end
  function InstanceMethods:Clone()
    local c = env.Instance.new(self.ClassName)
    c.Name = self.Name
    for k, v in pairs(self._props) do c._props[k] = v end
    return c
  end

  local instMT = {}
  instMT.__index = function(self, k)
    if InstanceMethods[k] then return InstanceMethods[k] end
    if k == "Parent" then return rawget(self, "_parent") end
    if k == "Changed" then
      local ch = rawget(self, "_changed")
      if not ch then ch = newSignal(); rawset(self, "_changed", ch) end
      return ch
    end
    if k == "ChildAdded" then
      local ca = rawget(self, "_childAdded")
      if not ca then ca = newSignal(); rawset(self, "_childAdded", ca) end
      return ca
    end
    if k == "ChildRemoved" then
      local cr = rawget(self, "_childRemoved")
      if not cr then cr = newSignal(); rawset(self, "_childRemoved", cr) end
      return cr
    end
    if k == "AncestryChanged" then
      local ac = rawget(self, "_ancestryChanged")
      if not ac then ac = newSignal(); rawset(self, "_ancestryChanged", ac) end
      return ac
    end
    local id = rawget(self, "_id")
    if k == "Touched" then
      if not partHitSignals[id] then partHitSignals[id] = newSignal() end
      return partHitSignals[id]
    end
    if k == "MouseButton1Click" then
      if not guiClickSignals[id] then guiClickSignals[id] = newSignal() end
      return guiClickSignals[id]
    end
    if k == "CharacterAdded" then
      local ca = rawget(self, "_charAdded")
      if not ca then ca = newSignal(); rawset(self, "_charAdded", ca) end
      return ca
    end
    if k == "CharacterRemoving" then
      local cr = rawget(self, "_charRemoving")
      if not cr then cr = newSignal(); rawset(self, "_charRemoving", cr) end
      return cr
    end
    local liveRead = rawget(self, "_liveRead")
    if liveRead and liveRead[k] then return liveRead[k]() end
    local props = rawget(self, "_props")
    if props and props[k] ~= nil then return props[k] end
    if k == "BrickColor" and props and props.Color then
      return { Name = "Custom", Color = props.Color }
    end
    local children = rawget(self, "_children") or {}
    for _, ch in ipairs(children) do
      if rawget(ch, "Name") == k then return ch end
    end
    return nil
  end

  instMT.__newindex = function(self, k, v)
    if type(k) == "string" and k:sub(1, 1) == "_" then
      rawset(self, k, v)
      return
    end
    local id = rawget(self, "_id")
    if k == "Parent" then
      local oldParent = rawget(self, "_parent")
      if oldParent == v then return end
      if oldParent then
        local oldChildren = rawget(oldParent, "_children")
        if oldChildren then
          for i, ch in ipairs(oldChildren) do
            if ch == self then table.remove(oldChildren, i) break end
          end
        end
        local cr = rawget(oldParent, "_childRemoved")
        if cr then cr:_fire(self) end
      end
      rawset(self, "_parent", v)
      if v then
        local newChildren = rawget(v, "_children")
        if newChildren then table.insert(newChildren, self) end
        local ca = rawget(v, "_childAdded")
        if ca then ca:_fire(self) end
      end
      local ac = rawget(self, "_ancestryChanged")
      if ac then ac:_fire(self, v) end
      firePropSignals(self, "Parent")
      if self:IsA("BasePart") then bridge:setPartProp(id, "Visible", v ~= nil) end
      syncLeaderstatsIfNeeded(self)
      syncGuiElement(self)
      return
    end
    if k == "Name" then
      rawset(self, "Name", tostring(v))
      if self:IsA("BasePart") then bridge:setPartProp(id, "Name", rawget(self, "Name")) end
      firePropSignals(self, "Name")
      syncLeaderstatsIfNeeded(self)
      return
    end
    local liveWrite = rawget(self, "_liveWrite")
    if liveWrite and liveWrite[k] then
      liveWrite[k](v)
      firePropSignals(self, k)
      return
    end
    local props = rawget(self, "_props")
    local old = props[k]
    props[k] = v
    if k == "Value" then
      firePropSignals(self, "Value", v)
      syncLeaderstatsIfNeeded(self)
    else
      if old ~= v then firePropSignals(self, k) end
      if self:IsA("BasePart") then
        if k == "Position" and type(v) == "table" then bridge:setPartProp(id, "Position", v.X, v.Y, v.Z)
        elseif (k == "Orientation" or k == "Rotation") and type(v) == "table" then bridge:setPartProp(id, "Orientation", v.X, v.Y, v.Z)
        elseif k == "Size" and type(v) == "table" then bridge:setPartProp(id, "Size", v.X, v.Y, v.Z)
        elseif k == "Color" and type(v) == "table" then bridge:setPartProp(id, "Color", v.R, v.G, v.B)
        elseif k == "BrickColor" and type(v) == "table" and v.Color then
          props.Color = v.Color
          bridge:setPartProp(id, "Color", v.Color.R, v.Color.G, v.Color.B)
        elseif k == "Transparency" then bridge:setPartProp(id, "Transparency", tonumber(v) or 0)
        elseif k == "Anchored" then bridge:setPartProp(id, "Anchored", v == true)
        elseif k == "CanCollide" then bridge:setPartProp(id, "CanCollide", v == true)
        elseif k == "Visible" then bridge:setPartProp(id, "Visible", v == true)
        elseif k == "Material" then bridge:setPartProp(id, "Material", type(v) == "table" and v.Name or tostring(v))
        elseif k == "Texture" or k == "TextureID" or k == "TextureId" then bridge:setPartProp(id, "Texture", tostring(v or ""))
        end
      elseif self.ClassName == "Texture" or self.ClassName == "Decal" then
        if (k == "Texture" or k == "TextureID" or k == "TextureId") and self._parent and self._parent:IsA("BasePart") then
          bridge:setPartProp(self._parent._id, "Texture", tostring(v or ""))
        end
      end
    end
    if old ~= v then syncGuiElement(self) end
  end
  instMT.__tostring = function(self) return self.Name end

  local function makeInstance(className, name, id)
    if not id then
      instanceCounter = instanceCounter + 1
      id = "lua_" .. tostring(instanceCounter)
    end
    local inst = {
      __type = "Instance",
      _id = id,
      ClassName = className,
      Name = name or className,
      _parent = nil,
      _children = {},
      _props = {}
    }
    if className == "IntValue" or className == "NumberValue" then inst._props.Value = 0
    elseif className == "StringValue" then inst._props.Value = ""
    elseif className == "BoolValue" then inst._props.Value = false
    elseif className == "Part" or className == "SpawnLocation" then
      inst._props.Position = Vector3.new(0, 2, 0)
      inst._props.Size = Vector3.new(4, 1, 2)
      inst._props.Orientation = Vector3.new(0, 0, 0)
      inst._props.Color = Color3.fromRGB(163, 162, 165)
      inst._props.Transparency = 0
      inst._props.Anchored = true
      inst._props.CanCollide = true
    end
    instancesById[id] = inst
    return setmetatable(inst, instMT)
  end

  env.Instance = {
    new = function(className, parent)
      local inst = makeInstance(className, className)
      if className == "Part" or className == "SpawnLocation" then
        bridge:createPart(inst._id, inst.Name, className)
      end
      if parent then inst.Parent = parent end
      return inst
    end
  }

  -- Build Game & Services
  local Workspace = makeInstance("Workspace", "Workspace", "svc:Workspace")
  local Players = makeInstance("Players", "Players", "svc:Players")
  local ReplicatedFirst = makeInstance("ReplicatedFirst", "ReplicatedFirst", "svc:ReplicatedFirst")
  local ReplicatedStorage = makeInstance("ReplicatedStorage", "ReplicatedStorage", "svc:ReplicatedStorage")
  local ServerScriptService = makeInstance("ServerScriptService", "ServerScriptService", "svc:ServerScriptService")
  local ServerStorage = makeInstance("ServerStorage", "ServerStorage", "svc:ServerStorage")
  local StarterGui = makeInstance("StarterGui", "StarterGui", "svc:StarterGui")
  local StarterPlayer = makeInstance("StarterPlayer", "StarterPlayer", "svc:StarterPlayer")
  local SoundService = makeInstance("SoundService", "SoundService", "svc:SoundService")
  local Teams = makeInstance("Teams", "Teams", "svc:Teams")
  local MaterialService = makeInstance("MaterialService", "MaterialService", "svc:MaterialService")
  local Lighting = makeInstance("Lighting", "Lighting", "svc:Lighting")
  Lighting._liveWrite = {
    Brightness = function(v) bridge:setLighting("Brightness", tonumber(v) or 2) end,
    Ambient = function(v) if type(v) == "table" then bridge:setLighting("Ambient", v.R, v.G, v.B) end end
  }
  local RunService = makeInstance("RunService", "RunService", "svc:RunService")
  local heartbeatSig = newSignal()
  RunService._props.Heartbeat = heartbeatSig
  RunService._props.RenderStepped = heartbeatSig

  Players._props.PlayerAdded = newSignal()
  Players._props.PlayerRemoving = newSignal()

  local moduleCache = {}
  env.require = function(mod)
    if type(mod) ~= "table" or rawget(mod, "ClassName") ~= "ModuleScript" then
      error("require() requires a ModuleScript")
    end
    local mid = rawget(mod, "_id")
    if moduleCache[mid] ~= nil then return moduleCache[mid] end
    local src = bridge:transpileLuau(rawget(mod, "_source") or "return {}")
    local mEnv = setmetatable({ script = mod }, { __index = env, __newindex = env })
    local chunk, err = load(src, "@" .. tostring(mod.Name), "t", mEnv)
    if not chunk then error(tostring(err)) end
    local res = chunk()
    moduleCache[mid] = res
    return res
  end

  -- Populate Workspace objects from studio
  local rawObjs = js.global.JSON:parse(bridge:getWorkspaceObjects())
  for i = 0, rawObjs.length - 1 do
    local o = rawObjs[i]
    local cls = (o.type == "Spawn") and "SpawnLocation" or o.type
    local inst = makeInstance(cls, o.name, o.id)
    if o.value ~= nil then inst._props.Value = o.value end
    if o.source ~= nil then rawset(inst, "_source", o.source) end
    if inst:IsA("BasePart") then
      inst._props.Position = Vector3.new(o.p[0], o.p[1], o.p[2])
      inst._props.Orientation = Vector3.new(o.r[0], o.r[1], o.r[2])
      inst._props.Size = Vector3.new(o.s[0], o.s[1], o.s[2])
      local clean = tostring(o.color):gsub("#", "")
      local r = tonumber(clean:sub(1, 2), 16) or 128
      local g = tonumber(clean:sub(3, 4), 16) or 128
      local b = tonumber(clean:sub(5, 6), 16) or 128
      inst._props.Color = Color3.fromRGB(r, g, b)
      inst._props.Transparency = o.alpha or 0
      inst._props.Anchored = o.anchored ~= false
      inst._props.CanCollide = o.collide ~= false
      inst._props.Visible = o.visible ~= false
    end
  end

  -- TweenService
  local TweenService = makeInstance("TweenService", "TweenService", "svc:TweenService")
  local function applyEase(t, style, dir)
    local sName = type(style) == "table" and style.Name or tostring(style or "Quad")
    local dName = type(dir) == "table" and dir.Name or tostring(dir or "Out")
    local function easeIn(x)
      if sName == "Linear" then return x
      elseif sName == "Sine" then return 1 - math.cos(x * math.pi / 2)
      elseif sName == "Cubic" then return x * x * x
      elseif sName == "Quart" then return x * x * x * x
      elseif sName == "Quint" then return x * x * x * x * x
      elseif sName == "Exponential" then return x == 0 and 0 or math.pow(2, 10 * x - 10)
      elseif sName == "Circular" then return 1 - math.sqrt(math.max(0, 1 - x * x))
      elseif sName == "Back" then local c = 1.70158; return (c + 1) * x * x * x - c * x * x
      elseif sName == "Bounce" then
        local u = 1 - x
        local n1, d1 = 7.5625, 2.75
        local b
        if u < 1 / d1 then b = n1 * u * u
        elseif u < 2 / d1 then u = u - 1.5 / d1; b = n1 * u * u + 0.75
        elseif u < 2.5 / d1 then u = u - 2.25 / d1; b = n1 * u * u + 0.9375
        else u = u - 2.625 / d1; b = n1 * u * u + 0.984375 end
        return 1 - b
      elseif sName == "Elastic" then
        if x == 0 or x == 1 then return x end
        return -math.pow(2, 10 * x - 10) * math.sin((x * 10 - 10.75) * (2 * math.pi / 3))
      else return x * x end
    end
    if dName == "In" then return easeIn(t)
    elseif dName == "InOut" then
      return t < 0.5 and (easeIn(t * 2) / 2) or (1 - easeIn((1 - t) * 2) / 2)
    else
      return 1 - easeIn(1 - t)
    end
  end
  local function lerpVal(a, b, alpha)
    if type(a) == "number" and type(b) == "number" then return a + (b - a) * alpha end
    if type(a) == "table" and type(b) == "table" then
      if a.__type == "Vector3" then return Vector3.new(a.X + (b.X - a.X) * alpha, a.Y + (b.Y - a.Y) * alpha, a.Z + (b.Z - a.Z) * alpha) end
      if a.__type == "Color3" then return Color3.new(a.R + (b.R - a.R) * alpha, a.G + (b.G - a.G) * alpha, a.B + (b.B - a.B) * alpha) end
      if a.__type == "UDim2" then
        return UDim2.new(
          a.X.Scale + (b.X.Scale - a.X.Scale) * alpha, a.X.Offset + (b.X.Offset - a.X.Offset) * alpha,
          a.Y.Scale + (b.Y.Scale - a.Y.Scale) * alpha, a.Y.Offset + (b.Y.Offset - a.Y.Offset) * alpha
        )
      end
    end
    return alpha >= 1 and b or a
  end
  function TweenService:Create(inst, info, goals)
    info = info or TweenInfo.new(1)
    local tw = { __type = "Tween", Instance = inst, TweenInfo = info, Completed = newSignal(), PlaybackState = "Begin", _cancelled = false }
    function tw:Cancel() self._cancelled = true; self.PlaybackState = "Cancelled" end
    function tw:Pause() self._cancelled = true; self.PlaybackState = "Paused" end
    function tw:Play()
      self._cancelled = false
      self.PlaybackState = "Playing"
      local starts = {}
      for k, _ in pairs(goals or {}) do starts[k] = inst[k] end
      local dur = math.max(0.016, tonumber(info.Time) or 1)
      local co = coroutine.create(function()
        if (info.DelayTime or 0) > 0 then env.task.wait(info.DelayTime) end
        local loops = (info.RepeatCount or 0) < 0 and math.huge or ((info.RepeatCount or 0) + 1)
        for _ = 1, loops do
          if self._cancelled then return end
          local elapsed = 0
          while elapsed < dur do
            if self._cancelled then return end
            local dt = tonumber(env.task.wait(0.016)) or 0.016
            elapsed = math.min(dur, elapsed + dt)
            local a = applyEase(elapsed / dur, info.EasingStyle, info.EasingDirection)
            for k, gVal in pairs(goals or {}) do
              if starts[k] ~= nil then inst[k] = lerpVal(starts[k], gVal, a) end
            end
          end
          if info.Reverses then
            local el2 = 0
            while el2 < dur do
              if self._cancelled then return end
              local dt = tonumber(env.task.wait(0.016)) or 0.016
              el2 = math.min(dur, el2 + dt)
              local a = applyEase(1 - (el2 / dur), info.EasingStyle, info.EasingDirection)
              for k, gVal in pairs(goals or {}) do
                if starts[k] ~= nil then inst[k] = lerpVal(starts[k], gVal, a) end
              end
            end
          end
        end
        self.PlaybackState = "Completed"
        self.Completed:_fire()
      end)
      runCoroutine(co)
    end
    return tw
  end

  -- UserInputService
  local UserInputService = makeInstance("UserInputService", "UserInputService", "svc:UserInputService")
  UserInputService._props.InputBegan = newSignal()
  UserInputService._props.InputEnded = newSignal()
  function UserInputService:IsKeyDown(keyCode)
    local name = type(keyCode) == "table" and keyCode.Name or tostring(keyCode or "")
    return bridge:isKeyDown(name) == true
  end

  -- CollectionService
  local CollectionService = makeInstance("CollectionService", "CollectionService", "svc:CollectionService")
  local tagAddedSigs, tagRemovedSigs = {}, {}
  function CollectionService:AddTag(inst, tag)
    if type(inst) ~= "table" then return end
    local tags = rawget(inst, "_tags")
    if not tags then tags = {}; rawset(inst, "_tags", tags) end
    if not tags[tag] then
      tags[tag] = true
      if tagAddedSigs[tag] then tagAddedSigs[tag]:_fire(inst) end
    end
  end
  function CollectionService:RemoveTag(inst, tag)
    if type(inst) ~= "table" then return end
    local tags = rawget(inst, "_tags")
    if tags and tags[tag] then
      tags[tag] = nil
      if tagRemovedSigs[tag] then tagRemovedSigs[tag]:_fire(inst) end
    end
  end
  function CollectionService:HasTag(inst, tag)
    local tags = type(inst) == "table" and rawget(inst, "_tags")
    return tags ~= nil and tags[tag] == true
  end
  function CollectionService:GetTags(inst)
    local out = {}
    local tags = type(inst) == "table" and rawget(inst, "_tags")
    if tags then for t, _ in pairs(tags) do table.insert(out, t) end end
    return out
  end
  function CollectionService:GetTagged(tag)
    local out = {}
    for _, inst in pairs(instancesById) do
      local tags = rawget(inst, "_tags")
      if tags and tags[tag] then table.insert(out, inst) end
    end
    return out
  end
  function CollectionService:GetInstanceAddedSignal(tag)
    if not tagAddedSigs[tag] then tagAddedSigs[tag] = newSignal() end
    return tagAddedSigs[tag]
  end
  function CollectionService:GetInstanceRemovedSignal(tag)
    if not tagRemovedSigs[tag] then tagRemovedSigs[tag] = newSignal() end
    return tagRemovedSigs[tag]
  end

  -- Debris
  local Debris = makeInstance("Debris", "Debris", "svc:Debris")
  function Debris:AddItem(inst, lifetime)
    env.task.delay(tonumber(lifetime) or 10, function()
      if inst and inst.Destroy then pcall(function() inst:Destroy() end) end
    end)
  end

  -- HttpService
  local HttpService = makeInstance("HttpService", "HttpService", "svc:HttpService")
  local function jsToLua(v)
    local t = type(v)
    if t ~= "userdata" and t ~= "table" then return v end
    if v == nil or v == js.null then return nil end
    if js.global.Array:isArray(v) then
      local arr = {}
      for idx = 0, v.length - 1 do arr[idx + 1] = jsToLua(v[idx]) end
      return arr
    end
    local tbl = {}
    local keys = js.global.Object:keys(v)
    for idx = 0, keys.length - 1 do
      local key = keys[idx]
      tbl[key] = jsToLua(v[key])
    end
    return tbl
  end
  function HttpService:JSONEncode(val) return toJson(val) end
  function HttpService:JSONDecode(str) return jsToLua(js.global.JSON:parse(tostring(str))) end
  function HttpService:GenerateGUID(wrapInCurlyBraces)
    local tpl = "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx"
    local guid = tpl:gsub("[xy]", function(c)
      local r = math.random(0, 15)
      local v = (c == "x") and r or ((r % 4) + 8)
      return string.format("%x", v)
    end)
    return wrapInCurlyBraces == false and guid or ("{" .. guid .. "}")
  end

  local serviceMap = {
    Workspace = Workspace,
    Players = Players,
    ReplicatedFirst = ReplicatedFirst,
    ReplicatedStorage = ReplicatedStorage,
    ServerScriptService = ServerScriptService,
    ServerStorage = ServerStorage,
    StarterGui = StarterGui,
    StarterPlayer = StarterPlayer,
    SoundService = SoundService,
    Teams = Teams,
    MaterialService = MaterialService,
    Lighting = Lighting,
    RunService = RunService,
    TweenService = TweenService,
    UserInputService = UserInputService,
    CollectionService = CollectionService,
    Debris = Debris,
    HttpService = HttpService
  }

  for i = 0, rawObjs.length - 1 do
    local o = rawObjs[i]
    local inst = instancesById[o.id]
    local pid = o.parentId
    if pid and instancesById[pid] then
      inst._parent = instancesById[pid]
      table.insert(instancesById[pid]._children, inst)
    elseif pid and tostring(pid):sub(1, 4) == "svc:" then
      local svc = serviceMap[tostring(pid):sub(5)] or Workspace
      inst._parent = svc
      table.insert(svc._children, inst)
    else
      inst._parent = Workspace
      table.insert(Workspace._children, inst)
    end
  end

  -- Setup LocalPlayer + Character + Humanoid + Full Rig
  local lpJson = bridge:getLocalPlayerInfo()
  local localPlayer = nil
  local localHumanoid = nil
  local localMouse = nil
  if lpJson ~= "" then
    local lpData = js.global.JSON:parse(lpJson)
    localPlayer = makeInstance("Player", lpData.name, "player:local")
    localPlayer._props.DisplayName = lpData.displayName
    localPlayer._props.UserId = lpData.userId
    localPlayer._parent = Players
    table.insert(Players._children, localPlayer)

    local mouseBtn1Down, mouseBtn1Up, mouseBtn2Down = newSignal(), newSignal(), newSignal()
    localMouse = setmetatable({ __type = "Mouse", Button1Down = mouseBtn1Down, Button1Up = mouseBtn1Up, Button2Down = mouseBtn2Down }, {
      __index = function(_, k)
        local ms = js.global.JSON:parse(bridge:getMouseState())
        if k == "X" then return ms.x or 0 end
        if k == "Y" then return ms.y or 0 end
        if k == "Hit" then return CFrame.new(ms.hitPos[0] or 0, ms.hitPos[1] or 0, ms.hitPos[2] or 0) end
        if k == "Target" then return ms.targetId and instancesById[ms.targetId] or nil end
        return nil
      end
    })
    function localPlayer:Kick(reason)
      bridge:kickPlayer(tostring(reason or "Kicked by script"))
    end
    function localPlayer:GetMouse()
      return localMouse
    end

    local char = makeInstance("Model", lpData.name, "player:char")
    local hum = makeInstance("Humanoid", "Humanoid", "player:hum")
    localHumanoid = hum
    hum._props.Died = newSignal()
    hum._props.HealthChanged = newSignal()
    hum._liveRead = {
      Health = function() return bridge:getHumanoidProp("Health") end,
      MaxHealth = function() return bridge:getHumanoidProp("MaxHealth") end,
      WalkSpeed = function() return bridge:getHumanoidProp("WalkSpeed") end,
      JumpPower = function() return bridge:getHumanoidProp("JumpPower") end,
      JumpHeight = function() return bridge:getHumanoidProp("JumpHeight") end,
      Sit = function() return bridge:getHumanoidProp("Sit") end,
      AutoRotate = function() return bridge:getHumanoidProp("AutoRotate") end,
      MoveDirection = function()
        local arr = js.global.JSON:parse(bridge:getHumanoidProp("MoveDirection"))
        return Vector3.new(arr[0] or 0, arr[1] or 0, arr[2] or 0)
      end
    }
    hum._liveWrite = {
      Health = function(v)
        bridge:setHumanoidProp("Health", tonumber(v) or 100)
        hum._props.HealthChanged:_fire(bridge:getHumanoidProp("Health"))
      end,
      MaxHealth = function(v) bridge:setHumanoidProp("MaxHealth", tonumber(v) or 100) end,
      WalkSpeed = function(v) bridge:setHumanoidProp("WalkSpeed", tonumber(v) or 16) end,
      JumpPower = function(v) bridge:setHumanoidProp("JumpPower", tonumber(v) or 50) end,
      Sit = function(v) bridge:setHumanoidProp("Sit", v == true) end,
      AutoRotate = function(v) bridge:setHumanoidProp("AutoRotate", v == true) end
    }
    hum.TakeDamage = function(_, amt)
      bridge:setHumanoidProp("TakeDamage", tonumber(amt) or 0)
      hum._props.HealthChanged:_fire(bridge:getHumanoidProp("Health"))
    end
    hum.MoveTo = function(_, pos)
      if type(pos) == "table" then bridge:setHumanoidProp("MoveTo", pos.X, pos.Y, pos.Z) end
    end
    hum.Move = function(_, dir)
      if type(dir) == "table" then bridge:setHumanoidProp("Move", dir.X, dir.Y, dir.Z) end
    end
    hum.GetState = function()
      local s = bridge:getHumanoidProp("State")
      return Enum.HumanoidStateType[s] or Enum.HumanoidStateType.Running
    end
    hum.ChangeState = function(_, st)
      local name = type(st) == "table" and st.Name or tostring(st or "Running")
      bridge:setHumanoidProp("ChangeState", name)
    end
    hum._parent = char
    table.insert(char._children, hum)

    local animator = makeInstance("Animator", "Animator", "player:animator")
    function animator:LoadAnimation(anim)
      local track = { __type = "AnimationTrack", Animation = anim, IsPlaying = false, Stopped = newSignal(), Speed = 1 }
      function track:Play() self.IsPlaying = true end
      function track:Stop() self.IsPlaying = false; self.Stopped:_fire() end
      function track:AdjustSpeed(sp) self.Speed = tonumber(sp) or 1 end
      return track
    end
    animator._parent = hum
    table.insert(hum._children, animator)

    local hrp = makeInstance("Part", "HumanoidRootPart", "player:hrp")
    hrp._liveRead = {
      Position = function()
        local arr = js.global.JSON:parse(bridge:getHumanoidProp("RootPosition"))
        return Vector3.new(arr[0], arr[1], arr[2])
      end,
      AssemblyLinearVelocity = function()
        local arr = js.global.JSON:parse(bridge:getHumanoidProp("RootVelocity"))
        return Vector3.new(arr[0], arr[1], arr[2])
      end,
      Velocity = function()
        local arr = js.global.JSON:parse(bridge:getHumanoidProp("RootVelocity"))
        return Vector3.new(arr[0], arr[1], arr[2])
      end
    }
    hrp._liveWrite = {
      Position = function(v)
        if type(v) == "table" then bridge:setHumanoidProp("RootPosition", v.X, v.Y, v.Z) end
      end,
      AssemblyLinearVelocity = function(v)
        if type(v) == "table" then bridge:setHumanoidProp("RootVelocity", v.X, v.Y, v.Z) end
      end,
      Velocity = function(v)
        if type(v) == "table" then bridge:setHumanoidProp("RootVelocity", v.X, v.Y, v.Z) end
      end
    }
    hrp._parent = char
    table.insert(char._children, hrp)
    char._props.PrimaryPart = hrp

    for _, partName in ipairs({ "Head", "Torso", "Left Arm", "Right Arm", "Left Leg", "Right Leg" }) do
      local bp = makeInstance("Part", partName, "player:part:" .. partName)
      bp._liveRead = {
        Position = function()
          local arr = js.global.JSON:parse(bridge:getHumanoidProp("RootPosition"))
          return Vector3.new(arr[0], arr[1], arr[2])
        end
      }
      bp._parent = char
      table.insert(char._children, bp)
    end

    local playerGui = makeInstance("PlayerGui", "PlayerGui", "player:gui")
    playerGui._parent = localPlayer
    table.insert(localPlayer._children, playerGui)

    localPlayer._props.Character = char
    Players._props.LocalPlayer = localPlayer
  end

  function Players:GetPlayers()
    local t = {}
    if localPlayer then table.insert(t, localPlayer) end
    return t
  end
  function Players:GetPlayerFromCharacter(ch)
    if localPlayer and ch == localPlayer.Character then return localPlayer end
    return nil
  end

  local game = makeInstance("DataModel", "Game", "game")
  for k, svc in pairs(serviceMap) do
    game._props[k] = svc
    table.insert(game._children, svc)
  end
  function game:GetService(name)
    return serviceMap[name]
  end

  env.game = game
  env.workspace = Workspace

  -- Hooks called by JS tick / UI
  js.global.__onxLuaFirePlayerAdded = function()
    if localPlayer then Players._props.PlayerAdded:_fire(localPlayer) end
  end
  js.global.__onxLuaFireCharacterAdded = function()
    if localPlayer and localPlayer.Character then
      local ca = rawget(localPlayer, "_charAdded")
      if ca then ca:_fire(localPlayer.Character) end
    end
  end
  js.global.__onxLuaFireCharacterRemoving = function()
    if localPlayer and localPlayer.Character then
      local cr = rawget(localPlayer, "_charRemoving")
      if cr then cr:_fire(localPlayer.Character) end
    end
  end
  js.global.__onxLuaFireHumanoidDied = function()
    if localHumanoid then localHumanoid._props.Died:_fire() end
  end
  js.global.__onxLuaStep = function(_, dt)
    heartbeatSig:_fire(tonumber(dt) or 0.016)
  end
  js.global.__onxLuaFireTouched = function(_, partId)
    local sig = partHitSignals[partId]
    if sig and localPlayer and localPlayer.Character then
      local hrp = localPlayer.Character:FindFirstChild("HumanoidRootPart")
      if hrp then sig:_fire(hrp) end
    end
  end
  js.global.__onxLuaFireGuiClick = function(_, guiId)
    local sig = guiClickSignals[guiId]
    if sig then sig:_fire() end
  end
  js.global.__onxLuaFireInput = function(_, isBegan, keyName, inputTypeName, processed)
    local sig = isBegan and UserInputService._props.InputBegan or UserInputService._props.InputEnded
    local io = {
      __type = "InputObject",
      KeyCode = Enum.KeyCode[keyName] or Enum.KeyCode.W,
      UserInputType = Enum.UserInputType[inputTypeName] or Enum.UserInputType.Keyboard
    }
    sig:_fire(io, processed == true)
  end
  js.global.__onxLuaFireMouse = function(_, btn, isDown)
    if not localMouse then return end
    if btn == 0 and isDown then localMouse.Button1Down:_fire()
    elseif btn == 0 and not isDown then localMouse.Button1Up:_fire()
    elseif btn == 2 and isDown then localMouse.Button2Down:_fire() end
  end
  js.global.__onxLuaRunScript = function(_, scriptId, source)
    local scriptInst = instancesById[scriptId] or makeInstance("Script", "Script", scriptId)
    local scriptEnv = setmetatable({ script = scriptInst }, { __index = env, __newindex = env })
    local luaSrc = bridge:transpileLuau(source)
    local chunk, err = load(luaSrc, "@" .. tostring(scriptInst.Name), "t", scriptEnv)
    if not chunk then
      bridge:error(tostring(err))
      return
    end
    local co = coroutine.create(chunk)
    runCoroutine(co)
  end

  return true
end

return createRobloxEnv
`;

  let luaEnvFactory = null;

  function ensureLuaVM() {
    if (typeof window.fengari === 'undefined') {
      log('[Lua] fengari-web.js not found');
      return false;
    }
    if (!luaEnvFactory) {
      try {
        luaEnvFactory = window.fengari.load(LUA_BOOTSTRAP)();
      } catch (e) {
        log('[Lua Init Error] ' + (e.message || e));
        return false;
      }
    }
    return true;
  }

  window.LuaEngine = {
    setPaused(p) {
      isPaused = !!p;
    },
    startAll() {
      this.stopAll();
      isPaused = false;
      runToken++;
      touchedState.clear();
      window.__luaLeaderstats = [];

      // Snapshot original workspace parts so Stop restores them cleanly
      for (const o of objs) {
        if (!GEO[o.type]) continue;
        const mesh = meshOf(o.id);
        if (mesh) {
          runtimeParts.set(o.id, {
            obj: o,
            mesh,
            orig: {
              p: [...o.p],
              r: [...o.r],
              s: [...o.s],
              color: o.color,
              mat: o.mat,
              alpha: o.alpha,
              visible: o.visible,
              anchored: o.anchored,
              collide: o.collide
            }
          });
        }
      }

      const scripts = objs.filter(
        (o) => (o.type === 'Script' || o.type === 'LocalScript') && !o.disabled && (o.source || '').trim()
      );
      if (!ensureLuaVM()) return;

      try {
        luaEnvFactory(runToken);
        for (const s of scripts) {
          window.__onxLuaRunScript?.(s.id, s.source);
        }
        // Fire PlayerAdded after scripts attach listeners
        if (scripts.length > 0) {
          window.__onxLuaFirePlayerAdded?.();
        }
      } catch (e) {
        log('[Lua Error] ' + (e.message || e));
      }
    },

    stopAll() {
      runToken++;
      clearTimers();
      touchedState.clear();
      window.__luaLeaderstats = [];

      for (const el of runtimeGuis) el.remove();
      runtimeGuis = [];
      document.querySelectorAll('[data-lua-gui]').forEach((el) => el.remove());

      for (const [, entry] of runtimeParts) {
        if (entry.obj.runtimeOnly) {
          world.remove(entry.mesh);
          entry.mesh.material?.dispose?.();
        } else if (entry.orig) {
          Object.assign(entry.obj, {
            p: [...entry.orig.p],
            r: [...entry.orig.r],
            s: [...entry.orig.s],
            color: entry.orig.color,
            mat: entry.orig.mat,
            alpha: entry.orig.alpha,
            visible: entry.orig.visible,
            anchored: entry.orig.anchored,
            collide: entry.orig.collide
          });
        }
      }
      window.__onxLuaFireCharacterRemoving?.();
      runtimeParts.clear();
      window.__onxLuaResumeCo = null;
      window.__onxLuaStep = null;
      window.__onxLuaFireTouched = null;
      window.__onxLuaFireGuiClick = null;
      window.__onxLuaRunScript = null;
      window.__onxLuaFirePlayerAdded = null;
      window.__onxLuaFireCharacterRemoving = null;
      window.__onxLuaFireInput = null;
      window.__onxLuaFireMouse = null;
    },

    step(dt, heroMesh) {
      if (!playing) return;
      window.__onxLuaStep?.(dt);

      if (heroMesh && window.__onxLuaFireTouched) {
        const hb = new T.Box3().setFromObject(heroMesh);
        hb.expandByScalar(0.12);
        for (const [id, entry] of runtimeParts) {
          if (!entry.mesh || !entry.mesh.visible) continue;
          const pb = new T.Box3().setFromObject(entry.mesh);
          const overlaps = hb.intersectsBox(pb);
          if (overlaps && !touchedState.has(id)) {
            touchedState.add(id);
            window.__onxLuaFireTouched(id);
          } else if (!overlaps && touchedState.has(id)) {
            touchedState.delete(id);
          }
        }
      }
    }
  };
})();
