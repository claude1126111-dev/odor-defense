/* 操作：虛擬類比搖桿、射擊鍵（多點觸控，Pointer Events）＋鍵盤（WASD／方向鍵、空白鍵） */
(function (OD) {
  const input = {
    stick: { x: 0, y: 0 },       // -1 ~ 1
    fireHeld: false,
    firePressed: false,          // 這一幀剛按下（由遊戲讀取後清掉）
    ragePressed: false,          // 按了狂暴鍵（由遊戲讀取後清掉）
    enabled: false,
  };
  const keys = new Set();
  let touchStick = { x: 0, y: 0 };
  let joyPointer = null, firePointers = new Set();
  let joyEl, knobEl, baseEl, shootEl;

  function setKnob(x, y) {
    if (!knobEl) return;
    const r = baseEl.clientWidth * 0.26;
    knobEl.style.transform = `translate(-50%, -50%) translate(${x * r}px, ${y * r}px)`;
  }

  function stickFromEvent(e) {
    const rect = baseEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2, cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.32;
    let dx = (e.clientX - cx) / maxR, dy = (e.clientY - cy) / maxR;
    const m = Math.hypot(dx, dy);
    if (m > 1) { dx /= m; dy /= m; }
    touchStick = { x: dx, y: dy };
    setKnob(dx, dy);
  }

  function releaseJoy() {
    joyPointer = null;
    touchStick = { x: 0, y: 0 };
    setKnob(0, 0);
    joyEl && joyEl.classList.remove('active');
  }

  function bind(root) {
    joyEl = root.querySelector('#joyZone');
    baseEl = root.querySelector('#joyBase');
    knobEl = root.querySelector('#joyKnob');
    shootEl = root.querySelector('#shootZone');
    const rageEl = root.querySelector('#rageBtn');
    if (rageEl) rageEl.addEventListener('pointerdown', (e) => { e.preventDefault(); input.ragePressed = true; });

    joyEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      if (joyPointer !== null) return;
      joyPointer = e.pointerId;
      try { joyEl.setPointerCapture(e.pointerId); } catch (_) { /* 忽略 */ }
      joyEl.classList.add('active');
      stickFromEvent(e);
    });
    joyEl.addEventListener('pointermove', (e) => {
      if (e.pointerId === joyPointer) stickFromEvent(e);
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) =>
      joyEl.addEventListener(t, (e) => { if (e.pointerId === joyPointer) releaseJoy(); }));

    shootEl.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      try { shootEl.setPointerCapture(e.pointerId); } catch (_) { /* 忽略 */ }
      firePointers.add(e.pointerId);
      input.fireHeld = true;
      input.firePressed = true;
      shootEl.classList.add('active');
    });
    ['pointerup', 'pointercancel', 'lostpointercapture'].forEach((t) =>
      shootEl.addEventListener(t, (e) => {
        firePointers.delete(e.pointerId);
        if (!firePointers.size && !keys.has(' ')) { input.fireHeld = false; shootEl.classList.remove('active'); }
      }));

    window.addEventListener('keydown', (e) => {
      const k = normKey(e);
      if (!k) return;
      if (input.enabled) e.preventDefault();
      if (k === 'rage') { input.ragePressed = true; return; }
      if (k === ' ' && !keys.has(' ')) { input.firePressed = true; shootEl.classList.add('active'); }
      keys.add(k);
      if (k === ' ') input.fireHeld = true;
    });
    window.addEventListener('keyup', (e) => {
      const k = normKey(e);
      if (!k) return;
      keys.delete(k);
      if (k === ' ' && !firePointers.size) { input.fireHeld = false; shootEl.classList.remove('active'); }
    });
    window.addEventListener('blur', () => input.reset());
  }

  function normKey(e) {
    const map = {
      ArrowUp: 'u', KeyW: 'u', ArrowDown: 'd', KeyS: 'd',
      ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', Space: ' ',
      KeyE: 'rage', ShiftLeft: 'rage', ShiftRight: 'rage', Enter: 'rage',
    };
    return map[e.code] || null;
  }

  input.bind = bind;
  // 合併觸控搖桿與鍵盤，回傳 -1~1 的向量
  input.read = function () {
    let x = touchStick.x, y = touchStick.y;
    if (joyPointer === null) {
      const kx = (keys.has('r') ? 1 : 0) - (keys.has('l') ? 1 : 0);
      const ky = (keys.has('d') ? 1 : 0) - (keys.has('u') ? 1 : 0);
      if (kx || ky) { const m = Math.hypot(kx, ky); x = kx / m; y = ky / m; }
    }
    input.stick.x = x; input.stick.y = y;
    return input.stick;
  };
  input.consumePress = function () { const p = input.firePressed; input.firePressed = false; return p; };
  input.consumeRage = function () { const p = input.ragePressed; input.ragePressed = false; return p; };
  input.reset = function () {
    keys.clear();
    firePointers.clear();
    input.fireHeld = false;
    input.firePressed = false;
    input.ragePressed = false;
    shootEl && shootEl.classList.remove('active');
    releaseJoy();
  };

  OD.input = input;
})(window.OD = window.OD || {});
