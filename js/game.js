/* 主迴圈邏輯：生成、判定、計分、星數。不碰 DOM（UI 透過 hooks 接收事件）。 */
(function (OD) {
  const CFG = OD.CONFIG;
  const { rand, pick, clamp, TAU } = OD.util;

  class Game {
    /**
     * @param {number} stageIndex 0~2
     * @param {object} hooks { sfx(name), onEnd(result), onEvent(name) } 都可省略
     * @param {object} opts  { fx: 是否產生粒子（模擬時關掉） }
     */
    constructor(stageIndex, hooks, opts) {
      this.stage = CFG.stages[stageIndex];
      this.stageIndex = stageIndex;
      this.hooks = hooks || {};
      this.fx = !(opts && opts.fx === false);
      this.particles = new OD.ParticleSystem(this.fx ? CFG.particlePool : 1);
      this.L = { W: 360, H: 560, hudBottom: 70 };
      this.reset();
    }

    reset() {
      const st = this.stage;
      this.timeLeft = st.time;
      this.elapsed = 0;
      this.intro = 1.3;                 // 「準備…出擊！」
      this.ended = false; this.endT = 0; this.reported = false;
      this.score = 0;
      this.stats = { full: 0, half: 0, boxes: 0, maxCombo: 0, rageKills: 0, rageUses: 0 };
      this.rage = { meter: 0, uses: 0, max: this.stage.rageMax === undefined ? 1 : this.stage.rageMax, active: false, t: 0, tick: 0, ready: false };
      this.flashT = 0;
      this.combo = 0;
      this.shoes = []; this.boxes = []; this.texts = [];
      this.particles.clear();
      this.spawnT = 0.4;
      this.emoteT = rand(CFG.emote.intervalMin, CFG.emote.intervalMax);
      this.cooldown = 0; this.fireBuffered = false;
      this.recoil = 0;
      this.shakeT = 0;
      this.aim = { x: this.L.W / 2, y: this.L.H * 0.45, vx: 0, vy: 0 };
      this.said10 = false; this.lastTick = 6;
      this.boxPlan = this.planBoxes();
    }

    // 版面尺寸改變時呼叫（CSS px）
    resize(W, H, hudBottom) {
      const oldW = this.L.W, oldH = this.L.H;
      const L = this.L;
      L.W = W; L.H = H; L.hudBottom = hudBottom || 0;
      L.shoeSize = W * CFG.shoeSize;
      L.R = W * CFG.aim.hitRadius;
      L.aimDraw = W * CFG.aim.drawSize;
      L.handW = W * 0.32;
      L.handH = L.handW * 576 / 303;
      L.handVisible = Math.min(W * 0.42, H * 0.3);
      if (oldW && oldH) { this.aim.x *= W / oldW; this.aim.y *= H / oldH; }
      this.clampAim();
    }

    planBoxes() {
      const st = this.stage, [lo, hi] = st.boxes;
      const n = lo + ((Math.random() * (hi - lo + 1)) | 0);
      const a = 5, b = st.time - CFG.box.stay - 2.5;
      const seg = (b - a) / n, plan = [];
      for (let i = 0; i < n; i++) plan.push({ at: a + seg * i + seg * rand(0.15, 0.85), warned: false, spawned: false });
      return plan;
    }

    // ------------------------------------------------------------ 每幀更新
    update(dt, inp) {
      if (dt > 0.05) dt = 0.05;
      this.updateAim(dt, inp);
      if (this.recoil > 0) this.recoil = Math.max(0, this.recoil - dt);
      if (this.shakeT > 0) this.shakeT = Math.max(0, this.shakeT - dt);
      if (this.flashT > 0) this.flashT = Math.max(0, this.flashT - dt);

      if (this.intro > 0) {
        const before = this.intro;
        this.intro -= dt;
        if (before >= 1.3 - 1e-6 && this.intro < 1.3) this.sfx('ready');
        if (before > 0.45 && this.intro <= 0.45) { this.eventText('出擊！', '#7cf7ff'); this.sfx('go'); }
      } else if (!this.ended) {
        this.elapsed += dt;
        this.timeLeft = Math.max(0, this.stage.time - this.elapsed);
        this.handleRage(dt, inp);
        if (!this.rage.active) this.handleFire(dt, inp);
        this.spawnShoes(dt);
        this.handleBoxes();
        this.handleEmotes(dt);
        this.handleClock();
        if (this.timeLeft <= 0) this.finish();
      } else {
        this.endT += dt;
        if (this.endT > 1.3 && !this.reported) {
          this.reported = true;
          this.hooks.onEnd && this.hooks.onEnd(this.result());
        }
      }

      for (const s of this.shoes) s.update(dt);
      for (const b of this.boxes) b.update(dt);
      this.collectDead();
      this.particles.update(dt);
      for (const t of this.texts) t.update(dt);
      if (this.texts.length) this.texts = this.texts.filter((t) => !t.dead);
    }

    updateAim(dt, inp) {
      const A = CFG.aim, a = this.aim, L = this.L;
      let sx = inp ? inp.stick.x : 0, sy = inp ? inp.stick.y : 0;
      const m = Math.hypot(sx, sy);
      if (m < A.deadZone) { sx = 0; sy = 0; }
      else {
        // 去掉死區後套上反應曲線：輕推慢、推到底才全速
        const u = Math.min(1, (m - A.deadZone) / (1 - A.deadZone));
        const k = Math.pow(u, A.curve || 1) / m; sx *= k; sy *= k;
      }
      const tx = sx * A.maxSpeed * L.W, ty = sy * A.maxSpeed * L.W;
      const rate = (sx || sy) ? A.accel : A.decel;
      const k = 1 - Math.exp(-rate * dt);
      a.vx += (tx - a.vx) * k; a.vy += (ty - a.vy) * k;
      a.x += a.vx * dt; a.y += a.vy * dt;
      this.clampAim();
    }
    clampAim() {
      const a = this.aim, L = this.L, r = (L.aimDraw || 80) * 0.3;
      const nx = clamp(a.x, r, L.W - r), ny = clamp(a.y, r, L.H - r);
      if (nx !== a.x) a.vx = 0;
      if (ny !== a.y) a.vy = 0;
      a.x = nx; a.y = ny;
    }

    handleFire(dt, inp) {
      this.cooldown -= dt;
      if (inp && inp.pressed) this.fireBuffered = true;
      if ((this.fireBuffered || (inp && inp.held)) && this.cooldown <= 0) {
        this.fireBuffered = false;
        this.cooldown = CFG.fire.cooldown;
        this.shoot();
      }
    }

    // ------------------------------------------------------------ 射擊與判定
    shoot() {
      const a = this.aim, L = this.L, R = L.R;
      this.recoil = 0.1;
      this.sfx('spray');
      if (this.fx) this.sprayMist();

      // 一次只算一個目標：重疊時取離靶心最近的
      let best = null, bestD = Infinity;
      for (const s of this.shoes) {
        if (s.state !== 'fly' || !s.overlaps(a.x, a.y, R)) continue;
        const d = (s.x - a.x) ** 2 + (s.y - a.y) ** 2;
        if (d < bestD) { bestD = d; best = s; }
      }
      for (const b of this.boxes) {
        if (b.dead || !b.overlaps(a.x, a.y, R)) continue;
        const d = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
        if (d < bestD) { bestD = d; best = b; }
      }
      if (!best) return false;

      if (this.fx) this.hitEffect(a.x, a.y);
      if (best instanceof OD.StinkyBox) {
        best.hit();
        this.addRage(CFG.rage.gainBoxHit);
        if (best.broken) this.explodeBox(best); else this.sfx('boxHit');
      } else {
        best.hit();
        if (best.cleaned) this.onClean(best);
        else this.sfx('pop');
      }
      return true;
    }

    onClean(s, mul) {
      const pts = Math.round(s.type.score * (mul || 1));
      this.score += pts;
      this.stats.full++;
      if (mul > 1) this.stats.rageKills++;
      this.addRage(CFG.rage.gainFull);
      this.combo++;
      this.stats.maxCombo = Math.max(this.stats.maxCombo, this.combo);
      this.sfx('ding');
      const L = this.L;
      this.addText(new OD.FloatingText('score', '+' + pts, s.x, s.y - L.shoeSize * 0.55,
        mul > 1 ? { size: Math.round(L.W * 0.08), fill: '#ff7be0', stroke: '#3a0030' }
                : { size: Math.round(L.W * 0.07), fill: '#ffe14d' }));
      if (CFG.comboMilestones.includes(this.combo)) {
        this.eventText('COMBO x' + this.combo + '！', this.combo >= 10 ? '#ff7bd5' : '#7cf7ff');
        this.sfx('combo', this.combo);
      }
      if (this.fx) {
        const m = Math.max(s.w, s.h);
        for (let i = 0; i < 7; i++) {
          const ang = rand(0, TAU), sp = rand(60, 150);
          this.particles.spawn('star', s.x, s.y, {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30, life: rand(0.4, 0.6),
            s0: m * 0.1, s1: m * 0.04, rot: rand(0, TAU), vr: rand(-6, 6),
            color: i % 2 ? '#fff6a8' : '#ffffff', layer: 1, drag: 2,
          });
        }
      }
    }

    sprayMist() {
      const a = this.aim, R = this.L.R;
      for (const side of ['left', 'right']) {
        const n = this.nozzle(side);
        const dx = a.x - n.x, dy = a.y - n.y;
        // 一道由細到寬的噴流（0.16 秒淡出）
        this.particles.spawn('jet', n.x, n.y, { tx: a.x, ty: a.y, life: 0.16, s0: R * 0.5, a0: 0.85, layer: 2 });
        // 噴嘴口的小白霧
        this.particles.spawn('puff', n.x, n.y, { vx: dx * 0.15, vy: dy * 0.15, life: 0.18, s0: 6, s1: 14, a0: 0.7, layer: 2 });
        for (let i = 0; i < 16; i++) {
          const life = rand(0.16, 0.25);
          // 霧粒子在消失前剛好到達靶心附近（不超過 1.5R）
          const jx = rand(-0.6, 0.6) * R, jy = rand(-0.6, 0.6) * R;
          const k = rand(0.6, 1.05);
          this.particles.spawn('mist', n.x + rand(-3, 3), n.y + rand(-3, 3), {
            vx: (dx + jx) * k / life, vy: (dy + jy) * k / life, life,
            s0: rand(2.5, 4), s1: rand(6, 10), a0: rand(0.5, 0.75), layer: 2,
          });
        }
      }
      // 靶心處的一小團霧（半徑不超過 1.5R）
      for (let i = 0; i < 4; i++) {
        this.particles.spawn('puff', a.x + rand(-0.4, 0.4) * R, a.y + rand(-0.4, 0.4) * R, {
          vx: rand(-20, 20), vy: rand(-25, 5), life: rand(0.22, 0.32),
          s0: R * 0.35, s1: R * 0.75, a0: 0.55, layer: 2,
        });
      }
    }

    hitEffect(x, y) {
      const R = this.L.R;
      this.particles.spawn('ring', x, y, { life: 0.3, s0: R * 0.3, s1: R * 1.35, a0: 1, color: '#e8feff', layer: 1, w: 5 });
      this.particles.spawn('ring', x, y, { life: 0.22, s0: R * 0.2, s1: R * 0.95, a0: 0.9, color: '#7ff0ff', layer: 1, w: 3 });
      for (let i = 0; i < 7; i++) {
        const ang = rand(0, TAU), sp = rand(1.4, 2.8) * R;
        const leaf = i % 2 === 1;
        this.particles.spawn(leaf ? 'leaf' : 'spark', x, y, {
          vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: rand(0.32, 0.45), drag: 4,
          s0: R * (leaf ? 0.2 : 0.17), rot: rand(0, TAU), vr: rand(-8, 8),
          color: leaf ? '#5fd85a' : '#fffbd0', layer: 1,
        });
      }
    }

    explodeBox(b) {
      this.score += CFG.box.bonus;
      this.stats.boxes++;
      this.addRage(CFG.rage.gainBox);
      this.shakeT = CFG.box.shake;
      this.sfx('explode');
      const L = this.L;
      this.addText(new OD.FloatingText('score', '+' + CFG.box.bonus, b.x, b.y - b.h * 0.2,
        { size: Math.round(L.W * 0.08), fill: '#b6ff4d' }));
      this.eventText('臭氣大爆發！！', '#b6ff4d', 1.5);
      if (this.fx) {
        for (let i = 0; i < 18; i++) {
          const ang = rand(0, TAU), sp = rand(120, 320);
          this.particles.spawn('chip', b.x, b.y, {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 120, ay: 700, life: rand(0.7, 1.1),
            s0: b.w * rand(0.04, 0.08), rot: rand(0, TAU), vr: rand(-14, 14),
            color: pick(['#9b6b3c', '#7a5230', '#b88a55', '#6b6f72']), layer: 1,
          });
        }
        for (let i = 0; i < 14; i++) {
          const ang = rand(0, TAU), sp = rand(40, 160);
          this.particles.spawn('smoke', b.x, b.y, {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp - 30, life: rand(0.8, 1.3), drag: 1.8,
            s0: b.w * 0.12, s1: b.w * 0.36, a0: 0.55, layer: 0,
          });
        }
      }
      // 噴出 8~12 隻鞋，往上、左右呈扇形
      const B = CFG.box, n = B.shoesMin + ((Math.random() * (B.shoesMax - B.shoesMin + 1)) | 0);
      const types = this.stage.shoeTypes;
      const g = 0.55 * L.H * B.shoeSpeedMul / 0.75;
      for (let i = 0; i < n; i++) {
        const type = CFG.shoes[pick(types) - 1];
        const f = n > 1 ? i / (n - 1) : 0.5;                 // 0 → 1：左到右
        const vx = (f - 0.5) * 2 * L.W * rand(0.3, 0.42) * B.shoeSpeedMul / 0.75;
        const apexY = rand(Math.max(L.hudBottom + L.shoeSize * 0.5, L.H * 0.08), Math.max(L.H * 0.12, b.y - L.H * 0.06));
        const h = Math.max(L.H * 0.05, b.y - apexY);
        const vy = -Math.sqrt(2 * g * h);
        const s = new OD.Shoe(this, type, b.x + rand(-0.15, 0.15) * b.w, b.y, vx, vy, g, true);
        s.entered = true;
        this.shoes.push(s);
      }
    }

    // ------------------------------------------------------------ 集氣條與狂暴模式
    addRage(v) {
      const r = this.rage;
      if (r.active || r.uses >= r.max || this.ended) return;
      r.meter = Math.min(1, r.meter + v);
      this.checkRageReady();
    }
    checkRageReady() {
      const r = this.rage;
      if (r.meter >= 1 && !r.ready && !r.active && r.uses < r.max) {
        r.ready = true;
        const L = this.L;
        this.addText(new OD.FloatingText('event', '集氣完成！按狂暴鍵！', L.W / 2, this.eventY(),
          { size: Math.round(L.W * 0.072), fill: '#ffb3f0', stroke: '#3a0030', life: 1.5 }));
        this.sfx('rageReady');
      }
    }
    canRage() {
      const r = this.rage;
      return !this.ended && this.intro <= 0 && !r.active && r.meter >= 1 && r.uses < r.max;
    }
    handleRage(dt, inp) {
      const r = this.rage, C = CFG.rage;
      if (!r.active) {
        // 保底：第一次之前，集氣條至少跟著時間長，關卡過 55% 時一定滿
        if (r.uses === 0) {
          const floor = Math.min(1, this.elapsed / (this.stage.time * C.guaranteeBy));
          if (r.meter < floor) { r.meter = floor; this.checkRageReady(); }
        }
        if (inp && inp.rage && this.canRage()) this.startRage();
        // 一直沒按：快結束時自動開啟，確保每關至少狂暴一次
        else if (r.uses === 0 && this.canRage() && this.timeLeft <= C.duration + C.autoLeft) this.startRage();
        return;
      }
      r.t -= dt;
      r.meter = Math.max(0, r.t / C.duration);
      r.tick -= dt;
      if (r.tick <= 0) { r.tick += C.tick; this.beamHit(); }
      if (r.t <= 0) this.endRage();
    }
    startRage() {
      const r = this.rage, C = CFG.rage, L = this.L;
      r.active = true; r.t = C.duration; r.tick = 0; r.uses++; r.ready = false; r.meter = 1;
      this.stats.rageUses++;
      this.shakeT = 0.35; this.flashT = 0.35;
      // 清掉畫面上的其他提示字，讓狂暴橫幅（UI）獨佔；沒有 UI 時（模擬）才在畫布上寫字
      this.texts = this.texts.filter((t) => t.kind === 'score');
      if (!this.hooks.rage) {
        this.addText(new OD.FloatingText('event', '筱萱姐姐被臭瘋啦！！', L.W / 2, L.hudBottom + L.W * 0.16,
          { size: Math.round(L.W * 0.082), fill: '#ff5ab8', stroke: '#2a0018', life: 1.9 }));
      }
      this.sfx('rage');
      this.hooks.rage && this.hooks.rage(true);
      for (let i = 0; i < C.volley; i++) this.launchShoe();
      this.spawnT = Math.min(this.spawnT, 0.2);
    }
    endRage(silent) {
      const r = this.rage;
      r.active = false; r.meter = 0; r.t = 0; r.ready = false;
      if (!silent) { this.eventText('呼…冷靜下來了', '#9fe8ff', 1.1); this.sfx('rageEnd'); }
      this.hooks.rage && this.hooks.rage(false);
    }
    // 死光路徑：兩道噴流從噴嘴匯聚到靶心，再合成一道粗光束穿出畫面
    beamSegments() {
      const L = this.L, a = this.aim, C = CFG.rage;
      const nl = this.nozzle('left'), nr = this.nozzle('right');
      const ox = (nl.x + nr.x) / 2, oy = (nl.y + nr.y) / 2;
      let dx = a.x - ox, dy = a.y - oy;
      const m = Math.hypot(dx, dy) || 1; dx /= m; dy /= m;
      const far = Math.hypot(L.W, L.H) * 1.2;
      const hw = C.beamWidth * L.W / 2;
      return [
        { x0: nl.x, y0: nl.y, x1: a.x, y1: a.y, hw: hw * 0.55 },
        { x0: nr.x, y0: nr.y, x1: a.x, y1: a.y, hw: hw * 0.55 },
        { x0: a.x, y0: a.y, x1: a.x + dx * far, y1: a.y + dy * far, hw },
      ];
    }
    beamHit() {
      const segs = this.beamSegments();
      const near = (seg, x, y) => {
        const vx = seg.x1 - seg.x0, vy = seg.y1 - seg.y0, l2 = vx * vx + vy * vy || 1;
        const t = clamp(((x - seg.x0) * vx + (y - seg.y0) * vy) / l2, 0, 1);
        return { x: seg.x0 + vx * t, y: seg.y0 + vy * t };
      };
      let hitAny = false;
      for (const s of this.shoes) {
        if (s.state !== 'fly') continue;
        for (const seg of segs) {
          const p = near(seg, s.x, s.y);
          if (!s.overlaps(p.x, p.y, seg.hw)) continue;
          while (!s.cleaned) s.hit();
          this.onClean(s, CFG.rage.scoreMul);
          if (this.fx) this.hitEffect(s.x, s.y);
          hitAny = true;
          break;
        }
      }
      for (const b of this.boxes) {
        if (b.dead) continue;
        for (const seg of segs) {
          const p = near(seg, b.x, b.y);
          if (!b.overlaps(p.x, p.y, seg.hw)) continue;
          b.hit();
          if (b.broken) this.explodeBox(b); else this.sfx('boxHit');
          if (this.fx) this.hitEffect(b.x, b.y);
          hitAny = true;
          break;
        }
      }
      this.sfx('beam');
      if (this.fx) {
        const main = segs[2];
        for (let i = 0; i < 5; i++) {
          const t = Math.random() * 0.6;
          const x = main.x0 + (main.x1 - main.x0) * t, y = main.y0 + (main.y1 - main.y0) * t;
          const ang = rand(0, TAU), sp = rand(60, 200);
          this.particles.spawn('spark', x, y, {
            vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, life: rand(0.25, 0.4), drag: 3,
            s0: main.hw * rand(0.15, 0.3), rot: rand(0, TAU), vr: rand(-8, 8),
            color: i % 2 ? '#ffd6f6' : '#c9fbff', layer: 2,
          });
        }
      }
      return hitAny;
    }

    // ------------------------------------------------------------ 生成
    spawnShoes(dt) {
      const st = this.stage;
      this.spawnT -= dt;
      if (this.spawnT > 0) return;
      const R = CFG.rage, raging = this.rage.active;
      const maxOn = st.maxOnField + (raging ? R.extraOnField : 0);
      const onField = this.shoes.reduce((n, s) => n + (s.state === 'fly' && !s.fromBox ? 1 : 0), 0);
      if (onField >= maxOn) { this.spawnT = 0.1; return; }
      this.launchShoe();
      if (st.doubleChance && Math.random() < st.doubleChance && onField + 1 < maxOn) this.launchShoe();
      this.spawnT = st.interval * rand(0.85, 1.15) * (raging ? R.spawnMul : 1);
    }

    launchShoe() {
      const L = this.L, st = this.stage;
      const type = CFG.shoes[pick(st.shoeTypes) - 1];
      const fromLeft = Math.random() < 0.5, dir = fromLeft ? 1 : -1;
      const m = L.shoeSize;
      const x0 = fromLeft ? -m * 0.6 : L.W + m * 0.6;
      const y0 = L.H * rand(CFG.launchYMin, CFG.launchYMax);
      const apexY = Math.max(L.H * rand(CFG.apexMin, CFG.apexMax), L.hudBottom + m * 0.45);
      const vxAbs = L.W / (CFG.baseCrossTime / (type.speed * st.speedMul));
      const dxApex = L.W * rand(0.35, 0.65) + m * 0.6;
      const ta = dxApex / vxAbs, h = y0 - apexY;
      const g = 2 * h / (ta * ta), vy = -2 * h / ta;
      this.shoes.push(new OD.Shoe(this, type, x0, y0, vxAbs * dir, vy, g, false));
      this._spawned = (this._spawned || 0) + 1;
      this.sfx('launch');
    }

    collectDead() {
      let any = false;
      for (const s of this.shoes) {
        if (!s.dead) continue;
        any = true;
        if (s.state === 'fly') this.onEscape(s);
      }
      if (any) this.shoes = this.shoes.filter((s) => !s.dead);
      if (this.boxes.length && this.boxes.some((b) => b.dead)) this.boxes = this.boxes.filter((b) => !b.dead);
    }

    // 鞋子飛出畫面：噴到 1 下 → 拿一半分數；沒噴到 → 0 分
    onEscape(s, atEnd) {
      if (this.ended && !atEnd) return;
      this.combo = 0;
      if (s.hits === 1) {
        const pts = Math.round(s.type.score * CFG.halfScoreRatio);
        this.score += pts;
        this.stats.half++;
        this.addRage(CFG.rage.gainHalf);
        this.sfx('half');
        const L = this.L, m = L.shoeSize * 0.6;
        const x = clamp(s.x, m, L.W - m), y = clamp(s.y, L.hudBottom + m, L.H - m);
        this.addText(new OD.FloatingText('score', '+半分 ' + pts, x, y,
          { size: Math.round(L.W * 0.055), fill: '#d6f5ff', stroke: '#1d3b5a' }));
      }
    }

    handleBoxes() {
      for (const p of this.boxPlan) {
        if (!p.warned && this.elapsed >= p.at - CFG.box.warnTime) {
          p.warned = true;
          const L = this.L;
          this.addText(new OD.FloatingText('warn', '⚠ 超級臭臭箱來襲！', L.W / 2, this.eventY(),
            { size: Math.round(L.W * 0.058), fill: '#fff', stroke: '#7a0000', life: 1.4 }));
          this.sfx('warn');
        }
        if (!p.spawned && this.elapsed >= p.at) {
          p.spawned = true;
          this.boxes.push(new OD.StinkyBox(this));
        }
      }
    }

    handleEmotes(dt) {
      const E = CFG.emote;
      this.emoteT -= dt;
      if (this.emoteT > 0) return;
      this.emoteT = rand(E.intervalMin, E.intervalMax);
      const pos = this.findQuietSpot();
      if (!pos) return;
      const face = pick(E.faces);
      const line = Math.random() < 0.65 ? pick(E.lines) : '';
      this.addText(new OD.FloatingText('emote', face, pos.x, pos.y, { size: Math.round(this.L.W * 0.12), sub: line }));
      if (face === '🤮' || face === '🤢') this.sfx('vomit');
    }

    // 遊戲區邊緣、離靶心夠遠、不擋 HUD 的位置
    findQuietSpot() {
      const L = this.L, a = this.aim, minD = CFG.emote.avoidAim * L.W;
      for (let i = 0; i < 12; i++) {
        const left = Math.random() < 0.5;
        const x = left ? rand(0.13, 0.27) * L.W : rand(0.73, 0.87) * L.W;
        const y = rand(L.hudBottom + L.W * 0.12, L.H * 0.62);
        if (Math.hypot(x - a.x, y - a.y) >= minD) return { x, y };
      }
      return null;
    }

    // 事件文字放在離靶心較遠的上方或中段
    eventY() {
      const L = this.L;
      const top = L.hudBottom + L.W * 0.1, mid = L.H * 0.58;
      return Math.abs(this.aim.y - top) > Math.abs(this.aim.y - mid) ? top : mid;
    }
    eventText(text, fill, life) {
      const L = this.L;
      this.addText(new OD.FloatingText('event', text, L.W / 2, this.eventY(),
        { size: Math.round(L.W * 0.1), fill, stroke: '#123', life: life || 1.2 }));
    }
    addText(t) {
      if (this.texts.length > 24) this.texts.shift();
      this.texts.push(t);
    }

    handleClock() {
      if (!this.said10 && this.timeLeft <= 10) {
        this.said10 = true;
        this.eventText('最後 10 秒！', '#ff6b6b');
        this.sfx('hurry');
      }
      const sec = Math.ceil(this.timeLeft);
      if (sec <= 5 && sec < this.lastTick && sec > 0) { this.lastTick = sec; this.sfx('tick'); }
    }

    finish() {
      this.ended = true;
      if (this.rage.active) this.endRage(true);
      // 時間到時還在場上、噴到 1 下的鞋，照樣給一半分數
      for (const s of this.shoes) if (s.state === 'fly' && s.hits === 1) { this.onEscape(s, true); s.hits = 0; }
      this.eventText('TIME UP!', '#ffffff', 1.4);
      this.sfx('timeup');
    }

    starsFor(score) {
      const th = this.stage.stars;
      return score >= th[2] ? 3 : score >= th[1] ? 2 : score >= th[0] ? 1 : 0;
    }
    result() {
      const stars = this.starsFor(this.score);
      return {
        stageIndex: this.stageIndex, score: this.score, stars,
        passed: stars >= CFG.passStars, ...this.stats,
      };
    }

    sfx(name, arg) { this.hooks.sfx && this.hooks.sfx(name, arg); }

    // ------------------------------------------------------------ 雙手與噴嘴
    handTransform(side) {
      const L = this.L, a = this.aim;
      const left = side === 'left';
      const x = left ? -L.W * 0.01 : L.W - L.handW + L.W * 0.01;
      const top = L.H - L.handVisible;
      const pivot = { x: x + L.handW * 0.5, y: L.H + L.handVisible * 0.4 };
      const nz = OD.HAND_NOZZLE ? OD.HAND_NOZZLE[side] : [0.5, 0.06];
      const nx = x + nz[0] * L.handW, ny = top + nz[1] * L.handH;
      // 罐子朝靶心方向微微傾斜
      const ang = clamp(Math.atan2(a.x - nx, ny - a.y) * 0.3, -0.22, 0.22);
      const k = this.recoil / 0.1;                      // 噴射時往後震
      const back = 9 * k + (this.rage && this.rage.active ? 4 + Math.sin(this.elapsed * 55 + (left ? 0 : 1.7)) * 4 : 0);
      return { x, top, pivot, ang, back, nx, ny };
    }
    nozzle(side) {
      const t = this.handTransform(side);
      const dx = t.nx - t.pivot.x, dy = t.ny - t.pivot.y;
      const c = Math.cos(t.ang), s = Math.sin(t.ang);
      return { x: t.pivot.x + dx * c - dy * s, y: t.pivot.y + dx * s + dy * c + t.back };
    }

    // ------------------------------------------------------------ 繪圖
    render(ctx) {
      const L = this.L;
      ctx.clearRect(0, 0, L.W, L.H);
      ctx.save();
      if (this.shakeT > 0) {
        const k = this.shakeT / CFG.box.shake;
        ctx.translate((Math.random() - 0.5) * 10 * k, (Math.random() - 0.5) * 10 * k);
      }
      if (this.rage.active) this.drawRageTint(ctx);
      this.particles.draw(ctx, 0);
      for (const b of this.boxes) b.draw(ctx);
      for (const s of this.shoes) s.draw(ctx);
      this.particles.draw(ctx, 1);
      for (const t of this.texts) if (t.kind === 'score') t.draw(ctx);
      if (this.rage.active) this.drawBeam(ctx);
      this.drawHands(ctx);
      this.particles.draw(ctx, 2);
      this.drawAim(ctx);
      for (const t of this.texts) if (t.kind !== 'score') t.draw(ctx);
      if (this.intro > 0.45) this.drawReady(ctx);
      ctx.restore();
      if (this.flashT > 0) {
        ctx.fillStyle = `rgba(255, 235, 250, ${(this.flashT / 0.35) * 0.7})`;
        ctx.fillRect(0, 0, L.W, L.H);
      }
    }

    drawRageTint(ctx) {
      const L = this.L, t = this.elapsed;
      const pulse = 0.5 + 0.5 * Math.sin(t * 10);
      const g = ctx.createRadialGradient(L.W / 2, L.H * 0.5, L.W * 0.35, L.W / 2, L.H * 0.5, Math.hypot(L.W, L.H) * 0.6);
      g.addColorStop(0, 'rgba(255, 40, 150, 0)');
      g.addColorStop(1, `rgba(255, 30, 140, ${0.28 + 0.12 * pulse})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, L.W, L.H);
    }
    drawBeam(ctx) {
      const segs = this.beamSegments(), t = this.elapsed;
      const fade = Math.min(1, this.rage.t / 0.3, (CFG.rage.duration - this.rage.t) / 0.15 + 0.2);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.lineCap = 'round';
      const flick = 1 + 0.12 * Math.sin(t * 47) + 0.06 * Math.sin(t * 83);
      for (const seg of segs) {
        const layers = [
          [seg.hw * 2.6 * flick, `rgba(255, 60, 190, ${0.18 * fade})`],
          [seg.hw * 1.7 * flick, `rgba(255, 110, 220, ${0.35 * fade})`],
          [seg.hw * 1.05 * flick, `rgba(120, 240, 255, ${0.6 * fade})`],
          [seg.hw * 0.45 * flick, `rgba(255, 255, 255, ${0.95 * fade})`],
        ];
        for (const [w, c] of layers) {
          ctx.lineWidth = w; ctx.strokeStyle = c;
          ctx.beginPath(); ctx.moveTo(seg.x0, seg.y0); ctx.lineTo(seg.x1, seg.y1); ctx.stroke();
        }
      }
      // 靶心處的能量球
      const a = this.aim, r = segs[2].hw * (1.3 + 0.2 * Math.sin(t * 30));
      const g = ctx.createRadialGradient(a.x, a.y, 0, a.x, a.y, r * 1.6);
      g.addColorStop(0, `rgba(255, 255, 255, ${fade})`);
      g.addColorStop(0.4, `rgba(255, 140, 230, ${0.7 * fade})`);
      g.addColorStop(1, 'rgba(255, 60, 190, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(a.x, a.y, r * 1.6, 0, TAU); ctx.fill();
      ctx.restore();
    }

    drawHands(ctx) {
      const L = this.L;
      for (const side of ['left', 'right']) {
        const img = OD.images['hand_' + side];
        if (!img) continue;
        const t = this.handTransform(side);
        ctx.save();
        ctx.translate(t.pivot.x, t.pivot.y + t.back);
        ctx.rotate(t.ang);
        ctx.drawImage(img, t.x - t.pivot.x, t.top - t.pivot.y, L.handW, L.handH);
        ctx.restore();
      }
    }

    // 靶心下面有沒有可以噴的目標（用來切換鎖定顏色）
    aimTarget() {
      const a = this.aim, R = this.L.R;
      for (const s of this.shoes) if (s.state === 'fly' && s.overlaps(a.x, a.y, R)) return true;
      for (const b of this.boxes) if (!b.dead && b.overlaps(a.x, a.y, R)) return true;
      return false;
    }
    drawAim(ctx) {
      const L = this.L, a = this.aim, s = L.aimDraw, R = L.R, A = CFG.aim;
      const lock = this.aimTarget();
      const t = this.elapsed || 0;
      this._lockT = Math.max(0, Math.min(1, (this._lockT || 0) + (lock ? 0.25 : -0.12)));
      const k = this._lockT;
      const img = (OD.sprites && OD.sprites.aim) || OD.images.ui_crosshair;
      const pad = img === OD.images.ui_crosshair ? 0 : s * 0.04 * 2;
      const scale = 1 - 0.08 * k;                   // 鎖定時微微收縮
      const sz = (s + pad) * scale;

      ctx.save();
      ctx.translate(a.x, a.y);
      // 背景暗圈：讓靶心在白雲或亮天空上也有對比
      const g = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, s * 0.55);
      g.addColorStop(0, 'rgba(6, 22, 50, 0)');
      g.addColorStop(0.55, 'rgba(6, 22, 50, 0.07)');
      g.addColorStop(1, 'rgba(6, 22, 50, 0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.arc(0, 0, s * 0.55, 0, Math.PI * 2); ctx.fill();

      // 鎖定時圖示變淡，讓底下的鞋子看得到；粗線圈照樣清楚
      ctx.globalAlpha = A.opacity * (1 - 0.45 * k);
      ctx.drawImage(img, -sz / 2, -sz / 2, sz, sz);
      ctx.globalAlpha = 1;

      // 命中範圍圈：深色底線＋亮色線，鎖定時變橘紅並轉動（鎖定時稍微亮一點）
      ctx.globalAlpha = (A.markAlpha || 0.6) * (1 + 0.3 * k);
      const col = k > 0.5 ? '#ff6a2a' : '#4ff0ff';
      const rr = R * (1 + 0.06 * Math.sin(t * 6) * (1 - k));
      ctx.lineCap = 'round';
      ctx.rotate(t * (0.6 + 2.4 * k));
      for (const [w, c] of [[L.W * 0.013, 'rgba(6, 22, 50, 0.5)'], [L.W * 0.0065, col]]) {
        ctx.lineWidth = w; ctx.strokeStyle = c;
        for (let i = 0; i < 4; i++) {
          const st = i * Math.PI / 2 + 0.22;
          ctx.beginPath(); ctx.arc(0, 0, rr, st, st + Math.PI / 2 - 0.44); ctx.stroke();
        }
      }
      ctx.rotate(-t * (0.6 + 2.4 * k));
      // 十字與中心點
      const cl = R * 0.32, gap = R * 0.12;
      for (const [w, c] of [[L.W * 0.011, 'rgba(6, 22, 50, 0.5)'], [L.W * 0.005, '#ffffff']]) {
        ctx.lineWidth = w; ctx.strokeStyle = c;
        ctx.beginPath();
        ctx.moveTo(-gap - cl, 0); ctx.lineTo(-gap, 0); ctx.moveTo(gap, 0); ctx.lineTo(gap + cl, 0);
        ctx.moveTo(0, -gap - cl); ctx.lineTo(0, -gap); ctx.moveTo(0, gap); ctx.lineTo(0, gap + cl);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(6, 22, 50, 0.5)';
      ctx.beginPath(); ctx.arc(0, 0, L.W * 0.009, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = k > 0.5 ? '#ff6a2a' : '#ffffff';
      ctx.beginPath(); ctx.arc(0, 0, L.W * 0.005, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    }

    drawReady(ctx) {
      const L = this.L;
      ctx.font = `900 ${Math.round(L.W * 0.1)}px ${OD.FONT}`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      ctx.lineWidth = 8; ctx.strokeStyle = '#123';
      const y = L.H * 0.4 + Math.sin(this.intro * 12) * 3;
      ctx.strokeText('準備！', L.W / 2, y);
      ctx.fillStyle = '#fff'; ctx.fillText('準備！', L.W / 2, y);
    }
  }

  OD.Game = Game;
})((typeof window !== 'undefined' ? window : globalThis).OD);
