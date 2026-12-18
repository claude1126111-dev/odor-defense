/* 預載素材＋讀取進度條。清單對應 assets/processed/manifest.json。 */
(function (OD) {
  const BASE = 'assets/processed/';
  const VER = '?v=20261218e';
  const LIST = {
    bg_rooftop: 'bg_rooftop.jpg',
    character_full: 'character_full.png',
    pose_wave: 'pose_wave.webp',
    pose_point: 'pose_point.webp',
    pose_spray: 'pose_spray.webp',
    pose_thumbsup: 'pose_thumbsup.webp',
    pose_finger: 'pose_finger.webp',
    pose_cheer: 'pose_cheer.webp',
    hand_left: 'hand_left.png',
    hand_right: 'hand_right.png',
    ui_joystick_base: 'ui_joystick_base.png',
    ui_joystick_knob: 'ui_joystick_knob.png',
    ui_crosshair: 'ui_crosshair.png',
    ui_shoot: 'ui_shoot.png',
    stinky_box: 'stinky_box.png',
  };
  OD.CONFIG.shoes.forEach((s) => { LIST[s.img] = s.img + '.png'; });

  // 噴嘴在手部圖片中的比例位置（由 tools/prep_assets.py 計算，寫進 manifest.json）
  OD.HAND_NOZZLE = { left: [0.652, 0.061], right: [0.343, 0.061] };

  OD.images = {};
  OD.assetUrl = (key) => BASE + LIST[key] + VER;

  OD.loadAssets = function (onProgress) {
    const keys = Object.keys(LIST);
    let done = 0;
    return Promise.all(keys.map((k) => new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = img.onerror = () => {
        done++;
        if (onProgress) onProgress(done / keys.length);
        resolve();
      };
      img.src = BASE + LIST[k] + VER;
      OD.images[k] = img;
    })));
  };
})(window.OD = window.OD || {});
