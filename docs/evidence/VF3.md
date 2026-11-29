# VF.3.1 靜態 Beginner 角色驗證

後續接入、比例稽核與比較畫面見 [VF.3.2a Base Body Integration](#vf32a-base-body-integration)。

2026-11-27。本機驗證完成，狀態為 `LOCAL_VERIFIED`，待使用者視覺驗收。以使用者已視覺驗收的 VF.2.1b 為基線。正式 roadmap 維持 29／46。 [Visual Foundation](../VISUAL_FOUNDATION.md) · [VF.2.1b](VF2.1.md)

## 2026-11-27 角色底模更新

工作區原圖已換為 1536 × 1024 的 8-bit RGBA 角色底模，SHA-256 為 `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca`。可見輪廓（`α ≥ 16`）為 `(570, 204)–(943, 783)`，鞋底錨點為 `(740.5, 783)`。新版圖集為 180 × 256、45,405 B、估計 RGBA8 180 KiB，SHA-256 為 `081e71fe24bd2f56ba68e6fe3813cafcd8d2d2bf7423cadf614e4f513d8c4715`。

舊流程在 Vite 啟動時讀取圖集。重新生成角色圖集與登錄後，正在執行的開發伺服器會重載資產。實測 5173 的新雜湊 URL 回應 200，原雜湊 URL 回應 404，瀏覽器載入的 PNG 通過 SHA-256 比對。下列各節保留初版彩色角色的量測與畫面。 [現行角色來源](../../content/assets/provenance/beginner-character.md) · [現行開發登錄](../../content/assets/experimental-character.json) · [Village](vf3/replacement-village.png) · [Forest Entrance](vf3/replacement-forest.png)

Windows 11、Node.js 24.18.0、Pillow 10.3.0。資產驗證、client typecheck、相關 ESLint／格式檢查與 client 正式建置通過。聚焦 Vitest 通過 32／32。以 Playwright 1.65.1、Chromium 159.0.8154.6、Direct3D11 對 5173 執行角色套件，通過 4／4，涵蓋往返地圖與紋理釋放、缺圖回退、手機橫向與多人同房。

## 初版來源、輪廓與腳點

| 項目 | 量測 |
| --- | --- |
| 原始 PNG | 1312 × 1199、8-bit RGBA、994,590 B |
| 原圖 SHA-256 | `de2f0d8c4cbff59c592d5f597c879a800116f0c430f3374298e41e044303e6d5` |
| 原圖長寬比 | 1312:1199，約 1.094:1 |
| Alpha | 1,056,072 像素全透明，516,414 像素半透明，602 像素全不透明 |
| 非零 alpha 外框 | `(31, 12)–(1274, 1182)`，1243 × 1170 |
| 可見輪廓 | `α ≥ 16` 時為 `(265, 15)–(972, 1180)`，707 × 1165，約 0.607:1 |
| 鞋底錨點 | 原圖 `(668, 1180)`。鞋底帶 `1150 ≤ y < 1180` 的輪廓橫跨 `[509, 827)`，取該帶的水平中點與可見最低處的下緣 |

座標以左上包含、右下排除記錄。原圖完整保留。生成器先核對原圖摘要，清除低於 16 的 alpha，維持垂直可見輪廓高度，以腳點左右對稱取樣及保留必要透明量，用同一縮放倍率以 Lanczos 取樣兩個軸。原圖的畫布比例包含透明外距，遊戲保留其中角色輪廓的比例。 [原圖](../../art/source/characters/beginner/character-master.png) · [來源與署名](../../content/assets/provenance/beginner-character.md) · [生成器](../../content/assets/derive-beginner-character.py)

## 選用解析度與成本

比較 64、80 world units 且 1 CSS px／world unit、DPR 2 的顯示。128 px 在預設大小仍可辨識角色，於 80 world units 需放大至 160 個實體像素，眼鏡邊線和眼睛細節較柔。256 px 版在較大預覽尺寸保住細線與髮絲輪廓，因此供開發遊戲使用。 [128／256 比較圖](vf3/resolution-comparison.png)

| 版本 | 下載 | 單份 RGBA8 紋理 |
| --- | ---: | ---: |
| 89 × 128 比較樣本 | 22,095 B | 45,568 B（44.50 KiB） |
| 178 × 256 開發 PNG | 71,770 B | 182,272 B（178 KiB） |

下載為 PNG 回應 body 大小。紋理以 `width × height × 4` 估算，排除 ImageBitmap 的 CPU 副本、framebuffer 與驅動配置。同一畫布中的角色共用一份尺寸固定的紋理，雙開分屬兩個 WebGL context。和自然地形合用時，森林實驗 PNG 共 6,745,472 B（約 6.43 MiB），單份 RGBA8 合計約 27.88 MiB，含四張背景、自然地形 atlas 和新角色。開發圖集 SHA-256 為 `568865a8be19d6031ac891f3c281be0595c2dbc31d890edc5c6988e16f8f9488`。 [開發登錄](../../content/assets/experimental-character.json)

## 渲染與遊戲驗證

本機預測與校正、遠端插值和單機固定步進都沿用原本的 presentation frame。靜態貼圖以 body 的底邊中點繪製，預設高度 64，寬度 44.5 world units。來源朝右，左向以錨點為軸水平鏡射。七個狀態繼續由原有映射提供，實驗 renderer 一律取同一個圖框。切回舊版時用原有 clip；新圖載入失敗時也沿用原 Beginner 圖集及原向量回退。

「角色預覽」的碰撞框與腳底十字使用角色同一個 body 位置。測試透過真實鍵盤事件進圖與跳躍，在主地面 (y=896)、薄平台 (y=824) 和厚平台 (y=816) 驗證畫面腳底標記。多人驗證使用 Colyseus 測試伺服器、正常房間與原始地圖資料，第二個 Chromium 頁面以鍵盤移動，首個頁面在伺服器快照插值後的位置分別驗證兩個角色的髮色像素。

Slime 左向截圖使用 sprite 朝向覆寫。畫面下方 HUD 顯示遊戲中的角色朝向。

| 遊戲場景 | 截圖 |
| --- | --- |
| Village | [新角色](vf3/village.png) · [原版角色](vf3/village-legacy.png) |
| Forest Entrance | [桌面](vf3/forest-desktop.png) · [手機橫向](vf3/forest-mobile.png) · [手機控制](vf3/mobile-controls.png) |
| Slime 與朝向 | [右向](vf3/forest-slime-right.png) · [左向](vf3/forest-slime-left.png) |
| 主地面與平台 | [主地面碰撞框](vf3/forest-collision.png) · [薄平台](vf3/forest-thin.png) · [厚平台](vf3/forest-thick.png) |
| 多人同房 | [兩個瀏覽器](vf3/forest-multiplayer.png) |

## 硬體加速 FPS

Chromium 的 WebGL renderer 回報 Intel Iris Xe、ANGLE Direct3D11。待 Forest Entrance 與 64 world units 角色就緒後，以遊戲畫布在前景的 rAF 間隔取樣約五秒。桌面為正常多人房的兩個玩家與持續更新的怪物。手機為完成觸控進圖及跳躍後的單機遊戲。

| 視窗、畫布與 DPR | 樣本／秒數 | FPS | p50／p95 | 量測 |
| --- | --- | ---: | --- | --- |
| 桌面 1440 × 1000、畫布 1118 × 628、DPR 1 | 300／5.0001 | 60.00 | 16.7／16.9 ms | [JSON](vf3/desktop-d3d11.json) |
| 手機橫向 667 × 375、畫布 625 × 257、DPR 2 | 300／5.0002 | 60.00 | 16.7／17.0 ms | [JSON](vf3/mobile-d3d11.json) |

## 本機驗證

Windows 11 build 26200、Intel Core i7-1355U、Intel Iris Xe Graphics 驅動 32.0.101.7076、Node.js 24.18.0、pnpm 11.19.0、PixiJS 8.23.0、Vitest 5.1.1、Playwright 1.65.1、Chromium 159.0.8154.6。素材測量及生成用 Python 3.12.3 與 Pillow 10.3.0。pnpm 回報本機 Node 低於 workspace 的 24.22.3 下限。

- `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` 通過 46／46。覆蓋所有七個呈現狀態、五種預覽高度、本機與遠端朝向、未來得及完成的載入及圖集回退。 `pnpm run test` 通過 616／616（42 檔）。
- `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check`、`pnpm run check:boundaries`、`git diff --check` 通過。
- `pnpm run validate:assets` 驗證 26 個 sprite、5 張開發視差 PNG。重跑角色衍生指令，原圖、衍生 PNG 及 manifest 摘要與原次量測相同。 `pnpm run validate:maps` 通過七圖，`mapContentHash` 維持 `ee0a09e481b4d09daa529cf85a08cb7764685edf809f348a6c2dc62dbe94d5aa`。
- `pnpm run build` 通過。正式產物的 `game-assets/` 包含原有三張 PNG atlas 與署名。重新建置 client 的主 chunk 為 662.88 kB（gzip 197.23 kB），Vite 仍提示超過 500 kB。
- 開發版 Chromium 以 Direct3D11 通過 13／13（VF.3.1 共 4 項，既有視差與地形共 9 項）。三次 Village／Forest Entrance 往返共用單一 canvas，新圖只請求一次，活躍 ImageBitmap 與 WebGL 紋理各一份。離開森林釋放地形紋理，卸載遊戲後所有受追蹤的資產紋理歸零。另驗證未啟用時的請求數為零、HTTP 404 回退、手機觸控，以及兩個玩家共用同一畫布紋理。
- 正式建置的八項相關 Chromium smoke 均已取得通過結果。涵蓋冷載入（加上角色和視差 query，使用一般產物）、缺圖及解碼回退、手機觸控走訪及跳躍、DPR／resize、反覆卸載、12 向傳送與 150 ms RTT 雙瀏覽器傳送及重連。早期開發版執行曾遇到固定時鐘尚未推進圖集載入後的畫格、村莊圖集未就緒即比較回退截圖，以及平行建置觸發地形預覽熱重載。正式 smoke 的 150 ms 案例首次因傳送站位超出期望範圍失敗，獨立重跑通過。

```powershell
$env:VIESMA_PARALLAX_PORT = '4198'
$env:VIESMA_PARALLAX_HARDWARE = '1'
pnpm exec playwright test --config playwright.parallax.config.mjs --reporter=line

$env:VIESMA_SERVER_PORT = '25837'
pnpm exec playwright test tests/smoke/world.spec.mjs tests/smoke/assets.spec.mjs tests/smoke/input.spec.mjs tests/smoke/shell.spec.mjs tests/smoke/multiplayer.spec.mjs --grep 'keyboard visits all twelve|missing optional atlas|cold-load budget|touch to walk between Village|supports movement with jump|two-browser slice at 150 ms|resizes the same canvas|repeatedly mounts and disposes' --workers=1 --reporter=line

$env:VIESMA_SERVER_PORT = '25838'
pnpm exec playwright test tests/smoke/multiplayer.spec.mjs --grep 'two-browser slice at 150 ms' --workers=1 --reporter=line
```

## 視覺觀察與限制

64 world units 在桌面約為 56 CSS px 高。紅髮、貓耳、粉色裙與尾巴可用剪影辨識，鞋底落在三種表面上。角色在手機橫向遊戲畫布約 23 CSS px 高，眼鏡和臉部在縮圖與一般觀看距離較難讀。行走、跳躍、攻擊及受擊期間持續使用站姿。手機截圖和 FPS 為桌面 Chromium 的觸控／DPR 模擬，實機與長時間效能尚待驗證。

## 變更位置

- [角色 sprite view](../../apps/client/src/rendering/assets/sprite-views.ts) · [預覽選項](../../apps/client/src/rendering/character-preview.ts) · [共用世界 renderer](../../apps/client/src/rendering/world-renderer.ts)
- [遊戲預覽控制](../../apps/client/src/playground/character-preview-controls.tsx) · [遊戲外殼](../../apps/client/src/playground/playground.tsx) · [樣式](../../apps/client/src/playground/playground.css) · [單機接線](../../apps/client/src/playground/run-playground.ts) · [多人接線](../../apps/client/src/multiplayer/run-multiplayer.ts)
- [開發資產清單](../../content/assets/experimental-character.json) · [衍生 PNG](../../content/assets/images/beginner-static.png) · [生成器](../../content/assets/derive-beginner-character.py) · [來源](../../content/assets/provenance/beginner-character.md) · [資產管線](../../apps/client/tools/asset-project.ts) · [圖集驗證](../../apps/client/tools/asset-manifest.ts) · [視覺 ID](../../apps/client/src/rendering/assets/catalog.ts)
- [渲染與資產測試](../../apps/client/test/asset-rendering.test.mjs) · [開發 Chromium 驗證](../../tests/visual/character-preview.spec.mjs) · [正式資產 smoke](../../tests/smoke/assets.spec.mjs)
- [Visual Foundation](../VISUAL_FOUNDATION.md) · [架構](../ARCHITECTURE.md) · [資產規則](../ASSETS.md) · [Roadmap](../ROADMAP.md) · [驗證索引](README.md) · [VF.2.1b 驗收補記](VF2.1.md) · [畫面與量測](vf3/)

## VF.3.2a Base Body Integration

2026-11-27。下列保留原先 90 world units 的本機驗證紀錄。使用者已確認素體比例，現行預設為 80 world units。正式 roadmap 維持 29／46。 [驗收補記](#vf32a-驗收及-vf32b-契約) · [Visual Foundation](../VISUAL_FOUNDATION.md#vf3-逐幀-paper-doll)

### 原圖稽核

座標採左上含、右下不含。可見輪廓使用 `alpha ≥ 16`，與 VF.3.1 衍生流程一致。兩份原圖的 SHA-256 相同，原始位元組皆保留。原生朝左可從右側耳朵、頭形和鞋尖辨認。 [Base Body 原圖](../../art/source/characters/beginner/base-body/base-body-idle.png) · [來源與署名](../../content/assets/provenance/beginner-character.md)

| 項目 | 量測 |
| --- | --- |
| 原始 PNG | 1536 × 1024，畫布 3:2，8-bit RGBA，804,852 B |
| SHA-256 | `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca` |
| 原圖 alpha | 範圍 0–254。1,418,294 像素全透明，154,570 像素半透明，其中 10,244 像素低於 16。全不透明像素 0 |
| 非零外框 | `(47, 0)–(1468, 982)`，1421 × 982 |
| 可見外框 | `(570, 204)–(943, 783)`，373 × 579，約 0.644:1 |
| 頭身比例 | 以原圖頭頸交界 `y ≈ 537` 目估，頭部高約 333 px，佔全高 57.5%，約 1.74 頭身 |
| 腳底中心 | `(740.5, 783)`。最低 3% 取 `[766, 783)`，該區可見輪廓的水平範圍為 `[644, 837)` |

### 遊戲比例與紋理成本

- Base Body 預設 90 world units，腳底置中裁圖後等比繪製，完整圖框約 63.28 × 90 units，可見輪廓寬約 58 units。碰撞盒高 48 units，素體為其 1.875 倍，頭部約 51.8 units。桌面畫布 1118 × 628 時，素體約高 79 CSS px。手機橫向畫布 625 × 257 時約高 32 CSS px，出生點的觸控按鈕會遮住部分腳底。
- 同一位置切為 64 units 時，圖框為 45 × 64 units，高度比 90 units 減少約 29%。Slime 的 32 × 32 像素圖框對應 32 × 32 world units，非零 alpha 區為 `(2, 14)–(30, 32)`，可見高 18 units。以可見高度比較，90／64 units 素體約為 Slime 的 5.00／3.56 倍。
- 衍生 PNG 為 180 × 256、45,405 B，SHA-256 是 `081e71fe24bd2f56ba68e6fe3813cafcd8d2d2bf7423cadf614e4f513d8c4715`。源圖視覺比例以一致的取樣倍率保留，圖框增加腳點置中所需的透明邊距。Character Master 衍生圖集的位元組與 VF.3.1 現行版一致。 [衍生 PNG](../../content/assets/images/beginner-base-body.png) · [開發登錄](../../content/assets/experimental-character.json)
- 每份 RGBA8 紋理估計 184,320 B（180 KiB），按 `180 × 256 × 4` 計算，排除 CPU ImageBitmap、framebuffer 與驅動配置。兩種模式都選過的畫布保留兩個獨立 atlas 合計 360 KiB。多人同一畫布只選 Base Body 時，本機與遠端使用同一個 ImageBitmap 及 WebGL 紋理。切圖重用，卸載時兩者歸零。

| 場景 | 截圖 |
| --- | --- |
| Village | [Base Body 90](vf3/base-body/village.png) · [Character Master 64](vf3/base-body/village-character-master.png) · [Legacy](vf3/base-body/village-legacy.png) |
| Forest Entrance | [桌面 90](vf3/base-body/forest-desktop.png) · [碰撞盒與腳底](vf3/base-body/forest-collision.png) |
| Slime | [90 朝右](vf3/base-body/forest-slime-right.png) · [90 朝左](vf3/base-body/forest-slime-left.png) · [64 朝右](vf3/base-body/forest-slime-64.png) |
| 手機橫向 | [90 與觸控按鈕](vf3/base-body/forest-mobile.png) · [調整為 80 與腳底標記](vf3/base-body/mobile-controls.png) |
| 多人 | [本機與插值後的遠端角色](vf3/base-body/forest-multiplayer.png) |

### 本機驗證

Windows 11 build 26200、Intel Core i7-1355U、Intel Iris Xe 驅動 32.0.101.7076。Node.js 24.18.0、pnpm 11.19.0、Vitest 5.1.1、PixiJS 8.23.0、Playwright 1.65.1、Chromium 159.0.8154.6。素材使用 Python 3.12.3 與 Pillow 10.3.0。pnpm 提示本機 Node 低於 workspace 的 24.22.3 下限。

- `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` 通過 48／48（4 檔）。驗證開發登錄、兩種素材的七種呈現狀態、六個高度、雙向鏡射、共用紋理以及回到 Legacy 的尺寸與朝向。
- `pnpm run test` 通過 630／630（42 檔）。`pnpm run format:check`、`git diff --check` 通過。另以 `git diff --no-index --check` 檢查本次修改的未追蹤文字檔。
- `python content/assets/derive-beginner-character.py` 重跑前後，兩份原圖、兩份衍生圖及登錄 SHA-256 一致。`pnpm run validate:assets` 驗證 27 個 sprite 及 5 張開發視差 PNG。`pnpm run typecheck`、`pnpm run lint`、`pnpm run check:boundaries` 通過，workspace 邊界涵蓋 8 個套件。
- `pnpm run build` 通過，`game-assets/` 產出原有三張正式圖集及署名。Vite 主 chunk 663.21 kB（gzip 197.39 kB），仍有 500 kB 警告。正式版資產 smoke 通過 2／2，驗證帶預覽 query 冷載入時維持既有圖集與署名，以及一般資產的 404 與解碼失敗回退。
- Cleanup 01 的 `test:visual` 入口以 Direct3D11 通過 13／13。角色套件驗證三種模式、Village／Forest Entrance 三次往返、兩張開發 PNG 各只請求一次、離開森林釋放地形資源、卸載釋放角色資源、兩張實驗 PNG 404 回退、手機觸控進圖與跳躍，以及同房本機／遠端共用紋理。腳底十字另在主地面、薄平台與厚平台驗證。一次角色套件重跑在手機 Village 的傳送門逾時。該案例改為縮短提示偵測間隔，並在提示出現後重新取得傳送按鈕座標，直接送出觸控事件，最終全套重跑通過。

沿用角色套件的 rAF 取樣，桌面為兩個同房玩家，手機為觸控走訪及跳躍後的單機模式。兩者約 60 FPS，p50／p95 為 16.7／16.9 ms。 [桌面 300 幀／5.0001 秒](vf3/base-body/desktop-d3d11.json) · [手機 300 幀／5.0000 秒](vf3/base-body/mobile-d3d11.json)

```powershell
$env:VIESMA_PARALLAX_PORT = '4399'
$env:VIESMA_PARALLAX_HARDWARE = '1'
pnpm run test:visual --output=node_modules/.cache/playwright-vf32a --reporter=line

$env:VIESMA_SERVER_PORT = '25847'
pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --reporter=line
```

手機畫面與量測來自桌面 Chromium 觸控模擬，實機待驗證。本階段的七種呈現狀態都共用 Idle 素體，逐幀動畫及圖層合成見後續階段。 [Paper Doll Animation Contract](../PAPER_DOLL_ANIMATION_CONTRACT.md)

## VF.3.2a 驗收及 VF.3.2b 契約

2026-11-27，使用者確認目前素體比例符合預期，鎖定約 1.74 頭身。Base Body 的開發預覽、資產登錄與生成器均改為預設高 80 world units，實際圖框寬為 56.25 world units（登錄取整為 56）。保留 48、56、64、72、80、90 高度選項、24 × 48 權威碰撞盒、腳底根基準、原生左向與右向鏡射。Character Master 預設仍為 64。 [Village 80 預設畫面](vf3/base-body/village-default-80.png)

Base Body 和 Character Master 原圖的 SHA-256 均為 `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca`。原圖各自保存在原路徑。以暫存複本重跑 `python content/assets/derive-beginner-character.py`，兩張衍生 PNG 的摘要和新登錄位元組與工作區相符。另用 Pillow 以 `α ≥ 16` 重量原圖外框及鞋底，校對標示圖與範例的八點映射、圖集矩形、裁切偏移與透明外距。回填單格至 384 × 384 px 後，非零 alpha 外框為 (114, 64)–(282, 320)，腳底基準為 (192, 320)，從邏輯畫布裁回原圖框可逐像素還原。 [原圖掛載點標示](vf3/base-body/idle-attachments.png) · [JSON 範例](../paper-doll/beginner-idle-reference.json)

最終驗證使用 Windows 11 build 26200、Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1、Chromium 159.0.8154.6、Intel Iris Xe／ANGLE Direct3D11，以及 Python 3.12.3／Pillow 10.3.0。pnpm 入口與巢狀指令均使用符合 workspace engines 的 Node.js。先前預設 PATH 的 Node.js 24.18.0 僅作初次試跑，以下結果取符合版本的重跑。

| 驗證 | 結果 |
| --- | --- |
| `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` | 48／48，四檔。包括高度登錄、圖框比例、腳點、兩向與同畫布紋理共享 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check` | 通過。以空的 ignore 檔另對新契約及 JSON 執行 `prettier --check` |
| `pnpm run validate:assets` | 通過。27 個 sprite、5 張開發視差圖。契約 JSON 位於文件目錄，以獨立像素與座標稽核驗證 |
| `pnpm run test:visual --output=node_modules/.cache/playwright-vf32b --reporter=line` | 13／13。以 `VIESMA_PARALLAX_PORT=4408`、`VIESMA_PARALLAX_HARDWARE=1` 執行。涵蓋 80 預設與回切、朝向與著地、失敗回退、手機橫向觸控、同房本機與遠端，以及既有地形與視差 |
| `pnpm --filter @viesma/client run build` | 通過。正式資產仍為原有三張圖集及署名。主 chunk 663.21 kB，仍有既有 500 kB 警告 |
| `git diff --check` 與 `git diff --no-index --check` | 追蹤變更與本次涉及的未追蹤文字檔均通過 |

VF.3.2b 交付逐幀合成契約、素材製作規格與 VF.3.3 renderer 計畫，待使用者確認。真實多幀素材的連續性、外觀合成及手機實機仍待後續驗證。正式 roadmap 為 29／46。 [Paper Doll Animation Contract](../PAPER_DOLL_ANIMATION_CONTRACT.md) · [Visual Foundation](../VISUAL_FOUNDATION.md#vf3-逐幀-paper-doll)

## VF.3.3a Idle 素體稽核

2026-11-27。使用者已確認 VF.3.2b Animation Contract。VF.3.3a 在素材稽核判為 `BLOCKED`，正式 roadmap 維持 29／46。 [已確認的動畫契約](../PAPER_DOLL_ANIMATION_CONTRACT.md)

新原稿為 565,578 B。直接讀取 PNG IHDR 確認為 2172 × 724、8-bit RGBA（color type 6），從左到右為四格 543 × 724 px。SHA-256 為 `bd3aa929dd606c1ab5597e4689d6df14eea7c41f83909968b0cd5069d083f519`。原始靜態素體仍為 1536 × 1024，SHA-256 `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca`。 [新原稿](../../art/source/characters/beginner/base-body/base-body-idle-sheet.png) · [原始靜態素體](../../art/source/characters/beginner/base-body/base-body-idle.png)

Alpha 直方圖全圖為 1,186,278 像素全透明、47,054 像素落於 α = 1–15、338,460 像素落於 α = 16–254、736 像素全不透明。以和原始靜態 PNG 相同的 α ≥ 16 規則量角色輪廓。低 alpha 像素中有 12,386 個落在各格可見框向外擴 3 px 的範圍之外，部分延伸至格邊。此散點在量測門檻下被排除。下列座標按每格左上為原點，外框右下排除。

| 格 | 非零 alpha 外框 | α ≥ 16 外框 | 腳底基線 | 鞋底帶中心 X | 遠／近側鞋底 X | 頭身估計 |
| --- | --- | --- | ---: | ---: | --- | ---: |
| 0 | (21, 19)–(543, 700) | (140, 142)–(421, 586) | 586 | 270.0 | 233.0／307.5 | 1.73 |
| 1 | (0, 31)–(543, 697) | (141, 132)–(421, 586) | 586 | 270.0 | 233.0／307.5 | 1.79 |
| 2 | (0, 21)–(543, 724) | (142, 125)–(420, 586) | 586 | 271.5 | 233.0／309.0 | 1.84 |
| 3 | (0, 26)–(523, 700) | (141, 139)–(423, 586) | 586 | 271.0 | 233.0／308.0 | 1.73 |

鞋底帶中心取可見框最後 13 列的 X 中點，個別鞋底取最低可見列兩段的 X 中點。與第 0 格相比，雙鞋中心水平漂移最多 1.5 原稿 px，依第 0 格倍率約 0.9 邏輯 px。頭身估計以頭頂至頸部最窄列為頭高，在各格頭頂下方 235–264 列內量外框寬。頭部輪廓另取從頭頂起 228 列的二值遮罩，以平移校準後與第 0 格比交並比。第 1–3 格分別為 99.1%、98.0%、99.2%。此量測顯示主要問題是固定腳底時的腿部拉長，而非頭部輪廓不一致。

第 0 格高 444 原稿 px，換算倍率為 256／444。四格可見高因此約為 256、261.8、265.8、257.7 邏輯 px。第 2 格頭頂比第 0 格上升 17 原稿 px，約 9.8 邏輯 px，超出契約峰值 2–4 px 的呼吸目標。胯部深色內側線的起始列 Y 為 494、482、478、494，量測取 x = 254–299 內連續三列，每列至少五個相鄰像素符合 α ≥ 64 且 RGB 各通道小於 105。腳底固定時，胯部到腳底的距離從 92 增為 108 原稿 px，峰值拉長約 17.4%，換算為 9.2 邏輯 px。以第 0 格倍率或平移對齊腳底，都會保留這個比例差。 [四格同尺度原稿與第 0／2 格疊圖](vf3/idle-sheet-audit.png)

使用 Windows 11、Python 3.12.3／Pillow 10.3.0，透過 `python -` 執行逐格 alpha 直方圖、二值輪廓、像素量測及圖像比對。此階段只追加稽核文件和原稿標示圖。衍生 PNG、metadata、預覽與程式驗證待修訂素材，尚未執行。解除條件為收到能維持腿部比例與雙腳接地、把吸氣峰值集中於胸肩並接近契約幅度的四格原稿，重跑同一份稽核後再做標準化。

## VF.3.3a Deterministic Idle Recovery

2026-11-27。VF.3.3a `LOCAL_VERIFIED`，等待使用者視覺驗收。正式 roadmap 維持 29／46。使用者改用已驗收靜態 Base Body 衍生四格 Idle。原四格稿、原靜態 PNG 與上節的原稿稽核留存。衍生器只有靜態 PNG 這一份動畫輸入，SHA-256 為 `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca`。原四格稿 SHA-256 仍為 `bd3aa929dd606c1ab5597e4689d6df14eea7c41f83909968b0cd5069d083f519`。

### 素材衍生與驗收

沿用現行 Lanczos 等比重取樣與可見輪廓門檻，先把原圖 579 px 高的有效輪廓置入 384 × 384 px 畫布，縮放至 256 px、腳底點落在 (192, 320)。中性格由現有 180 × 256 px PNG 貼在 (102, 64)。後續各格只對工作畫布的像素做垂直映射。半像素位移若線性混色會改變描邊上的 RGBA 值，若取最近像素則仍需決定進位方向，因此採整數 0、−1、−3、−1 px，回落格重用與吸氣格同一幅度。

頭頸到胸肩的上部在 y ≤ 233 剛性平移。中央胸腹於 y = 233–264 之間平滑收回位移，兩側手臂與手掌跟隨肩膀，腕部與胸腹相接的狹帶平滑銜接。依列取最近原像素補齊間距，每欄垂直映射保留原取樣順序。固定區包括 y ≥ 274 的整列及骨盆核心 x = [173, 220)、y = [264, 274)。四格在該區的 RGBA 完全一致，腳底 X／Y 漂移為 0。頭部 y = [64, 212) 及兩側手掌的剛性區，反向對齊後 RGBA 完全一致。α ≥ 16 的遮罩各有一塊連通的角色輪廓及原有的臂下缺口，四格均未增加連通塊或透明孔。每格只取用中性格既有的 RGBA 值。

| 項目 | 實測 |
| --- | --- |
| 非零 alpha 外框 | 各格 X = [114, 282)，底邊 y = 320，頂邊依次為 64、63、61、63 |
| 可見高度／透明外距 | 256、257、259、257 px。四邊最小透明外距為 61 px |
| 圖集 | 1536 × 384 RGBA、65,881 B。SHA-256 `65b15865a21b13553401dbb1121f8bee628edbe887e7de9e512b9ab23d19aa4c` |
| 圖框 | 四格各 384 × 384，取樣矩形每側內縮 8 px，offset (8, 8)。取樣框加回透明外距後，與完整格逐像素相同 |
| 逐格掛載點 | 腳底 (192, 320)、近鞋底 (213.44, 320)、遠鞋底 (168.79, 320) 固定。頭、臉、軀幹、主手及副手的 Y 依實際映射各減去 0、1、3、1 px，X 與原生軸向維持相同 |
| 重建 | 在暫存根目錄執行同一命令，僅放入靜態原圖、既有 Character Master 和生成器。八項輸出與工作區逐位元相同，包括三張 PNG 圖集、登錄及四張稽核圖 |

```powershell
python content/assets/derive-beginner-character.py --evidence-dir docs/evidence/vf3/idle-derived
```

[四格同尺度圖](vf3/idle-derived/frames.png) · [頭部對齊疊圖](vf3/idle-derived/head-overlay.png) · [腿部像素差異圖](vf3/idle-derived/leg-diff.png) · [掛載點標示圖](vf3/idle-derived/attachments.png) · [PNG](../../content/assets/images/beginner-base-body-idle.png) · [metadata 登錄](../../content/assets/experimental-character.json)

### 開發預覽與資源

使用 `/?character=1`，於「角色素材」選 Animated Base Body。其四個 Texture 視圖在載入圖集時建立，共用同一個 ImageBitmap 與 WebGL 紋理。同畫布的各角色沿用各自的 Sprite 與呈現時鐘。每 6 ticks 切換幀，標準速度為 24 ticks／800 ms，轉向只改鏡射並保留腳點。非 Idle 使用靜態素體，資產錯誤依序回退 Legacy 與向量圖示。換圖重用角色圖集，卸載釋放角色視圖與共用資源。動畫圖集 RGBA8 估計佔 2.25 MiB，排除 CPU ImageBitmap、framebuffer 與驅動配置。

以 Chromium 159.0.8154.6、ANGLE Direct3D11／Intel Iris Xe 取樣約五秒的前景 `requestAnimationFrame`。桌面為同房本機與遠端兩位玩家，手機為單機輸入、轉場與跳躍後的橫向觸控模擬。

| 場景 | 視窗／畫布 CSS px／DPR | 樣本／時間 | FPS | p50／p95 |
| --- | --- | --- | ---: | --- |
| 桌面同房 | 1440 × 1000／1118 × 628／1 | 301／5.0166 s | 60.00 | 16.7／16.8 ms |
| 手機橫向模擬 | 667 × 375／625 × 257／2 | 300／5.0001 s | 60.00 | 16.7／16.8 ms |

此量測包含瀏覽器排程與遊戲畫布，手機實機和長時間效能待驗證。 [桌面取樣](vf3/idle-derived/desktop-d3d11.json) · [手機取樣](vf3/idle-derived/mobile-d3d11.json) · [開發環境控制項](vf3/idle-derived/preview-controls.png)

### 本機檢查

Windows 11 build 26200、Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1、PixiJS 8.23.0，素材建置使用 Python 3.12.3 與 Pillow 10.3.0。

| 指令 | 結果 |
| --- | --- |
| `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` | 49／49，包含四幀預建、24 ticks／800 ms、暫停與變速、狀態回退、獨立相位、鏡射錨點與共用資源銷毀 |
| `pnpm run test` | 631／631，42 檔 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check` | 通過，lint 內的 workspace 邊界檢查涵蓋 8 個套件 |
| `pnpm run validate:assets` | 通過，28 個 sprite、5 張開發視差圖 |
| `pnpm run build` | 通過。正式版只發行原有三張圖集和署名，檢查產物確認無動畫圖集及其預覽選項。主 chunk 664.45 kB，仍有既有的 500 kB 提示 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs --output=node_modules/.cache/playwright-vf33a-verified --reporter=line` | 開發視覺套件 14／14，耗時 2.3 分鐘。使用 `VIESMA_PARALLAX_PORT=4417` 和 `VIESMA_PARALLAX_HARDWARE=1`。涵蓋循環與控制項、靜態回退、橫向觸控與轉場、同房紋理共享、卸載及既有視差和地形 |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --output=node_modules/.cache/playwright-vf33a-production --reporter=line` | 正式資產 smoke 2／2，使用 `VIESMA_SERVER_PORT=25849` |
| `git diff --check` 和未追蹤檔案的 `git diff --no-index --check` | 通過 |

開發中的視覺試跑曾受素材登錄熱重載、預覽控制疊在截圖上及起始 Idle 相位影響。最終整套在新開發伺服器上執行。循環截圖以已站穩的手選幀為參考，逐一比對由同一相位自動播放的畫面。精確 tick 邊界由聚焦測試覆蓋。

## VF.3.3b Paper Doll Layer Renderer

2026-11-27，VF.3.3b 為 `LOCAL_VERIFIED`。使用者已完成 VF.3.3a 呼吸動畫視覺驗收，預設改為 0.5x，80 world units。Metadata 維持四格各 6 ticks，30 Hz 下 1x 為 800 ms，0.5x 為 1600 ms，2x 為 400 ms。已驗收的 Idle PNG SHA-256 仍為 `65b15865a21b13553401dbb1121f8bee628edbe887e7de9e512b9ab23d19aa4c`。正式 roadmap 為 29／46。 [Visual Foundation](../VISUAL_FOUNDATION.md#vf33b-paper-doll-預覽)

### 遊戲內畫面

- 四張由遊戲畫布擷取的畫格使用相同範圍及 2x 最近鄰放大。藍色後髮標記被素體遮擋，洋紅前髮與綠色臉標記在第 0、1 格交疊處以洋紅為前，第 2 格以綠色為前。第 3 格省略前髮，其他兩個測試片與素體維持呈現。 [四幀對照](vf3/paper-doll/frames.png)
- 左右畫面採同一幀、同一位置與同一裁切範圍。三個診斷色的外框以腳底中心鏡射，左右誤差在 2 CSS px 內，垂直差在 1 CSS px 內。 [左右鏡射](vf3/paper-doll/mirror.png)
- Forest Entrance 桌面同房截圖包含兩個不同 Idle 幀的角色。橫向模擬以觸控操作走入 Forest Entrance。 [同房雙角色](vf3/paper-doll/forest-multiplayer.png) · [手機橫向](vf3/paper-doll/forest-mobile.png) · [預覽控制項與掛載點](vf3/paper-doll/controls.png)

### 渲染、資產與製作規格

- 共用 Beginner view 從角色自己的 `visualTick` 推進單一動畫狀態，記錄 ID、幀索引、播放速率、經過 ticks 與朝向。本機和遠端都以同一幀索引取素體 Texture 及掛載資料。靜態片的裁切原點對齊 head／face，並可跟隨掛載角度。姿勢專屬片使用同幀索引與畫布 offset。PixiJS Container 對整組套用同一個比例及腳底鏡射。相同順序時只更新圖框與位移，不重排 Sprite。
- 同一畫布在兩位玩家時，Idle atlas 與診斷 atlas 各一個請求及一份 bitmap／GPU source。Idle 預建四個 Texture view，診斷預建三個。移除遠端後，本機繼續使用相同資源。切圖沿用角色 scope，卸載後 atlas audit 的 bitmap／GPU source 均為空。Idle RGBA8 估計為 2.25 MiB，新增診斷圖 272 × 100，695 B 的 PNG 與約 106.25 KiB RGBA8。估計排除 ImageBitmap、framebuffer 與驅動額外配置。
- 正式前髮、後髮、臉以左向 8-bit RGBA 製作。使用 384 × 384 px 邏輯畫布、(192, 320) 腳底、0.3125 world unit／px，取 `beginner` poseVersion 1 同幀頭／臉座標及遮擋。頭部只需整片平移或旋轉時，交付一張透明圖和片內原點，髮片用 head、五官用 face。需要變形、拆片或姿勢專屬遮擋時，按 0–3 的順序交付同姿勢 1536 × 384 四格 sheet，附每片裁切 offset 和顯式空白幀。原稿保留 8 px 透明外距，atlas 圖框間留 2 px 擠邊及 2 px 間距。 [動畫與外觀契約](../PAPER_DOLL_ANIMATION_CONTRACT.md#外觀部件與遮擋) · [幾何診斷圖來源](../../content/assets/provenance/beginner-character.md)

### 短時效能

Windows 11 build 26200、Intel Iris Xe 驅動 32.0.101.7076、Chromium 159.0.8154.6、ANGLE Direct3D11、PixiJS 8.23.0。取 Forest Entrance 正常播放時約 5 秒的 requestAnimationFrame 間距。採樣含瀏覽器排程與場景渲染。

| 場景 | Viewport / canvas，CSS px | 間距樣本 | FPS | p50 / p95 |
| --- | --- | ---: | ---: | ---: |
| 桌面同房 2 人 | 1440 × 1000 / 1118 × 628，DPR 1 | 301 | 60.00 | 16.7 / 16.8 ms |
| 橫向觸控模擬 1 人 | 667 × 375 / 625 × 257，DPR 2 | 301 | 60.00 | 16.7 / 17.2 ms |

[桌面取樣](vf3/paper-doll/desktop-d3d11.json) · [橫向模擬取樣](vf3/paper-doll/mobile-d3d11.json)

### 本機驗證

使用 Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1。Playwright 以 Windows 11 上的 Chromium 159.0.8154.6 跑開發視覺及正式產物的資產 smoke。

| 指令 | 結果 |
| --- | --- |
| `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` | 53／53。涵蓋 48 ticks 的預設循環、控制同步、幀序、裁切、掛載點、鏡射、缺片、素體回退及圖集釋放 |
| `pnpm test` | 635／635，42 檔 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check` | 通過。Lint 亦執行 `check:boundaries`，檢查 8 個 workspace packages |
| `pnpm run validate:assets` | 通過，31 個 sprite、5 張開發視差圖 |
| `pnpm run build` | 通過。輸出 3 張正式圖集及署名，掃描產物也未出現 Idle atlas 或診斷 atlas／sprite ID。最大 chunk 665.18 kB，Vite 回報超過 500 kB 提示 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs --output=node_modules/.cache/playwright-vf33b --reporter=line` | 15／15，2.4 分鐘。使用 `VIESMA_PARALLAX_HARDWARE=1`、`VIESMA_PARALLAX_PORT=4423`。涵蓋切圖、觸控、同房、卸載與既有視差地形 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs --grep 'Paper Doll captures' --output=node_modules/.cache/playwright-vf33b-pixels --reporter=line` | 1／1。硬體參數相同，埠 4424。追加以畫布交疊像素確認前片、臉標記的遮擋切換 |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --output=node_modules/.cache/playwright-vf33b-production --reporter=line` | 2／2。使用 `VIESMA_SERVER_PORT=25851`，驗證正式載入、署名與圖集錯誤回退 |
| `git diff --check` 與新增檔案的 `git diff --no-index --check` | 通過 |

### 變更檔案

| 範圍 | 檔案 |
| --- | --- |
| 圖層合成 | `apps/client/src/rendering/assets/paper-doll-view.ts`（新檔，132 行） |
| 既有角色與場景 | `apps/client/src/rendering/assets/sprite-views.ts`、`apps/client/src/rendering/assets/atlas-scope.ts`、`apps/client/src/rendering/assets/catalog.ts`、`apps/client/src/rendering/character-preview.ts`、`apps/client/src/rendering/world-renderer.ts` |
| 開發預覽 | `apps/client/src/playground/character-preview-controls.tsx`、`apps/client/src/playground/playground.css` |
| 開發資產 | `apps/client/tools/asset-manifest.ts`、`content/assets/experimental-character.json`、`content/assets/images/beginner-paper-doll-diagnostics.png`、`content/assets/provenance/beginner-character.md` |
| 驗證 | `apps/client/test/asset-rendering.test.mjs`、`apps/client/test/asset-manifest.test.mjs`、`tests/visual/character-preview.spec.mjs`、`tests/smoke/assets.spec.mjs` |
| 文件與證據 | `docs/VISUAL_FOUNDATION.md`、`docs/PAPER_DOLL_ANIMATION_CONTRACT.md`、`docs/evidence/VF3.md`、`docs/evidence/vf3/paper-doll/` |

### 剩餘驗收

VF.3.3b 等待使用者視覺驗收。此次遊戲畫面驗證涵蓋 Idle 的診斷片，逐幀外觀的共用索引與 offset 另以單元測試驗證。正式髮片、五官、其餘 slot 的實圖與其他動畫待有素材後驗收。手機使用 Chromium 橫向觸控模擬，實機與長時效能尚待驗證。

## VF.3.4a.1 Face Asset Integration

2026-11-27，VF.3.4a.1 為 `LOCAL_VERIFIED`。正式 roadmap 29／46。Face 01 已進入開發預覽，初始位置供使用者手動校正與視覺驗收。 [Visual Foundation](../VISUAL_FOUNDATION.md#vf34a1-face-01)

### 原稿稽核

Face 01 原稿 872,477 B。PNG IHDR 與 Pillow 均確認為 **1536 × 1024、8-bit RGBA**，SHA-256 `771c19f33dd188690b46bf78b810fc22ea75a7f3a65324477df2761f3b752dbe`。以下邊界以左上含、右下不含表示。 [原稿](../../art/source/characters/beginner/appearance/face/face-01/face-source.png) · [量測 JSON](vf3/face-01/source-audit.json) · [原始與清理比較](vf3/face-01/source-alpha.png)

| Alpha | 0 | 1–15 | 16–63 | 64–127 | 128–254 | 255 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 原像素數 | 1,464,840 | 17,030 | 1,965 | 1,376 | 87,653 | 0 |

- 全部非零 Alpha 外框為 (33, 87)–(1370, 1000)，由低 Alpha 散點拉大。Alpha ≥ 16 的外框為 (424, 354)–(1109, 768)，保留軟邊後的有效外框為 (422, 352)–(1111, 770)。清理以 Alpha ≥ 64 的筆畫為支撐，周圍 6 px 保留原值。支撐外移除 3,667 個非零像素，最高 Alpha 30。以深色底和 32x Alpha 檢查，眼白、眼睛高光、淺色鼻尖及腮紅均保留，筆畫之外未見連續光暈或膚色底圖。
- 以 Alpha ≥ 64 的眼部連通外框量測，畫面左側遠眼約 221 × 229 原稿 px，右側近眼約 302 × 227 px，寬度比例約 1.37。眼外框水平中心距約 422.5 原稿 px，內緣間距 161 px。等比後分別約 45.6 與 17.4 邏輯 px。近眼較寬，配合左向素體試貼時雙眼都落在臉部範圍，暫以原有比例和間距進行驗收。
- 原稿睫毛與眉毛保有明顯階梯式深紅描線，素體外緣是較連續的深色輪廓與半透明過渡。素體原稿到畫布的倍率約 0.442，Face 01 約 0.108。五官縮得更小，BOX 面積取樣保留細筆畫的部分像素覆蓋，遊戲尺寸下的高光較放大圖柔和。 [素體與合成近照](vf3/face-01/base-composite.png)

### 衍生、掛載與校正

```powershell
python content/assets/derive-beginner-character.py --face-only --evidence-dir docs/evidence/vf3/face-01
```

Python 3.12.3、Pillow 10.3.0。原稿以原生左向輸出。在 384 × 384 邏輯畫布使用 0.108 等比縮放，以原稿鼻尖附近 (692, 680) 對齊面部錨點，再整片向右 5、向上 3 邏輯 px 做初始試貼。裁切後外框 74 × 45、offset (128, 119)、片內原點 (23.99, 38.29)。82 × 53 的圖集含 2 px 擠邊與 2 px 外距，PNG 4,626 B，SHA-256 `59f3c68991b846af0f950924677c16e527da54f11db865efeb176d338361a333`。兩次重跑產生相同的圖集與登錄。Face 原稿、Base Body、Idle PNG、診斷圖集位元組保持相同。

Idle metadata 補登 v1 契約既有的標準遮擋順序，讓正式五官使用 `face` slot。四幀持續用原有 head、face、foot 座標與呼吸素材。初始校正 `{"xPx":0,"yPx":0,"scale":1}` 相對於上述試貼結果。偏移於整組鏡射前，以當幀 face anchor 和邏輯 px 加入，縮放以裁切原點為中心。四格試貼的五官像素均落在素體 Alpha ≥ 250 的範圍內。關閉 Face 01 時，畫布可逐像素回到同幀素體。 [開發資產登錄](../../content/assets/experimental-character.json) · [衍生 PNG](../../content/assets/images/beginner-face-01.png)

### 遊戲畫面與鏡射量測

- [80 world units 桌面與校正](vf3/face-01/desktop.png) · [實際畫布放大檢查](vf3/face-01/game-close-up.png) · [四幀合成](vf3/face-01/frames.png) · [左右鏡射](vf3/face-01/mirror.png)
- [橫向觸控模擬](vf3/face-01/mobile.png) · [Forest Entrance 同房雙角色](vf3/face-01/multiplayer.png)
- 邏輯驗證比對 PixiJS 變換後的點，左右 X 和等於兩倍腳底 X，Y 相同。帶入非零校正及等比縮放仍成立。第 2 幀的 face anchor 上移 3 邏輯 px，放到測試畫布的理想位移約 0.818 CSS px，像素外框量得 1 CSS px。
- VF.3.3b 的 2／1 CSS px 是截圖判定容差。這次同時記錄原幾何診斷圖與 Face 01 的像素殘差。畫布比例為 0.872222 CSS px／world unit，腳底投影落在分數 CSS px。截圖外框的像素索引為整數，取樣及 AA 門檻也會改變邊界像素是否計入。Face 01 左右外框在水平的兩個對稱和各比理想值少約 0.444 CSS px，原診斷片最大水平殘差約 0.556 CSS px，兩者 Y 差均為 0。邏輯座標的鏡射對稱仍成立。 [Face 01 像素量測](vf3/face-01/face-mirror-raster.json) · [原診斷片複測](vf3/face-01/diagnostic-mirror-raster.json)

四幀、鏡射與放大圖來自相同遊戲畫布裁切，以最近鄰放大。橫向使用 Chromium 模擬觸控。初始配對目前等待使用者校正與視覺驗收，手機實機仍待驗證。

### 回歸驗證

Windows 11 build 26200，Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、PixiJS 8.23.0、Playwright 1.65.1、Chromium 159.0.8154.6。開發視覺環境使用 Intel Iris Xe／ANGLE Direct3D11。校正測試涵蓋遊戲內抬升、顯示／隱藏、偏移、等比、重置、複製 JSON、手動選幀、0.5x 播放、暫停與 2x。單元測試確認校正沿用同一 Sprite／Texture，兩角色共用同一 Texture，移除本機視圖後遠端仍可存取。瀏覽器中同畫布各載一次 Idle 與 Face 01 atlas，移除遠端後請求計數相同，兩畫布分別卸載後 bitmap／GPU 紋理計數均為零。

| 指令 | 結果 |
| --- | --- |
| `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` | 55／55 |
| `pnpm test` | 637／637，42 檔 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check` | 通過。Lint 包含 `check:boundaries`，8 個 workspace packages |
| `pnpm run validate:assets` | 通過，32 個 sprite、5 張開發視差圖 |
| `pnpm run build` | 通過。產物只有 3 張正式圖集及署名。掃描確認監測的 Face 01 原稿、衍生 atlas、sprite ID 與既有診斷素材皆未發行。最大 chunk 665.25 kB，有 Vite 500 kB 提示 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs --grep 'Face 01 calibrates' --output=node_modules/.cache/playwright-vf341-first --reporter=line` | 1／1，使用 `VIESMA_PARALLAX_HARDWARE=1`、`VIESMA_PARALLAX_PORT=4429` |
| `pnpm exec playwright test --config playwright.parallax.config.mjs --output=node_modules/.cache/playwright-vf341 --reporter=line` | 16／16，2.6 分鐘。相同硬體參數，埠 4430。包含診斷片複測、Face 01 校正、桌面同房、橫向觸控切圖與既有地形／視差 |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --output=node_modules/.cache/playwright-vf341-production --reporter=line` | 2／2，使用 `VIESMA_SERVER_PORT=25853`。驗證正式請求、署名與 atlas 失敗回退 |
| `git diff --check` 與新增文字檔的 `git diff --no-index --check` | 通過 |

### 實際變更

以下行數以本次工作開始時的工作樹為基準，排除既有未提交變更。

| 範圍 | 檔案與行數 |
| --- | --- |
| 角色合成與預覽 | `apps/client/src/rendering/assets/catalog.ts`、`apps/client/src/rendering/assets/paper-doll-view.ts`、`apps/client/src/rendering/assets/sprite-views.ts`、`apps/client/src/rendering/world-renderer.ts`、`apps/client/src/rendering/character-preview.ts`、`apps/client/src/playground/character-preview-controls.tsx`、`apps/client/src/playground/playground.css`，合計 +171／−13 行 |
| 資產管線 | `apps/client/tools/asset-manifest.ts`（+47 行）、`content/assets/derive-beginner-character.py`（+157／−15 行）、`content/assets/experimental-character.json`（+112／−4 行）、`content/assets/images/beginner-face-01.png`、`content/assets/provenance/beginner-character.md` |
| 測試 | `apps/client/test/asset-rendering.test.mjs`、`apps/client/test/asset-manifest.test.mjs`、`tests/visual/character-preview.spec.mjs`、`tests/smoke/assets.spec.mjs`，合計 +236／−13 行 |
| 文件與證據 | `docs/VISUAL_FOUNDATION.md`、`docs/evidence/VF3.md`、`docs/evidence/vf3/face-01/` |

## VF.3.4a.1 Face 01 校正與外觀連續性

2026-11-27，follow-up 為 `LOCAL_VERIFIED`，等待再次視覺驗收。使用者提供本次預覽的暫定校正，正式 roadmap 仍為 29／46。 [目前預覽設定](../VISUAL_FOUNDATION.md#vf34a1-face-01)

### 修正前重現

- Playwright 以每 tick 呼叫一次畫布的固定時鐘輸入左右短按、持續左移、快速交替及放開。48 筆中有 31 筆 Run，左 22 筆、右 9 筆，Face 01 均消失。17 筆 Idle 全部可見。短按放開後，呈現狀態仍可繼續 Run，直到 simulation 回到 Idle。 [單機原始紀錄](vf3/face-01-continuity/before-local.json)
- 真實 Colyseus 開發測試房使用既有 server fixture 的 movement trace。權威資料在 Run 為 `action.kind=none`、`locomotion=run`。本機 prediction 投影與另一端的遠端插值呈現都為 Run、朝左、Face 01 不可見。兩端回到 Idle 時重新出現。 [多人原始紀錄與權威 tick](vf3/face-01-continuity/before-multiplayer.json)
- 根因是 Paper Doll 入口綁在 Idle atlas 的取幀成功條件。方向鍵令角色進入 Run，失去 Idle 紋理後改畫單張靜態素體，整組 Paper Doll 隱藏，這時沒有活動的合成圖層次序或掛載點。追蹤期間模式保持 `paper-doll`、臉片紋理可用，正式臉片也沒有啟用診斷空白幀。既有 frame 0 的掛載資料完整。

### 修正

素體 pose 選擇與外觀合成分開。Idle 繼續按原時鐘取四幀。Run、Jump、Fall、Attack、Hurt、Death 固定採中性素體和第 0 幀掛載資料。驗證 180 × 256 單格素體與 Idle 第 0 幀在邏輯畫布矩形 (102, 64)–(282, 320) 的 RGBA 位元組完全一致，兩個來源共用原有腳底基準。單格素體尚未可用時，可用已載入的同像素 Idle 第 0 幀作固定中性來源。兩份同時不可用仍走既有資產回退路徑。

合成保留同一組 Container、Sprite 與共享 Texture。轉向改父層鏡射，校正值仍在鏡射前套用。診斷模式的 Idle 空白幀、手動隱藏五官及 pose-specific frame 查找繼續按各自資料判斷。正式 Face 01 暫定預設值置於 `beginner-face-01` 的 `attachedFace.defaultCalibration`，由資產驗證解析並供預覽與 Reset 使用。暫存工作目錄重跑 `derive-beginner-character.py --face-only`，登錄與 Face PNG 位元組一致。 [資產設定](../../content/assets/experimental-character.json)

### 修正後狀態紀錄

| 樣本 | 修正前 | 修正後 |
| --- | --- | --- |
| 單機 17 筆 Idle | 17 筆 Face 可見 | 17 筆 Face 可見，使用當幀 Idle pose |
| 單機 31 筆 Run | 31 筆 Face 隱藏，單張素體 | 31 筆 Face 可見，中性 pose、幀索引 0 |
| 同房，本機 prediction 與遠端插值在 Run | 兩端 Face 隱藏，活動圖層次序及掛載點皆空 | 兩端 Face 可見，`baseBody → face`，face anchor (151.99, 157.29)，旋轉 0° |
| 放開方向鍵後回 Idle | 兩端恢復 Face | 兩端回到 Idle 的取樣均可見，恢復逐幀呼吸 |

追蹤各幀記錄 renderer mode、呈現狀態、朝向、活動 pose 與索引、臉片可見性、次序、紋理是否已載和實際掛載資料。多人權威 `tick` 同時記錄 action 及 locomotion。本機 prediction 投影的 `run` 表示 action 為 `none`，使用 locomotion。兩輪取樣的網路相位會影響 Idle 幀索引。 [單機修正後](vf3/face-01-continuity/after-local.json) · [多人修正後](vf3/face-01-continuity/after-multiplayer.json)

### 變更範圍與限制

- 渲染與證據入口位於 `apps/client/src/rendering/assets/sprite-views.ts`、`paper-doll-view.ts`、`apps/client/src/rendering/world-renderer.ts`。新增的 `appearanceDiagnostics=1` 只在開發預覽輸出實際合成狀態。
- 預設值與解析位於 `content/assets/experimental-character.json`、`content/assets/derive-beginner-character.py`、`apps/client/tools/asset-manifest.ts`、`apps/client/src/rendering/assets/catalog.ts`、`apps/client/src/rendering/character-preview.ts`、`apps/client/src/playground/character-preview-controls.tsx`。
- 測試涵蓋 `apps/client/test/asset-rendering.test.mjs`、`apps/client/test/asset-manifest.test.mjs`、`tests/visual/character-preview.spec.mjs`。新增約 47 行逐 tick 單機案例，延伸既有同房及校正案例。修正集中於既有 renderer 與資產管線。文件與原始紀錄位於 `docs/VISUAL_FOUNDATION.md`、本文件及 `docs/evidence/vf3/face-01-continuity/`。
- 非 Idle 仍使用中性素體，正式動作素材與手機實機驗收留待後續。暫定 Face 01 位置等待再次視覺驗收。

### 本機驗證

Windows 11、Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1、Chromium 159.0.8154.6，視覺測試使用 Intel Iris Xe／ANGLE Direct3D11。單元案例驗證六種中性狀態、可用的替代圖框、Sprite／Container／Texture 身分、雙向校正、回到 Idle 及手動隱藏。瀏覽器覆蓋實際執行中的狀態，並確認診斷空白幀、暫定值 Reset、0.5 px 調整、複製 JSON、共享請求和卸載。

| 指令 | 結果 |
| --- | --- |
| `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs --grep 'appearance continuity\|same room' --output=node_modules/.cache/playwright-face-before --reporter=line` | 修正前兩個案例均在 Run 的 Face 可見性斷言失敗。使用 `VIESMA_PARALLAX_HARDWARE=1`、`VIESMA_PARALLAX_PORT=4433` |
| `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` | 55／55 |
| `pnpm test` | 637／637，42 檔 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check` | 通過。Lint 亦檢查 8 個 workspace packages 的依賴邊界 |
| `pnpm run validate:assets` | 通過，32 個 sprite、5 張開發視差圖。Base Body、Idle 和 Face PNG 雜湊與原紀錄相符 |
| `pnpm run build` | 通過。產物掃描確認只發行既有三張正式圖集及署名。保留 Vite 大於 500 kB 的 chunk 提示 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs --output=node_modules/.cache/playwright-face-after --reporter=line` | 17／17，3.0 分鐘。相同硬體參數，埠 4434 |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --output=node_modules/.cache/playwright-face-production --reporter=line` | 2／2，使用 `VIESMA_SERVER_PORT=25855` |
| `git diff --check` 與新增文字檔的 `git diff --no-index --check` | 通過 |

## VF.1 至 VF.3.4a.1 提交前複驗

2026-11-27 於 Windows 11 build 26200、Node.js 24.22.3、pnpm 11.19.0 複驗。

- `pnpm run test` 通過 42 檔、637／637。Typecheck、lint（含 8 個 workspace package 的依賴邊界）、格式、`pnpm run validate:assets` 和 `pnpm run build` 通過。Vite 仍提示 665.45 kB 的主 chunk 超過 500 kB。
- `pnpm exec playwright test --config playwright.parallax.config.mjs --reporter=line` 使用 Playwright 1.65.1、Chromium 159.0.8154.6、ANGLE Direct3D11、埠 4451，通過 17／17。橫向操作使用瀏覽器觸控模擬。
- `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --reporter=line` 使用正式建置與 server 埠 25857，通過 2／2。
- Paper Doll 診斷圖層、Face 01 校正的視覺確認、手機實機與遠端 CI 仍待補齊。

## VF.3.4a.2a Back Hair 01 Integration

2026-11-27，使用者確認 VF.3.3b 和 VF.3.4a.1 修正後的實際遊玩觀感，兩項視覺驗收通過。Face 01 暫定預設值為 `{"xPx":5.5,"yPx":27.5,"scale":1.3}`。Idle 的預設 0.5x 為 1600 ms，角色預設高度為 80 world units。正式 roadmap 為 29／46。 [Visual Foundation](../VISUAL_FOUNDATION.md#vf34a2a-back-hair-01)

### 原稿稽核與試貼

原稿為 **1536 × 1024、8-bit RGBA**，1,213,164 B，SHA-256 `57cf579d27a62a1385eef17ad92aa03ee805de27995ca4c277db256536a12574`。PNG IHDR 和 Pillow 結果一致。下列邊界以左上含、右下不含表示。 [原稿](../../art/source/characters/beginner/appearance/hair/red-01/back-hair-source.png) · [量測 JSON](vf3/back-hair-01/source-audit.json) · [原始與清理對照](vf3/back-hair-01/source-alpha.png)

| Alpha | 0 | 1–15 | 16–63 | 64–127 | 128–254 | 255 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 原稿像素 | 1,008,410 | 19,583 | 1,910 | 1,114 | 541,847 | 0 |

- 全部非零外框為 (97, 59)–(1402, 956)，由低 Alpha 散點拉大。Alpha ≥ 16 的有效外框為 (336, 91)–(1209, 949)。以 Alpha ≥ 48 為支撐，周圍 3 原稿 px 沿用原始值，有效區含軟邊為 (334, 88)–(1212, 952)。清掉 8,609 個支撐外像素，移除區最高 Alpha 12。放大與 32x Alpha 檢查可見髮束、描邊及高光完整，外圍無明顯連續光暈。
- 以 Alpha ≥ 48 且 R < 95、G < 50 為深描邊取樣門檻，原稿頭頂 x = 787／805 處各為 11 px，後腦 y = 420 處約 10 px。0.198 倍等比取樣後約 2.0–2.2 邏輯 px，與放大圖中素體深描邊量級接近。BOX 面積取樣保留階梯描邊與高光覆蓋。
- 比較九組等比構圖後，採用後腦鼓起方向朝原生左向角色的畫面右側、耳朵全露、髮尾落在頸肩後方的試貼。髮片外框上緣為 y = 60，較中性頭頂 y = 64 高 4 邏輯 px。髮尾至 y = 230，近肩及上軀幹交疊由素體遮住，末端露在近肩後以及遠側頸線旁，未伸到掌心或腰部。 [素體與後髮放大對照](vf3/back-hair-01/base-composite.png)

### 衍生與開發校正

```powershell
python content/assets/derive-beginner-character.py --back-hair-only --evidence-dir docs/evidence/vf3/back-hair-01
```

Python 3.12.3、Pillow 10.3.0。在 384 × 384 邏輯畫布中，用原稿 (603, 425) 對齊中性 head anchor (196.2, 126.78)，X／Y 共用 0.198 倍來源縮放。裁切圖 174 × 171，trim offset (143, 60)，片內原點 (53.2, 66.78)。共用 0.3125 world unit／邏輯 px。圖集 RGBA 182 × 179，含 2 px 擠邊及 2 px 外距，40,504 B，SHA-256 `fd47fe85d648bc5696446271a5614de7b6686720e07547419df4d7520c62b138`。Hair 01（`red-01`）後片登錄一張靜態紋理。初始校正為 `{"xPx":0,"yPx":0,"scale":1}`，相對當幀 head anchor。 [開發登錄](../../content/assets/experimental-character.json) · [衍生圖集](../../content/assets/images/beginner-back-hair-red-01.png)

開發 Paper Doll 各自提供後髮與五官的可見性、偏移、等比縮放、數值顯示、重置與複製 JSON。Back Hair 01 的 X／Y 範圍均為 ±64 邏輯 px，步進為 0.5 px，縮放為 0.5x–1.5x，步進為 0.01x。後髮掛 `head`，五官掛 `face`，依該幀 metadata 排序。Run、Jump、Fall、Attack、Hurt、Death 沿用中性素體掛載。單格素體尚未載入時，使用原生左向的 Idle 第 0 幀同步合成。

### 遊戲畫面與資源

- 以遊戲畫布擷取完整合成、四幀及雙向比較，並以最近鄰放大局部畫面。測試場比例為 0.872222 CSS px／world unit。關閉後髮的前後差分顯示，各幀後髮邊緣一致跟隨頭部，frame 2 理論上移約 0.818 CSS px，截圖取樣為 1 CSS px。鏡射比較的水平端點殘差為 +0.556／−0.444 CSS px，垂直端點差為 0。PixiJS 變換單元測試確認精確鏡射及同幀頭部掛載，並驗證腳底和素體變換維持原值。 [完整合成](vf3/back-hair-01/composite.png) · [四幀](vf3/back-hair-01/frames.png) · [左右](vf3/back-hair-01/mirror.png) · [像素差分](vf3/back-hair-01/back-hair-mirror-raster.json)
- 鍵盤逐 tick 記錄 94 筆，涵蓋 30 Idle、31 Run、9 Jump、9 Fall、15 Attack，兩片全程可見。轉向覆蓋左右方向。測試涵蓋 0.5x、暫停、手選四幀、2x 播放、各自顯示切換與 JSON 複製。Hurt、Death 由單元測試驗證中性姿勢的掛載及可見性。 [遊戲內 80 world units 與校正](vf3/back-hair-01/desktop.png) · [逐 tick 追蹤](vf3/back-hair-01/local-appearance.json)
- Forest Entrance 同畫布本機與遠端共用後髮的 Texture，各保留 Sprite。真實同房畫面與 Colyseus 追蹤確認本機 prediction 和遠端插值進入 Run、回 Idle 時兩片均可見。每畫布只請求一次後髮圖集，移除遠端角色後資源可供本機繼續使用。手機橫向觸控自 Village 切到 Forest Entrance 時，後髮圖集沿用同一請求。桌面與手機卸載後追蹤的 bitmap／WebGL texture 均歸零。 [同房雙角色](vf3/back-hair-01/multiplayer.png) · [多人追蹤](vf3/back-hair-01/multiplayer-appearance.json) · [手機橫向](vf3/back-hair-01/mobile.png)
- 5 秒遊戲取樣使用 Chromium 159.0.8154.6、ANGLE Direct3D11／Intel Iris Xe。同房桌面 1440 × 1000、DPR 1，共 301 樣本，60.00 fps，p95 16.9 ms。手機橫向模擬 667 × 375、DPR 2，共 300 樣本，60.00 fps，p95 17.0 ms。手機實機和長時效能待後續驗收。 [桌面取樣](vf3/back-hair-01/desktop-d3d11.json) · [橫向模擬取樣](vf3/back-hair-01/mobile-d3d11.json)

### 本機驗證

Windows 11 build 26200.9974、Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1、PixiJS 8.23.0。依 workspace engine 以 Node.js 24.22.3 執行 pnpm 和各層子程序。

| 指令 | 結果 |
| --- | --- |
| `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` | 55／55，4 檔 |
| `pnpm test` | 637／637，42 檔 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check` | 通過。Lint 同時執行 `check:boundaries`，通過 8 個 workspace packages |
| `pnpm run validate:assets` | 通過，33 個 sprite、5 張開發視差圖。暫存目錄兩次重建後髮及一次複建 Face，衍生圖集、登錄及重建的原稿稽核證據位元組相同。Base Body、Idle、Face PNG 與後髮原稿雜湊皆與基線相符 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs --output=node_modules/.cache/playwright-vf342a-final --reporter=line` | 17／17，2.7 分鐘。使用 `VIESMA_PARALLAX_HARDWARE=1`、`VIESMA_PARALLAX_PORT=4458`。初輪有開發伺服器熱重載干擾，且診斷模式需沿用三張圖集的預期值。修正測試預期後全套重跑通過 |
| `pnpm run build` | 通過。正式產物只有既有三張正式圖集與署名。產物掃描無後髮 PNG、原稿名、衍生雜湊或 sprite ID。Vite 仍提示 665.49 kB 主 chunk 超過 500 kB |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --output=node_modules/.cache/playwright-vf342a-production-final --reporter=line` | 2／2，16.9 秒，使用 `VIESMA_SERVER_PORT=25862`。正式資產請求與署名檢查及載入錯誤回退通過 |
| `git diff --check` 與新增 JSON 的 `git diff --no-index --check` | 通過 |

VF.3.4a.2a 為 `LOCAL_VERIFIED`。2026-11-27 使用者確認整組頭部外觀的實際遊戲觀感，Back Hair 01 視覺驗收通過。

### 變更範圍

| 範圍 | 檔案及程式碼行數 |
| --- | --- |
| Preview 與 renderer，+92／−45 | `character-preview-controls.tsx`、`character-preview.ts`、`catalog.ts`、`paper-doll-view.ts`、`sprite-views.ts`、`world-renderer.ts` |
| 靜態圖層驗證，+34／−15 | `asset-manifest.ts` |
| 資產管線，+145／−18 程式碼、+58 JSON | `derive-beginner-character.py`、`experimental-character.json`、`beginner-back-hair-red-01.png`、`provenance/beginner-character.md` |
| 測試，+182／−44 | `asset-rendering.test.mjs`、`asset-manifest.test.mjs`、`tests/visual/character-preview.spec.mjs`、`tests/smoke/assets.spec.mjs` |
| 文件與證據 | `VISUAL_FOUNDATION.md`、`ROADMAP.md` 的 Visual Foundation 摘要、本文件、`vf3/back-hair-01/` |

### 後續 Front Hair 01

以同一組 `red-01` 的前片銜接畫面右側頭頂及後腦輪廓，對齊後髮的深紅描邊和高光方向。瀏海安排在 Face 前方，優先檢查左向視角的近側眼、眉及耳周交界。肩後髮束仍交給 Back Hair，胸前髮束才使用 Front Hair。送件可用相同 head anchor、原生左向和邏輯畫布，獨立登錄裁切原點、offset 與校正。每幀前手、前髮與衣物的遮擋依 pose metadata 驗收。 [動畫與遮擋契約](../PAPER_DOLL_ANIMATION_CONTRACT.md#外觀部件與遮擋)

## VF.3.4a.2b Front Hair 01 Integration & Hair Set Calibration

2026-11-27，使用者初步校正 Back Hair 01，提供 `{"xPx":-37.5,"yPx":6.5,"scale":1.18}` 作為暫定預設。位置寫入開發登錄的 `beginner-back-hair-red-01-atlas.sprites[0].attachedBackHair.defaultCalibration`。Face 01 沿用 `{"xPx":5.5,"yPx":27.5,"scale":1.3}`，Idle 沿用 0.5x／1600 ms 和 80 world units。正式 roadmap 為 29／46。 [開發登錄](../../content/assets/experimental-character.json) · [Visual Foundation](../VISUAL_FOUNDATION.md#vf34a2b-front-hair-01-與整組校正)

### 原稿稽核與試貼

1154 × 1363、8-bit RGBA，470,702 B。SHA-256 `3bf1084e45e57beb69b798ce6afa49acb15c12bb89adc74848b22766bb204300`。Pillow 與 PNG IHDR 一致，外框以左上含、右下不含表示。 [前髮原稿](../../art/source/characters/beginner/appearance/hair/red-01/front-hair-source.png) · [量測 JSON](vf3/front-hair-01/source-audit.json) · [原稿與清理對照](vf3/front-hair-01/source-alpha.png)

| Alpha | 0 | 1–15 | 16–63 | 64–127 | 128–254 | 255 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 原稿像素 | 1,267,283 | 16,466 | 2,221 | 2,377 | 282,788 | 1,767 |

- 全部非零外框 (65, 29)–(1142, 1337)，Alpha ≥ 16 的有效輪廓為 (200, 148)–(967, 916)。取 Alpha ≥ 64 為支撐並保留周圍 4 原稿 px 的原值，保留軟邊後的外框為 (196, 144)–(969, 918)。清掉 4,659 個外圍像素，最高 Alpha 7。翹髮、細髮束、描邊和高光均可見，深底及 32x Alpha 對照下無明顯輪廓光暈。
- Alpha ≥ 192 區域最常見的紅色分別為前髮 RGB (203, 63, 87)、後髮 (205, 62, 92)。以 8 色階分箱，代表高光約為 (248, 136, 152)／(248, 128, 144)，深描邊約為 (56, 8, 24)／(48, 8, 24)，陰影約為 (144, 32, 56)／(136, 32, 64)。前片高光略亮，紅色及陰影與後片接近。前髮頭頂 x = 650 的深描邊取樣約 8 原稿 px，翹髮 x = 450／500 約 11–12 px，等比後約 2.1 與 2.9–3.1 logical px。後髮按當前校正縮放後的頭頂描邊約 2.6 logical px。
- 比較 12 組等比構圖，採左向瀏海覆於畫面左方，右側近耳外緣仍可辨識的試貼。前片遮住頭頂素體，翹髮尖端完整。遠側瀏海遮到眉緣和一部分上眼緣，雙眼與主要高光仍可讀。近側髮束沿臉側下延，部分遮耳，末端落在頸肩旁。後髮保有肩後輪廓。初步組合的頂部輪廓連續，右後腦交界仍可見一小段交疊描邊，待整組位置校正確認。 [前髮單獨套用素體](vf3/front-hair-01/base-composite.png)

### 衍生與校正

```powershell
python content/assets/derive-beginner-character.py --front-hair-only --evidence-dir docs/evidence/vf3/front-hair-01
```

Python 3.12.3／Pillow 10.3.0。以原稿 (607, 544) 對齊中性 head anchor (196.2, 126.78)，在 384 × 384 畫布用 0.262 倍 BOX 面積等比取樣。邏輯外框 (89, 22)–(291, 225)，裁切 202 × 203，offset (89, 22)，片內原點 (107.2, 104.78)。單張 210 × 211 RGBA atlas 含 2 px 擠邊與 2 px 外距，44,852 B，SHA-256 `b9ce2b278f0b51306184ae6602201e23354e1f201903cc4331c3ff578c9dbee9`。與其他圖層共用 0.3125 world unit／logical px。初始校正 `{"xPx":0,"yPx":0,"scale":1}` 相對衍生試貼。 [前髮圖集](../../content/assets/images/beginner-front-hair-red-01.png)

Paper Doll 依 Idle 或中性 pose metadata 由後往前呈現 `backHair → baseBody → face → frontHair`。前後髮共用當幀 head anchor，Face 跟隨 face anchor。預覽保留各片自己的顯示、偏移、等比縮放、重置和 JSON 複製。完整校正複製輸出 `face`、`backHair`、`frontHair` 三組當前值。各片 Reset 讀取自己的素材 metadata。

### 遊戲畫面與資源

- 實際遊戲截圖使用中性構圖與 Face、Back Hair 的暫定預設。翹髮從素體頭頂 y = 64 伸到邏輯畫布 y = 22，角色尺寸控制仍為 80 world units。四格放大用最近鄰，保留相同腳底和取樣區。 [完整合成](vf3/front-hair-01/composite.png) · [Idle 四幀](vf3/front-hair-01/frames.png) · [左右鏡射](vf3/front-hair-01/mirror.png) · [80 world units 與校正介面](vf3/front-hair-01/desktop.png)
- 以相同畫布差分隔離兩張髮片。畫布比例為 0.872222 CSS px／world unit，第 2 幀前後髮頂緣各上移 1 CSS px，理論位移為 0.818 CSS px。前髮水平鏡射殘差兩端各為 −0.444 CSS px，後髮各為 +0.556 CSS px。兩片垂直殘差為 0。後髮的外框在關前髮後獨立量測，避免交疊輪廓改變差分外框。 [前髮差分](vf3/front-hair-01/front-hair-mirror-raster.json) · [後髮差分](vf3/front-hair-01/back-hair-mirror-raster.json)
- 94 筆逐 tick 取樣涵蓋左右朝向、Idle、Run、Jump、Fall、Attack，三片全程可見。Hurt 和 Death 由單元測試驗證中性姿勢掛載與可見性。手選四幀、0.5x、2x、暫停與三片獨立顯示切換均有回歸覆蓋。 [逐 tick 紀錄](vf3/front-hair-01/local-appearance.json)
- PixiJS 驗證本機與遠端共用三片的原紋理，各自保留 Sprite。實際 Forest Entrance 同房內，本機 prediction 和遠端插值在 Run 及回到 Idle 的取樣均有三片。每畫布各請求一張前髮和後髮，移除遠端後本機仍能使用。手機橫向觸控從 Village 切入 Forest Entrance 沿用兩張髮片資源，桌面與手機卸載後追蹤的 bitmap／GPU texture 均歸零。 [同房雙角色](vf3/front-hair-01/multiplayer.png) · [多人紀錄](vf3/front-hair-01/multiplayer-appearance.json) · [手機橫向模擬](vf3/front-hair-01/mobile.png)

桌面與橫向模擬均使用 Chromium 159.0.8154.6、ANGLE Direct3D11／Intel Iris Xe。5 秒取樣均為 300 筆，約 60 fps。桌面視窗 1440 × 1000、DPR 1，p95 16.8 ms。橫向視窗 667 × 375、DPR 2，p95 16.9 ms，為 90 world units 比較檔於觸控跳躍後回到待機的取樣。前述橫向截圖為 80 world units。 [桌面取樣](vf3/front-hair-01/desktop-d3d11.json) · [橫向模擬取樣](vf3/front-hair-01/mobile-d3d11.json)

### 本機驗證

Windows 11 build 26200.9974、Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1、PixiJS 8.23.0。

| 指令 | 結果 |
| --- | --- |
| `pnpm exec vitest run apps/client/test/asset-rendering.test.mjs apps/client/test/asset-manifest.test.mjs apps/client/test/forest-terrain.test.mjs apps/client/test/parallax.test.mjs` | 57／57，4 檔 |
| `pnpm test` | 639／639，42 檔。初輪資產案例在並行負載下超過 5 秒，將各素材驗證改為獨立案例後複驗通過 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check` | 通過。Lint 含 `check:boundaries`，通過 8 個 workspace packages |
| `pnpm run validate:assets` | 34 個 sprite、5 張開發視差圖。暫存目錄重建兩次前髮、一次後髮及一次五官，產出的 PNG、原稿稽核證據和登錄位元組一致 |
| `pnpm run build` | 通過，產出既有三張正式圖集和署名。掃描涵蓋前後髮檔名、原稿、衍生雜湊、sprite ID 與完整校正控制。主 chunk 665.62 kB，Vite 提示超過 500 kB |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1 --output=node_modules/.cache/playwright-vf342b-production --reporter=line` | 2／2、17.2 秒，使用 `VIESMA_SERVER_PORT=25863`。正式資產請求、署名和失敗回退正常 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs --output=node_modules/.cache/playwright-vf342b-final --reporter=line` | 17／17、2.6 分鐘。使用 `VIESMA_PARALLAX_HARDWARE=1`、`VIESMA_PARALLAX_PORT=4463`。複跑前調整後髮差分取樣以隔離前髮遮擋 |
| `git diff --check` 與新增 JSON 的 `git diff --no-index --check` | 通過 |

### 變更檔案

下表以本次工作開始時的工作樹為基準。

| 範圍 | 檔案與變更量 |
| --- | --- |
| 預覽及 renderer，+91／−20 | `apps/client/src/playground/character-preview-controls.tsx`、`rendering/character-preview.ts`、`rendering/world-renderer.ts`、`rendering/assets/catalog.ts`、`rendering/assets/paper-doll-view.ts`、`rendering/assets/sprite-views.ts` |
| 資產解析，+15／−7 | `apps/client/tools/asset-manifest.ts` |
| 衍生器，+59／−31，metadata +61／−3 | `content/assets/derive-beginner-character.py`、`experimental-character.json`、`images/beginner-front-hair-red-01.png`、`provenance/beginner-character.md` |
| 測試，+187／−85 | `apps/client/test/asset-rendering.test.mjs`、`apps/client/test/asset-manifest.test.mjs`、`tests/visual/character-preview.spec.mjs`、`tests/smoke/assets.spec.mjs` |
| 文件與證據 | `docs/VISUAL_FOUNDATION.md`、`docs/ROADMAP.md` 的 Visual Foundation 摘要、`docs/evidence/VF3.md`、`docs/evidence/vf3/front-hair-01/` |

VF.3.4a.2b 為 `LOCAL_VERIFIED`。2026-11-27 使用者確認 Front Hair 01 實際遊戲觀感正常，整組視覺驗收通過。少量髮片交疊描邊及瀏海遮擋延後至美術精修。

## VF.3.3c Appearance Switching

### 既有實作稽核與調整

原本的 atlas scope 已按 atlas ID 合併載入，依圖框快取紋理，角色 view 按 slot 保留 Sprite，地圖及場景維持各自既有生命週期。Idle 與中性 pose 已共用圖層排序與掛載點。世界 Renderer 和素材驗證會逐一列出 Face 01、Back Hair 01、Front Hair 01，校正值由預覽控制以欄位分開載入，再由 Renderer 對應三個 slot。本機和遠端直接共用該組預覽狀態。新增素材原先需同步修改登錄驗證、世界接線和預覽欄位。

現在以 `attachedAppearance` 登錄資料，髮型與五官分開索引。外觀解析只在本機選擇或診斷設定變動時更新，遠端各自渲染預設選擇。Paper Doll Renderer 接收已解析圖層，沿用同一角色根節點、pose 幀、掛載點、排序與紋理，依 slot 更新 Sprite。幾何診斷第 3 幀使用顯式空白前髮。

### 已驗收預設

| 素材 ID | 外觀 ID | xPx | yPx | scale |
| --- | --- | ---: | ---: | ---: |
| `beginner-face-01` | `face-01` | 5.5 | 27.5 | 1.3 |
| `beginner-back-hair-red-01` | `red-01` | −37.5 | 6.5 | 1.18 |
| `beginner-front-hair-red-01` | `red-01` | 1.5 | 0.5 | 1.1 |

三組數值由使用者確認，存於開發素材登錄並用於各自的 Reset。衍生工具保留已登錄校正值。 [素材登錄](../../content/assets/experimental-character.json) · [原始素材來源](../../content/assets/provenance/beginner-character.md)

### 切換與資源驗證

- 村莊的瀏覽器測試以固定時鐘操作 Hair／Face。Idle 持續從第 1 幀進到第 2 幀，切換可保留暫停畫格、手選第 3 幀和朝向。100 輪共 200 次選單變更，每輪渲染後驗證素體與成組髮片的順序。前後均為 7 張場景 bitmap、6 個 WebGL 紋理，其中角色預覽各 5 個。三張外觀 atlas 各請求一次，卸載後 bitmap 和 WebGL 紋理皆為 0。 [資源紀錄](vf3/appearance-switching/appearance-switching.json) · [Red 01 + Face 01](vf3/appearance-switching/red-01-with-face.png) · [Hair／Face None](vf3/appearance-switching/no-hair-or-face.png)
- Vitest 在相同角色的 Run、Jump、Fall、Attack、Hurt、Death 中切換，確認當前狀態、朝向、腳底位置與中性幀，並比對原有 Container、Sprite 與共享紋理參照。延後前髮載入時兩片等到一起就緒。現有幾何素材在驗證時登錄為單後髮、單前髮，驗證可解析不同 ID、不同預設校正和素材級覆寫。未知 ID 略過該類，合法的另一類仍呈現。
- Forest Entrance 同房測試中，本機選 None／None，遠端保留 Red 01 + Face 01。另一位玩家的畫面持續以其本機選擇呈現。原測試也驗證預測與插值 Run、轉回 Idle、遠端離房後共享紋理仍可用，兩個畫布各自卸載後資源歸零。 [同房截圖](vf3/appearance-switching/separate-local-and-remote-appearance.png) · [同房狀態](vf3/appearance-switching/multiplayer-appearance.json)
- Chromium 159.0.8154.6 在 Windows x64（組建 26200）、Intel Iris Xe、ANGLE D3D11 上記錄桌面與橫向觸控各約 5 秒、300 個 RAF 間隔，皆約 60 FPS，p95 各為 16.8 與 17.0 ms。橫向視窗為 667 × 375 CSS px、DPR 2，使用瀏覽器觸控模擬。這是既有場景短樣本。 [桌面原始值](vf3/appearance-switching/desktop-d3d11.json) · [橫向原始值](vf3/appearance-switching/mobile-d3d11.json)
- 比對工作開始前後的登錄，七張角色 atlas PNG 的 SHA-256 與 Idle pose 欄位一致，原有裁切及局部原點一致。正式產物只輸出三張既有 atlas 與署名，資產 smoke 驗證正式預覽入口、請求、署名與失敗回退。

### 本機檢查

使用 Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1。

| 指令 | 結果 |
| --- | --- |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs` | 44／44 |
| `pnpm run test` | 42 個檔案，640／640 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check`、`git diff --check` | 通過，lint 內含 8 個 workspace package 的依賴邊界驗證 |
| `pnpm run validate:assets` | 通過，34 個 sprite、5 張實驗視差圖 |
| `pnpm run build` | 通過，Vite 提示主 chunk 超過 500 kB |
| `pnpm exec playwright test --config playwright.parallax.config.mjs --output=node_modules/.cache/playwright-vf33c-final --reporter=line` | 18／18，2.7 分鐘，使用 `VIESMA_PARALLAX_HARDWARE=1`、`VIESMA_PARALLAX_PORT=4473` |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --output=node_modules/.cache/playwright-vf33c-production --reporter=line` | 2／2，使用 `VIESMA_SERVER_PORT=2569`。Village 冷啟動統計 279,668 bytes |

VF.3.3c 為 `LOCAL_VERIFIED`，等待使用者視覺驗收。正式 roadmap 進度為 29／46。

### 變更範圍

- Client runtime 包含 [外觀解析](../../apps/client/src/rendering/assets/character-appearance.ts)、[素材型別](../../apps/client/src/rendering/assets/catalog.ts)、[Paper Doll Renderer](../../apps/client/src/rendering/assets/paper-doll-view.ts)、[角色 view](../../apps/client/src/rendering/assets/sprite-views.ts)、[World Renderer](../../apps/client/src/rendering/world-renderer.ts)、[預覽狀態](../../apps/client/src/rendering/character-preview.ts) 與 [預覽控制](../../apps/client/src/playground/character-preview-controls.tsx)。
- 資產管線包含 [素材登錄](../../content/assets/experimental-character.json)、[驗證器](../../apps/client/tools/asset-manifest.ts) 與 [衍生工具](../../content/assets/derive-beginner-character.py)。
- 自動驗證更新 [登錄測試](../../apps/client/test/asset-manifest.test.mjs)、[渲染測試](../../apps/client/test/asset-rendering.test.mjs) 與 [角色視覺測試](../../tests/visual/character-preview.spec.mjs)。
- 規格更新 [Visual Foundation](../VISUAL_FOUNDATION.md)、[動畫契約](../PAPER_DOLL_ANIMATION_CONTRACT.md)、[ROADMAP](../ROADMAP.md) 與本紀錄。

以工作開始時的 working tree 為基準，12 個程式與測試檔共增加 533 行、移除 296 行。正式換裝需另行定義玩家介面、外觀取得及選用驗證、存檔和多人同步。少量髮片交疊描邊和瀏海遮擋保留至美術精修。

## VF.3.4b.1a Modular Base Body & Clothing Contract

2026-11-27。**Proposed contract · DESIGN_REVIEW**。本次以工作開始時的 working tree 為基線，含既有 VF.3.3c 外觀切換改動。依已驗收 Base Body、Idle、五官及髮型位置做稽核。VF.3.3c 仍為 `LOCAL_VERIFIED`，等待獨立視覺驗收。正式 roadmap 進度為 29／46。 [提案契約](../PAPER_DOLL_ANIMATION_CONTRACT.md#vf34b1a-modular-base-body--clothing) · [後續實作與驗收](../VISUAL_FOUNDATION.md#vf34b1a-modular-base-body--clothing) · [渲染架構 ADR](../decisions/001-pixijs-over-phaser.md)

### 現行程式與測試

| 稽核項目                         | 分類           | 實作、可重用範圍與缺口                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 同一姿勢多個素體層               | 3 · 需新增     | `PaperDollLayers` 排除 `baseBody`，`draw()` 另收單一必要的 `baseTexture`。`bodyForeground` 僅在武器片可見時計入，無獨立身體槽或素材。現行 manifest 四幀每幀只有 `layers.baseBody`，解析後只保留單一 offset。V2 需為每幀宣告並驗證整組必要部件及回退。 [繪製介面](../../apps/client/src/rendering/assets/paper-doll-view.ts#L10) · [武器補片條件](../../apps/client/src/rendering/assets/paper-doll-view.ts#L99) · [登錄與第一幀](../../content/assets/experimental-character.json#L139) · [pose 驗證](../../apps/client/tools/asset-manifest.ts#L241)                                                                           |
| 每幀獨立 `drawOrder`             | 1 · 直接重用   | 驗證器在每幀讀取 order，限制已知 slot、唯一性及含 `baseBody`。四幀正式開發素材的 order 相同。幾何診斷可傳替代順序，F2 將臉移到前髮後畫，證明同一 Renderer 支援重排。V2 只需擴充 slot 資料與必需片驗證。 [order 讀取](../../apps/client/tools/asset-manifest.ts#L241) · [診斷順序](../../apps/client/src/rendering/character-preview.ts#L61) · [child index](../../apps/client/src/rendering/assets/paper-doll-view.ts#L107) · [排序測試](../../apps/client/test/asset-manifest.test.mjs#L56)                                                                                                                                    |
| Pose-specific sprite layers      | 2 · 小幅擴充   | `kind: 'pose'` 用同一 `animationId/frameIndex` 取圖，測試傳入同一 slot 及 F1 的圖框。現行外觀 resolver 只產生 `attached`，manifest 也沒有姿勢服裝的入口。需要按幀解析裝束及驗證圖框引用。 [取圖](../../apps/client/src/rendering/assets/paper-doll-view.ts#L79) · [外觀解析](../../apps/client/src/rendering/assets/character-appearance.ts#L50) · [測試](../../apps/client/test/asset-rendering.test.mjs#L333)                                                                                                                                                                                                                 |
| Static attached layers           | 1 · 直接重用   | `attached` 一律取 `idle/0`，以片內 `originPx` 對準當幀掛載位置與角度，可有素材級校正。現有臉與前後髮登錄及場景測試已走這條路。現行 reader 限制開發 atlas、Beginner v1 及單張靜態框。 [掛載轉換](../../apps/client/src/rendering/assets/paper-doll-view.ts#L121) · [驗證](../../apps/client/tools/asset-manifest.ts#L320) · [前髮登錄](../../content/assets/experimental-character.json#L706) · [實測路徑](../../apps/client/test/asset-rendering.test.mjs#L382)                                                                                                                                                                 |
| 明確空白幀                       | 2 · 小幅擴充   | 呼叫端可傳 `null`，圖層入表但保持不可見。診斷 F3 隱藏前髮，武器測試以 `weaponFront: null` 讓後片保留。manifest 的 sprite clip 圖框仍要求矩形，需在外觀畫格 metadata 解讀 `null`，避免把透明幀塞入 atlas。 [處理空白](../../apps/client/src/rendering/assets/paper-doll-view.ts#L79) · [診斷 F3](../../apps/client/src/rendering/character-preview.ts#L66) · [clip 驗證](../../apps/client/tools/asset-manifest.ts#L379) · [配對測試](../../apps/client/test/asset-rendering.test.mjs#L333)                                                                                                                                      |
| 各層 trim offset                 | 2 · 小幅擴充   | 每片 pose offset 可由呼叫端獨立傳入。現有測試檢查 (10,20) 對腳點後是 (−182,−300)。Idle runtime metadata 目前只有 `frame.offsetPx`，並驗證為 (8,8)。附著片用局部 pivot，未用同一算法。V2 需逐幀保留各片裁切 offset。 [定位](../../apps/client/src/rendering/assets/paper-doll-view.ts#L121) · [Idle inset 驗證](../../apps/client/tools/asset-manifest.ts#L254) · [offset 測試](../../apps/client/test/asset-rendering.test.mjs#L333)                                                                                                                                                                                            |
| 共享動畫時鐘                     | 1 · 直接重用   | 每角色以自己的 `visualTick`、`elapsedTicks` 選一次 Idle index，素體、pose 層和掛載資料共用。現行 Idle 固定 6 ticks／幀，預設 0.5x。非 Idle 使用中性姿勢，沒有可供衣片讀取的其他同姿勢 clip。規格所述的變長幀 runner 延至實際 clip 出現。 [時計與取幀](../../apps/client/src/rendering/assets/sprite-views.ts#L104) · [預設](../../apps/client/src/rendering/character-preview.ts#L46) · [獨立相位測試](../../apps/client/test/asset-rendering.test.mjs#L149)                                                                                                                                                                    |
| 近／遠部件                       | 3 · 需新增     | 已有主副手及雙鞋底掛載點，且知道 native left。slot 目前只有整身、整鞋／褲及通用前後片名稱，無臂腿、袖、褲腿、鞋的近／遠身份。需要新增對應 slot 和實圖的像素分類，沿用 order 與腳底根節點。 [slot／錨點](../../apps/client/src/rendering/assets/catalog.ts#L26) · [原生姿勢標定](../../content/assets/derive-beginner-character.py#L42) · [共用鏡射](../../apps/client/src/rendering/assets/paper-doll-view.ts#L62)                                                                                                                                                                                                              |
| 逐姿勢 attachment points         | 1 · 直接重用   | 每個 Idle frame 驗證八個點的座標與角度，Renderer 查當幀資料。Manifest 四幀 head／face／torso／掌心的 Y 隨呼吸變化，鞋底固定。非 Idle 只用 F0；Run／Jump／Attack 專屬掛載資料隨未來原畫交付。 [掛載讀取](../../apps/client/tools/asset-manifest.ts#L275) · [逐格資料](../../content/assets/experimental-character.json#L156) · [中性回退](../../apps/client/src/rendering/assets/sprite-views.ts#L130)                                                                                                                                                                                                                           |
| Optional layer 缺件              | 1 · 直接重用   | 缺席、無紋理或顯式空白的 slot 會隱藏，保留必要素體。前／後髮成組有既有等待條件，武器、衣服與配件的舊前後片有預先定義的配對。這些配對規則沒有判斷「兩片袖」的語意，V2 可用服裝登錄中實際提供的片判斷成組就緒。 [可見性／配對](../../apps/client/src/rendering/assets/paper-doll-view.ts#L79) · [缺圖回退測試](../../apps/client/test/asset-rendering.test.mjs#L357) · [瀏覽器缺件測試](../../tests/visual/character-preview.spec.mjs#L500)                                                                                                                                                                                       |
| 資料驅動外觀解析                 | 2 · 小幅擴充   | 目前從 `attachedAppearance` 組出分開的 hair／face ID，成組回傳髮片，處理 `null`、未知 ID、素材覆寫及隱藏。世界 Renderer 只在本機選擇變動時重解，本機與遠端的選擇分離。服裝需延伸 ID 類別與逐幀資料，沿用現成的 slot 形狀。 [catalog／resolver](../../apps/client/src/rendering/assets/character-appearance.ts#L19) · [本機選擇](../../apps/client/src/rendering/world-renderer.ts#L218) · [本機／遠端繪製](../../apps/client/src/rendering/world-renderer.ts#L388) · [切換測試](../../tests/visual/character-preview.spec.mjs#L83)                                                                                              |
| 共享紋理及資源釋放               | 1 · 直接重用   | 每個畫布共用 `characterAssets`，同 atlas ID 只請求一次，Texture view 以圖框快取，Sprite 仍各角色獨立。角色離開只釋放 view。場景卸載在 view 後清除 scope，銷毀 Texture view、source 並關閉 bitmap，過期請求也有清理。已載入的外觀保留到 scope 卸載。 [atlas cache／release](../../apps/client/src/rendering/assets/atlas-scope.ts#L12) · [bitmap 與 source](../../apps/client/src/rendering/assets/texture-image.ts#L4) · [角色 scope](../../apps/client/src/rendering/world-renderer.ts#L132) · [卸載](../../apps/client/src/rendering/world-renderer.ts#L175) · [同房測試](../../tests/visual/character-preview.spec.mjs#L964) |
| 新掛載點、掌／腳再拆、獨立左右向 | 4 · 目前不需要 | 現有鏡射、主副握點、雙鞋底與條件式 `bodyForeground` 已能驗證 Idle 及表達未來遮擋方向。先以具體武器或褲鞋姿勢決定是否新增局部片與掛載。 [現有掛載 ID](../../apps/client/src/rendering/assets/catalog.ts#L26) · [腳底鏡射入口](../../apps/client/src/rendering/assets/sprite-views.ts#L144) · [補片](../../apps/client/src/rendering/assets/paper-doll-view.ts#L105)                                                                                                                                                                                                                                                              |

### 原稿、衍生素材與交界

| 檔案                                                                                          |    像素尺寸 | SHA-256                                                            |
| --------------------------------------------------------------------------------------------- | ----------: | ------------------------------------------------------------------ |
| [原靜態素體](../../art/source/characters/beginner/base-body/base-body-idle.png)               | 1536 × 1024 | `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca` |
| [初版 Idle 四格原稿](../../art/source/characters/beginner/base-body/base-body-idle-sheet.png) |  2172 × 724 | `bd3aa929dd606c1ab5597e4689d6df14eea7c41f83909968b0cd5069d083f519` |
| [已驗收靜態 PNG](../../content/assets/images/beginner-base-body.png)                          |   180 × 256 | `081e71fe24bd2f56ba68e6fe3813cafcd8d2d2bf7423cadf614e4f513d8c4715` |
| [已驗收 Idle PNG](../../content/assets/images/beginner-base-body-idle.png)                    |  1536 × 384 | `65b15865a21b13553401dbb1121f8bee628edbe887e7de9e512b9ab23d19aa4c` |

四份均解碼為 RGBA。現行 [衍生器](../../content/assets/derive-beginner-character.py#L560) 以原靜態素體做一次 Lanczos 標準化，將靜態格貼到 (102,64) 得 F0，再使用確定性欄位映射產生 F1–F3。初版四格原稿另存，原稽核記有腿長與呼吸幅度差異，現行工具的 Idle 輸入是靜態原圖。畫格 metadata 指向各格內縮 8 px 的 atlas 框及 offset (8,8)，本次回貼四框各為 0 RGBA 差。 [列映射](../../content/assets/derive-beginner-character.py#L55) · [作畫格登錄](../../content/assets/experimental-character.json#L139) · [初版四格稽核](#vf33a-idle-素體稽核)

![已驗收靜態素體、四幀 Idle 像素歸屬，以及頸、腕、腋與骨盆的補繪候選區](vf3/modular-base-body/body-boundary-audit.png)

虛線框是可能露出隱藏表面的區域，座標為中性邏輯畫布的半開區間。框線提供補繪檢查範圍，框內仍包含現有可見像素。

| 區域             | F0 候選範圍              | 可見交界、描邊與露出風險                                                                                           |
| ---------------- | ------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 頭／頸           | x [179,216)、y [205,215) | 下顎深邊與頸肩亮面相接並在右側斜折。現有下顎線保留一份。抬頭或頭部移開時，後方頸面和輪廓須補繪。                   |
| 遠肩／遠掌       | x [164,186)、y [225,270) | 左向畫布左側的遠臂由肩到掌以斜線、胭脂色內緣與軀幹相接，共用線一路延伸近骨盆。單獨顯露遠臂根或掌後側身需要補繪。   |
| 近肩／近腋／近掌 | x [203,223)、y [225,271) | 右側掌與腋下的深色線、透明缺口和軀幹邊緣相鄰。移開近臂時，軀幹外側、腋下及上臂內側需檢查輪廓缺口。                 |
| 骨盆／雙腿       | x [176,212)、y [261,279) | 髖腹顏色連續，胯線下方才有透明腿間距，現圖沒有可直接使用的完整髖、上大腿獨立輪廓。抬膝或長襬揭開時，露出區需補繪。 |

手與臂、腳與腿都有連續的陰影及描邊。完整舊剪影可分配一份像素歸屬。獨立移開部件會露出扁平來源沒有記錄的表面，需人工確認畫法。Run、Jump、Attack 等不同姿勢需要逐幀原畫，不能從現有 Idle 的分類遮罩推得。

### 像素歸屬與合成量測

以暫存 Python／Pillow 離線腳本執行，唯讀載入 PNG 與 manifest，從衍生器載入 `idle_lift` 公式。僅生成兩張稽核圖。所有作畫座標均是邏輯畫布，圖中縮放僅供檢視。實驗可用下列規則重現。

1. 讀取 180 × 256 靜態格並在 (102,64) 無混色回貼，與 F0 比全 RGBA。將 F0 分類為六片，每個座標先比頭線，再依序比遠臂線、近臂線、腿線，餘下歸 torso。以下折線以線性內插取臨界值，末點後使用末點值。
   - `head` 使用 `y < H(x)`。折線 (x,y) 為 (110,212)、(193,212)、(205,208)、(214,211)、(222,214)、(285,214)。
   - `farArm` 使用 `y < 274` 且 `x < F(y)`，折線 (y,x) 為 (212,180)、(223,179)、(234,175)、(246,171)、(264,170)、(273,168)。
   - `nearArm` 使用 `y < 274` 且 `x ≥ N(y)`，折線 (y,x) 為 (206,212)、(216,211)、(230,208)、(250,208)、(264,209)、(270,217)、(273,224)。
   - `farLeg`／`nearLeg` 使用 `y ≥ 268 + floor(abs(x − 191) / 5)`。其中 x < 191 為遠腿，其餘為近腿。
2. 依 [衍生器的同欄最近列規則](../../content/assets/derive-beginner-character.py#L60) 計算各目標像素取樣的中性列，依原列搬運分類。先逐點確認取樣對應已驗收 F0–F3 RGBA。保留所有 α > 0 值，包括 α 1–15 的低 Alpha 邊緣。矩形只在分類完成後取得每片 trim box，用於裁圖與回貼。直接以重疊矩形切原圖會讓共用腕線、腋下及骨盆描邊重複著色。
3. 逐幀在全透明 384 × 384 畫布按各片 offset 做 alpha-over 比較，再用白底和黑底各比一次。另一輪以唯一像素歸屬遮罩回貼原始 RGBA，包括 α = 0 且 RGB 非零的位置，獨立量測原始位元組能否保存。全幀 RGBA 比較逐像素比較四通道，任何一通道不同即計一個差異。

| 幀                   | 非零 Alpha 外框    | 0 < α < 255 像素 | Alpha-over 的 RGBA 差（全 147,456 px） | 白底／黑底差 | 唯一歸屬 RGBA 回貼差 |
| -------------------- | ------------------ | ---------------: | -------------------------------------: | -----------: | -------------------: |
| F0（含已驗收靜態格） | (114,64)–(282,320) |           28,758 |                                    190 |         0／0 |                    0 |
| F1                   | (114,63)–(282,320) |           28,846 |                                    191 |         0／0 |                    0 |
| F2                   | (114,61)–(282,320) |           28,988 |                                    220 |         0／0 |                    0 |
| F3                   | (114,63)–(282,320) |           28,846 |                                    191 |         0／0 |                    0 |

Alpha-over 差異全部是兩邊 α = 0 時的原始 RGB，單通道最大差 10／255。各幀 α 1–15 數量為 811、815、819、815，均保留原 RGBA。四幀在 y ≥ 274 及骨盆固定核心 x [173,220)、y [264,274) 的 RGBA 差皆為 0。y = 319 的 α ≥ 16 雙腳 X 區間固定為 [152,185)、[198,230)，腳底邊為 y = 320。F0 各片非零 Alpha 的裁切外框依序為頭 (114,64)–(282,214)、軀幹 (169,208)–(239,276)、遠臂 (140,212)–(180,274)、近臂 (208,211)–(254,274)、遠腿 (147,268)–(191,320)、近腿 (191,268)–(237,320)。

![原圖與離線分層 alpha-over 的逐幀 RGBA 差異。洋紅標記兩邊都完全透明的 RGB 差](vf3/modular-base-body/body-rgba-diff.png)

這次量測證成已知姿勢的可見像素拆分，框內被遮擋的表面須另行補繪。RGBA8 的半透明像素若在拆片後被另一片重疊取樣，可能改變成色，因此 VF.3.4b.1b 仍需以打包後實際圖框、Renderer 取樣與兩種背景驗證。

### 本次查核與交付

Windows 11 build 26200，Python 3.12.3／Pillow 10.3.0，Node.js 24.18.0、pnpm 11.19.0、Vitest 5.1.1。pnpm 提示目前 Node 低於 workspace 宣告的 24.22.3。

| 指令／查核                                                                                                | 結果                                                                                                              |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `python` 暫存離線稽核，`Get-FileHash -Algorithm SHA256`                                                   | 完成四幀 RGBA、腳底、atlas inset 與來源／衍生 PNG 的 SHA-256 核對。兩張稽核 PNG 經解碼與目視檢查。                |
| `pnpm run validate:assets`                                                                                | 通過，34 個 sprite、5 張實驗視差圖。                                                                              |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs` | 原有兩檔合計 44／44 通過。                                                                                        |
| Prettier 3.10.1，以 Node API 直接檢查 Markdown                                                            | 三個新增章節、更新的 VF.3 狀態表及契約、Visual Foundation 全檔通過。`VF3.md` 的完整檢查仍有工作開始前的格式差異。 |
| `git diff --check`、工作樹與 SHA-256 核對                                                                 | 通過。74 個工作開始時的其他變更檔或角色素材逐檔核對一致，包含正式 roadmap。                                       |

本次交付三份文件及兩張稽核圖。既有 runtime、資產與 roadmap 以工作開始前快照核對。模組化圖集的實際 GPU 取樣、診斷袖口、效能及 VF.3.3c 視覺驗收仍待後續階段。

## VF.3.4b.1b Modular Base Body Integration

2026-11-27，`LOCAL_VERIFIED`，等待使用者視覺驗收。經使用者核定採 Option B 六片素體與 MVP 整組水平鏡射。VF.3.3c 仍等待獨立視覺驗收，正式 roadmap 維持 29／46。 [核定契約及交件規格](../PAPER_DOLL_ANIMATION_CONTRACT.md#vf34b1b-核定契約) · [遊戲預覽入口](../VISUAL_FOUNDATION.md#vf34b1b-modular-base-body-integration)

### 重建、像素及素材

以已驗收 Idle 圖集 `65b15865a21b13553401dbb1121f8bee628edbe887e7de9e512b9ab23d19aa4c` 為唯讀輸入。F0 沿用 VF.3.4b.1a 的手工邊界規則，再以呼吸映射分派 F1–F3 的像素歸屬。各片唯有裁切平移。六片與診斷衣片打在同一張 603 × 624 圖集。每框外留 2 px 擠邊和 2 px 間距。診斷色塊沿原始像素映射接合臂與軀幹。

```powershell
python content/assets/derive-modular-beginner.py --output-dir "$env:TEMP/viesma-vf341b/rebuild1/assets" --evidence-dir "$env:TEMP/viesma-vf341b/rebuild1/evidence"
python content/assets/derive-modular-beginner.py --output-dir "$env:TEMP/viesma-vf341b/rebuild2/assets" --evidence-dir "$env:TEMP/viesma-vf341b/rebuild2/evidence"
```

Windows 11 build 26200、Python 3.12.3、Pillow 10.3.0。兩個隔離目錄各自重建，使用 `Get-FileHash -Algorithm SHA256` 核對 atlas、manifest、指標 JSON 與兩張像素檢查圖，五份輸出逐檔相同。圖集 SHA-256 `22a0c5182d9347b0594a7c61e9580f04aef4f66509ed3c9af753e79ef7416591`，PNG 大小 199,847 B。manifest SHA-256 `b4d2ad967ed909be2ee445970b28bbd44a6dfa4f8474cc539977d1ff70814878`。原始 PNG、四幀完整素體、現行 Idle timing、五官髮片校正與 roadmap 使用工作前快照核對。 [衍生器](../../content/assets/derive-modular-beginner.py) · [Manifest](../../content/assets/experimental-modular-character.json) · [來源](../../content/assets/provenance/beginner-character.md#vf34b1b-六片素體與診斷上衣)

重新解碼打包後的 PNG，依 atlas 框與 trim offset 將六片 alpha-over 回 384 × 384，共 147,456 px／幀。各差異均為直接比較，腳底列 y = 320，腿腳固定帶 y ≥ 274。

| Idle | 全 RGBA 差 | Alpha 差 | 可見 RGBA 差 | α = 0 RGB 差 | 黑／白底差 | 足底 Y／腿腳可見像素差 |
| ---- | ---------: | -------: | -----------: | -----------: | ---------: | ---------------------: |
| F0   |        190 |        0 |            0 |          190 |       0／0 |                   0／0 |
| F1   |        191 |        0 |            0 |          191 |       0／0 |                   0／0 |
| F2   |        220 |        0 |            0 |          220 |       0／0 |                   0／0 |
| F3   |        191 |        0 |            0 |          191 |       0／0 |                   0／0 |

![實際圖集六片於中性畫作格的獨立對位](vf3/modular-base-body-integration/six-body-parts.png)

[四幀合成與 RGBA 差異圖](vf3/modular-base-body-integration/recomposition.png) · [逐幀資料](vf3/modular-base-body-integration/pixel-metrics.json)

### 最小整合路徑

- `modularIdlePose` 附於開發圖集的 `beginner-modular-head`，沿用 v1 的畫布、時計、腳底、掛載和既有髮臉；內含四組 `index`、`drawOrder`、六個 `{spriteId, offsetPx}` 及選用的 `clothing`。圖框由同一圖集同一 index 的 sprite clip 提供。驗證器檢查完整性、四幀索引、bounds 和服裝的顯式空值。 [Validator](../../apps/client/tools/asset-manifest.ts) · [實際登錄](../../content/assets/experimental-modular-character.json)
- `createBeginnerView` 仍選一次 Idle index。在圖集 revision 或選幀變動時檢查同幀六片可用性，再將整組傳給既有 Paper Doll view。非 Idle 固定取 `idle/0`。診斷衣片由外觀解析器的單一 ID 取當幀資料。 [角色 view](../../apps/client/src/rendering/assets/sprite-views.ts) · [解析器](../../apps/client/src/rendering/assets/character-appearance.ts)
- `createPaperDollView` 沿用 slot Sprite、原順序與鏡射根。對連續的 v2 身體及衣片群組使用 Pixi 1x RenderTexture 快取，色片在像素中心合成，輸出以線性取樣。縮放和鏡射只套用於外層。這避免兩個相鄰互斥 Alpha 片在分數像素取樣後再次重疊混色。快取在必要的部件、順序或幀改變時更新，圖集紋理仍由原 atlas scope 共用。 [Paper Doll view](../../apps/client/src/rendering/assets/paper-doll-view.ts) · [世界接線](../../apps/client/src/rendering/world-renderer.ts)

### 實際 WebGL 與遮擋

Playwright 1.65.1、Chromium 159.0.8154.6、PixiJS 8.23.0、Intel Iris Xe／ANGLE D3D11。測試透過 Vite 匯入專案的 Paper Doll view、manifest 及線性取樣 atlas scope，直接讀取 WebGL 畫布的像素。410 × 420 px、DPR 1、關閉 MSAA。每組用相同分數像素腳底 (205.25, 364.375)，倍率 0.625 與 1.25 CSS px／logical px（相當於 2 與 4 CSS px／world unit），在黑底與白底逐幀比較。16 組各 172,200 px 的 RGBA 差異均為 0，無像素容差。完整外觀 F2 用腳底 X = 205 比左右像素鏡射，差異亦為 0。 [原／分層 GPU 對照](vf3/modular-base-body-integration/gpu-comparison.png) · [鏡射圖](vf3/modular-base-body-integration/mirror.png) · [完整指標及實際取樣點](vf3/modular-base-body-integration/modular-gpu.json)

診斷衣身為紫紅、遠袖為青、近袖為綠。F0 逐點核對遠袖覆蓋遠臂、衣身在遠袖交疊點居前、近袖覆蓋近臂，以及近前臂在衣身之前。半透明原像素與衣片合成造成診斷色與純色畫料最多 4／255 的單通道差，近前臂在衣身之上時讓下方衣色透出最多 2／255。兩掌取樣在穿衣前後完全相同。四幀的完整髮、臉與上衣對位供目視驗收。 [遮擋放大圖](vf3/modular-base-body-integration/shirt-occlusion.png) · [四幀完整外觀](vf3/modular-base-body-integration/full-appearance.png)

現場預覽也覆蓋 80／90 world units、原／分層切換、外觀即時切換、暫停、手選幀、2x、左右轉與 Run／Jump／Fall／Attack 使用中性畫格。圖集請求失敗時整組保留原版髮臉與素體。手機橫向 667 × 375／DPR 2 在瀏覽器模擬中確實觸控移動、進門、跳躍，圖集在 Village 轉 Forest Entrance 仍為同一請求。 [桌面](vf3/modular-base-body-integration/modular-desktop.png) · [狀態軌跡](vf3/modular-base-body-integration/modular-state-trace.json) · [同房分姿勢](vf3/modular-base-body-integration/modular-multiplayer.png) · [手機橫向觸控模擬](vf3/modular-base-body-integration/modular-mobile.png)

### 同房資源與短時效能

同一畫布及 Forest Entrance fixture 房間使用相同 GPU、1118 × 628 CSS px 畫布、1440 × 1000 viewport、DPR 1，髮／臉啟用，上衣關閉。2 人與 20 人分別固定角色位置及人數，各採樣約 2.5 秒／150 個前景 RAF 間隔。透過 WebGL2 的 draw methods 計數，含主畫面和離屏重合成。組內原始／分層均在同條件採樣。20 人 fixture 角色多在同一出生區，這是短時渲染比較。

| 角色數／素體               | 場景 atlas bitmap／GPU source | 離屏 GPU 目標（池含閒置） | 角色紋理估算 MiB | 平均 draw calls／RAF | RAF p50／p95／p99 ms |
| -------------------------- | ----------------------------: | ------------------------: | ---------------: | -------------------: | -------------------- |
| 2／原始                    |                        12／12 |                         0 |             2.74 |                 1.00 | 16.7／16.8／17.1     |
| 2／分層                    |                        13／13 |                         2 |             5.17 |                 1.08 | 16.7／16.8／17.3     |
| 20／原始，圖集與目標池已暖 |                        13／13 |                         2 |             5.17 |                 1.00 | 16.7／16.9／17.1     |
| 20／分層                   |                        13／13 |                        20 |            14.17 |                 3.81 | 16.7／16.9／17.4     |

估算以角色預覽原五張 RGBA8 atlas 共 2.74 MiB、新共享 atlas 1.44 MiB，以及實測 256 × 512 RGBA8 離屏色彩目標 0.50 MiB／個加總。排除其他場景貼圖、CPU bitmap、深度／stencil、顯示緩衝和驅動開銷。原始完整外觀每角有 4 個可見 Sprite，分層有 9 個，診斷上衣開啟時有 12 個。Paper Doll 從 2 個 Container 增至 3 個（含合成群組）。角色外層及隱藏向量回退另有 3 個 Container 和 1 個隱藏 legacy Sprite。比對切換會保留既有 Sprite 供重用。

每畫布只請求及上傳一個模組圖集。遠端離場後本機繼續使用同一來源，轉場保留角色 atlas，卸載後 atlas bitmap／GPU source 帳本歸零，WebGL context 已釋放。紋理池容許在同一畫布內重用離屏目標。20 人分層樣本的畫面 draw calls 增加，RAF 時間在這次短樣本接近。容量、低階 GPU 及實機手機效能仍待後續里程碑。 [原始效能紀錄](vf3/modular-base-body-integration/modular-room-performance.json) · [20 人 fixture 畫面](vf3/modular-base-body-integration/modular-20-players.png)

### 變更檔案與程式碼行數

以本階段開始時的 working tree 為基準。前一階段待驗收的改動未計入。程式碼含驗證與工具，共 +1,193／−39 行，另有生成的 manifest、PNG、指標與文件。

| 檔案                                                                                              |   +／− |
| ------------------------------------------------------------------------------------------------- | -----: |
| [character-preview-controls.tsx](../../apps/client/src/playground/character-preview-controls.tsx) |  20／0 |
| [catalog.ts](../../apps/client/src/rendering/assets/catalog.ts)                                   |  35／0 |
| [character-appearance.ts](../../apps/client/src/rendering/assets/character-appearance.ts)         |  14／2 |
| [paper-doll-view.ts](../../apps/client/src/rendering/assets/paper-doll-view.ts)                   | 68／17 |
| [sprite-views.ts](../../apps/client/src/rendering/assets/sprite-views.ts)                         |  44／9 |
| [character-preview.ts](../../apps/client/src/rendering/character-preview.ts)                      |   4／0 |
| [world-renderer.ts](../../apps/client/src/rendering/world-renderer.ts)                            |  10／3 |
| [asset-manifest.ts](../../apps/client/tools/asset-manifest.ts)                                    | 153／1 |
| [asset-project.ts](../../apps/client/tools/asset-project.ts)                                      |   5／2 |
| [vite-assets.ts](../../apps/client/tools/vite-assets.ts)                                          |   4／4 |
| [derive-modular-beginner.py](../../content/assets/derive-modular-beginner.py)                     | 225／0 |
| [asset-manifest.test.mjs](../../apps/client/test/asset-manifest.test.mjs)                         |  42／0 |
| [asset-rendering.test.mjs](../../apps/client/test/asset-rendering.test.mjs)                       |  44／0 |
| [modular-body-browser.mjs](../../apps/client/test/modular-body-browser.mjs)                       | 177／0 |
| [browser-fixture-server.mjs](../../apps/server/test/browser-fixture-server.mjs)                   |  15／0 |
| [角色視覺測試](../../tests/visual/character-preview.spec.mjs)                                     | 331／0 |
| [正式資產 smoke](../../tests/smoke/assets.spec.mjs)                                               |   2／1 |

其他交付包括 [開發 manifest](../../content/assets/experimental-modular-character.json)、[atlas PNG](../../content/assets/images/beginner-modular-body.png)、[來源紀錄](../../content/assets/provenance/beginner-character.md)、[動畫契約](../PAPER_DOLL_ANIMATION_CONTRACT.md#vf34b1b-核定契約)、[Visual Foundation](../VISUAL_FOUNDATION.md#vf34b1b-modular-base-body-integration)、本紀錄及 [驗證輸出](vf3/modular-base-body-integration/)。

### 回歸驗證

Windows 11 build 26200、Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1。使用官方 Node 發行 ZIP 與 SHA-256 清單核對後，在本次命令的 PATH 置入隔離版本。

| 本機指令                                                                                                  | 結果                                                                                   |
| --------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs` | 46／46。                                                                               |
| `pnpm run test`                                                                                           | 42 檔、642／642。                                                                      |
| `pnpm run typecheck`、`pnpm run lint`                                                                     | 通過。Lint 包含 8 個 workspace package 的依賴邊界與循環檢查。                          |
| `pnpm run format:check`、新增文件段落的 Prettier API 檢查                                                 | 通過。依本案開始快照核對，`VF3.md` 既有歷史段落仍有原先的全檔格式差異。                |
| `pnpm run validate:assets`                                                                                | 通過，43 個 sprite、5 張實驗視差圖。                                                   |
| `pnpm run build`                                                                                          | 通過。正式產物為原有 3 張圖集和署名。Vite 仍提示主 chunk 超過 500 kB。                 |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1`                                       | 2／2，`VIESMA_SERVER_PORT=25681`。核對正式版請求、署名、冷載入預算與圖集失敗回退。     |
| `pnpm exec playwright test --config playwright.parallax.config.mjs`                                       | 乾淨重跑 23／23，3.4 分鐘。`VIESMA_PARALLAX_PORT=4481`、`VIESMA_PARALLAX_HARDWARE=1`。 |
| `git diff --check`、工作前快照、SHA-256                                                                   | 通過。63 個受保護路徑逐檔一致，包含變更範圍外的工作樹檔案、已驗收素材與正式 roadmap。  |

首輪視覺套件 22／23，原靜態 Base Body 的 Forest Entrance 截圖像素檢查失敗一次。隔離重跑該項 1／1，乾淨開發伺服器重跑整套通過，沿用原判定。效能表使用隔離兩項測試的取樣，透過 `-g 'Pixi WebGL at fractional|measures original and modular Paper Dolls'` 執行。Pixel 讀回與影像捕捉入口為 [角色預覽測試](../../tests/visual/character-preview.spec.mjs) 和其 [瀏覽器測試輔助](../../apps/client/test/modular-body-browser.mjs)。

正式上衣的裁切、衣領、髮尾與腕部仍需美術驗收。新動作的隱藏表面依姿勢另交原畫。

## VF.3.4b.2 Hoodie 01 Integration

2026-11-28，`LOCAL_VERIFIED`，等待使用者手動校正與視覺驗收。使用既有六片素體、逐幀 `drawOrder`、共用時計、單 atlas 生命週期及同一 Paper Doll view。VF.3.4b.1b 與 VF.3.3c 仍待各自的使用者視覺驗收，正式 roadmap 29／46。 [預覽操作](../VISUAL_FOUNDATION.md#vf34b2-hoodie-01-integration) · [資產與校正契約](../PAPER_DOLL_ANIMATION_CONTRACT.md#vf34b2-開發服裝資產與校正)

### 原稿、完整試貼與拆片

Hoodie 01 母稿為 **1536 × 1024、RGBA8**，SHA-256 為 `3f07980c2e75d0899d21e690b339ce466b0c6bd4c9160afc087a066cf00c5e00`。半開外框 α > 0 為 (249, 117)–(1466, 1002)，α ≥ 4 為 (565, 328)–(967, 683)。以 α ≥ 4 一像素膨脹範圍保留相鄰半透明描邊，移除外圍散點 α 1／2／3 各 1,884／514／89 px，共 2,487 px。保留外框 (564, 327)–(968, 684)。深色階梯描邊與淺藍陰影連續。原生左向，較窄的遠袖在畫布左側，較寬的近袖在右側。袖身從肩下分界至袖口，帽兜開口、衣領折線及錯落畫階下擺均沿用原畫。 [唯讀母稿](../../art/source/characters/beginner/clothing/hoodie-01/master.png) · [Alpha 稽核](vf3/hoodie-01/alpha-audit.png)

等比試貼 **0.31×**，原稿點 **(757, 565)** 落於邏輯 **(191, 229)**，即平移 (−43.67, 53.85) px。對整件做一次 bicubic 取樣，沿用 384 × 384 畫布、(192, 320) 腳底、0.3125 world unit／px、80 world units。衣領在下顎下方，袖子保留寬鬆體積，兩掌在袖口末端可見，下擺覆住腿根，頭部與髮片遮住大部分帽兜。帽兜仍歸衣身，使用既有 slot。 [完整母稿試貼與放大比較](vf3/hoodie-01/initial-fit.png)

以手工描記的遠、近兩條肩腋到袖口折線，對每個試貼像素以反算的原稿座標決定唯一歸屬。三片為衣身 `upperClothing`、`farSleeve`、`nearSleeve`。保留原色與陰影，裁切只記各片 offset。重組由同一圖集解碼後回貼，F0–F3 各 **0 RGBA 差異**。母稿較窄遠袖根部以及帽兜背後的遮蔽面依原稿輪廓呈現。 [拆片](vf3/hoodie-01/layers.png) · [入圖集後重組](vf3/hoodie-01/recomposition.png)

沿用素體 `idle_lift` 的欄位位移，以 0、1、3、1 px 為每幀上部位移量。上緣衣領隨頭肩走，外側袖子隨臂，中央胸腹平滑過渡至下擺，保有腿腳接地；相同座標映射也搬運三片的像素歸屬。中性服裝外框 (131, 155)–(256, 265)，F1／F2／F3 頂界 y = 154／152／154，四幀下擺最底為 y = 265。非 Idle 查 `idle/0`。 [四幀試貼](vf3/hoodie-01/idle-fitting.png) · [量測 JSON](vf3/hoodie-01/asset-metrics.json)

```powershell
python content/assets/derive-hoodie-01.py --output-dir "$env:TEMP/viesma-hoodie02/one/assets" --evidence-dir "$env:TEMP/viesma-hoodie02/one/evidence"
python content/assets/derive-hoodie-01.py --output-dir "$env:TEMP/viesma-hoodie02/two/assets" --evidence-dir "$env:TEMP/viesma-hoodie02/two/evidence"
```

兩次隔離重建以 SHA-256 逐檔比較一致。Python 3.12.3、Pillow 10.3.0。開發 atlas 為 214 × 469、83,942 bytes，SHA-256 為 `977a77cafdcb61a312ea04bb8e72ac8825dd96e4455a335ee550e84a7ab38bb5`。三片共 12 個框，有擠邊與間距，來源至畫布依同一倍率。 [衍生器](../../content/assets/derive-hoodie-01.py) · [實際 metadata](../../content/assets/experimental-hoodie-01.json) · [授權與署名](../../content/assets/provenance/beginner-character.md#vf34b2-hoodie-01)

### 解析、校正與離屏合成

衣身 sprite 登錄 `poseClothing`，由現有外觀 catalog 以 `hoodie-01` 取得一個含三片的外觀。驗證器檢查 poseVersion 2、四幀同索引、三片完整、圖框、offset 及校正範圍。三片來源都準備完成才呈現。保持原先的 `farArm → farSleeve`、衣身位於遠袖之前，且 `nearArm → nearSleeve` 位於衣身之前，最後由頭、臉及前髮完成遮擋。 [登錄解析](../../apps/client/tools/asset-manifest.ts#L466) · [預覽控制](../../apps/client/src/playground/character-preview-controls.tsx)

每片相對校正中心 (191, 229) 使用同樣的位移與等比縮放。衣物 atlas 在 1x 離屏群組中用最近鄰取樣，已合成的角色群組才做線性取樣以避免裁片邊界獨立取樣形成光暈。快取範圍隨已驗證的服裝範圍與校正擴展，頭臉仍用原路徑。根節點的位置、高度及水平鏡射在 dirty check 之前設定。只要 frame、layer 資料、校正、排序和 atlas revision 保持一致，會跳過離屏更新。分層姿勢固定以 `idle` 為查詢鍵，避免相同中性幀因遊戲狀態名變動而失效。 [Renderer](../../apps/client/src/rendering/assets/paper-doll-view.ts) · [取幀與中性回退](../../apps/client/src/rendering/assets/sprite-views.ts)

在 Chromium 159.0.8154.6／PixiJS 8.23.0、Intel Iris Xe／ANGLE D3D11，透過實際 WebGL2 `drawElements` 與 framebuffer 綁定及群組的 `updateCacheTexture` 雙重計數。固定 F2 的 60 個 RAF 每次變更 X、Y、外層倍率或鏡射，測得 **0 次快取失效、0 次離屏 draw**。單獨切換幀、整組校正、隱藏及顯示服裝各觸發 **1 次失效與 1 次離屏 draw**。中性校正和 (2.5, −3, 1.08) 校正兩組的實際左右鏡射各為 **0 個 RGBA 差異**。相機運動走父節點 transform 路徑，測試以外層座標及倍率變更覆蓋該路徑。 [dirty check](../../apps/client/src/rendering/assets/paper-doll-view.ts#L85) · [更新點](../../apps/client/src/rendering/assets/paper-doll-view.ts#L226) · [WebGL 數據](vf3/hoodie-01/hoodie-gpu.json) · [鏡射](vf3/hoodie-01/mirror-game.png)

### 遊戲內合成與效能

![實際 Pixi 合成的 Hoodie 01 四幀](vf3/hoodie-01/idle-game.png)

實際開發場景覆蓋呼吸、左右轉向、Run／Jump／Fall／Attack 的中性幀、服裝顯隱、Hair／Face 切換、校正／重置／Clipboard JSON，以及服裝圖集請求失敗。肩下保留衣身與兩袖輪廓，袖口下露出兩掌，下擺覆蓋骨盆和腿根上緣。版型細節留待手動校正時確認，尤其是前髮與近側衣領交界，以及帽兜在核定順序下的可見量。 [角色放大](vf3/hoodie-01/enlarged-game.png) · [袖口、衣領及下擺](vf3/hoodie-01/detail-game.png) · [桌面畫面](vf3/hoodie-01/hoodie-desktop.png) · [狀態軌跡](vf3/hoodie-01/hoodie-states.json)

Forest Entrance 同房兩角色，只有本機穿 Hoodie，遠端維持各自預設。場景 1440 × 1000，畫布 1118 × 628，DPR 1，兩次均約 2.51 秒／151 個 RAF。每畫布 Hoodie 圖集請求、bitmap 與 GPU source 各一。RGBA8 估算增加 0.38 MiB 共享 atlas，既有兩個 256 × 512 離屏目標合計仍為 1.00 MiB。卸載後 bitmap、GPU atlas 及離屏目標均歸零。手機橫向 667 × 375、DPR 2 的瀏覽器觸控模擬涵蓋移動、Village 進 Forest Entrance、跳躍與釋放，轉場沿用同一 atlas 請求。 [同房截圖](vf3/hoodie-01/hoodie-multiplayer.png) · [手機截圖](vf3/hoodie-01/hoodie-mobile.png) · [效能原始樣本](vf3/hoodie-01/modular-room-performance.json)

| 同房兩人             | 場景 bitmap／GPU atlas | draw calls／RAF | RAF p50／p95／p99 ms |
| -------------------- | ---------------------: | --------------: | -------------------- |
| 六片、None           |                 13／13 |           1.093 | 16.6／16.7／17.2     |
| 六片、本機 Hoodie 01 |                 14／14 |           1.086 | 16.6／16.8／17.0     |

### 修改範圍

以本階段開始的 working tree 為基準，16 個程式、工具與測試檔共 +785／−105 行。產出另含新的 manifest、atlas、來源說明、規格與證據。SHA-256 核對原始 Hoodie、已驗收 Base Body／Idle、六片素體圖集、原開發 manifest、既有五官髮型校正及正式 roadmap。

| 檔案                                                                                              |    +／− |
| ------------------------------------------------------------------------------------------------- | ------: |
| [character-preview-controls.tsx](../../apps/client/src/playground/character-preview-controls.tsx) |  42／11 |
| [atlas-scope.ts](../../apps/client/src/rendering/assets/atlas-scope.ts)                           |    2／1 |
| [catalog.ts](../../apps/client/src/rendering/assets/catalog.ts)                                   |   19／8 |
| [character-appearance.ts](../../apps/client/src/rendering/assets/character-appearance.ts)         |    5／4 |
| [paper-doll-view.ts](../../apps/client/src/rendering/assets/paper-doll-view.ts)                   |   47／7 |
| [sprite-views.ts](../../apps/client/src/rendering/assets/sprite-views.ts)                         |   15／5 |
| [character-preview.ts](../../apps/client/src/rendering/character-preview.ts)                      |    5／3 |
| [world-renderer.ts](../../apps/client/src/rendering/world-renderer.ts)                            |    3／1 |
| [asset-manifest.ts](../../apps/client/tools/asset-manifest.ts)                                    | 118／45 |
| [asset-project.ts](../../apps/client/tools/asset-project.ts)                                      |    3／2 |
| [derive-hoodie-01.py](../../content/assets/derive-hoodie-01.py)                                   |  235／0 |
| [asset-manifest.test.mjs](../../apps/client/test/asset-manifest.test.mjs)                         |   23／0 |
| [asset-rendering.test.mjs](../../apps/client/test/asset-rendering.test.mjs)                       |   58／0 |
| [modular-body-browser.mjs](../../apps/client/test/modular-body-browser.mjs)                       |   63／6 |
| [角色預覽視覺測試](../../tests/visual/character-preview.spec.mjs)                                 | 143／11 |
| [正式資產 smoke](../../tests/smoke/assets.spec.mjs)                                               |    4／1 |

### 回歸驗證

Windows 11 build 26200、Node.js 24.22.3、pnpm 11.19.0、Vitest 5.1.1、Playwright 1.65.1。沿用隔離的 Node ZIP 路徑。首輪測試發現 Pixi bounds 物件的 `equals` 無法在執行時使用，修正為逐欄比較座標與尺寸，保留相同快取範圍語意，再重跑聚焦與完整測試。

| 指令                                                                                                      | 結果                                                                                                        |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs` | 48／48。包含同幀引用、三片缺件、整組偏移、鏡射、快取失效及雙 view 共用 atlas。                              |
| `pnpm run test`                                                                                           | 42 檔、644／644。                                                                                           |
| Hoodie 01 與同房資源的 5 項 Playwright 聚焦案例                                                           | D3D11 硬體模式，port 4492，5／5。                                                                           |
| `pnpm exec playwright test --config playwright.parallax.config.mjs`                                       | D3D11 硬體模式，port 4493，26／26（3.7 分鐘）。                                                             |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check`                                            | 通過。Lint 內含 8 個套件的依賴邊界與循環檢查。Markdown 新章節另做 Prettier API 檢查，VF3 既有歷史段落保留。 |
| `pnpm run validate:assets`                                                                                | 通過，46 個 sprite、5 張實驗視差圖。                                                                        |
| `pnpm run build`                                                                                          | 通過。正式產物只有原有 3 張 atlas 及署名。Vite 仍有 500 kB chunk 提示。                                     |
| `pnpm exec playwright test tests/smoke/assets.spec.mjs --workers=1`                                       | 2／2，`VIESMA_SERVER_PORT=25683`，涵蓋正式素材邊界與遊戲回退。                                              |
| `git diff --check`、工作前快照、SHA-256                                                                   | 通過。核對原稿及已驗收 PNG、既有校正、工作樹無關內容與 roadmap。                                            |

聚焦 Playwright 使用相同設定檔及 `-g 'Hoodie 01|measures original and modular Paper Dolls'`。
