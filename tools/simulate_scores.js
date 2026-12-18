/* 分數模擬：用遊戲本身的邏輯（js/entities.js、js/game.js）跑機器人玩家，估算各類玩家的分數分布。
 * 用法：node tools/simulate_scores.js [每種玩家局數，預設 300]
 *       NORAGE=1 node tools/simulate_scores.js   關掉狂暴模式，比較加分幅度
 *
 * 玩家模型（以搖桿推桿模擬人手）：
 *  - reaction：多久重新選一次目標（秒）
 *  - gain：瞄準時推桿的比例增益（越大越快到位、但容易過頭）
 *  - jitter：瞄準點誤差（× 命中半徑），代表手抖與判斷失準
 *  - fireDist：靶心離預測點多近才開火（× 命中半徑）
 *  - boxFocus：看到臭臭箱時優先打箱子的機率
 *  - lead：會不會預判／跟隨鞋子的移動（0~1）
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..');
const ctx = { console, Math, performance: { now: () => 0 } };
ctx.window = ctx; ctx.globalThis = ctx;
vm.createContext(ctx);
for (const f of ['js/config.js', 'js/entities.js', 'js/game.js']) {
  vm.runInContext(fs.readFileSync(path.join(ROOT, f), 'utf8'), ctx, { filename: f });
}
const OD = ctx.OD;
const CFG = OD.CONFIG;
if (process.env.NORAGE) CFG.stages.forEach((st) => { st.rageMax = 0; });

const PROFILES = {
  // rageDelay：集氣滿了之後多久才按狂暴鍵（秒）
  新手: { rageDelay: 2.5, reaction: 0.45, gain: 2.2, jitter: 0.95, fireDist: 0.9, boxFocus: 0.4, lead: 0.0, idle: 0.25 },
  一般: { rageDelay: 1.2, reaction: 0.3, gain: 3.2, jitter: 0.7, fireDist: 0.8, boxFocus: 0.75, lead: 0.5, idle: 0.1 },
  認真: { rageDelay: 0.6, reaction: 0.22, gain: 4.2, jitter: 0.5, fireDist: 0.75, boxFocus: 0.9, lead: 0.8, idle: 0.04 },
  高手: { rageDelay: 0.3, reaction: 0.14, gain: 5.5, jitter: 0.32, fireDist: 0.7, boxFocus: 1.0, lead: 1.0, idle: 0 },
  高手不打箱: { rageDelay: 0.3, reaction: 0.14, gain: 5.5, jitter: 0.32, fireDist: 0.7, boxFocus: 0, lead: 1.0, idle: 0 },
};

const W = 375, H = 532, HUD = 87;   // 375×667 手機的遊戲區
const DT = 1 / 60;

function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) * 1.15; }

function play(stageIndex, P) {
  const g = new OD.Game(stageIndex, {}, { fx: false });
  g.resize(W, H, HUD);
  let target = null, think = 0, aimErr = { x: 0, y: 0 }, idle = 0, held = false;
  const R = g.L.R;
  let guard = 0, rageWait = 0;
  while (!g.reported && guard++ < 60 * 120) {
    think -= DT;
    if (think <= 0) {
      think = P.reaction * (0.7 + Math.random() * 0.6);
      aimErr = { x: gauss() * P.jitter * R, y: gauss() * P.jitter * R };
      idle = Math.random() < P.idle ? P.reaction : 0;   // 偶爾分心
      target = choose(g, P, target);
    }
    let stick = { x: 0, y: 0 };
    held = false;
    if (target && (target.dead || target.state === 'knocked')) target = null;
    if (target && idle <= 0) {
      const lt = P.lead * 0.12;
      const tx = target.x + (target.vx || 0) * lt + aimErr.x;
      const ty = target.y + (target.vy || 0) * lt + aimErr.y;
      const dx = tx - g.aim.x, dy = ty - g.aim.y;
      const full = CFG.aim.maxSpeed * W;
      // 人手會跟著目標移動（前饋）＋修正誤差（比例控制）
      const fx = (target.vx || 0) * P.lead, fy = (target.vy || 0) * P.lead;
      stick = toStick((fx + dx * P.gain) / full, (fy + dy * P.gain) / full);
      held = Math.hypot(dx, dy) < R * P.fireDist + R * 0.3;
    }
    if (idle > 0) idle -= DT;
    let rage = false;
    if (g.canRage()) { rageWait += DT; rage = rageWait >= P.rageDelay; } else rageWait = 0;
    g.update(DT, { stick, held, pressed: false, rage });
  }
  const r = g.result();
  r.spawned = g._spawned || 0;
  r.rageUses = g.rage.uses;
  return r;
}
function clamp1(v) { return Math.max(-1, Math.min(1, v)); }
// 想要的速度比例 → 推桿位置（人會自然適應死區與反應曲線）
function toStick(vx, vy) {
  const A = CFG.aim, m = Math.hypot(vx, vy);
  if (m < 1e-4) return { x: 0, y: 0 };
  const v = Math.min(1, m);
  const push = A.deadZone + (1 - A.deadZone) * Math.pow(v, 1 / (A.curve || 1));
  return { x: vx / m * push, y: vy / m * push };
}

function choose(g, P, cur) {
  const live = (o) => o && !o.dead && o.state !== 'knocked';
  if (g.boxes.length && Math.random() < P.boxFocus) return g.boxes[0];
  if (live(cur) && cur.x > 0 && cur.x < W && Math.random() < 0.85) return cur;
  // 優先：已經噴過 1 下 → 離靶心近 → 分數高
  let best = null, bs = -Infinity;
  for (const s of g.shoes) {
    if (s.state !== 'fly' || s.x < 10 || s.x > W - 10 || s.y > H - 40 || s.y < HUD) continue;
    const d = Math.hypot(s.x - g.aim.x, s.y - g.aim.y) / W;
    const score = (s.hits ? 1.2 : 0) - d * 2.2 + s.type.score / 600;
    if (score > bs) { bs = score; best = s; }
  }
  return best;
}

function stats(arr) {
  const a = arr.slice().sort((x, y) => x - y);
  const q = (p) => a[Math.min(a.length - 1, Math.floor(p * a.length))];
  return { p10: q(0.1), p50: q(0.5), p90: q(0.9), mean: Math.round(a.reduce((s, v) => s + v, 0) / a.length) };
}

const N = +process.argv[2] || 300;
const out = {};
CFG.stages.forEach((st, si) => {
  console.log(`\n=== ${st.name}（${st.time} 秒）  目前門檻 1★ ${st.stars[0]} / 2★ ${st.stars[1]} / 3★ ${st.stars[2]}`);
  // 理論上限：每隻生成的鞋都拿滿分 + 所有箱子
  out[st.name] = {};
  for (const [name, P] of Object.entries(PROFILES)) {
    const scores = [], boxes = [], full = [], half = [], starHist = [0, 0, 0, 0];
    let boxScoreRuns = 0, threeWithBox = 0, spawned = 0;
    const rageHist = {}, rageKills = [];
    for (let i = 0; i < N; i++) {
      const r = play(si, P);
      scores.push(r.score); boxes.push(r.boxes); full.push(r.full); half.push(r.half);
      starHist[r.stars]++; spawned += r.spawned;
      rageHist[r.rageUses] = (rageHist[r.rageUses] || 0) + 1; rageKills.push(r.rageKills || 0);
      if (r.boxes > 0) boxScoreRuns++;
      if (r.stars === 3 && r.boxes > 0) threeWithBox++;
    }
    const s = stats(scores);
    out[st.name][name] = s;
    const pct = (n) => Math.round(n / N * 100) + '%';
    console.log(`${name.padEnd(3, '　')} 分數 p10 ${String(s.p10).padStart(5)}  中位 ${String(s.p50).padStart(5)}  p90 ${String(s.p90).padStart(5)} | ` +
      `完全 ${stats(full).p50}  半 ${stats(half).p50}  箱 ${stats(boxes).mean.toFixed ? (boxes.reduce((a, b) => a + b, 0) / N).toFixed(1) : ''} | ` +
      `狂暴次數 ${Object.entries(rageHist).map(([k, v]) => k + '次' + pct(v)).join(' ')} 死光擊破 ${stats(rageKills).p50} | ` +
      `生成 ${Math.round(spawned / N)} | 0★ ${pct(starHist[0])} 1★ ${pct(starHist[1])} 2★ ${pct(starHist[2])} 3★ ${pct(starHist[3])}  （3★ 有打箱 ${threeWithBox}/${starHist[3]}）`);
  }
});
fs.writeFileSync(path.join(__dirname, 'simulate_result.json'), JSON.stringify(out, null, 2));
