# GP.1 小地圖

2026-12-21 · [路線圖](../ROADMAP.md#gameplay-polish9-tasks) · [M8.1 結案](M8.1.md#遠端-ci-結案)

## GP.1–GP.3 HUD 配置

場景左上放小地圖，右上預留選單。底部 HUD 放 HP、MP、等級、貨幣及既有戰鬥與藥水快捷鍵，EXP 橫條沿底部排列。玩家名稱與怪物 HP 條放在世界空間。橫向手機採緊湊配置，保留安全區與底部觸控操作空間。

GP.1 僅在現有場景左上加入小地圖。GP.2 與 GP.3 沿用這份配置作為後續設計參考。

## 實作

- React 提供原生可收合面板，場景以 SVG 呈現地圖。圖名取世界地圖定義。靜態線段取正規化碰撞矩形的上緣，NPC 取 Tiled 互動點，傳送門取觸發矩形的底邊中心。圖形與配色由本次的 SVG 與 CSS 產生，沿用現有場景素材。
- SVG 的 `viewBox` 使用地圖邊界的原點、寬及高。瀏覽器以兩軸可用倍率的較小值等比縮放並置中。標記與平台線寬固定於 CSS 尺寸。玩家腳點為畫面所用碰撞盒左上座標加上半個盒寬及一個盒高。
- 離線沿用插值後位置，線上沿用預測及修正後位置。每次切換呈現的地圖才建立靜態 SVG。移動時透過既有繪圖迴圈更新單一玩家標記，靜止時跳過寫入。換房啟用、重連開始或卸載時清空，直到新的有效位置可繪製。沿用現有 abort 與場景生命週期。
- 面板約 200 × 146 CSS px，短橫向視窗約 120 × 90 CSS px。場景本身位在既有 safe-area 內距內，地圖圖面讓指標事件穿透至場景。圖名可用滑鼠、觸控、Enter 或 Space 收合與展開。

## 驗證

Windows，pnpm 11.19.0。瀏覽器案例使用 Playwright Chromium 與正式建置預覽。

| 檢查 | 結果 |
| --- | --- |
| Vitest 小地圖、場景與瀏覽器輸入 | 3 檔、36 項通過。涵蓋七圖正規化資料及非零原點。 |
| Chromium 正式建置預覽 | 2 項通過。桌面涵蓋腳點、鍵盤移動、點擊穿透、收合焦點、縮放與卸載。667 × 375 橫向觸控涵蓋收合、零橫向溢位、傳送、舊圖移除及斷線重連。 |
| Workspace 檢查 | TypeScript、ESLint、依賴邊界、Prettier、build 和 `git diff --check` 通過。 |

```powershell
pnpm exec vitest run apps/client/test/minimap.test.mjs apps/client/test/playground.test.mjs apps/client/test/browser-input.test.mjs
pnpm run build
pnpm exec playwright test minimap.spec.mjs --workers=1
pnpm run typecheck
pnpm run lint
pnpm run format:check
git diff --check
```

- [桌面 1280 × 720 · Village](gp1/desktop.png)
- [橫向觸控 667 × 375 · Forest Entrance](gp1/landscape.png)

## 限制與 GP.2 交接

首版只畫當前地圖的靜態平台、NPC、傳送門及本人。位置接近時標記可能重疊。橫向截圖在場景捲入視窗後擷取，現有頁首與 HUD 仍使用原配置。本次使用 Chromium 觸控模擬及既有多人 guest fixture，實體裝置及帶瀏海裝置留待發布驗收。

GP.2 可依上方配置安排底部狀態與快捷鍵，沿用現有 owner HUD 投影，並於 667 × 375 複驗場景位置、safe-area 與焦點。

## 遠端 CI 結案

**DONE**。實作提交 [05df80c](https://github.com/Jacky-stc/Viesma/commit/05df80cf93d11818baa627b084ae39582a28b880) 對應的 [CI run 50751068381](https://github.com/Jacky-stc/Viesma/actions/runs/50751068381) 已完成，`verify` job 成功。
