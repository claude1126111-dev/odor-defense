/* 除臭大作戰：所有可調參數
 * 長度單位：W = 遊戲區寬、H = 遊戲區高（執行時才換算成像素），時間單位：秒。
 * 這個檔案同時給瀏覽器和 tools/simulate_scores.js（Node）使用。 */
(function (root) {
  const CONFIG = {
    // ---------- 操作 ----------
    aim: {
      opacity: 0.55,         // 靶心圖示不透明度
      markAlpha: 0.6,        // 命中範圍圈、十字的不透明度
      drawSize: 0.24,        // 靶心圖示直徑（×W）
      hitRadius: 0.092,      // 命中判定半徑（×W）
      maxSpeed: 0.9,         // 推到底時每秒移動距離（×W）
      curve: 1.2,            // 推桿反應曲線：>1 時小幅推動移動更慢、方便微調
      accel: 9,              // 加速反應（越大越跟手）
      decel: 14,             // 放開後減速
      deadZone: 0.1,         // 搖桿死區（0~1）
    },
    fire: {
      cooldown: 1 / 6,       // 連發冷卻（秒），約每秒 6 發
    },

    // ---------- 鞋子 ----------
    shoeSize: 0.2,           // 鞋子圖片長邊（×W）
    hitboxScale: 0.8,        // 碰撞框 = 圖片大小 × 0.8
    baseCrossTime: 2.5,      // 速度倍率 1.0 時，水平飛越整個畫面所需秒數
    apexMin: 0.15,           // 最高點落在遊戲區上方 15%～55%
    apexMax: 0.55,
    launchYMin: 0.72,        // 從畫面外側發射時的高度（×H）
    launchYMax: 0.98,
    halfScoreRatio: 0.5,     // 只噴到 1 下的得分比例
    hitsToClean: 2,
    // w/h：去背後圖片尺寸（manifest.json），用來算碰撞框比例
    shoes: [
      { id: 1, key: 'canvas', name: '帆布鞋', score: 100, speed: 1.0, img: 'shoe_01_canvas', w: 233, h: 171 },
      { id: 2, key: 'workboot', name: '工作靴', score: 150, speed: 0.8, img: 'shoe_02_workboot', w: 237, h: 224 },
      { id: 3, key: 'hightop', name: '高筒籃球鞋', score: 200, speed: 1.2, img: 'shoe_03_hightop', w: 243, h: 210 },
      { id: 4, key: 'flipflop', name: '夾腳拖', score: 120, speed: 1.4, img: 'shoe_04_flipflop', w: 240, h: 137 },
      { id: 5, key: 'heel', name: '紅高跟鞋', score: 250, speed: 1.3, img: 'shoe_05_heel', w: 227, h: 204 },
      { id: 6, key: 'runner', name: '慢跑鞋', score: 180, speed: 1.5, img: 'shoe_06_runner', w: 233, h: 179 },
      { id: 7, key: 'rainboot', name: '雨鞋', score: 150, speed: 0.7, img: 'shoe_07_rainboot', w: 215, h: 285 },
      { id: 8, key: 'loafer', name: '樂福鞋', score: 160, speed: 1.0, img: 'shoe_08_loafer', w: 245, h: 165 },
      { id: 9, key: 'slipon', name: '懶人鞋', score: 130, speed: 1.1, img: 'shoe_09_slipon', w: 240, h: 162 },
      { id: 10, key: 'sandal', name: '涼鞋', score: 140, speed: 1.2, img: 'shoe_10_sandal', w: 238, h: 187 },
    ],

    // ---------- 超級臭臭箱 ----------
    box: {
      size: 0.36,            // 箱子寬（×W）
      imgW: 872, imgH: 892,
      stay: 6,               // 從一側飄到另一側的時間
      hitsToBreak: 5,
      bonus: 500,
      warnTime: 0.5,         // 出現前警告
      shoesMin: 8,
      shoesMax: 12,
      shoeSpeedMul: 0.6,     // 噴出的鞋比平常慢（靶心變慢後，讓玩家來得及連續收割）
      yMin: 0.2, yMax: 0.36, // 飄行高度（×H）
      bobAmp: 0.035,         // 上下晃動幅度（×H）
      swayAmp: 0.06,         // 左右來回幅度（×W）
      shake: 0.2,            // 爆炸時畫面震動秒數
    },

    // ---------- 怒氣條與狂暴模式（次數不限） ----------
    rage: {
      gainFull: 0.045,       // 完全除臭一隻 +4.5%
      gainHalf: 0.015,       // 半除臭 +1.5%
      gainBoxHit: 0.01,      // 噴到臭臭箱一下
      gainBox: 0.08,         // 打爆臭臭箱
      guaranteeBy: 0.6,      // 第一次：關卡時間過 60% 時一定滿（沒打到也會慢慢漲）
      autoLeft: 1,           // 第一次一直沒按：剩 duration + 1 秒時自動開啟，確保每關至少一次
      duration: 4.5,         // 狂暴持續秒數
      beamRadius: 0.5,       // 死光攻擊範圍＝靶心圖示半徑 × 這個倍率（靶心圖示直徑 drawSize）
      beamWidth: 0.1,        // 噴嘴到靶心的光束粗細（×W，只是外觀）
      tick: 0.08,            // 死光判定間隔（秒）
      scoreMul: 1.5,         // 死光清掉的鞋分數 ×1.5
      spawnMul: 0.6,         // 狂暴中生鞋間隔 ×0.6
      extraOnField: 3,       // 狂暴中場上鞋數上限 +3
      volley: 3,             // 開啟瞬間額外拋出的鞋數
    },

    // ---------- 關卡 ----------
    // stars：1★ / 2★ / 3★ 門檻（由 tools/simulate_scores.js 校正）
    stages: [
      {
        id: 1, name: '1-1 晾衣頂樓', time: 30, interval: 1.2, maxOnField: 4, speedMul: 0.85,
        shoeTypes: [1, 2, 7, 8, 9], doubleChance: 0, boxes: [1, 2],
        stars: [3000, 5000, 7000], theme: 'day',
      },
      {
        id: 2, name: '1-2 傍晚頂樓', time: 40, interval: 0.9, maxOnField: 6, speedMul: 1.0,
        shoeTypes: [1, 2, 3, 4, 5, 6, 7, 8], doubleChance: 0, boxes: [1, 2],
        stars: [4000, 9000, 11500], theme: 'dusk',
      },
      {
        id: 3, name: '1-3 夜晚決戰', time: 45, interval: 0.65, maxOnField: 8, speedMul: 1.2,
        shoeTypes: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], doubleChance: 0.25, boxes: [1, 3],
        stars: [5500, 10000, 14000], theme: 'night',
      },
    ],
    passStars: 2,            // 2 星過關

    // ---------- 氣氛 ----------
    emote: {
      intervalMin: 3, intervalMax: 6, life: 1.2,
      faces: ['🤢', '🤮', '😵', '🥴', '😷'],
      lines: ['好臭啊！', '嘔～～', '臭到升天！', '這雙穿幾年了？', '鼻子要罷工了！', '誰的腳啦！'],
      avoidAim: 0.34,        // 與靶心距離至少（×W）
    },
    comboMilestones: [3, 5, 10],

    // ---------- 效能 ----------
    particlePool: 700,
    maxDpr: 2,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = CONFIG;
  root.OD = root.OD || {};
  root.OD.CONFIG = CONFIG;
})(typeof window !== 'undefined' ? window : globalThis);
