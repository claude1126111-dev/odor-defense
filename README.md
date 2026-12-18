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

## 星數門檻

| 關卡 | 1★ | 2★（過關） | 3★ |
|---|---|---|---|
| 1-1 晾衣頂樓 | 1200 | 3000 | 3700 |
| 1-2 傍晚頂樓 | 2800 | 6000 | 8000 |
| 1-3 夜晚決戰 | 3500 | 6500 | 9500 |

1-1 依模擬校正。1-2、1-3 依實際手機遊玩分數上調（真人最高約 8400 / 10800），
比模擬機器人強很多：模擬中「認真」玩家 1-2 過關率約 62%、1-3 約 9%，3★ 幾乎拿不到，
代表這兩關現在是給熟練玩家的挑戰。若要放寬，調低 `js/config.js` 裡各關的 `stars`。
