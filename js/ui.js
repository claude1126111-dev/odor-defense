/* 畫面流程：讀取 → 主畫面 → 解說 → 遊戲 → 結算 */
(function (OD) {
  const CFG = OD.CONFIG, S = OD.storage, A = OD.audio;
  const $ = (id) => document.getElementById(id);
  const NAME = '筱萱姐姐';

  const TUTORIAL = [
    { pose: 'pose_wave', text: `嗨！我是除臭特攻隊員<b>${NAME}</b>，臭鞋大軍來襲了！` },
    { pose: 'pose_point', text: '用<b>左邊搖桿</b>移動靶心，瞄準飛來的臭鞋！' },
    { pose: 'pose_spray', text: '按<b>右邊的噴霧鍵</b>發射除臭噴霧！' },
    { pose: 'pose_thumbsup', text: '每隻鞋<b>噴 2 下</b>就除臭成功，拿全部分數！只噴到 1 下只拿一半喔～' },
    { pose: 'pose_finger', text: '鞋子會從<b>左右兩邊</b>拋上天，每種鞋飛的高度和速度都不一樣！' },
    { pose: 'pose_spray', text: `一直聞臭鞋，中間的<b>怒氣條</b>會越來越滿，<b>${NAME}被臭瘋的時候就會開啟狂暴模式</b>！按<b>狂暴鍵</b>發射<b>破壞死光</b>，靶心裡的臭鞋一次全部清光，分數 ×1.5！` },
    { pose: 'pose_cheer', text: '看到<b>超級臭臭箱</b>就連噴 5 下，炸出一大堆鞋子賺爆分數！每關 30～45 秒，拿到 <b>2 顆星</b>才能過關，出擊吧！' },
  ];
  const RESULT_LINES = {
    3: ['完美除臭！整個頂樓都香噴噴的～筱萱姐姐超驕傲！', '三顆星！你就是傳說中的除臭大師！'],
    2: ['過關！鼻子終於可以休息一下了～', '做得好！筱萱姐姐給你按個讚！'],
    0: ['差一點點！記得每隻鞋要連噴 2 下喔！', '別灰心！看到臭臭箱就集中火力，分數會暴增！'],
  };
  const HERO_LINES = ['臭鞋交給我！', '今天也要香香的！', '準備出擊！', '鼻子保衛戰！'];

  const ui = {
    screen: null,
    stageIndex: 0,          // 目前選擇的關卡
    game: null,
    paused: false,
    tut: { page: 0, mode: 'help' },
  };

  // ------------------------------------------------------------ 共用
  function show(id) {
    document.querySelectorAll('.screen').forEach((s) => s.classList.toggle('active', s.id === id));
    ui.screen = id;
    OD.input.enabled = id === 'scrGame';
  }
  function themeClass(i) { return 'theme-' + CFG.stages[i].theme; }
  function setTheme(el, i) {
    el.classList.remove('theme-day', 'theme-dusk', 'theme-night');
    el.classList.add(themeClass(i));
  }
  function click() { A.play('click'); }
  function stageLabel(i) { return '1-' + (i + 1); }

  // ------------------------------------------------------------ 主畫面
  function refreshMenu() {
    const unlocked = S.unlocked();
    if (ui.stageIndex > unlocked - 1) ui.stageIndex = unlocked - 1;
    $('menuStage').textContent = stageLabel(unlocked - 1);
    $('menuStars').textContent = S.totalStars();
    $('startSub').textContent = `STAGE ${stageLabel(ui.stageIndex)} 出擊！`;
    $('btnSound').textContent = S.soundOn() ? '🔊 音效' : '🔇 音效';
    $('btnSound').classList.toggle('off', !S.soundOn());
    $('btnMusic').classList.toggle('off', !S.musicOn());
    $('heroLine').textContent = OD.util.pick(HERO_LINES);

    const sel = $('stageSelect');
    // 三關都解鎖之後才出現關卡選擇（名牌要跟著往上移，避免被卡片擋住）
    $('scrMenu').classList.toggle('has-stages', unlocked >= CFG.stages.length);
    if (unlocked >= CFG.stages.length) {
      sel.classList.remove('hidden');
      sel.innerHTML = '';
      CFG.stages.forEach((st, i) => {
        const b = S.best(st.id);
        const card = document.createElement('button');
        card.className = 'stage-card' + (i === ui.stageIndex ? ' sel' : '');
        card.innerHTML = `<div class="sc-id">${stageLabel(i)}</div>
          <div class="sc-name">${st.name.split(' ')[1]}</div>
          <div class="sc-stars">${[0, 1, 2].map((k) => `<span class="${k < b.stars ? 'on' : ''}">★</span>`).join('')}</div>
          <div class="sc-best">最高 ${b.score}</div>`;
        card.addEventListener('click', () => { click(); ui.stageIndex = i; refreshMenu(); });
        sel.appendChild(card);
      });
    } else {
      sel.classList.add('hidden');
      ui.stageIndex = unlocked - 1;   // 還沒全解鎖：直接進目前進度
      $('startSub').textContent = `STAGE ${stageLabel(ui.stageIndex)} 出擊！`;
    }
  }

  function openMenu() {
    stopGame();
    refreshMenu();
    show('scrMenu');
    A.music('menu');
  }

  // ------------------------------------------------------------ 解說
  function buildTutorial() {
    const track = $('tutTrack'), dots = $('tutDots');
    track.innerHTML = ''; dots.innerHTML = '';
    TUTORIAL.forEach((p, i) => {
      const page = document.createElement('div');
      page.className = 'tut-page';
      page.innerHTML = `<div class="bubble"><span class="step">STEP ${i + 1} / ${TUTORIAL.length}</span>${p.text}</div>
        <img src="${OD.assetUrl(p.pose)}" alt="" draggable="false">`;
      track.appendChild(page);
      dots.appendChild(document.createElement('i'));
    });

    // 左右滑動
    const vp = $('tutViewport');
    let sx = null, sy = 0, id = null;
    vp.addEventListener('pointerdown', (e) => { sx = e.clientX; sy = e.clientY; id = e.pointerId; });
    vp.addEventListener('pointerup', (e) => {
      if (sx === null || e.pointerId !== id) return;
      const dx = e.clientX - sx, dy = e.clientY - sy;
      sx = null;
      if (Math.abs(dx) > 45 && Math.abs(dx) > Math.abs(dy)) {
        if (dx < 0) tutGo(ui.tut.page + 1, true); else tutGo(ui.tut.page - 1);
      }
    });
    vp.addEventListener('pointercancel', () => { sx = null; });
  }

  function openTutorial(mode) {
    ui.tut.mode = mode;              // 'help'：從主畫面重看；'start'：開始遊戲前
    ui.tut.page = 0;
    const played = S.hasPlayedOnce();
    $('tutSkip').classList.toggle('hidden', !(mode === 'start' && played));
    $('tutClose').classList.toggle('hidden', mode !== 'help');
    document.querySelector('#scrTutorial .bg').className = 'bg dim ' + (mode === 'start' ? themeClass(ui.stageIndex) : 'theme-day');
    tutRender();
    show('scrTutorial');
    A.music('menu');
  }

  function tutGo(i, fromSwipe) {
    if (i < 0) return;
    if (i >= TUTORIAL.length) { if (!fromSwipe) tutFinish(); return; }
    ui.tut.page = i;
    A.play('page');
    tutRender();
  }
  function tutRender() {
    const i = ui.tut.page, last = i === TUTORIAL.length - 1;
    $('tutTrack').style.transform = `translateX(${-i * 100}%)`;
    document.querySelectorAll('#tutDots i').forEach((d, k) => d.classList.toggle('on', k === i));
    $('tutPrev').disabled = i === 0;
    $('tutNext').querySelector('.btn-main').textContent =
      last ? (ui.tut.mode === 'start' ? '出擊！' : '完成') : '下一步';
  }
  function tutFinish() {
    if (ui.tut.mode === 'start') startGame(ui.stageIndex);
    else openMenu();
  }

  // ------------------------------------------------------------ 遊戲
  const canvas = $('gc'), ctx = canvas.getContext('2d');
  let raf = 0, lastT = 0, dpr = 1, hudShown = {};

  function layout() {
    if (!ui.game) return;
    const play = $('play');
    const w = play.clientWidth, h = play.clientHeight;
    dpr = Math.min(window.devicePixelRatio || 1, CFG.maxDpr);
    canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.imageSmoothingQuality = 'medium';
    ui.game.resize(w, h, $('hud').offsetHeight);
  }

  function startGame(i) {
    stopGame();
    ui.stageIndex = i;
    const st = CFG.stages[i];
    setTheme($('gameBg'), i);
    $('hudStage').textContent = st.name;
    hudShown = {};
    document.querySelectorAll('.starbar .mark').forEach((m) => {
      m.style.left = (st.stars[m.dataset.i] / st.stars[2] * 100) + '%';
      m.classList.remove('on');
    });
    $('pauseOverlay').classList.add('hidden');
    show('scrGame');
    OD.input.reset();
    ui.paused = false;
    ui.game = new OD.Game(i, {
      sfx: (n, a) => A.play(n, a),
      onEnd: (r) => showResult(r),
      rage: (on) => onRage(on),
    });
    layout();
    lastT = performance.now();
    raf = requestAnimationFrame(loop);
    A.duck(false);
    A.music(CFG.stages[i].theme);
  }

  function stopGame() {
    cancelAnimationFrame(raf);
    raf = 0;
    if (ui.game && ui.game.rage.active) A.rage(false);
    ui.game = null;
    OD.input.reset();
    $('scrGame').classList.remove('raging');
    $('rageBanner').classList.add('hidden');
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    const g = ui.game;
    if (!g) return;
    const dt = Math.min(0.05, (t - lastT) / 1000);
    lastT = t;
    if (!ui.paused) {
      const inp = OD.input;
      const stick = inp.read();
      g.update(dt, { stick, held: inp.fireHeld, pressed: inp.consumePress(), rage: inp.consumeRage() });
    }
    if (ui.game) {
      g.render(ctx);
      updateHud(g);
    }
  }

  let bannerT = 0;
  function onRage(on) {
    A.rage(on);
    $('scrGame').classList.toggle('raging', on);
    if (!on) return;
    const b = $('rageBanner');
    b.classList.add('hidden'); void b.offsetWidth; b.classList.remove('hidden');
    clearTimeout(bannerT);
    bannerT = setTimeout(() => b.classList.add('hidden'), 1900);
  }
  function updateRageBtn(g) {
    const r = g.rage, btn = $('rageBtn');
    const pct = Math.round(r.meter * 100);
    const state = r.active ? 'active' : r.uses >= r.max ? 'spent' : r.meter >= 1 ? 'ready' : 'fill';
    if (hudShown.ragePct !== pct) { hudShown.ragePct = pct; btn.style.setProperty('--p', pct); }
    if (hudShown.rageState !== state) {
      hudShown.rageState = state;
      btn.className = 'rage-btn ' + state;
      $('rageLabel').textContent = { fill: '怒氣', ready: '狂暴！', active: '死光', spent: '用完' }[state];
    }
    // 次數不限：顯示這關已經狂暴幾次
    if (hudShown.rageUses !== r.uses) { hudShown.rageUses = r.uses; $('rageUses').textContent = r.uses ? `×${r.uses}` : ''; }
  }
  function updateHud(g) {
    updateRageBtn(g);
    const sec = Math.ceil(g.timeLeft);
    if (hudShown.sec !== sec) {
      hudShown.sec = sec;
      const el = $('hudTime');
      el.textContent = sec;
      el.classList.toggle('danger', sec <= 5 && !g.ended);
    }
    if (hudShown.score !== g.score) {
      hudShown.score = g.score;
      const el = $('hudScore');
      el.textContent = g.score;
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
      const th = g.stage.stars;
      $('starFill').style.width = Math.min(100, g.score / th[2] * 100) + '%';
      document.querySelectorAll('.starbar .mark').forEach((m) => {
        m.classList.toggle('on', g.score >= th[m.dataset.i]);
      });
    }
  }

  function pause() {
    if (!ui.game || ui.paused || ui.game.ended) return;
    ui.paused = true;
    OD.input.reset();
    A.duck(true);
    $('pauseOverlay').classList.remove('hidden');
  }
  function resume() {
    ui.paused = false;
    OD.input.reset();
    A.duck(false);
    lastT = performance.now();
    $('pauseOverlay').classList.add('hidden');
  }

  // ------------------------------------------------------------ 結算
  let resultTimers = [];
  function showResult(r) {
    const st = CFG.stages[r.stageIndex];
    S.setPlayedOnce();
    const prevBest = S.best(st.id).score;
    const isNew = S.saveResult(st.id, r.score, r.stars) && prevBest > 0;
    if (r.passed && r.stageIndex + 2 <= CFG.stages.length) S.setUnlocked(r.stageIndex + 2);
    stopGame();

    document.querySelector('#scrResult .bg').className = 'bg dim ' + themeClass(r.stageIndex);
    const title = $('resTitle');
    title.textContent = r.passed ? (r.stars === 3 ? '完美過關！' : '過關！') : '挑戰失敗';
    title.classList.toggle('fail', !r.passed);
    $('scrResult').classList.toggle('fail', !r.passed);
    $('resScore').textContent = r.score;
    $('resNew').classList.toggle('hidden', !isNew);
    $('resBest').textContent = S.best(st.id).score;
    $('stFull').textContent = r.full;
    $('stHalf').textContent = r.half;
    $('stBox').textContent = r.boxes;
    $('stCombo').textContent = r.maxCombo;
    $('stRage').textContent = r.rageKills || 0;
    const tier = r.stars >= 3 ? 3 : r.passed ? 2 : 0;
    $('resPose').src = OD.assetUrl(tier === 3 ? 'pose_cheer' : tier === 2 ? 'pose_thumbsup' : 'pose_finger');
    $('resLine').textContent = OD.util.pick(RESULT_LINES[tier]);
    const hasNext = r.stageIndex + 1 < CFG.stages.length && S.unlocked() >= r.stageIndex + 2;
    $('btnNext').classList.toggle('hidden', !hasNext);
    ui.stageIndex = r.stageIndex;

    const stars = document.querySelectorAll('.rstar');
    stars.forEach((s) => s.classList.remove('on'));
    resultTimers.forEach(clearTimeout); resultTimers = [];
    show('scrResult');
    A.music(null);
    resultTimers.push(setTimeout(() => A.play(r.stars >= 3 ? 'perfect' : r.passed ? 'win' : 'fail'), 150));
    if (isNew) resultTimers.push(setTimeout(() => A.play('newbest'), 700 + r.stars * 450));
    resultTimers.push(setTimeout(() => A.music('menu'), 2600 + r.stars * 450));
    for (let i = 0; i < r.stars; i++) {
      resultTimers.push(setTimeout(() => { stars[i].classList.add('on'); A.play('star', i); }, 650 + i * 450));
    }
  }

  // ------------------------------------------------------------ 綁定
  function bindAll() {
    // 第一次點擊後才初始化音效
    A.setEnabled(S.soundOn()); A.setMusic(S.musicOn());
    const unlock = () => { A.init(); };
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);

    // 禁止雙擊縮放、長按選單、雙指縮放、頁面回彈
    document.addEventListener('dblclick', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('contextmenu', (e) => e.preventDefault());
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false });
    let lastTouch = 0;
    document.addEventListener('touchend', (e) => {
      const now = Date.now();
      if (now - lastTouch < 300) e.preventDefault();
      lastTouch = now;
    }, { passive: false });

    $('btnStart').addEventListener('click', () => { click(); openTutorial('start'); });
    $('btnHow').addEventListener('click', () => { click(); openTutorial('help'); });
    $('btnSound').addEventListener('click', () => {
      const on = !S.soundOn();
      S.setSound(on); A.setEnabled(on); refreshMenu(); click();
    });
    $('btnMusic').addEventListener('click', () => {
      const on = !S.musicOn();
      S.setMusic(on); A.setMusic(on); refreshMenu(); click();
    });

    $('tutNext').addEventListener('click', () => tutGo(ui.tut.page + 1));
    $('tutPrev').addEventListener('click', () => tutGo(ui.tut.page - 1));
    $('tutSkip').addEventListener('click', () => { click(); tutFinish(); });
    $('tutClose').addEventListener('click', () => { click(); openMenu(); });

    $('btnPause').addEventListener('pointerdown', (e) => { e.stopPropagation(); click(); pause(); });
    $('btnResume').addEventListener('click', () => { click(); resume(); });
    $('btnRestart').addEventListener('click', () => { click(); startGame(ui.stageIndex); });
    $('btnQuit').addEventListener('click', () => { click(); openMenu(); });

    $('btnRetry').addEventListener('click', () => { click(); startGame(ui.stageIndex); });
    $('btnNext').addEventListener('click', () => { click(); startGame(ui.stageIndex + 1); });
    $('btnHome').addEventListener('click', () => { click(); openMenu(); });

    document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
    window.addEventListener('pagehide', pause);
    window.addEventListener('keydown', (e) => {
      if (ui.screen !== 'scrGame') return;
      if (e.code === 'Escape' || e.code === 'KeyP') { ui.paused ? resume() : pause(); }
    });
    window.addEventListener('resize', () => requestAnimationFrame(layout));
    if (window.ResizeObserver) new ResizeObserver(() => layout()).observe($('play'));

    OD.input.bind(document);
  }

  // ------------------------------------------------------------ 啟動
  function boot() {
    bindAll();
    buildTutorial();
    OD.loadAssets((p) => {
      $('loadBar').style.width = Math.round(p * 100) + '%';
      $('loadText').textContent = `讀取中… ${Math.round(p * 100)}%`;
    }).then(() => {
      OD.buildSprites();
      const go = () => openMenu();
      // 等字型（最多 1.5 秒）再進主畫面，避免 canvas 文字用到替代字型
      if (document.fonts && document.fonts.ready) {
        Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 1500))]).then(go);
      } else go();
    });
  }

  OD.ui = ui;
  // 測試用：不靠 requestAnimationFrame，手動推進 n 幀（背景分頁也能測）
  function step(n, inp) {
    const g = ui.game;
    if (!g) return;
    for (let i = 0; i < (n || 1); i++) {
      const k = OD.input;
      g.update(1 / 60, Object.assign({ stick: { x: 0, y: 0 }, held: false, pressed: false, rage: k.consumeRage() }, inp || {}));
      if (!ui.game) return;
    }
    g.render(ctx);
    updateHud(g);
  }
  OD.debug = { startGame, showResult, openTutorial, openMenu, step };
  boot();
})(window.OD);
