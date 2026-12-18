/* 存檔：所有讀寫都包在 try/catch，localStorage 不能用時照樣能玩，只是不存檔。 */
(function (OD) {
  const K = {
    unlocked: 'odor.unlocked',
    best: 'odor.best',
    played: 'hasPlayedOnce',
    sound: 'odor.sound',
    music: 'odor.music',
  };

  function get(key, fallback) {
    try {
      const v = localStorage.getItem(key);
      return v === null ? fallback : JSON.parse(v);
    } catch (e) { return fallback; }
  }
  function set(key, value) {
    try { localStorage.setItem(key, JSON.stringify(value)); } catch (e) { /* 忽略 */ }
  }

  OD.storage = {
    unlocked() { const n = get(K.unlocked, 1); return Math.min(3, Math.max(1, n | 0)); },
    setUnlocked(n) { set(K.unlocked, Math.max(this.unlocked(), n)); },
    best(stageId) {
      const all = get(K.best, {}) || {};
      return all[stageId] || { score: 0, stars: 0 };
    },
    saveResult(stageId, score, stars) {
      const all = get(K.best, {}) || {};
      const cur = all[stageId] || { score: 0, stars: 0 };
      const isNew = score > cur.score;
      all[stageId] = { score: Math.max(cur.score, score), stars: Math.max(cur.stars, stars) };
      set(K.best, all);
      return isNew;
    },
    totalStars() {
      const all = get(K.best, {}) || {};
      return Object.values(all).reduce((s, b) => s + (b.stars || 0), 0);
    },
    hasPlayedOnce() { return get(K.played, false) === true; },
    setPlayedOnce() { set(K.played, true); },
    soundOn() { return get(K.sound, true) !== false; },
    setSound(on) { set(K.sound, !!on); },
    musicOn() { return get(K.music, true) !== false; },
    setMusic(on) { set(K.music, !!on); },
  };
})(window.OD = window.OD || {});
