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

## VF.Character.V2.02 Lavender Long 01

開發版 `/?character=1` 的 **Modular Body V2** 預設 180 WU 及 Lavender Long 01。Hair 選 None 可比較素體。後髮 `(168, 42, 151, 205)`、前髮 `(204, 31, 97, 147)` 以 `(x, y, 寬, 高)` 登錄。兩片分居六片素體之前與之後，沿用右向來源、腳點 `(256, 468)` 和 `預覽高度 / 425`。共享圖集為 681 × 240 px，原六片的圖集區域逐像素一致。 [來源與重現](../../content/assets/provenance/beginner-v2.md)

`python -B content/assets/derive-beginner-v2.py --check` 通過。髮片還原至 512 × 512 後與匯出 PNG 的 RGBA 完全相同。與 PXO 相比，alpha 完全相同，後髮 12 個、前髮 7 個像素的 RGB 最大差 2。整體重組與 `hair.png` 的 alpha 外框相同，共 9 個像素不同，6 個來自既有素體分片，另 3 個的綠色通道差 1。來源檔沿用工作區的 `style-v2/hair/`。

2026-12-04，Windows 11 build 26200、Node.js 24.18.0／24.22.3、pnpm 11.19.0、Python 3.12.3／Pillow 10.3.0。`pnpm typecheck`、`pnpm lint`、`pnpm validate:assets`、`pnpm build` 通過。`pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs` 為 53／53。正式建置確認 V1 素體與紅髮圖集輸出，V2 atlas、髮片登錄與來源檔均不在輸出中。`pnpm format:check` 回報 9 個內容與 HEAD 相同的 CRLF 檔案。本次修改檔案通過原設定，全庫以 `pnpm exec prettier --check . --end-of-line auto` 通過。

Playwright 1.65.1、Chromium 159.0.8154.6、SwiftShader。使用 `playwright.parallax.config.mjs` 執行 `character-preview.spec.mjs`、`staff-cast.spec.mjs`，以 `--grep 'Modular Body V2|switches modular body|loads default Paper Doll|Staff Cast'` 篩選，6／6 通過。檢視 1440 × 1000 桌面的 Village 180 WU 右向與 Forest Entrance 120 WU 左向，並驗證 None、鍵盤跳躍與攻擊、單次圖集請求及卸載釋放。844 × 390 觸控模擬驗證缺圖回退。此紀錄涵蓋本機環境。

## VF.Character.V2.03 Lavender Face 01

開發版 **Modular Body V2** 預設 180 WU、Lavender Face 01 與 Lavender Long 01。臉部使用 Paper Doll 的 `face` 槽，置於六片素體之上、前髮之下。Face 與 Hair 各自可選 None。畫布朝右，沿用腳點 `(256, 468)` 與 `預覽高度 / 425` 縮放。 [素材來源](../../content/assets/provenance/beginner-v2.md)

`face.png` 為 512 × 512 RGBA PNG，alpha 邊界 `(231, 85, 285, 125)`，右、下端點不含該座標的像素。`face.pxo` 第一幀的 `lavender-face-01` 圖層同為 `(231, 85)`、54 × 40 px。PNG 與 PXO 圖層 alpha 一致，40 個像素的 RGB 最大通道差為 1。圖集使用 PNG，還原至邏輯畫布後整張 RGBA 逐像素一致，保留全部 715 個有 alpha 的像素與 7 個八鄰接連通區域。

共享圖集為 741 × 240 px、120,871 bytes，SHA-256 `0a198619b8379f92a0997caecf61be240fdd54cbdf74ff08c3129dc710647f4e`。原 681 × 240 px 區域與八片原有素材的登錄逐一比對相同。臉部的圖集矩形為 `(683, 2, 54, 40)`，邏輯畫布偏移為 `(231, 85)`。

重組與 `face-preview.png` 的 alpha 外框同為 `(168, 31, 319, 468)`，共 14／262,144 個 RGBA 像素不同。9 個差異的位置及通道值在 V2.02 已出現，其中 2 個是素體分片的透明差異。新增 5 個差異位於 `(251, 94)`、`(252, 104)`、`(248, 113)`、`(237, 115)`、`(278, 115)`，各只有一個 RGB 通道差 1，alpha 相同。`python -B content/assets/derive-beginner-v2.py --check` 驗證還原、圖集登錄與已檢視的差異。

2026-12-04，Windows 11 build 26200、Node.js 24.22.3／24.18.0、pnpm 11.19.0、Python 3.12.3／Pillow 10.3.0。素材重現檢查、`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm validate:assets`、`pnpm build` 通過。工作區子指令使用 Node.js 24.18.0 時出現 engines 警告，Vite 另有建置 chunk 大小警告。Vitest 5.1.1 執行 `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs` 共 53／53。正式建置的 `apps/client/dist` 包含 V1 臉、紅髮及模組素體圖集，未輸出 V2 圖集、來源素材和臉部 ID。

Playwright 1.65.1、Chromium 159.0.8154.6、SwiftShader。以 `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs tests/visual/staff-cast.spec.mjs --grep 'Modular Body V2|switches modular body|loads default Paper Doll|Staff Cast'` 驗證 6／6。檢視 1440 × 1000 桌面的 Village 180 WU 右向與 Forest Entrance 120 WU 左向。驗證 Face／Hair 的獨立切換、缺圖回退、V1 Paper Doll、Staff Cast 與 Staff Flame。Vitest 另比對所有五種 V2 高度在兩個朝向的共用縮放與腳點。驗證為本機結果。
