/* 音效與配樂：全部用 Web Audio 即時合成，不需要音樂檔。
 * 玩家第一次點擊後才建立 AudioContext。
 * 配樂：menu（主畫面／解說）、day（1-1）、dusk（1-2）、night（1-3），加上結算用的短曲。 */
(function (OD) {
  let ctx = null, master = null, sfxBus = null, musicBus = null, noiseBuf = null;
  let sfxOn = true, musicOn = true;
  const SFX_VOL = 1.25;     // 音效總音量（配合 master 1.0，約為原本 1.5 倍）
  const last = {};

  // ------------------------------------------------------------ 基礎
  function init() {
    if (ctx) { if (ctx.state === 'suspended' && !document.hidden) ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 1.0;
    const comp = ctx.createDynamicsCompressor();
    // 整體音量拉高後靠壓縮器擋住爆炸等大聲瞬間，避免破音
    comp.threshold.value = -12; comp.knee.value = 6; comp.ratio.value = 8;
    comp.attack.value = 0.003; comp.release.value = 0.2;
    master.connect(comp).connect(ctx.destination);
    sfxBus = ctx.createGain(); sfxBus.gain.value = sfxOn ? SFX_VOL : 0; sfxBus.connect(master);
    musicBus = ctx.createGain(); musicBus.gain.value = 0; musicBus.connect(master);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    if (Music.want) Music.start(Music.want);
  }
  const running = () => ctx && ctx.state === 'running';
  function throttle(name, gap) {
    const t = performance.now();
    if (last[name] && t - last[name] < gap * 1000) return false;
    last[name] = t; return true;
  }
  const midiHz = (m) => 440 * Math.pow(2, (m - 69) / 12);
  const NOTE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function n(name) {                       // 'C#5' → MIDI
    const m = /^([A-G])([#b]?)(\d)$/.exec(name);
    return 12 * (+m[3] + 1) + NOTE[m[1]] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
  }

  function env(g, t, a, peak, dcy) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + dcy);
  }
  // 單一音：type、起訖頻率、長度、音量、延遲、輸出
  function tone(type, f0, f1, dur, vol, delay, bus, at) {
    const t = (at || ctx.currentTime) + (delay || 0);
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env(g, t, 0.006, vol, dur);
    o.connect(g).connect(bus || sfxBus);
    o.start(t); o.stop(t + dur + 0.05);
    return o;
  }
  function noise(dur, vol, type, f0, f1, q, delay, bus, at) {
    const t = (at || ctx.currentTime) + (delay || 0);
    const s = ctx.createBufferSource(); s.buffer = noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q || 1;
    f.frequency.setValueAtTime(f0, t);
    if (f1 && f1 !== f0) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = ctx.createGain();
    env(g, t, 0.004, vol, dur);
    s.connect(f).connect(g).connect(bus || sfxBus);
    s.start(t, Math.random() * 0.5); s.stop(t + dur + 0.05);
  }
  const notes = (list, step, type, vol, dur) =>
    list.forEach((m, i) => m && tone(type, midiHz(n(m)), 0, dur || step * 1.6, vol, i * step));

  // ------------------------------------------------------------ 音效
  const SFX = {
    // 噴霧「嘶」：高頻雜訊＋一點氣流
    spray() {
      if (!throttle('spray', 0.05)) return;
      noise(0.14, 0.16, 'highpass', 4500, 7500, 0.7);
      noise(0.1, 0.06, 'bandpass', 2500, 1800, 1.2);
    },
    // 命中第 1 下「啵」
    pop() { tone('sine', 620, 200, 0.12, 0.38); noise(0.05, 0.12, 'bandpass', 1800, 900, 2); },
    // 除臭成功「叮」＋被擊落的「咻～」
    ding() {
      tone('sine', 1568, 1568, 0.4, 0.2);
      tone('sine', 2349, 2349, 0.32, 0.1, 0.04);
      tone('triangle', 3136, 3136, 0.2, 0.05, 0.07);
      tone('triangle', 700, 260, 0.35, 0.09, 0.05);
    },
    half() { tone('triangle', 660, 520, 0.16, 0.15); tone('triangle', 520, 440, 0.16, 0.1, 0.08); },
    // 鞋子被拋上天的「咻」（很輕）
    launch() { if (throttle('launch', 0.18)) noise(0.22, 0.035, 'bandpass', 600, 1600, 2.5); },
    boxHit() {
      tone('square', 150, 80, 0.14, 0.2);
      noise(0.12, 0.24, 'lowpass', 1100, 250, 1);
      tone('triangle', 90, 60, 0.18, 0.2);
    },
    explode() {
      noise(1.0, 0.75, 'lowpass', 2600, 110, 0.8);
      tone('sine', 120, 32, 0.7, 0.7);
      noise(0.35, 0.3, 'bandpass', 900, 380, 1.5, 0.05);
      notes(['C5', 'E5', 'G5', 'C6'], 0.06, 'square', 0.06, 0.12);
    },
    // 臭臭箱來襲：兩段警報
    warn() {
      for (let i = 0; i < 2; i++) {
        tone('sawtooth', 520, 820, 0.2, 0.1, i * 0.24);
        tone('sawtooth', 820, 520, 0.18, 0.08, i * 0.24 + 0.2);
      }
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
      env(g, t, 0.03, 0.15, 0.55);
      o.connect(f).connect(g).connect(sfxBus);
      o.start(t); lfo.start(t); o.stop(t + 0.65); lfo.stop(t + 0.65);
      noise(0.4, 0.07, 'bandpass', 700, 300, 2, 0.1);
    },
    // COMBO：連擊越高音越高
    combo(level) {
      const base = level >= 10 ? 'G5' : level >= 5 ? 'E5' : 'C5';
      const up = n(base);
      [0, 4, 7, 12].forEach((d, i) => tone('square', midiHz(up + d), 0, 0.12, 0.07, i * 0.05));
      tone('triangle', midiHz(up + 12), 0, 0.3, 0.1, 0.2);
    },
    star(i) {
      const base = [880, 1108, 1318][i || 0];
      tone('triangle', base, base, 0.28, 0.25);
      tone('sine', base * 2, base * 2, 0.4, 0.1, 0.06);
      noise(0.15, 0.05, 'highpass', 6000, 9000, 1, 0.02);
    },
    tick() { tone('square', 988, 988, 0.07, 0.11); },
    ready() { tone('square', 660, 660, 0.12, 0.09); },
    go() { notes(['G5', 'C6'], 0.09, 'square', 0.1, 0.2); tone('triangle', midiHz(n('C6')), 0, 0.4, 0.1, 0.1); },
    hurry() {
      [0, 0.16, 0.32].forEach((d) => tone('square', 1046, 1046, 0.1, 0.08, d));
      Music.boost(true);
    },
    timeup() {
      // 哨音
      const o = tone('square', 1760, 1760, 0.5, 0.08);
      const lfo = ctx.createOscillator(), lg = ctx.createGain();
      lfo.frequency.value = 30; lg.gain.value = 60; lfo.connect(lg).connect(o.frequency);
      lfo.start(); lfo.stop(ctx.currentTime + 0.55);
      Music.stop(0.4);
    },
    click() { tone('sine', 880, 600, 0.06, 0.12); },
    // 怒氣爆表：亮晶晶的上行音
    rageReady() { notes(['C6', 'E6', 'G6', 'C7'], 0.06, 'triangle', 0.1, 0.18); noise(0.3, 0.05, 'highpass', 7000, 9000, 1, 0.1); },
    // 狂暴開啟：低吼上衝＋強力和弦＋爆音
    rage() {
      tone('sawtooth', 70, 420, 0.7, 0.22);
      tone('square', 110, 880, 0.6, 0.08, 0.05);
      noise(0.9, 0.35, 'bandpass', 300, 3500, 1.2);
      tone('sine', 90, 40, 0.6, 0.6, 0.55);
      noise(0.6, 0.4, 'lowpass', 3000, 200, 0.8, 0.55);
      [n('E4'), n('B4'), n('E5'), n('G#5')].forEach((m) => tone('sawtooth', midiHz(m), 0, 0.8, 0.05, 0.55));
    },
    // 死光持續的電流聲（每次判定一下，已限頻）
    beam() {
      if (!throttle('beam', 0.07)) return;
      tone('sawtooth', 180 + Math.random() * 40, 120, 0.09, 0.07);
      noise(0.08, 0.09, 'bandpass', 2400, 1600, 3);
    },
    rageEnd() { tone('triangle', 660, 220, 0.45, 0.12); noise(0.4, 0.08, 'lowpass', 2000, 300, 1); },
    page() { noise(0.08, 0.05, 'bandpass', 1800, 3200, 1.5); tone('sine', 660, 880, 0.08, 0.06); },
    fail() { notes(['G4', 'F#4', 'F4', 'E4'], 0.22, 'triangle', 0.16, 0.3); },
    win() {
      notes(['C5', 'E5', 'G5', 'C6', null, 'G5', 'C6'], 0.1, 'square', 0.08, 0.16);
      [n('C5'), n('E5'), n('G5')].forEach((m) => tone('triangle', midiHz(m), 0, 0.9, 0.08, 0.72));
    },
    perfect() {
      notes(['C5', 'E5', 'G5', 'C6', 'E6', 'G6'], 0.07, 'square', 0.07, 0.14);
      [n('C5'), n('E5'), n('G5'), n('C6')].forEach((m) => tone('triangle', midiHz(m), 0, 1.1, 0.07, 0.5));
    },
    newbest() { notes(['E6', 'G6', 'C7'], 0.07, 'sine', 0.08, 0.2); },
  };

  // ------------------------------------------------------------ 配樂
  // 每首：bpm、和弦（每小節一個）、旋律（每小節 8 個八分音符；'-' 休止、'~' 延長）、
  //       鼓組與貝斯節奏（16 格，x = 打）
  const C = {
    C: ['C4', 'E4', 'G4'], Am: ['A3', 'C4', 'E4'], F: ['F3', 'A3', 'C4'], G: ['G3', 'B3', 'D4'],
    Em: ['E3', 'G3', 'B3'], Dm: ['D3', 'F3', 'A3'], Bb: ['Bb2', 'D3', 'F3'], A: ['A2', 'C#3', 'E3'],
    Gm: ['G2', 'Bb2', 'D3'], D: ['D3', 'F#3', 'A3'], Cn: ['C3', 'E3', 'G3'],
  };
  const TRACKS = {
    menu: {
      bpm: 108, vol: 0.62,
      chords: ['G', 'Em', 'C', 'D', 'G', 'Em', 'C', 'D'],
      melody: [
        'B4 - D5 - G5 - F#5 -', 'E5 ~ ~ ~ B4 ~ ~ -', 'C5 - E5 - G5 - E5 -', 'F#5 ~ ~ ~ A5 ~ ~ -',
        'G5 - F#5 - E5 - D5 -', 'B4 ~ ~ ~ G4 ~ ~ -', 'A4 - C5 - E5 - D5 C5', 'D5 ~ ~ ~ ~ ~ - -',
      ],
      lead: 'triangle', leadVol: 0.11,
      kick: 'x.......x.......', snare: '................', hat: '....x.......x...',
      bass: 'x.......x...x...', arp: 'x.x.x.x.x.x.x.x.', arpVol: 0.035,
    },
    day: {
      bpm: 132, vol: 0.52,
      chords: ['C', 'Am', 'F', 'G', 'C', 'Am', 'F', 'G'],
      melody: [
        'E5 - G5 E5 C5 - D5 E5', 'C5 - A4 - E5 - C5 -', 'F5 - A5 F5 C5 - D5 F5', 'D5 - B4 - G4 A4 B4 D5',
        'G5 - E5 G5 C6 - B5 G5', 'A5 - E5 - C5 - E5 A5', 'F5 E5 D5 C5 A4 - C5 F5', 'G5 ~ F5 ~ D5 ~ B4 -',
      ],
      lead: 'square', leadVol: 0.055,
      kick: 'x...x...x...x...', snare: '....x.......x...', hat: '..x...x...x...x.',
      bass: 'x.x.x.x.x.x.x.x.', arp: '................', arpVol: 0,
    },
    dusk: {
      bpm: 126, vol: 0.52,
      chords: ['F', 'G', 'Em', 'Am', 'Dm', 'G', 'Cn', 'Cn'],
      melody: [
        'A5 ~ ~ G5 F5 ~ C5 -', 'D5 ~ ~ E5 F5 ~ G5 -', 'E5 ~ ~ D5 B4 ~ G4 -', 'A4 - C5 - E5 ~ ~ -',
        'F5 ~ ~ E5 D5 ~ A4 -', 'B4 - D5 - G5 - F5 -', 'E5 - D5 - C5 ~ ~ -', '- - G4 A4 C5 ~ ~ -',
      ],
      lead: 'triangle', leadVol: 0.12,
      kick: 'x.....x.x.......', snare: '....x.......x...', hat: 'x.x.x.x.x.x.x.x.',
      bass: 'x..x..x.x..x..x.', arp: '..x...x...x...x.', arpVol: 0.03,
    },
    night: {
      bpm: 148, vol: 0.52,
      chords: ['Dm', 'Bb', 'Cn', 'A', 'Dm', 'Bb', 'Gm', 'A'],
      melody: [
        'D5 - F5 A5 - F5 D5 -', 'D5 - F5 Bb5 - A5 F5 -', 'E5 - G5 C6 - G5 E5 -', 'C#5 - E5 A5 - G5 E5 C#5',
        'A5 ~ ~ G5 F5 E5 D5 -', 'F5 ~ ~ E5 D5 C5 Bb4 -', 'D5 - G5 - Bb5 - A5 G5', 'A5 - E5 - C#5 - A4 -',
      ],
      lead: 'sawtooth', leadVol: 0.045,
      kick: 'x...x...x...x.x.', snare: '....x.......x..x', hat: 'xxxxxxxxxxxxxxxx',
      bass: 'x.xxx.xxx.xxx.xx', arp: '................', arpVol: 0,
    },
  };
  // 預先把旋律字串拆成音高（MIDI）、休止(null)、延長('~')
  Object.values(TRACKS).forEach((tr) => {
    tr.mel = tr.melody.map((bar) => bar.split(/\s+/).map((tk) => (tk === '-' ? null : tk === '~' ? '~' : n(tk))));
    tr.chordM = tr.chords.map((c) => C[c].map(n));
  });

  const Music = {
    want: null, cur: null, timer: 0, step: 0, next: 0, mul: 1, ducked: false,
    start(name) {
      this.want = name;
      if (!ctx) return;
      if (this.cur === name && this.timer) { this.hurry = false; this.raging = false; this.refreshMul(); this.applyGain(0.3); return; }
      this.stop(0.25, true);
      const tr = TRACKS[name];
      if (!tr) return;
      this.cur = name; this.step = 0; this.hurry = false; this.raging = false; this.refreshMul();
      this.next = ctx.currentTime + 0.12;
      this.applyGain(0.4);
      this.timer = setInterval(() => this.tick(), 25);
    },
    stop(fade, keepWant) {
      if (!keepWant) this.want = null;
      if (this.timer) { clearInterval(this.timer); this.timer = 0; }
      this.cur = null;
      if (ctx) {
        const t = ctx.currentTime;
        musicBus.gain.cancelScheduledValues(t);
        musicBus.gain.setValueAtTime(musicBus.gain.value, t);
        musicBus.gain.linearRampToValueAtTime(0, t + (fade || 0.2));
      }
    },
    hurry: false, raging: false,
    boost(on) { this.hurry = !!on; this.refreshMul(); },
    setRage(on) { this.raging = !!on; this.refreshMul(); this.applyGain(0.2); },
    refreshMul() { this.mul = (this.hurry ? 1.12 : 1) * (this.raging ? 1.18 : 1); },
    duck(on) { this.ducked = on; this.applyGain(0.3); },
    applyGain(ramp) {
      if (!ctx) return;
      const tr = TRACKS[this.cur];
      const v = !musicOn || !tr ? 0 : tr.vol * (this.ducked ? 0.3 : 1) * (this.raging ? 1.15 : 1);
      const t = ctx.currentTime;
      musicBus.gain.cancelScheduledValues(t);
      musicBus.gain.setValueAtTime(musicBus.gain.value, t);
      musicBus.gain.linearRampToValueAtTime(v, t + (ramp || 0.2));
    },
    tick() {
      if (!running()) return;
      const tr = TRACKS[this.cur];
      if (!tr) return;
      // 分頁回來後時間跳太多：直接追上，不要一次補一堆音
      if (this.next < ctx.currentTime - 0.2) this.next = ctx.currentTime + 0.05;
      while (this.next < ctx.currentTime + 0.15) {
        this.play(tr, this.step, this.next);
        this.next += 60 / tr.bpm / 4 / this.mul;
        this.step = (this.step + 1) % (16 * tr.chords.length);
      }
    },
    play(tr, step, at) {
      const bar = (step / 16) | 0, s = step % 16, B = musicBus;
      const sixteenth = 60 / tr.bpm / 4 / this.mul;
      const chord = tr.chordM[bar % tr.chordM.length];
      // 鼓
      if (tr.kick[s] === 'x') tone('sine', 140, 42, 0.16, 0.55, 0, B, at);
      if (tr.snare[s] === 'x') { noise(0.13, 0.22, 'bandpass', 1900, 1200, 0.9, 0, B, at); tone('triangle', 220, 180, 0.08, 0.1, 0, B, at); }
      if (tr.hat[s] === 'x') noise(0.035, s % 4 === 2 ? 0.07 : 0.045, 'highpass', 8000, 8000, 1, 0, B, at);
      // 貝斯：根音，偶數格低八度
      if (tr.bass[s] === 'x') {
        const root = chord[0] - 12;
        // 正拍彈根音，反拍跳八度，做出彈跳感
        tone('triangle', midiHz(s % 4 === 2 ? root + 12 : root), 0, sixteenth * 1.7, 0.22, 0, B, at);
      }
      // 分解和弦
      if (tr.arpVol && tr.arp[s] === 'x') {
        const m = chord[(s / 2 | 0) % 3] + 12;
        tone('sine', midiHz(m), 0, sixteenth * 2.2, tr.arpVol, 0, B, at);
      }
      // 旋律：每個八分音符一格（16 分格中的偶數格）
      if (s % 2 === 0) {
        const row = tr.mel[bar % tr.mel.length], i = s / 2, m = row[i];
        if (m !== null && m !== '~') {
          let len = 1;
          while (i + len < row.length && row[i + len] === '~') len++;
          const dur = sixteenth * 2 * len * 0.92;
          tone(tr.lead, midiHz(m), 0, dur, tr.leadVol, 0, B, at);
          // 輕微的八度和聲讓主旋律更亮
          tone('sine', midiHz(m + 12), 0, dur * 0.6, tr.leadVol * 0.25, 0, B, at);
        }
      }
    },
  };

  // ------------------------------------------------------------ 對外
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return;
    if (document.hidden) ctx.suspend(); else ctx.resume();
  });

  OD.audio = {
    init,
    setEnabled(on) { sfxOn = !!on; if (sfxBus) sfxBus.gain.value = sfxOn ? SFX_VOL : 0; },
    setMusic(on) { musicOn = !!on; Music.applyGain(0.3); },
    play(name, arg) {
      if (!running() || !SFX[name]) return;
      try {
        // 結尾哨音、加速等會影響配樂的事件，音效關掉時也要照樣處理配樂
        if (!sfxOn) { if (name === 'hurry') Music.boost(true); if (name === 'timeup') Music.stop(0.4); return; }
        SFX[name](arg);
      } catch (e) { /* 忽略 */ }
    },
    music(name) { if (name) Music.start(name); else Music.stop(0.3); },
    duck(on) { Music.duck(on); },
    rage(on) { Music.setRage(on); },
  };
})(window.OD = window.OD || {});
