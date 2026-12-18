/* Shoe、StinkyBox、Particle（object pool）、FloatingText
 * 遊戲邏輯不碰 DOM，所以 tools/simulate_scores.js 可以在 Node 裡直接跑。 */
(function (OD) {
  const CFG = OD.CONFIG;
  const TAU = Math.PI * 2;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (arr) => arr[(Math.random() * arr.length) | 0];
  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  OD.util = { rand, pick, clamp, TAU };
  const HAS_DOM = typeof document !== 'undefined';

  // ------------------------------------------------------------ 共用小圖（只在瀏覽器建立）
  const sprites = {};
  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
    return c;
  }
  function puff(r, g, b) {
    const c = makeCanvas(64, 64), x = c.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, `rgba(${r},${g},${b},1)`);
    gr.addColorStop(0.5, `rgba(${r},${g},${b},0.55)`);
    gr.addColorStop(1, `rgba(${r},${g},${b},0)`);
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return c;
  }
  // 乾淨版鞋子（提亮、降低泥巴色）與白色剪影（擊中閃光）
  function cleanVariant(img) {
    const c = makeCanvas(img.naturalWidth, img.naturalHeight), x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    try {
      const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
      for (let i = 0; i < p.length; i += 4) {
        const r = p[i], g = p[i + 1], b = p[i + 2];
        const l = 0.3 * r + 0.59 * g + 0.11 * b;
        // 偏褐的泥巴色往灰白拉一點，再整體提亮
        const brown = Math.max(0, Math.min(1, ((r - b) - 25) / 80)) * 0.35;
        p[i] = Math.min(255, (r * (1 - brown) + l * brown) * 1.12 + 18);
        p[i + 1] = Math.min(255, (g * (1 - brown) + l * brown) * 1.12 + 18);
        p[i + 2] = Math.min(255, (b * (1 - brown) + l * brown) * 1.12 + 22);
      }
      x.putImageData(d, 0, 0);
    } catch (e) { /* file:// 下可能被當成跨來源，維持原圖 */ }
    return c;
  }
  function silhouette(img) {
    const c = makeCanvas(img.naturalWidth, img.naturalHeight), x = c.getContext('2d');
    x.drawImage(img, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    return c;
  }
  // 靶心：外圍加一圈深藍描邊，原圖再疊上去，在亮天空上也看得清楚
  function outlinedAim(img) {
    const pad = Math.round(img.naturalWidth * 0.04);
    const c = makeCanvas(img.naturalWidth + pad * 2, img.naturalHeight + pad * 2), x = c.getContext('2d');
    const dark = makeCanvas(img.naturalWidth, img.naturalHeight), dx = dark.getContext('2d');
    dx.drawImage(img, 0, 0);
    dx.globalCompositeOperation = 'source-in';
    dx.fillStyle = '#0a2148'; dx.fillRect(0, 0, dark.width, dark.height);
    // 描邊先畫在另一張畫布（重疊處不會越疊越深），再以半透明貼上
    const ring = makeCanvas(c.width, c.height), rx = ring.getContext('2d');
    const k = pad * 0.45;
    for (let i = 0; i < 16; i++) {
      const t = (i / 16) * Math.PI * 2;
      rx.drawImage(dark, pad + Math.cos(t) * k, pad + Math.sin(t) * k);
    }
    x.globalAlpha = 0.45; x.drawImage(ring, 0, 0); x.globalAlpha = 1;
    x.drawImage(img, pad, pad);
    return c;
  }
  OD.buildSprites = function () {
    if (!HAS_DOM) return;
    if (OD.images.ui_crosshair && OD.images.ui_crosshair.naturalWidth) sprites.aim = outlinedAim(OD.images.ui_crosshair);
    sprites.stink = puff(105, 160, 40);
    sprites.smoke = puff(95, 140, 45);
    sprites.white = puff(255, 255, 255);
    sprites.mist = puff(150, 222, 255);
    sprites.spray = puff(205, 242, 255);
    sprites.clean = {}; sprites.flash = {};
    CFG.shoes.forEach((s) => {
      const img = OD.images[s.img];
      if (img && img.naturalWidth) {
        sprites.clean[s.id] = cleanVariant(img);
        sprites.flash[s.id] = silhouette(img);
      }
    });
  };
  OD.sprites = sprites;

  // ------------------------------------------------------------ 粒子（object pool）
  // layer 0：鞋子後面（臭氣、綠煙） 1：鞋子前面（星星、葉子、木片） 2：最上層（噴霧）
  class ParticleSystem {
    constructor(size) {
      this.pool = [];
      for (let i = 0; i < size; i++) this.pool.push({ on: false });
      this.free = this.pool.slice();
      this.live = [];
    }
    spawn(type, x, y, o) {
      const p = this.free.pop();
      if (!p) return null;
      p.on = true; p.type = type; p.x = x; p.y = y;
      p.vx = o.vx || 0; p.vy = o.vy || 0; p.ay = o.ay || 0; p.drag = o.drag || 0;
      p.life = p.max = o.life || 0.5;
      p.s0 = o.s0 || 3; p.s1 = o.s1 == null ? p.s0 : o.s1;
      p.a0 = o.a0 == null ? 1 : o.a0;
      p.rot = o.rot || 0; p.vr = o.vr || 0;
      p.color = o.color || '#fff';
      p.layer = o.layer || 0;
      p.wob = o.wob || 0; p.ph = Math.random() * TAU;
      p.tx = o.tx || 0; p.ty = o.ty || 0; p.w = o.w || 3;
      this.live.push(p);
      return p;
    }
    update(dt) {
      const L = this.live;
      for (let i = L.length - 1; i >= 0; i--) {
        const p = L[i];
        p.life -= dt;
        if (p.life <= 0) {
          p.on = false; L[i] = L[L.length - 1]; L.pop(); this.free.push(p);
          continue;
        }
        if (p.drag) { const k = Math.max(0, 1 - p.drag * dt); p.vx *= k; p.vy *= k; }
        p.vy += p.ay * dt;
        p.x += p.vx * dt + (p.wob ? Math.sin(p.ph + p.life * 9) * p.wob * dt : 0);
        p.y += p.vy * dt;
        p.rot += p.vr * dt;
      }
    }
    clear() {
      for (const p of this.live) { p.on = false; this.free.push(p); }
      this.live.length = 0;
    }
    draw(ctx, layer) {
      for (const p of this.live) {
        if (p.layer !== layer) continue;
        const t = 1 - p.life / p.max;               // 0 → 1
        const s = p.s0 + (p.s1 - p.s0) * t;
        let a = p.a0 * (p.life / p.max);
        switch (p.type) {
          case 'stink': case 'smoke': case 'mist': case 'puff': {
            const spr = p.type === 'mist' ? sprites.mist : p.type === 'puff' ? sprites.spray
              : p.type === 'smoke' ? sprites.smoke : sprites.stink;
            if (p.type !== 'mist') a = p.a0 * Math.sin(Math.PI * Math.min(1, t * 1.1));
            ctx.globalAlpha = a;
            ctx.drawImage(spr, p.x - s, p.y - s, s * 2, s * 2);
            break;
          }
          case 'jet': {
            // 由噴嘴到靶心、由細到寬的噴流
            const dx = p.tx - p.x, dy = p.ty - p.y, len = Math.hypot(dx, dy) || 1;
            const nx = -dy / len, ny = dx / len, w0 = 2, w1 = p.s0;
            const gr = ctx.createLinearGradient(p.x, p.y, p.tx, p.ty);
            gr.addColorStop(0, 'rgba(255,255,255,0.95)');
            gr.addColorStop(0.45, 'rgba(160,230,255,0.7)');
            gr.addColorStop(1, 'rgba(120,210,255,0.2)');
            ctx.globalAlpha = a;
            ctx.fillStyle = gr;
            ctx.beginPath();
            ctx.moveTo(p.x + nx * w0, p.y + ny * w0);
            ctx.lineTo(p.tx + nx * w1, p.ty + ny * w1);
            ctx.lineTo(p.tx - nx * w1, p.ty - ny * w1);
            ctx.lineTo(p.x - nx * w0, p.y - ny * w0);
            ctx.closePath(); ctx.fill();
            // 藍色細邊，讓噴流在亮色天空上也看得清楚
            ctx.strokeStyle = 'rgba(40,150,220,0.45)'; ctx.lineWidth = 1.2;
            ctx.stroke();
            break;
          }
          case 'ring':
            ctx.globalAlpha = a;
            ctx.strokeStyle = p.color; ctx.lineWidth = Math.max(1.5, p.w * (1 - t * 0.6));
            ctx.beginPath(); ctx.arc(p.x, p.y, s, 0, TAU); ctx.stroke();
            break;
          case 'leaf':
            ctx.globalAlpha = a;
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            ctx.beginPath(); ctx.ellipse(0, 0, s, s * 0.45, 0, 0, TAU); ctx.fill();
            ctx.strokeStyle = 'rgba(255,255,255,0.7)'; ctx.lineWidth = 1;
            ctx.beginPath(); ctx.moveTo(-s, 0); ctx.lineTo(s, 0); ctx.stroke();
            ctx.restore();
            break;
          case 'spark': case 'star':
            ctx.globalAlpha = a;
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
            ctx.fillStyle = p.color;
            drawStar(ctx, s, p.type === 'star' ? 5 : 4, p.type === 'star' ? 0.45 : 0.28);
            ctx.restore();
            break;
          case 'chip':
            ctx.globalAlpha = Math.min(1, a * 2);
            ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.rot);
            ctx.fillStyle = p.color; ctx.fillRect(-s, -s * 0.35, s * 2, s * 0.7);
            ctx.strokeStyle = 'rgba(60,35,15,0.8)'; ctx.lineWidth = 1;
            ctx.strokeRect(-s, -s * 0.35, s * 2, s * 0.7);
            ctx.restore();
            break;
          case 'fly':
            ctx.globalAlpha = Math.min(1, a * 1.5);
            drawFly(ctx, p.x, p.y, s, p.life * 40);
            break;
        }
      }
      ctx.globalAlpha = 1;
    }
  }
  function drawStar(ctx, r, n, inner) {
    ctx.beginPath();
    for (let i = 0; i < n * 2; i++) {
      const rr = i % 2 ? r * inner : r;
      const a = (i / (n * 2)) * TAU - Math.PI / 2;
      i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    }
    ctx.closePath(); ctx.fill();
  }
  function drawFly(ctx, x, y, s, flap) {
    const w = Math.abs(Math.sin(flap)) * 0.6 + 0.4;
    ctx.fillStyle = 'rgba(235,245,255,0.85)';
    ctx.beginPath();
    ctx.ellipse(x - s * 0.55, y - s * 0.55, s * 0.7, s * 0.4 * w, -0.6, 0, TAU);
    ctx.ellipse(x + s * 0.55, y - s * 0.55, s * 0.7, s * 0.4 * w, 0.6, 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#222';
    ctx.beginPath(); ctx.ellipse(x, y, s * 0.55, s * 0.42, 0, 0, TAU); ctx.fill();
  }
  OD.drawStar = drawStar;

  // ------------------------------------------------------------ 鞋子
  class Shoe {
    constructor(game, type, x, y, vx, vy, g, fromBox) {
      this.game = game; this.type = type;
      const L = game.L;
      const k = L.shoeSize / Math.max(type.w, type.h);
      this.w = type.w * k; this.h = type.h * k;
      this.x = x; this.y = y; this.vx = vx; this.vy = vy; this.g = g;
      this.rot = rand(-0.4, 0.4);
      this.vr = rand(0.7, 1.8) * (Math.random() < 0.5 ? -1 : 1);
      this.flip = vx < 0;
      this.hits = 0;
      this.state = 'fly';            // fly → knocked → dead
      this.fromBox = !!fromBox;
      this.entered = false;          // 是否已經進過畫面
      this.shakeT = 0; this.flashT = 0;
      this.stinkAcc = Math.random();
      this.flies = [];
      const nf = Math.random() < 0.6 ? 2 : 1;
      for (let i = 0; i < nf; i++) this.flies.push({ a: rand(0, TAU), sp: rand(3, 5) * (i ? -1 : 1), r: rand(0.5, 0.7) });
      this.dead = false;
    }
    get cleaned() { return this.hits >= CFG.hitsToClean; }

    update(dt) {
      const g = this.game, L = g.L;
      this.vy += this.g * dt;
      this.x += this.vx * dt; this.y += this.vy * dt;
      this.rot += this.vr * dt;
      if (this.shakeT > 0) this.shakeT -= dt;
      if (this.flashT > 0) this.flashT -= dt;
      for (const f of this.flies) f.a += f.sp * dt;

      const m = Math.max(this.w, this.h);
      if (!this.entered && this.x > -m * 0.3 && this.x < L.W + m * 0.3 && this.y < L.H) this.entered = true;

      // 臭氣粒子：沒噴到 → 濃；噴到 1 下 → 淡；除臭成功 → 沒有
      if (this.state === 'fly' && g.fx) {
        const rate = this.hits === 0 ? 9 : 3.5;
        this.stinkAcc += rate * dt;
        while (this.stinkAcc >= 1) {
          this.stinkAcc -= 1;
          g.particles.spawn('stink', this.x + rand(-0.3, 0.3) * this.w, this.y + rand(-0.3, 0.2) * this.h, {
            vx: rand(-12, 12) - this.vx * 0.15, vy: rand(-45, -25), life: rand(0.7, 1.0),
            s0: m * 0.1, s1: m * 0.32, a0: this.hits === 0 ? 0.55 : 0.25, wob: 30, layer: 0,
          });
        }
      }

      // 出畫面判定
      const out = (this.entered && ((this.vx > 0 && this.x - m > L.W) || (this.vx < 0 && this.x + m < 0)))
        || (this.vy > 0 && this.y - m > L.H);
      if (out) this.dead = true;
    }

    // 以靶心圓和旋轉後的碰撞框（圖片 80%）判斷是否重疊
    overlaps(cx, cy, r) {
      const hw = this.w * CFG.hitboxScale / 2, hh = this.h * CFG.hitboxScale / 2;
      const c = Math.cos(-this.rot), s = Math.sin(-this.rot);
      const dx = cx - this.x, dy = cy - this.y;
      const lx = dx * c - dy * s, ly = dx * s + dy * c;
      const qx = clamp(lx, -hw, hw), qy = clamp(ly, -hh, hh);
      return (lx - qx) ** 2 + (ly - qy) ** 2 <= r * r;
    }

    hit() {
      this.hits++;
      this.shakeT = 0.25;
      if (this.cleaned) this.knockOut();
    }

    knockOut() {
      const g = this.game, L = g.L;
      this.state = 'knocked';
      this.flashT = 0.2;
      const dir = Math.sign(this.x - g.aim.x) || (Math.random() < 0.5 ? -1 : 1);
      this.vx = dir * rand(0.18, 0.32) * L.W;
      this.vy = -rand(0.3, 0.42) * L.H;
      this.g = 2.4 * L.H;
      this.vr = dir * rand(9, 14);
      this.entered = true;
      // 蒼蠅嚇跑
      if (g.fx) {
        for (const f of this.flies) {
          const fx = this.x + Math.cos(f.a) * this.w * f.r, fy = this.y + Math.sin(f.a) * this.h * f.r;
          g.particles.spawn('fly', fx, fy, { vx: Math.cos(f.a) * 160, vy: Math.sin(f.a) * 160 - 60, life: 0.6, s0: 3.2, layer: 1 });
        }
      }
      this.flies.length = 0;
    }

    draw(ctx) {
      const t = this.type;
      const img = this.cleaned ? (sprites.clean[t.id] || OD.images[t.img]) : OD.images[t.img];
      let ox = 0, oy = 0;
      if (this.shakeT > 0) { const k = this.shakeT / 0.25; ox = Math.sin(this.shakeT * 90) * 4 * k; oy = Math.cos(this.shakeT * 70) * 2 * k; }
      ctx.save();
      ctx.translate(this.x + ox, this.y + oy);
      ctx.rotate(this.rot);
      if (this.flip) ctx.scale(-1, 1);
      ctx.drawImage(img, -this.w / 2, -this.h / 2, this.w, this.h);
      if (this.flashT > 0 && sprites.flash[t.id]) {
        ctx.globalAlpha = Math.min(1, this.flashT / 0.2) * 0.9;
        ctx.drawImage(sprites.flash[t.id], -this.w / 2, -this.h / 2, this.w, this.h);
        ctx.globalAlpha = 1;
      }
      ctx.restore();

      // 蒼蠅
      for (const f of this.flies) {
        const fx = this.x + Math.cos(f.a) * this.w * f.r, fy = this.y + Math.sin(f.a * 1.3) * this.h * f.r - this.h * 0.15;
        drawFly(ctx, fx, fy, 3, f.a * 9);
      }
      // 噴到 1 下的標記
      if (this.hits === 1 && this.state === 'fly') {
        const y = this.y - Math.max(this.w, this.h) * 0.62;
        ctx.font = `900 ${Math.round(this.game.L.W * 0.042)}px ${OD.FONT}`;
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.lineWidth = 4; ctx.strokeStyle = '#1d3b5a'; ctx.lineJoin = 'round';
        ctx.strokeText('1/2', this.x, y);
        ctx.fillStyle = '#ffe14d'; ctx.fillText('1/2', this.x, y);
      }
    }
  }

  // ------------------------------------------------------------ 超級臭臭箱
  class StinkyBox {
    constructor(game) {
      const L = game.L, B = CFG.box;
      this.game = game;
      this.dir = Math.random() < 0.5 ? 1 : -1;       // 1：從左邊進來
      this.w = L.W * B.size; this.h = this.w * B.imgH / B.imgW;
      // 封印條＋晃動幅度都不能碰到 HUD
      const minY = L.hudBottom + this.h / 2 + Math.max(9, this.w * 0.075) + 22 + B.bobAmp * L.H;
      this.baseY = Math.max(minY, L.H * rand(B.yMin, B.yMax));
      this.t = 0; this.hits = 0;
      this.shakeT = 0; this.dead = false; this.broken = false;
      this.smokeAcc = 0;
      this.place();
    }
    place() {
      const L = this.game.L, B = CFG.box;
      const p = this.t / B.stay;                      // 0 → 1
      const u = 2 * p - 1;                            // -1 → 1，中間慢、兩側快
      const f = 0.55 * u * u * u + 0.45 * u;
      const span = L.W / 2 + this.w * 0.6;
      this.x = L.W / 2 + this.dir * span * f + Math.sin(p * TAU * 2) * B.swayAmp * L.W * (1 - Math.abs(u));
      this.y = this.baseY + Math.sin(this.t * 2.6) * B.bobAmp * L.H;
      this.rot = Math.sin(this.t * 1.8) * 0.06;
    }
    update(dt) {
      const g = this.game, B = CFG.box;
      this.t += dt;
      if (this.shakeT > 0) this.shakeT -= dt;
      this.place();
      if (g.fx) {
        this.smokeAcc += (3 + this.hits * 3) * dt;
        while (this.smokeAcc >= 1) {
          this.smokeAcc -= 1;
          g.particles.spawn('smoke', this.x + rand(-0.3, 0.3) * this.w, this.y - this.h * rand(0.15, 0.4), {
            vx: rand(-15, 15), vy: rand(-50, -30), life: rand(0.8, 1.2),
            s0: this.w * 0.08, s1: this.w * 0.24, a0: 0.35 + this.hits * 0.06, wob: 25, layer: 0,
          });
        }
      }
      if (this.t >= B.stay) this.dead = true;
    }
    overlaps(cx, cy, r) {
      const hw = this.w * CFG.hitboxScale / 2, hh = this.h * CFG.hitboxScale / 2;
      const qx = clamp(cx, this.x - hw, this.x + hw), qy = clamp(cy, this.y - hh, this.y + hh);
      return (cx - qx) ** 2 + (cy - qy) ** 2 <= r * r;
    }
    hit() {
      this.hits++;
      this.shakeT = 0.3;
      const g = this.game;
      if (g.fx) {
        for (let i = 0; i < 6; i++) {
          g.particles.spawn('smoke', this.x + rand(-0.35, 0.35) * this.w, this.y + rand(-0.3, 0.1) * this.h, {
            vx: rand(-70, 70), vy: rand(-90, -30), life: rand(0.6, 1.0),
            s0: this.w * 0.08, s1: this.w * 0.26, a0: 0.5, layer: 0, drag: 1.5,
          });
        }
      }
      if (this.hits >= CFG.box.hitsToBreak) { this.broken = true; this.dead = true; }
    }
    draw(ctx) {
      const img = OD.images.stinky_box;
      let ox = 0, oy = 0;
      if (this.shakeT > 0) { const k = this.shakeT / 0.3; ox = Math.sin(this.shakeT * 110) * 9 * k; oy = Math.cos(this.shakeT * 85) * 5 * k; }
      ctx.save();
      ctx.translate(this.x + ox, this.y + oy);
      ctx.rotate(this.rot + (this.shakeT > 0 ? Math.sin(this.shakeT * 60) * 0.08 : 0));
      ctx.drawImage(img, -this.w / 2, -this.h / 2, this.w, this.h);
      ctx.restore();

      // 5 格封印條
      const n = CFG.box.hitsToBreak;
      const bw = this.w * 0.78, bh = Math.max(9, this.w * 0.075), gap = 3;
      const x0 = this.x - bw / 2, y0 = this.y - this.h / 2 - bh - 8;
      const cw = (bw - gap * (n - 1)) / n;
      ctx.fillStyle = 'rgba(15,25,40,0.75)';
      roundRect(ctx, x0 - 4, y0 - 4, bw + 8, bh + 8, 7); ctx.fill();
      for (let i = 0; i < n; i++) {
        const lit = i < this.hits;
        ctx.fillStyle = lit ? '#b6ff4d' : '#46505c';
        roundRect(ctx, x0 + i * (cw + gap), y0, cw, bh, 4); ctx.fill();
        if (lit) {
          ctx.fillStyle = 'rgba(255,255,255,0.55)';
          roundRect(ctx, x0 + i * (cw + gap) + 2, y0 + 2, cw - 4, bh * 0.35, 2); ctx.fill();
        }
      }
    }
  }
  function roundRect(ctx, x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }
  OD.roundRect = roundRect;

  // ------------------------------------------------------------ 浮動文字
  // kind：score（往上飄）、event（大字彈出）、emote（表情＋吐槽）、warn（警告橫幅）
  class FloatingText {
    constructor(kind, text, x, y, o) {
      o = o || {};
      this.kind = kind; this.text = text; this.x = x; this.y = y;
      this.sub = o.sub || '';
      this.life = this.max = o.life || (kind === 'score' ? 0.9 : kind === 'emote' ? CFG.emote.life : 1.3);
      this.size = o.size || 24;
      this.fill = o.fill || '#ffe14d';
      this.stroke = o.stroke || '#3b1f00';
      this.vy = kind === 'score' ? -55 : 0;
      this.dead = false;
    }
    update(dt) {
      this.life -= dt;
      this.y += this.vy * dt;
      if (this.life <= 0) this.dead = true;
    }
    draw(ctx) {
      const t = 1 - this.life / this.max;
      let scale = 1, alpha = 1, rot = 0;
      if (this.kind === 'score') {
        scale = t < 0.15 ? 0.6 + (t / 0.15) * 0.5 : 1.1 - Math.min(0.1, (t - 0.15));
        alpha = t > 0.6 ? 1 - (t - 0.6) / 0.4 : 1;
      } else {
        // 彈跳縮放
        const k = Math.min(1, t / 0.22);
        scale = k < 1 ? 1.25 * Math.sin(k * Math.PI * 0.75) / Math.sin(Math.PI * 0.75) : 1;
        if (k < 1) scale = 0.3 + (1 - Math.pow(1 - k, 3)) * 0.95 + Math.sin(k * Math.PI) * 0.25;
        alpha = t > 0.7 ? 1 - (t - 0.7) / 0.3 : 1;
        if (this.kind === 'emote') rot = Math.sin(t * 22) * 0.18 * (1 - t);
        else if (this.kind === 'warn') scale *= 1 + Math.sin(t * 30) * 0.03;
      }
      ctx.save();
      ctx.globalAlpha = Math.max(0, alpha);
      ctx.translate(this.x, this.y);
      ctx.rotate(rot);
      ctx.scale(scale, scale);
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
      if (this.kind === 'emote') {
        ctx.font = `${this.size}px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif`;
        ctx.fillText(this.text, 0, 0);
        if (this.sub) {
          const fs = Math.round(this.size * 0.42);
          ctx.font = `900 ${fs}px ${OD.FONT}`;
          ctx.lineWidth = fs * 0.32; ctx.strokeStyle = '#fff';
          ctx.strokeText(this.sub, 0, this.size * 0.72);
          ctx.fillStyle = '#4d8a1a'; ctx.fillText(this.sub, 0, this.size * 0.72);
        }
      } else {
        ctx.font = `900 ${this.size}px ${OD.FONT}`;
        if (this.kind === 'warn') {
          const w = ctx.measureText(this.text).width + this.size * 1.4;
          ctx.fillStyle = 'rgba(200,30,30,0.85)';
          roundRect(ctx, -w / 2, -this.size * 0.8, w, this.size * 1.6, this.size * 0.5); ctx.fill();
        }
        ctx.lineWidth = Math.max(4, this.size * 0.22); ctx.strokeStyle = this.stroke;
        ctx.strokeText(this.text, 0, 0);
        ctx.fillStyle = this.fill; ctx.fillText(this.text, 0, 0);
      }
      ctx.restore();
    }
  }

  OD.FONT = '"Noto Sans TC","PingFang TC","Microsoft JhengHei",sans-serif';
  OD.ParticleSystem = ParticleSystem;
  OD.Shoe = Shoe;
  OD.StinkyBox = StinkyBox;
  OD.FloatingText = FloatingText;
})((typeof window !== 'undefined' ? window : globalThis).OD = (typeof window !== 'undefined' ? window : globalThis).OD || {});
