# VF.Staff.1 · Staff Asset Pipeline & Pose Calibration

## Repository audit

本任務依賴 VF.3 的 Beginner 80 WU 定標與六片 Paper Doll，以及 VF.4.1／VF.4.2 的共用掛載、裁切圖框、預覽和圖集資源生命週期。Staff Cast 在既有 `/?character=1` 開發預覽執行。現有 Idle、Windup F0 和 One-hand Slash 02 保留各自的圖集與校正。 [動畫契約](../PAPER_DOLL_ANIMATION_CONTRACT.md) · [VF.4 證據](VF4.md)

素材位於 `art/production/beginner/attack/staff-cast-01/` 和單數的 `art/production/beginner/weapon/thorn-staff-01/`。長杖母稿為 2172 × 724 RGBA，連通輪廓為 2052 × 454 px。Pixelorama 1.2.4 PXO 8 提供 3 FPS、三格 duration multiplier 1 和六片可見人體，另有透明輔助圖層。三格原始 offset、cel 尺寸和來源 SHA-256 均有紀錄。 [素材稽核](vf-staff-1/asset-audit.json)

以 PXO 的 `head → farArm → farLeg → nearLeg → torso → nearArm` 及原始 offset 重組後，和 1152 × 384 的 `swing.png` 比對結果如下。兩份來源均保留。預覽預設使用 PXO 六片，也可切換至原始 PNG 檢查差異。

| 幀 | RGBA 相異 | Alpha 相異 | 任一通道差超過 2 | 差超過 2 的邊界（右、下排除） |
| --- | ---: | ---: | ---: | --- |
| F0 Windup | 219 | 75 | 40 | (220, 176)–(279, 209) |
| F1 Release | 537 | 225 | 282 | (160, 209)–(223, 274) |
| F2 Recovery | 174 | 0 | 0 | — |

F0／F1 的最大 Alpha 差分別為 62／255。F1 有 107 個像素的通道差超過 128，集中在 X 210–222、Y 209–237。核對時保留原始輸出的差異，來源檔雜湊或差異計數變動時，衍生會要求重新稽核。 [PXO 和 PNG 比對圖](vf-staff-1/pxo-png-comparison.png)

## 衍生與掛載

- 由握柄內像素取得 Alpha ≥ 4 的連通主體，填補輪廓內部並保留三像素邊帶。只清理外圍 Alpha 1、2、3 的 16,446 個殘點。裁切範圍為 (56, 114)–(2114, 573)，等比縮放倍率為 0.1559454191，讓 2052 px 有效長度對應 320 logical px／100 WU。最終透明 texture 為 321 × 72 px，圖集加雙側 2 px padding 後為 325 × 76。 [Alpha、尺寸與來源座標](vf-staff-1/asset-audit.json)
- 使用同一來源取樣窗比較 Nearest、Bicubic 和 Lanczos。Bicubic 保留杖身長線、握柄纏繞與頭部輪廓的連續性，並維持既有角色圖集的線性取樣。來源座標的握柄中心 (1273, 380) 與寶珠中心 (1835, 369) 使用同一裁切與縮放換算到貼圖。 [取樣比較](vf-staff-1/staff-derivation.png) · [武器與姿勢登錄](../../content/assets/experimental-staff-cast-01.json)
- 角色沿用 (192, 320) 腳底原點、Left 原生方向和每 logical px 0.3125 WU。Paper Doll 將握柄 pivot 對齊當幀的 `mainHand`，同一 Sprite 矩陣換算杖底、寶珠與輪廓，再套用腳底位移、等比縮放和左右鏡射。武器使用獨立於素體離屏合成的既有 `weaponBack`／`weaponFront` slot，六片素體合成在三格共用的範圍內。 [渲染與圖層契約](../PAPER_DOLL_ANIMATION_CONTRACT.md)

## 初版校正方式

開啟 `/?character=1` 的「角色預覽」，將「角色素材」選為 **Paper Doll**，再於「姿勢」選 **Staff Cast Preview**。可用 **Staff Frame** 停在指定格，或播放 PXO 的 3 FPS 原始時序。另一組 30 FPS、4／3／7 ticks 只供視覺比較。

數字欄位以 Enter 或離開欄位套用。Staff Length、Grip 和 Cast Origin 共用於三格，Hand、Rotation 與 Draw Slot 依格保存。金色為握柄、橘色為寶珠、薄荷色為原生軸、淺藍為素體可見邊界、白色為腳底基準。當旋轉後 Alpha ≥ 16 的輪廓低於腳底基準時，預覽以紅線和 WU 數值提示。此基準跟隨角色腳底，供美術校正使用。

「複製 Staff 校正 JSON」匯出三格校正與共用參數。將匯出內容存入 [校正 JSON](../../content/assets/staff-cast-01-calibration.json) 後，可由同一離線指令更新登錄。不論播放或單幀，校正均在本機角色預覽生效。

```powershell
python content/assets/derive-staff-cast-01.py
python -B -m unittest discover -s content/assets -p 'test_staff_cast.py'
pnpm run validate:assets
pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/staff-cast.spec.mjs
```

## 初版雙向截圖

三格以 100 WU 及初始候選角度在 Village 擷取，圖面使用瀏覽器原始截圖的 2× 局部放大。六張畫面的輪廓皆高於腳底基準。F1 的前方 slot 讓杖身跨過手臂和身體，F2 的後方 slot 讓部分杖頭被素體覆蓋，兩處保留供人工校正。 [Facing Left](vf-staff-1/facing-left.png) · [Facing Right](vf-staff-1/facing-right.png) · [逐幀世界座標](vf-staff-1/browser-diagnostics.json)

![Staff Cast 三格面向左側](vf-staff-1/facing-left.png)

![Staff Cast 三格面向右側](vf-staff-1/facing-right.png)

## 本機驗證

2026-11-30。環境為 Windows 11 build 26200、Node.js 24.22.3、pnpm 11.19.0、Python 3.12.3、Pillow 10.3.0、Vite 8.3.8、PixiJS 8.23.0、Playwright 1.65.1。

| 指令／範圍 | 結果 |
| --- | --- |
| `python -B -m unittest discover -s content/assets -p 'test_staff_cast.py'` | 2 項通過。另建獨立目錄重跑生成，與工作區圖集、登錄和素材診斷逐 byte 一致。三份來源重跑前後 SHA-256 一致。圖集解包後，18 個人體 cel 的可見 RGBA、位置與重組結果均吻合 PXO，PNG 比較格也逐 byte 吻合原匯出。 |
| `pnpm run validate:assets` | 通過，開發 catalog 有 102 個 sprite，包括新的姿勢與長杖。 |
| `pnpm test` | 42 個 Vitest 檔案、650 項通過。包括 staff manifest 驗證，以及 sword、Idle 和 Paper Doll 渲染測試。 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run build` | 全部通過。正式建置包含既有的大 chunk 提示。 |

桌面瀏覽器以 Chromium WebGL／SwiftShader、1440 × 1000 viewport、DPR 1 執行。六個幀／朝向樣本確認握柄、寶珠、同一 texture 及鏡射軸。將全域長度改為 125 WU 後三格均量得 125 WU。把 F0 改為 −90° 且手位 Y=300 時觸發地面警示。F2 與隱藏武器的對照在 384 px 角色畫布右側有 22 個實際變色像素。原生時序與 4／3／7 均正確切幀。經 15 次循環，姿勢與長杖各請求一次，各持一份 bitmap 和 WebGL texture。場景卸載後監測的資源歸零。 [原始瀏覽器資料](vf-staff-1/browser-diagnostics.json)

瀏覽器複驗涵蓋 Staff Cast 的桌面鍵盤校正與 844 × 390 橫向觸控模擬，以及既有 One-hand Slash 02、Windup F0、Training Sword Idle、Animated Base Body 和 Paper Doll。Windup F0 的 SwiftShader 初次擷取在畫布右上圓角有 3 個像素差 3 色階。比對截圖隱藏控制面板及圓角裁切後通過原有 2 色階門檻。

本機驗證完成，保留三幀人工持姿、Grip／Cast Origin 與遮擋視覺驗收。手機操作使用 Chromium 模擬，尚待實機操作。

## 人工校正與持杖 Idle

依使用者提供的 [校正 JSON](../../content/assets/staff-cast-01-calibration.json) 套用 100 WU 長度與共用長杖錨點。

| 幀 | Hand X | Hand Y | 角度 | Slot |
| --- | ---: | ---: | ---: | --- |
| F0 Windup | 300 | 140 | −74° | `weaponBack` |
| F1 Release | 79 | 205 | −160° | `weaponBack` |
| F2 Recovery | 167 | 230 | −156° | `weaponBack` |

Staff Cast Preview 從持杖 Idle 開始。**Play Staff Cast** 依所選時序播放 F0、F1、F2 各一次，接回使用既有呼吸幀和腕掌位置的持杖 Idle。待機角度定為 −165°。**Staff Frame** 可在 Idle 與三個施法幀之間切換。

長杖固定在所有其他部位及外觀前方，最後由 `nearArm` 覆蓋。前後髮和五官跟隨施法幀的頭片，現有 Hoodie 和 Diagnostic Clothing 提供 Idle 專用圖層。Staff Body 的 PNG 選項保留原圖對照。

2026-11-30 本機複驗使用相同環境與 Chromium 159.0.8154.6。兩種時序均驗證完整播放一次、回到持杖 Idle、繼續呼吸及重播。實際圖層樹確認前髮與服裝快取均在長杖之前繪製，獨立近手臂在長杖之後繪製。F0 的杖尾低於腳底基準 0.89 WU，兩側均顯示警示並保留使用者校正。Idle、F1 與 F2 的低於腳底量為 0。F1 在 384 px 角色畫布左側有 89 個實際可見武器像素。15 次施法後仍共用同一武器紋理，卸載後監測資源歸零。 [逐格資料](vf-staff-1/calibrated-browser-diagnostics.json)

`pnpm test` 42 檔／651 項、素材重建的 2 項 Python 測試、`pnpm run validate:assets`、`pnpm run typecheck`、`pnpm run lint`、`pnpm run build` 及 5 項瀏覽器測試通過。瀏覽器包含桌面、橫向觸控模擬，以及 Windup F0、Training Sword、Paper Doll 的回歸。

[校正後 Facing Left](vf-staff-1/calibrated-facing-left.png) · [校正後 Facing Right](vf-staff-1/calibrated-facing-right.png)

## Idle 共用 F2 掛載

新版 [校正 JSON](../../content/assets/staff-cast-01-calibration.json) 將共用握柄調為 (234.785575, 41.481481) px。所有 Idle 呼吸幀使用 F2 的 Hand (167, 230) px 和 −156°。預覽內編輯 F2 時，Idle 直接取得新的掛載，素體繼續播放原有呼吸動畫。

100 WU 時，F0 的杖尾低於腳底基準 14.41 WU，Idle 與 F2 都是 2.81 WU，F1 為 0。兩個朝向顯示相同警示數值。

2026-11-30 以相同環境複驗，Chromium 桌面與橫向觸控共 2 項通過。桌面逐點比對 Idle 與 F2 的握柄、寶珠、杖底與軸端，驗證編輯 F2 後立即套用、施法返回 Idle 時位置一致，以及 Idle 呼吸繼續播放。F1 暫時調到 150 WU 時，有 110 個武器像素繪製在角色畫布左界之外。651 項 Vitest、2 項 Python 重建測試、素材驗證、lint、client typecheck 和 client build 通過。 [Idle 與 F2 雙向對照](vf-staff-1/idle-f2-comparison.png)
