# VF.Character.V2.01 模組化素體預覽

啟動 Vite 開發版後開啟 `/?character=1`，由「角色預覽」的「角色素材」選 **Modular Body V2**。可切換 80／100／120 WU，初始為 100 WU。朝向和腳底錨點沿用既有控制。加上 `&parallax=1` 可在 Forest Entrance 查看場景美術。

## 素材比對

實際編輯專案為 `body-sheet.pxo`，工作畫布是 1200 × 1200。透明 RGBA 的六格匯出是 3072 × 512，每格為 512 × 512，合成母稿也是 512 × 512。來源向右。下表的右、下邊界不包含該座標的像素。

| 格索引 | 部件 | Alpha 邊界 `(左, 上, 右, 下)` |
| --- | --- | --- |
| 0 | nearArm | `(193, 137, 239, 293)` |
| 1 | torso | `(211, 126, 297, 260)` |
| 2 | nearLeg | `(210, 232, 260, 468)` |
| 3 | farLeg | `(248, 232, 304, 455)` |
| 4 | farArm | `(256, 134, 306, 290)` |
| 5 | head | `(201, 43, 298, 132)` |

PXO 的可見圖層由底至頂依序為 `head → farArm → farLeg → nearLeg → torso → nearArm`。六格依此順序合成，Alpha 邊界為 `(193, 43, 306, 468)`，可見寬高 113 × 425 px。腳點採畫布中線 x=256 與最低鞋底下緣 y=468，縮放以 `預覽高度 / 425` 計算。

共用打包器輸出 421 × 240 px、52,910 bytes 的圖集，沿用 2 px 邊緣延展及 SHA-256 登錄。各片依原偏移還原的 RGBA 與六格來源完全相同。合成後與 `body-sheet-master.png` 有 7 個像素差異，六格在 `(221, 138)`、`(292, 180)`、`(293, 180)`、`(292, 181)`、`(220, 311)`、`(220, 312)` 透明，而母稿在這些位置有像素。`(301, 256)` 的最大通道差為 3。 [素材來源與重現指令](../../content/assets/provenance/beginner-v2.md)

## 變更檔案

- 加入衍生指令、圖集、登錄檔及來源紀錄。共用打包器接受此次預覽的像素比例。 [衍生指令](../../content/assets/derive-beginner-v2.py) · [共用打包器](../../content/assets/character_pose_common.py) · [圖集](../../content/assets/images/beginner-v2.png) · [登錄檔](../../content/assets/experimental-beginner-v2.json) · [來源](../../content/assets/provenance/beginner-v2.md)
- 以現有資產驗證流程登錄開發圖集，沿用單幀貼圖標記及 V1 驗證。 [資產目錄](../../apps/client/src/rendering/assets/catalog.ts) · [資產驗證](../../apps/client/tools/asset-manifest.ts) · [開發登錄](../../apps/client/tools/asset-project.ts)
- 預覽選單採 V2 高度組合，角色 view 選擇靜態六片，Paper Doll 使用當前素體腳點。圖集由既有 AtlasScope 依需求載入，缺圖時沿用向量回退。 [預覽控制](../../apps/client/src/playground/character-preview-controls.tsx) · [預覽選項](../../apps/client/src/rendering/character-preview.ts) · [角色 view](../../apps/client/src/rendering/assets/sprite-views.ts) · [Paper Doll](../../apps/client/src/rendering/assets/paper-doll-view.ts) · [場景接線](../../apps/client/src/rendering/world-renderer.ts)
- 回歸測試涵蓋 production 圖集、靜態合成與本機遊玩。 [建置測試](../../apps/client/test/asset-manifest.test.mjs) · [渲染測試](../../apps/client/test/asset-rendering.test.mjs) · [瀏覽器測試](../../tests/visual/character-preview.spec.mjs)
- 路線圖與驗證索引記錄此次本機狀態。 [路線圖](../ROADMAP.md) · [驗證索引](README.md)

## 本機驗證

2026-12-03，Windows 11（build 26200）、Node.js 24.18.0、pnpm 11.19.0、Python 3.12.3／Pillow 10.3.0。工作區的 Node.js pin 為 24.22.3，此次執行的 pnpm 有 engines 警告。

- `python -B content/assets/derive-beginner-v2.py --check`、`pnpm typecheck`、`pnpm lint`、`pnpm validate:assets`、`pnpm test`（651 項）、`pnpm build` 通過。檢查 production `dist/game-assets`，V1 圖集有輸出，V2 圖集及來源檔未輸出。
- 原設定的 `pnpm format:check` 回報 9 個既有檔案的 CRLF 差異。此次新增與修改檔案通過原設定檢查，全庫另外以 `pnpm exec prettier --check . --end-of-line auto` 通過。
- Playwright 1.65.1、Chromium 159.0.8154.6、SwiftShader。以 `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs --grep 'Modular Body V2'` 驗證兩項。桌面 1440 × 1000，使用鍵盤切圖、跳躍、攻擊，確認回到 V1 可渲染 Staff Flame，並驗證圖集僅載入一次且卸載釋放。橫向觸控 844 × 390，模擬 V2 圖集 404，確認向量角色仍可跳躍。桌面截圖由 Playwright 輸出 `v2-village-right-100.png`、`v2-forest-left-120.png`。
- 同一 Playwright 設定下，`character-preview.spec.mjs` 的 `switches modular body`、`loads default Paper Doll` 與 `staff-cast.spec.mjs` 的兩項長杖回歸均通過。比例與美術方向待使用者評估。
