/* 合成音效（Web Audio）。玩家第一次點擊後才建立 AudioContext。 */
(function (OD) {
  let ctx = null, master = null, noiseBuf = null;
  let enabled = true;
  const last = {};

  function init() {
    if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain();
    master.gain.value = enabled ? 0.7 : 0;
    master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.0, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }

  function ready() { return ctx && enabled && ctx.state === 'running'; }
  // 同一種音效太密時略過，避免爆音
  function throttle(name, gap) {
    const t = performance.now();
    if (last[name] && t - last[name] < gap * 1000) return false;
    last[name] = t; return true;
  }

  function env(g, t, a, peak, dcy) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy);
  }
  function tone(type, f0, f1, dur, vol, delay) {
    const t = ctx.currentTime + (delay || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, 0.005, vol, dur);
    o.connect(g).connect(master);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(dur, vol, filterType, f0, f1, q, delay) {
    const t = ctx.currentTime + (delay || 0);
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = filterType; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    env(g, t, 0.01, vol, dur);
    s.connect(f).connect(g).connect(master);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }

  const SFX = {
    spray() { if (throttle('spray', 0.05)) noise(0.13, 0.18, 'highpass', 5000, 7000, 0.7); },
    pop() { tone('sine', 520, 180, 0.12, 0.35); noise(0.05, 0.12, 'bandpass', 1800, 900, 2); },
    ding() {
      tone('sine', 1320, 1320, 0.35, 0.22);
      tone('sine', 1980, 1980, 0.3, 0.12, 0.05);
      tone('triangle', 2640, 2640, 0.2, 0.06, 0.08);
    },
    half() { tone('triangle', 660, 520, 0.16, 0.15); },
    boxHit() { tone('square', 140, 90, 0.12, 0.18); noise(0.1, 0.2, 'lowpass', 900, 300, 1); },
    explode() {
      noise(0.9, 0.7, 'lowpass', 2400, 120, 0.8);
      tone('sine', 110, 35, 0.6, 0.6);
      noise(0.3, 0.3, 'bandpass', 900, 400, 1.5, 0.05);
    },
    vomit() {
      if (!throttle('vomit', 0.6)) return;
      const t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain(), lfo = ctx.createOscillator(), lg = ctx.createGain();
      o.type = 'sawtooth'; o.frequency.setValueAtTime(240, t);
      o.frequency.exponentialRampToValueAtTime(90, t + 0.55);
      lfo.frequency.value = 22; lg.gain.value = 30;
      lfo.connect(lg).connect(o.frequency);
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 900;
      env(g, t, 0.03, 0.16, 0.55);
      o.connect(f).connect(g).connect(master);
      o.start(t); lfo.start(t); o.stop(t + 0.65); lfo.stop(t + 0.65);
      noise(0.4, 0.08, 'bandpass', 700, 300, 2, 0.1);
    },
    star(i) {
      const base = [880, 1108, 1318][i || 0];
      tone('triangle', base, base, 0.25, 0.25);
      tone('sine', base * 2, base * 2, 0.35, 0.1, 0.06);
    },
    tick() { tone('square', 880, 880, 0.07, 0.12); },
    go() { tone('square', 1320, 1320, 0.25, 0.14); },
    warn() { tone('sawtooth', 440, 440, 0.12, 0.12); tone('sawtooth', 440, 440, 0.12, 0.12, 0.18); },
    combo() { tone('triangle', 784, 1568, 0.18, 0.18); },
    click() { tone('sine', 700, 500, 0.06, 0.15); },
    fail() { tone('triangle', 392, 196, 0.6, 0.2); tone('triangle', 330, 165, 0.6, 0.15, 0.15); },
  };

  OD.audio = {
    init,
    setEnabled(on) {
      enabled = !!on;
      if (master) master.gain.value = enabled ? 0.7 : 0;
    },
    play(name, arg) {
      if (!ready() || !SFX[name]) return;
      try { SFX[name](arg); } catch (e) { /* 忽略 */ }
    },
  };
})(window.OD = window.OD || {});
