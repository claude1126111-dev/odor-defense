# 除臭大作戰 SHOE SHOOTER · ODOR DEFENSE

直向手機射擊遊戲（純 HTML + CSS + JavaScript，Canvas 2D，不需打包）。

## 遊玩

```
python -m http.server 8000
```
或 `npx serve`，再用手機瀏覽器開 `http://<電腦的區網 IP>:8000`。
電腦測試：WASD／方向鍵移動靶心，空白鍵噴霧，P／Esc 暫停。

## 工具

| 指令 | 用途 |
|---|---|
| `python tools/prep_assets.py` | 素材去背、切圖，輸出到 `assets/processed/`（含 `manifest.json`、`_preview.png`） |
| `node tools/simulate_scores.js [局數]` | 用遊戲本身的邏輯跑機器人玩家，估算各類玩家分數與星數比例，結果寫入 `tools/simulate_result.json` |

所有可調參數（鞋種、關卡時間、發射間隔、星數門檻、射速、臭臭箱）都在 `js/config.js`。

## 星數門檻（依模擬校正）

| 關卡 | 1★ | 2★（過關） | 3★ |
|---|---|---|---|
| 1-1 晾衣頂樓 | 1200 | 3700 | 4600 |
| 1-2 傍晚頂樓 | 3000 | 6200 | 8200 |
| 1-3 夜晚決戰 | 4000 | 7500 | 11000 |

模擬結果（每種玩家 400 局，中位數）：認真玩家 1-1 約 4100、1-2 約 7300、1-3 約 7700；
高手 4400 / 7900 / 9600。3★ 只有打爆臭臭箱的局才拿得到（不打箱的高手在 1-1、1-2 為 0%）。
