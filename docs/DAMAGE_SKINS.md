# Viesma 緊湊傷害堆疊

## 素材與路由

三張新增的 Gemini_Generated_Image_9b27ce5799c763ac PNG 都是 1024 × 1024 RGBA。依原圖取樣確認顏色，原始位元組存於 art/source/damage。每套 14 個字元，參考字高 174，圖集 960 × 768。清除數量為獨立區塊內的像素數，不含極低 Alpha 閾值過濾。

|事件|圖集|原檔尾碼|字高 px / 壽命 ms|清除像素|驗收|
|---|---|---|---|---|---|
| 普通 | [default-gold](../content/assets/images/damage-default-gold.png) | 原有 | 30 / 800 | 100 | [清單](../apps/client/src/rendering/default-gold/manifest.json) · [字表](evidence/damage/default-gold/sheet.png) · [清理對照](evidence/damage/default-gold/comparison.png) |
| 暴擊 | [critical-orange](../content/assets/images/damage-critical-orange.png) | 無尾碼 | 32 / 950 | 26 | [清單](../apps/client/src/rendering/critical-orange/manifest.json) · [字表](evidence/damage/critical-orange/sheet.png) · [清理對照](evidence/damage/critical-orange/comparison.png) |
| 玩家受傷 | [received-purple](../content/assets/images/damage-received-purple.png) | (1) | 24 / 750 | 46 | [清單](../apps/client/src/rendering/received-purple/manifest.json) · [字表](evidence/damage/received-purple/sheet.png) · [清理對照](evidence/damage/received-purple/comparison.png) |
| 治療預覽 | [heal-green](../content/assets/images/damage-heal-green.png) | (2) | 24 / 900 | 30 | [清單](../apps/client/src/rendering/heal-green/manifest.json) · [字表](evidence/damage/heal-green/sheet.png) · [清理對照](evidence/damage/heal-green/comparison.png) |

沿用伺服器 CombatDamage、事件 ID 去重及目標世代驗證。目標為玩家時優先採受傷樣式。治療與 MISS 尚無專用事件，不從 HP 差分推算。MISS 預覽使用所選 Skin。沒有更改模擬、封包、地圖或震動參數。

玩家受傷與治療預覽從頭部中央偏左開始，錨點相對角色頂部中心向左 38、向下 21 個世界單位。轉向不改變左右位置。數字以中心對齊後獨立上飄，受傷上飄 20 px，治療上飄 50 px。

## 調校

開發站使用 ?feedback=1&parallax=1，展開右上角 Combat Feedback。選擇動畫類型及 Skin，輸入正負整數或 MISS。調整後按預覽，使用 Export JSON 或 Import JSON 保存與還原預覽設定。正式建置不含面板。正式參數見 [feedback-presets.ts](../apps/client/src/rendering/feedback-presets.ts)。

- Glyph spacing 為每套 Skin 在 36 px 時的螢幕字距，預設 −2 px，下限 −2.5 px。按字高等比例換算，字串依左右邊界置中，千分位預設關閉。
- Stack spacing Y 是唯一儲存的垂直間距，預設約 19 px。Overlap ratio = 1 − 垂直間距 / 字高，普通傷害約 36.7%。調整比例會反算垂直間距。彈出與上飄期間實際重疊量會變動。
- 每個目標與世代獨立計算。250 ms 內連續命中推移一行，超過時扣除已上飄距離。舊字以 85 ms 緩動上移，水平偏移最多 4 px。新字最後繪製。超過 8 行時最早的數字於 100 ms 內淡出，仍依原事件期限回收。不同目標的頭頂重合時僅調整起點。
- Multi-hit count 控制 1 到 20 段，Interval ms 設為 0 可測同幀。Mixed 交替普通與暴擊。Multiple targets 在附近三個目標上預覽。Stress 用獨立位置測量物件池，不受正式 100 組上限影響。

## 新增 Skin

1. 將有使用權的原始圖保存在 art/source/damage，記錄原檔 SHA-256 與權利證據。這次附件為 1024 × 1024 RGBA PNG。格子為 256 × 256，依序排列 0123、4567、89+-、逗號和整塊 MISS。最後兩格留空。
2. 從根目錄執行 `node tools/damage-skin.mjs` 重建 default-gold。其他樣式執行 `node tools/damage-skin.mjs art/source/damage/new.png new-gold`。使用專案 Playwright 的 Chromium 解碼，支援透明 PNG 或 WebP。腳本依飽和色核心保留相連的邊緣，去除極低 Alpha 與孤立區塊。低彩度圖須調整腳本的顏色判斷或提供符合相同格式的圖集。
3. 檢視 [前後對照](evidence/damage/default-gold/comparison.png)（每組左原右清理）與 [完整字表](evidence/damage/default-gold/sheet.png)。圖集採 240 × 192 固定槽位，每邊至少 4 px 留白，超出即報錯。生成的 manifest 使用原圖格座標記錄 trim 和 baseline，以裁切後左上角到基線的距離作 bearingY。數字底部共線，逗號下探，正負號置中。
4. 在 content/assets/manifest.json 的 hudImages 共用 PNG 清單登錄 damage-加上 skin ID，填入來源、尺寸、輸出 SHA-256 和 provenance。執行 `pnpm run validate:assets`。Vite 自動收集 rendering 下每個樣式目錄的 manifest.json，只解碼 preset 參照的圖集。調整 preset 的 skin 即可切換。
5. 重新跑 `pnpm exec vitest run apps/client/test/damage.test.mjs` 和下方實機測試。

## 視覺驗收（下列比較圖採用調校前的 25 px 堆疊間距）

[Forest Entrance 雙目標實戰](evidence/damage/compact/forest.png) 使用測試伺服器確認 Fire Burst。[Crystal Cavern 錄影](evidence/damage/compact/video.webm) 使用遊戲 WorldRenderer 和開發測試事件。

- [普通](evidence/damage/compact/normal.png) · [暴擊](evidence/damage/compact/critical.png) · [受擊](evidence/damage/compact/received.png) · [治療](evidence/damage/compact/heal.png) · [MISS](evidence/damage/compact/miss.png)
- [舊版三段](evidence/damage/cavern.png) · [新版三段](evidence/damage/compact/stack-3.png) · [五段寬鬆 +1 / 36 px](evidence/damage/compact/loose.png) · [五段緊湊 −2 / 25 px](evidence/damage/compact/stack-5.png)
- [八段](evidence/damage/compact/stack-8.png) · [混合暴擊](evidence/damage/compact/mixed.png) · [多目標](evidence/damage/compact/targets.png) · [20 段上限](evidence/damage/compact/stack-20.png)

在 PowerShell 設定 `$env:VIESMA_PARALLAX_HARDWARE='1'`，執行 `pnpm exec playwright test --config playwright.parallax.config.mjs damage.spec.mjs`。需要錄影時另設 `$env:FEEDBACK_VIDEO='1'`。測量使用開啟錄影的 Chromium 硬體模式，1280 × 720，四位數 1284，延長壽命避免中途回收。每組暖機五幀，取 45 次 requestAnimationFrame 間隔。這是整體畫面間隔，包含螢幕刷新限制。詳見 [原始數據](evidence/damage/compact/metrics.json)。

|組數|活動 Sprite|平均 ms|P95 ms|清場後可用 Container / Sprite|
|---:|---:|---:|---:|---:|
|0|0|16.62|16.90|20 / 80|
|100|400|16.62|16.80|100 / 400|
|300|1200|16.62|16.70|300 / 1200|
|500|2000|16.62|16.80|500 / 2000|

各組清場後活動數皆為零，56 個子紋理共用四張圖集。卸載時釋放 pool、子紋理、ImageSource 和 bitmap，測試確認 canvas 與面板狀態清除。未量測 GPU 記憶體。正式上限取穩定的 100 組，低於協定 128 筆上限，預留多人戰鬥及較長數字的負載空間。超量優先保留本機命中及暴擊。極端密集命中仍可能超出畫面。本次未進行手機長時間測試。

## 測試報告

本輪 8 個測試檔共 72 項通過，包含傷害組字、倍率 0.5／1／2、2／3／5／8／12／20 段、平滑推移、世代更替、玩家生命切換、房間清理、事件重送、Fire Burst、伺服器戰鬥與換圖。另有兩項 Playwright 測試通過，含 [伺服器命中錄影](evidence/damage/compact/forest.webm)、JSON 匯出再匯入、物件池壓測以及卸載。未執行整個工作區測試或手動斷網重連。TypeScript、修改檔 ESLint、素材驗證和客戶端正式建置通過。測試環境使用 Node 24.18.0，低於專案指定的 24.22.3。

## 本次檔案

- tools/damage-skin.mjs、art/source/damage 新增的三個原檔、content/assets/manifest.json、images 與 provenance 中相應的三套圖集及來源記錄。
- apps/client/src/rendering 下的四個 Skin manifest.json、damage-number-view.ts、damage-stack.ts、feedback-presets.ts、feedback-panel.ts、world-renderer.ts。
- apps/client/src/multiplayer/combat-presentation.ts、apps/client/test 下的 damage.test.mjs 和 combat-presentation.test.mjs、tests/visual/damage.spec.mjs。
- docs 下的 ARCHITECTURE.md、GAME_DESIGN.md、本指南及 evidence/damage 下的三套字表、對照圖與 compact 驗收結果。
