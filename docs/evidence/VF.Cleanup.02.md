# VF.Cleanup.02 — Retire Superseded Visual Experiments

2026-11-30（Asia/Taipei）

## 1. Executive Summary

本機完成狀態為 **LOCAL_VERIFIED**。 G1 的重複證據已合併引用。G2 的離線 A／B／C 與 G3 的舊單格 Windup F0 已退出開發管線。Staff、Slash 02 與 Sword 保留。Staff 與 Slash 02 生成產物在提取前、提取後和最終檢查階段逐位元一致。G5 的七個工作圖與獨立參考圖仍在原路徑。

清理包含 81 個原位置移除及 1 個逐位元移動，另新增共用 Python 模組與本報告。舊素材、程式及專屬測試可從外部備份復原。已驗收過的 Staff 校正值與角色／長杖圖資保持原始摘要。

## 2. Original Git Baseline

- `main` HEAD 為 `8ff5459979bb5f49ffbbbf048ce60a014c69e03e`；未設定 upstream。本機 `origin/main` 指向同一 SHA，ahead／behind 為 0／0。
- 開工 `git status --porcelain=v1 -z --untracked-files=all` 為 32 tracked modifications + 335 untracked，含上輪新增報告。對照 [VF.Cleanup.01](VF.Cleanup.01.md) 的 366 inventory 路徑與原始 SHA 全數一致。
- 初始及最終 index 均為 422 entries，staged diff 為空，HEAD 相同。原先工作樹包含的其他變更不納入此次刪除。

## 3. External Backup Location

備份位置為 `C:/Users/88696/Documents/ViesmaArchives/VF.Cleanup.02-20261130-045737-209421`。根目錄的 `files/` 及 `worktree.zip` 各包含逐檔原始內容。原始路徑、SHA-256、大小在 `backup-manifest.json`。 `preflight.json` 提供原始 inventory ID、allowlists 與關鍵受保護檔案摘要。Git 紀錄為 `HEAD.txt`、`status.txt`／`status.z`、`index-stage.txt`／`index-stage.z`、`tracked-diff.patch` 與 `staged-diff.patch`。

## 4. Backup Verification

- 於 repo 外以唯一目錄建立，正式修改前完成 367 檔、43,974,602 B，涵蓋全部 tracked modifications 與非 ignored untracked 檔。備份原檔、ZIP 讀回及來源三方逐檔 SHA 一致，ZIP CRC 全數通過。
- `restore-probe/` 中實際解壓未追蹤的 `one-hand-slash-01/windup.png` 驗證原路徑及 SHA-256。ZIP SHA-256 為 `b23a23a76ed1d70a71ee19d984102c18d20224a28e385f07f00f0c896ecf0c20`，實際 ZIP 大小 39,701,698 B。未收集 ignored 的本機設定或憑證。
- `verification-workspace/` 等測試工作資料和 `worktree.zip` 的原始備份使用獨立路徑，測試重跑不覆寫 ZIP 或 `files/`。

## 5. Protected Staff SHA Comparison

| 保護路徑 | 清理前 SHA-256 | 清理後 |
| --- | --- | --- |
| `art/production/beginner/attack/staff-cast-01/swing.pxo` | a392871daa4f95227868372ddaf46ea39e690364071326e1caca9b49b7626e1d | 相同 |
| `art/production/beginner/attack/staff-cast-01/swing.png` | 5b40e306a8a7154446e4790fa094a4abad5e73d604db9d1a22d111577e7bebbf | 相同 |
| `art/production/beginner/weapon/thorn-staff-01/master.png` | 6fdd2d08072c84af321367881a0a57e38b7619e1dc7c8b2cd97c5d85c00efa1e | 相同 |
| `content/assets/staff-cast-01-calibration.json` | 6167a3d09db18fbd29dd664b286e0f2bcc28cd9458e438ab724340eb43cb0cf8 | 相同 |
| `content/assets/experimental-staff-cast-01.json` | 3b41b20d6f09f27d71c3ca8d6cfb859bda423f2ba8f7dc5cd4033b042e1f5aed | 相同 |
| `content/assets/images/beginner-staff-cast-01.png` | 09b20c661bfee9a8eaa96265c799ff6a08baff4dcc480b6d6177f14f0b5168cc | 相同 |
| `content/assets/images/thorn-staff-01.png` | 41a03db6d4b590ea9ae49a41f9ee5b47b904fdc0bead2c95827d133e6e19e50f | 相同 |
| `content/assets/provenance/staff-cast-01.md` | 1275ef736ed8571dd0d2f2251476fa746ca7e5bb5a33eaf8c9e54343c05b0467 | 相同 |

Staff 三格皆使用 `weaponBack`。Main Hand 為 F0 (300, 140)／−74°、F1 (79, 205)／−160°、F2 (167, 230)／−156°，Staff Idle 直接共用 F2。Grip (234.785575, 41.481481)、Cast Origin (277.426901, 39.766082)、Bottom (0.467836, 41.481481)，+X 原生軸，100 WU 固定長度。武器貼圖 321 × 72，atlas 325 × 76。384 × 384 畫布、(192,320) 腳底及 0.3125 WU／px 源自相同登錄。原始 10/10/10 ticks 與比較 4/3/7 ticks 繼續由既有設定處理。

## 6. G1 Execution Results

I341 的 VF4 GPU JSON 與 [VF3 指標](vf3/hoodie-01/hoodie-gpu.json) 共 1,631 B，逐位元相同。實測 SHA-256 為 `7d3d288755431eabec52f61920c27772bae2c9a00fd27c866307ca5ca86bd4c9`。附件與上輪歷史報告額外多寫了一個 `f`，本輪以兩個現檔及上輪基線的實測 SHA 為準。VF4 量測說明保留，連結指向 VF3。Playwright 既有同名輸出仍寫到測試結果目錄。

## 7. G2 Execution Results

<a id="g2-retire-windup-abc-prototype"></a>

依 I072–I130、I191、I219 移出 61 個原始路徑。用 [對照板](vf4/windup-prototype/comparison.png) 保存原始 A／B／C 比較，原畫面 bytes 完全相同。其餘 ORA、分層 PNG、作畫 manifest、診斷、生成器、參數、專屬測試和原始連結均可從備份取得。VF4 保留姿勢取捨、B Standard 選擇理由、關節／手部觀察及當時測試結果。專屬 generator 與五個案例退出 toolchain/discovery，保留共用作畫輸出與測試。G2 gate 的 production sheet unittest 6／6，validator 102 個 sprites。

## 8. G3 Shared Helper Extraction

`character_pose_common.py` 提取實際使用的 pose／texture 函數。Staff 直接匯入 `pack_pose_row`、`png`、`json_bytes`、`point`、`require`。Slash 另使用 `load_reference`、`isolate_source`、`normalize`、`alpha_at_least`、`appearance_and_weapon`、`panels`、`composite`、姿勢常數及共用 `SHEET`。行為閉包包括 `polygon`、`bearing`、`layer_pixels`、`contact`、`affine`、既有 `derive-beginner-production.py` helpers 及 `derive-modular-beginner.py` 的 `extrude`。只有 Slash 以自身 pose 資料和劍圖集進行 normalize／fit。

保留相對來源根、圖層插入順序、trim、擠邊、繪製順序與 PNG／JSON 編碼。只取有效呼叫分支，略去舊 F0 專用描線常數、命令、輸出摘要、診斷和單格裁切分支。Phase A 在 F0 路徑仍存在時通過重建等值檢查及 Staff 2／2、Slash 3／3 原有 Python 測試。

## 9. G3 Legacy Entry Retirement

<a id="g3-legacy-entry-retirement"></a>

Phase A 通過後移出 I057–I071、I177、I190、I198、I205、I218 共 20 個原始路徑。移除單格選單、catalog 登錄、Vite 監看輸入、單格專屬校正及渲染選路、舊測試與格式排除。作者與 SHA 保留在 [provenance](../../content/assets/provenance/beginner-windup-f0.md)，歷史資料保留在 [試貼驗證](VF4.md#vf42a-f0-windup-asset-fitting) 與原 evidence 目錄 12 檔。主動的作畫指南已指向目前 Slash 02 的入口。

## 10. G4 Preservation Verification

三張 Slash 02 原畫、劍原稿、poses／校正、已登錄圖集與掛載資料和所有現有 Slash timing/gameplay tests 均保留。4/3/7 與 `attackFrameAt` 未變，Slash 仍有 Windup、Strike、Recovery。 `remote-presentation`、`combat-presentation`、多人 runtime、正式 simulation、protocol、inventory、reward 及 persistence 原檔摘要未變。正式 asset manifest 登錄的 3 張 PNG 原檔、發行的 3 張 PNG 及 1 份署名在外部建置與開工時既有 dist 逐位元相同。

## 11. G5 Conditional Status

Repo 未找到七張工作圖的有效登錄、生成器或測試讀取。現行 `swing.pxo` 的 `reference_images` 為空，ZIP 無 reference entries。工前工後的替代圖尺寸、解碼 RGBA 均相同。手工匯入依賴仍待美術確認。七份工作圖和原有 `reference.png` 都保留。

| Pixelorama 工作圖 | 同尺寸、同 RGBA 替代圖 | Decoded RGBA SHA-256 |
| --- | --- | --- |
| `art/production/beginner/pixelorama-template/farArm.png` | `art/production/beginner/character/layers/farArm.png` | e8f9c22a5ffed1370bbee10c0b4bc359732770259836c0eb48d37f6ddf845339 |
| `art/production/beginner/pixelorama-template/farLeg.png` | `art/production/beginner/character/layers/farLeg.png` | 0b5161a73585c80117cc8cfd43597de65cb1cc9ff7ac608c5eb8a7ac57f210b6 |
| `art/production/beginner/pixelorama-template/head.png` | `art/production/beginner/character/layers/head.png` | d0cc74e3df032ab07c9199bdbd8a887ea655869cb38ef3c5e58d58ae9ae904a4 |
| `art/production/beginner/pixelorama-template/nearArm.png` | `art/production/beginner/character/layers/nearArm.png` | bbc1abb22e4f2c7d92234120fdcc8a9cee4527aad3a3d555055ea5e6580ce0ff |
| `art/production/beginner/pixelorama-template/nearLeg.png` | `art/production/beginner/character/layers/nearLeg.png` | b2869dcbd9a988fae29c39e988e200eaba629ae89b619b291f644104d2388359 |
| `art/production/beginner/pixelorama-template/neutral-composite.png` | `art/production/beginner/character/recomposed.png` | 094f88a1e099c902c6a841bcbad9a10e7bdd7de1e14a38d75d2ea346fe9ee7d2 |
| `art/production/beginner/pixelorama-template/torso.png` | `art/production/beginner/character/layers/torso.png` | 139be92af188f0faf7a1c528967c940ba1d8654ca519c3ba1df24481d01cb5fb |

## 12. Exact Removed File List

表內是已退出原位置的 82 個 inventory path，包含一筆移動。每筆原始內容皆在備份 `files/<表列原路徑>`，ZIP 使用相同相對路徑。

| 群組 | Inventory | 原路徑 | 實際處置 | Bytes | 備份 SHA-256 |
| --- | --- | --- | --- | --- | --- |
| G1 | I341 | `docs/evidence/vf4/training-sword-01/hoodie-gpu.json` | 原位置移除 | 1,631 | 7d3d288755431eabec52f61920c27772bae2c9a00fd27c866307ca5ca86bd4c9 |
| G2 | I072 | `art/production/beginner/attack/windup/a-compact/annotated.png` | 原位置移除 | 121,378 | e17d35cd5cad35bcf1345bb5c6467bd54f4349d84f6fd9329bdc7294f83c84f8 |
| G2 | I073 | `art/production/beginner/attack/windup/a-compact/attachments.png` | 原位置移除 | 16,848 | 5743107c82e648afba949d156a2bc719daa1c86e0e45ff6a7b85f6a455472af5 |
| G2 | I074 | `art/production/beginner/attack/windup/a-compact/clean.png` | 原位置移除 | 107,937 | aac296984edaf6c82f07204704a8021e9976ace3c52445c9119bc6d532d959ef |
| G2 | I075 | `art/production/beginner/attack/windup/a-compact/layers.ora` | 原位置移除 | 393,958 | 05a8ae2b8b6652ce6b80620f126023bfd054682527a04e3add1c61c13676af16 |
| G2 | I076 | `art/production/beginner/attack/windup/a-compact/layers/backHair.png` | 原位置移除 | 62,310 | af17ff0242708f86e1175db38456ee355284239078095c9ede77994c0abd9503 |
| G2 | I077 | `art/production/beginner/attack/windup/a-compact/layers/face.png` | 原位置移除 | 9,376 | 6cff9f8589bd7773f45aec8b4e4921bcd1d052ddb3335d95d7a19c5be96967e2 |
| G2 | I078 | `art/production/beginner/attack/windup/a-compact/layers/farArm.png` | 原位置移除 | 5,711 | 8acb34dc76f7d79eb9495ec859cce8620039b6c9e64ae06236c52b8dc2c32e8e |
| G2 | I079 | `art/production/beginner/attack/windup/a-compact/layers/farLeg.png` | 原位置移除 | 5,210 | ad9e752d1c010f4b0791a1960dd615ce9846d8eadb370d0bbb42fd915d0722b3 |
| G2 | I080 | `art/production/beginner/attack/windup/a-compact/layers/frontHair.png` | 原位置移除 | 58,872 | e01a7243e03035c6ecc49e467c14dfde3ccdca00267ac8f90c423642ae01b584 |
| G2 | I081 | `art/production/beginner/attack/windup/a-compact/layers/head.png` | 原位置移除 | 30,757 | fd7598f13bb84d8770674c7f7cf7c819252303aa62186a601dbdd7e86c000f5e |
| G2 | I082 | `art/production/beginner/attack/windup/a-compact/layers/nearArm.png` | 原位置移除 | 6,448 | a69cf1ce93f52fbcb6311d06b0b61e793dbf34d98cafe519c8b6e818a46b37e2 |
| G2 | I083 | `art/production/beginner/attack/windup/a-compact/layers/nearLeg.png` | 原位置移除 | 5,566 | a6fe809e46971bd858366ef83585423b8db7ae4afba21d5aa431f45ff08c67b7 |
| G2 | I084 | `art/production/beginner/attack/windup/a-compact/layers/torso.png` | 原位置移除 | 6,247 | 3e6aad66055882d8fbef600d4106a029dae305f5f668726a5cd7c9942044f7b9 |
| G2 | I085 | `art/production/beginner/attack/windup/a-compact/layers/weaponBack.png` | 原位置移除 | 26,876 | 9e74052a09f9116c70c96131725a86e80cbb22955f6d9b014939b0db23934b08 |
| G2 | I086 | `art/production/beginner/attack/windup/a-compact/mirrored-right.png` | 原位置移除 | 108,598 | aefa3a2d250a1749053d10d64c578aa7e19069499a76550540c00160c0c3c2f2 |
| G2 | I087 | `art/production/beginner/attack/windup/a-compact/redraw-areas.png` | 原位置移除 | 3,975 | f5bcba3d80222e40149703f51b57fc79ece4db2e211341e0dbbcbb8044572b57 |
| G2 | I088 | `art/production/beginner/attack/windup/a-compact/six-parts.png` | 原位置移除 | 67,478 | ee5bc02519a126a302581086e72eab3ef24ee5fd8a3657538055d01d1f68c6a8 |
| G2 | I089 | `art/production/beginner/attack/windup/b-standard/annotated.png` | 原位置移除 | 121,297 | c8d238e06c458e052889f02b7072d066689699c28d9bcf6718efcad7a00e7e0a |
| G2 | I090 | `art/production/beginner/attack/windup/b-standard/attachments.png` | 原位置移除 | 16,304 | 7c313d5888c3627c9e57fe5ca21b1b5dc92f39cd85b4c2b94e7ff34f09e77c2f |
| G2 | I091 | `art/production/beginner/attack/windup/b-standard/clean.png` | 原位置移除 | 108,367 | 99a66f2d3ddede65a3e73dacce82a2a5ce5f3597f7becff30dfd8df629271b20 |
| G2 | I092 | `art/production/beginner/attack/windup/b-standard/layers.ora` | 原位置移除 | 394,565 | b42e64cce6e6f11416fbf898333e4a75ca0125f95477ebf16e7712fec3cf7473 |
| G2 | I093 | `art/production/beginner/attack/windup/b-standard/layers/backHair.png` | 原位置移除 | 62,314 | 4fac13d3e1e37a04246c5d10f5e63e2e4d104aeb1bffa5dcdbe3a6def22e3a4e |
| G2 | I094 | `art/production/beginner/attack/windup/b-standard/layers/face.png` | 原位置移除 | 9,377 | d296b930c95b6a13f7a0b94d1596b0c10d9f52998fd63b0df3541d1d0baf2962 |
| G2 | I095 | `art/production/beginner/attack/windup/b-standard/layers/farArm.png` | 原位置移除 | 5,834 | 4bcd0e3e1390f975d85a8ac43fe72b93d845311118cc4fff18c4a1a59da5d815 |
| G2 | I096 | `art/production/beginner/attack/windup/b-standard/layers/farLeg.png` | 原位置移除 | 5,361 | 858918ee51e02651814217d96dc888fc8a2579c108de44490ef7aae645f5fd26 |
| G2 | I097 | `art/production/beginner/attack/windup/b-standard/layers/frontHair.png` | 原位置移除 | 58,903 | cecdcf8688f4e542f437a001843c0c8b5d7f8b559838b10b77053d372c14277d |
| G2 | I098 | `art/production/beginner/attack/windup/b-standard/layers/head.png` | 原位置移除 | 30,761 | 806bdf968489f34d63bb8a17e569cba9d1a3e1ed22a26375505862d3e5d928ca |
| G2 | I099 | `art/production/beginner/attack/windup/b-standard/layers/nearArm.png` | 原位置移除 | 6,755 | 3d191b7c2a909a884b0afefca3e3f36df8bd6304206c6adef012b6dbdb737419 |
| G2 | I100 | `art/production/beginner/attack/windup/b-standard/layers/nearLeg.png` | 原位置移除 | 5,225 | f656a0eec98a6d8d0ee4a521b226d2c18470d0bbf0abd13ede63a6f7c420087b |
| G2 | I101 | `art/production/beginner/attack/windup/b-standard/layers/torso.png` | 原位置移除 | 6,452 | 95c0a0e7d3f66ee31349905614d3900a32de045d295f0a6580a39aa7c6313b1a |
| G2 | I102 | `art/production/beginner/attack/windup/b-standard/layers/weaponBack.png` | 原位置移除 | 26,924 | 5b7de2607a27d03069e7efa377a9fdb5195db14aac74a2392c67ff2c40e4397b |
| G2 | I103 | `art/production/beginner/attack/windup/b-standard/mirrored-right.png` | 原位置移除 | 109,178 | 77874481b0562898389fb3b0d647f3ac5ede9b28fca669c3a53a6472f026d3dc |
| G2 | I104 | `art/production/beginner/attack/windup/b-standard/redraw-areas.png` | 原位置移除 | 4,018 | 8fec67ba2524caaa9de78462b2c012b38f32876f92be079472f9ad77a4f6bcd5 |
| G2 | I105 | `art/production/beginner/attack/windup/b-standard/six-parts.png` | 原位置移除 | 67,458 | f816969eefe537dafd29a81341e45c5908580f018332425c4f0eb9372670c4c3 |
| G2 | I106 | `art/production/beginner/attack/windup/c-heavy/annotated.png` | 原位置移除 | 121,812 | 68a9f48494172c8aa2048b86171d49fe57cc19385de38a1c43a4bac23a5e5a6c |
| G2 | I107 | `art/production/beginner/attack/windup/c-heavy/attachments.png` | 原位置移除 | 16,276 | 4803df7a3dc50f8b020e15d4b92371af87f6a66a02f6e6cd8227f328966def53 |
| G2 | I108 | `art/production/beginner/attack/windup/c-heavy/clean.png` | 原位置移除 | 109,110 | 1ea1e4a016b30edf456925c5e5f526908b1b84701a5a2cfb96eadc37708dbb1d |
| G2 | I109 | `art/production/beginner/attack/windup/c-heavy/layers.ora` | 原位置移除 | 395,460 | 0ee3a359ae7f563572a72612ba0498d67e24672d5dc41151276937d772f199fd |
| G2 | I110 | `art/production/beginner/attack/windup/c-heavy/layers/backHair.png` | 原位置移除 | 62,313 | 3ce1f4fd6dd5155ad1ad4799eb08a9ba9bb4fc2cdc6397b37474b94614e8d6c6 |
| G2 | I111 | `art/production/beginner/attack/windup/c-heavy/layers/face.png` | 原位置移除 | 9,376 | 46bb515bc954657c62c37f9b67e8cc54f35842081ddb75f2ee7c82bf3aff041f |
| G2 | I112 | `art/production/beginner/attack/windup/c-heavy/layers/farArm.png` | 原位置移除 | 5,770 | 67e0bd61c5c7dc51d40a2714331c8022069c946d6e9f501b23370705b032d2dc |
| G2 | I113 | `art/production/beginner/attack/windup/c-heavy/layers/farLeg.png` | 原位置移除 | 5,407 | e51c2436893685af3587b665b33f4104340a9ff9bc972eecbf5893e1b93eee9b |
| G2 | I114 | `art/production/beginner/attack/windup/c-heavy/layers/frontHair.png` | 原位置移除 | 58,923 | 1f06b969ea026ba5a058e28363039afb34c63d28d660137e358c12327e76f763 |
| G2 | I115 | `art/production/beginner/attack/windup/c-heavy/layers/head.png` | 原位置移除 | 30,753 | 3923b48cb3bbdbee709e7ea32f1288305f8bc17c3621611dd4eaeb133151c45c |
| G2 | I116 | `art/production/beginner/attack/windup/c-heavy/layers/nearArm.png` | 原位置移除 | 6,823 | 59469f3d035c873346a9cf26b82684a99bfa2c18825bea763ff82617aaacb32f |
| G2 | I117 | `art/production/beginner/attack/windup/c-heavy/layers/nearLeg.png` | 原位置移除 | 5,091 | e19c1405c057d8b395df496661b9d3e2c90cef06fdfe2cc882d39670d99be773 |
| G2 | I118 | `art/production/beginner/attack/windup/c-heavy/layers/torso.png` | 原位置移除 | 6,623 | b85ab75ed5f6f951e1565d5bd3e5232dbc204387b4a0b80b2e023faba16a6ba6 |
| G2 | I119 | `art/production/beginner/attack/windup/c-heavy/layers/weaponBack.png` | 原位置移除 | 26,671 | 84eacad0e9a3b9a2017029049e031edae97e1689f2638f4d77ecd41b4223a6f4 |
| G2 | I120 | `art/production/beginner/attack/windup/c-heavy/mirrored-right.png` | 原位置移除 | 110,485 | d0a5f6f9355a377c038f03115b9ae69eafa90cc56c1c77fc75ea1290641139d2 |
| G2 | I121 | `art/production/beginner/attack/windup/c-heavy/redraw-areas.png` | 原位置移除 | 3,954 | bbff1a826485f1ed87482099431246e4859ec0a69b48a2ff4d1f6030e5720927 |
| G2 | I122 | `art/production/beginner/attack/windup/c-heavy/six-parts.png` | 原位置移除 | 67,105 | 9072ad802198983cc8a3f61861d35a2eed513058a153a8f59133bfd239557afd |
| G2 | I123 | `art/production/beginner/attack/windup/comparison.png` | 移至證據目錄 | 430,670 | ee4c36d38ea138a0090f6b69760c02f02a86a65d841120aa0d5e04cc74580e05 |
| G2 | I124 | `art/production/beginner/attack/windup/draw-order.png` | 原位置移除 | 109,114 | 9f7e64e9b7a79016ddda673511cb9d59ca5731b17de40637b7d551541a34de39 |
| G2 | I125 | `art/production/beginner/attack/windup/game-scale.png` | 原位置移除 | 121,055 | 5f39f34626b2cb7b318f10499aacd419792b2e241ebe05626989f3ba17af60bb |
| G2 | I126 | `art/production/beginner/attack/windup/grip-detail.png` | 原位置移除 | 36,323 | 16cda7ffd6e5a77a722d97cf3b6b62a8e0fb2c6e13e4cdb247d808869f4a3870 |
| G2 | I127 | `art/production/beginner/attack/windup/joint-detail.png` | 原位置移除 | 101,856 | 5159614d050e63b61c243c68a0f814d8be556982794702eeb852ae44f5aa0cfa |
| G2 | I128 | `art/production/beginner/attack/windup/manifest.json` | 原位置移除 | 39,832 | e7414ea61cefe355790cd3073e4b0b99de55724145fd677bec277626ac656013 |
| G2 | I129 | `art/production/beginner/attack/windup/mirrored.png` | 原位置移除 | 630,053 | ad48a04cd28dd9f59803bfbc14d7ae4c9b37af4110f9841845b5f7922043c781 |
| G2 | I130 | `art/production/beginner/attack/windup/neutral.png` | 原位置移除 | 107,722 | 7f49623d37e533036a9838b70a66d2d3656dd7c2bf8d1558f856c30982d9c771 |
| G2 | I191 | `content/assets/derive-windup-prototype.py` | 原位置移除 | 26,405 | 1566b2a6767ab58d3ef57052ebedde13bd096e246c4d981c6fc2f4728fbfb06a |
| G2 | I219 | `content/assets/test_windup_prototype.py` | 原位置移除 | 8,398 | ee85fb502eb05384bc98db196302789c73ea8f859b3b1a1f1fe1e80a89e3a2be |
| G3 | I057 | `art/production/beginner/attack/windup-f0/equipped.png` | 原位置移除 | 107,880 | 1e79607edeb83187f04a5d44c365e2fec7a9dbdc60b8067e2fd6bfb6ddc71d08 |
| G3 | I058 | `art/production/beginner/attack/windup-f0/guide_anchors.png` | 原位置移除 | 7,560 | ab6950f19e81802967b14d203a0ec8ef862fe4fede078d5e478c141b44a3a5bd |
| G3 | I059 | `art/production/beginner/attack/windup-f0/guide_grid.png` | 原位置移除 | 1,509 | e73314b6dc3d4d9a1133ff9774b20aae64aada82240f040f1f2f859ca9f2423a |
| G3 | I060 | `art/production/beginner/attack/windup-f0/guide_origin.png` | 原位置移除 | 1,843 | 689dd53576c5e890fdfd2b5a2dd0e46595ed8b22a6aa883e5708c56f08fd6f8c |
| G3 | I061 | `art/production/beginner/attack/windup-f0/layers.ora` | 原位置移除 | 439,370 | 459cb64365e093dea66f918170f62dd821a4c15847cbf5aace72460b738ffd01 |
| G3 | I062 | `art/production/beginner/attack/windup-f0/layers/farArm.png` | 原位置移除 | 4,239 | 7c063493f5e10efa38ead71ab59c1e443d4b98f830e1ec0bb2d1a41aaffda998 |
| G3 | I063 | `art/production/beginner/attack/windup-f0/layers/farLeg.png` | 原位置移除 | 4,582 | b3dff1419e15db8a4a5ae5f53b902060a040a366c3f4afaed7eb9423d2f39a15 |
| G3 | I064 | `art/production/beginner/attack/windup-f0/layers/head.png` | 原位置移除 | 30,326 | 4a0421b74ab9cafc4469ce4c5fde9ee47919e681fc36e6bd934cc321b1446d36 |
| G3 | I065 | `art/production/beginner/attack/windup-f0/layers/nearArm.png` | 原位置移除 | 6,757 | f474169cb12c5ad55e96832c2f108b4bfbb67d04137764b27a32de9676b21a0d |
| G3 | I066 | `art/production/beginner/attack/windup-f0/layers/nearLeg.png` | 原位置移除 | 5,178 | 2a6f2dff9454859648f9f9b87e0158db9c2e73d81e449a5efffba71ade4ee336 |
| G3 | I067 | `art/production/beginner/attack/windup-f0/layers/torso.png` | 原位置移除 | 4,614 | 962b8121a20dec664a5c16685c0597e6ae4f5b04c2ff7877cd6ddc5e8b687701 |
| G3 | I068 | `art/production/beginner/attack/windup-f0/manifest.json` | 原位置移除 | 14,996 | ff4ad46fee7adfb4f662a34ab37d58c743996eddbede02ff6cb80d5aa1a4bedc |
| G3 | I069 | `art/production/beginner/attack/windup-f0/normalized.png` | 原位置移除 | 48,075 | 1676a3ae1c99376aaa09260d6cd73510d3557ddc7e17bbd00f9c72ccfbcded12 |
| G3 | I070 | `art/production/beginner/attack/windup-f0/recomposed.png` | 原位置移除 | 48,075 | 1676a3ae1c99376aaa09260d6cd73510d3557ddc7e17bbd00f9c72ccfbcded12 |
| G3 | I071 | `art/production/beginner/attack/windup-f0/source-normalized.png` | 原位置移除 | 48,330 | 61bfe4a267b0178a59f6edca2edbf41dcf5abb5fa08bbfd742c29da0e2e8478f |
| G3 | I177 | `art/source/characters/beginner/attack/one-hand-slash-01/windup.png` | 原位置移除 | 383,522 | c3ef7deff4e0bbe619d5a29e90c4b3030f60771d417168dc7efdbbde47abe983 |
| G3 | I190 | `content/assets/derive-windup-f0.py` | 原位置移除 | 28,422 | e5525a1d512b2a4f664fea66137a8bbc7ca25517066a7edccd5a4d5896a026e1 |
| G3 | I198 | `content/assets/experimental-windup-f0.json` | 原位置移除 | 7,833 | 3d325183064de8de48a3227ac016ae42c62c808f182ae5beae865661b3f18d62 |
| G3 | I205 | `content/assets/images/beginner-windup-f0.png` | 原位置移除 | 101,049 | 0bca6f1db294a5e59ee8fc722b612c0c78a6ef5f97f7300042f9f3e727d44c34 |
| G3 | I218 | `content/assets/test_windup_f0.py` | 原位置移除 | 5,905 | 5d79ab94d275d1ad7587a0d98facd4068cce0e81b31f56fcd5d59d7168f0bb27 |

## 13. Exact Archived File List

退役專屬封存為 §12 逐檔列出的 G1 I341、G2 I072–I130／I191／I219、G3 I057–I071／I177／I190／I198／I205／I218 共 82 檔。整體原始工作樹快照另外涵蓋 `backup-manifest.json` 中逐檔列出的 367 檔，含原報告與原有工作檔。

## 14. Exact Moved File List

- `art/production/beginner/attack/windup/comparison.png` → [comparison.png](vf4/windup-prototype/comparison.png)。SHA-256 `ee4c36d38ea138a0090f6b69760c02f02a86a65d841120aa0d5e04cc74580e05`，原內容複本仍在外部備份。

## 15. Exact Added File List

| 路徑 | 用途 |
| --- | --- |
| [character_pose_common.py](../../content/assets/character_pose_common.py) | Staff／Slash 共用姿勢素材工具 |
| [VF.Cleanup.02.md](VF.Cleanup.02.md) | 本稽核與實作驗收 |
| [comparison.png](vf4/windup-prototype/comparison.png) | 既有對照圖的搬移目的地 |

## 16. Modified Existing Files

原有 19 個路徑修改如下。未額外調整原 roadmap 或 accepted evidence 副本。

| 路徑 | Before bytes | After bytes |
| --- | --- | --- |
| `.prettierignore` | 387 | 237 |
| `apps/client/src/playground/character-preview-controls.tsx` | 36,417 | 35,927 |
| `apps/client/src/rendering/assets/catalog.ts` | 7,611 | 7,511 |
| `apps/client/src/rendering/assets/sprite-views.ts` | 26,029 | 25,479 |
| `apps/client/src/rendering/character-preview.ts` | 5,639 | 5,522 |
| `apps/client/src/rendering/world-renderer.ts` | 26,331 | 25,002 |
| `apps/client/test/asset-manifest.test.mjs` | 25,299 | 25,498 |
| `apps/client/test/asset-rendering.test.mjs` | 46,695 | 46,684 |
| `apps/client/tools/asset-manifest.ts` | 52,963 | 52,491 |
| `apps/client/tools/asset-project.ts` | 2,748 | 2,612 |
| `content/assets/derive-beginner-attack.py` | 11,456 | 11,230 |
| `content/assets/derive-staff-cast-01.py` | 15,388 | 15,248 |
| `content/assets/provenance/beginner-windup-f0.md` | 584 | 773 |
| `content/assets/test_beginner_attack.py` | 3,508 | 3,521 |
| `docs/PAPER_DOLL_ANIMATION_CONTRACT.md` | 39,844 | 39,625 |
| `docs/evidence/VF4.md` | 83,335 | 82,340 |
| `docs/paper-doll/beginner-production-sheet.md` | 8,107 | 6,709 |
| `tests/smoke/assets.spec.mjs` | 5,651 | 5,803 |
| `tests/visual/character-preview.spec.mjs` | 105,586 | 96,573 |

## 17. Removed Symbols and Code Branches

- `windupManifest`、`AssetCatalog.windupF0`、`WindupF0Preview` 及單格 manifest reader branch。共用比對與圖框驗證在 `BeginnerAttackPose`／`readBeginnerAttackFrame` 保留。
- `CharacterPreviewOptions.windupWeapon`、`windup-f0` 及單格 selector／label。原 `windupBody` 的有效語意成為 `attackBody`，`attack.weapon` 的逐幀校正保留。
- `useWindup`、`wasWindup`、`lastWindupWeapon`、`windupWeaponLayers`、`showingWindup`、`windupPreview` 與單格 lookups。Staff 的 nearArm／武器、texture cache、鏡射與腳底分支保留。
- 舊離線生成器的 `STUDIES`、專屬 `generate`、A／B／C 私有作畫流程。舊 F0 的 `TRACE_ORIGIN`、`HEAD_EDGE`、`PART_EDGES`、`LANDMARKS`、`HEAD_PLACEMENT`、`BLADE_BEARING`、`pack`、`build_evidence` 和專屬 `generate` 已退出 active toolchain。

## 18. Before / After Dependency Graph

```text
Before
Staff / Slash 02 -> run_path(derive-windup-f0.py) -> production helpers / modular extrude
F0 CLI + test -> original F0 art, stand-alone atlas and work sheets
F0 dev manifest -> validator / Vite watch -> catalog.windupF0 -> preview / rendering
A/B/C CLI + test -> production-sheet helpers + whole-tree snapshots

After
Staff / Slash 02 -> character_pose_common -> production helpers / modular extrude
Staff/Slash dev manifests -> validator / Vite watch -> Staff / Slash preview
G2/G3 historical files -> external backup; copy of A/B/C comparison -> VF4 evidence
```

靜態掃描涵蓋 Python import／run_path、Vite 監看與 manifest、client/tests 的 asset IDs／URL、Python discovery、.prettierignore 與 repo 文件路徑。依附舊檔的有效引用已移除，原稽核的歷史盤點與 provenance 路徑留存。包含新報告的相對文件連結另作存在性檢查。

## 19. Before / After File Counts

| 口徑 | Before | After | 差 |
| --- | ---: | ---: | ---: |
| Git 追蹤及非 ignored 的現有路徑 | 757 | 678 | −79 |
| 開始時存在、現在已無原路徑 | 82 | 0 | −82 |
| 新路徑（含移動目的地） | 0 | 3 | +3 |
| Git status changed files | 367 | 288 | −79 |
| tracked modifications | 32 | 32 | 0 |
| untracked | 335 | 256 | −79 |

本次移除路徑原均未追蹤。現有 index 無新增、索引刪除或 staged 項目。外部備份不列入工作樹計數。

## 20. Before / After Source LOC

| 口徑（UTF-8 splitlines） | Before | After | 差 |
| --- | --- | --- | --- |
| TS／TSX／CSS／Python／JS／MJS 程式與工具 | 23,370 | 22,621 | -749 |
| 同類副檔名的 tests 與 helpers | 21,707 | 21,271 | -436 |

## 21. Before / After Asset Size

PNG／ORA／PXO／GIF 等二進位素材與媒體證據由 **112,045,215 B** → **106,577,593 B**，淨減 5,467,622 B。所有退役原路徑含文字／metadata 合計 6,031,714 B，內含搬移圖。實際數值使用來源工作樹檔案大小，外部備份及實際磁碟分配另計。

## 22. Removed and Remaining Tests

| 範圍 | Before | After | 說明 |
| --- | ---: | ---: | --- |
| Vitest | 651／42 檔 | 651／42 檔 | 舊 F0 schema 案例改由 Slash 02 繼續檢查同一 reader 的 comparison、錨點、slot、重複圖框、順序與正式排除 |
| Python unittest | 20 | 11 | G2 退役 5 案，G3 退役 4 案。Staff 2、Slash 3、作畫模板 6 仍保護現役衍生管線 |
| Playwright visual discovery | 34 | 33 | 只移除舊 F0 預覽案例，並在既有 Slash 02 流程驗證 selector 和 F0 slot |
| Production smoke | 見 §24 | 見 §24 | 無案例移除；production asset smoke 增補現役 Staff 素材排除斷言 |

- G2 移除 `test_head_pixels_and_appearance_move_together_without_resizing`、`test_openraster_and_four_distinct_painter_orders`、`test_sole_contact_grip_extension_and_mirroring`、`test_source_hashes_match_the_recorded_inputs`、`test_two_fresh_runs_match_all_checked_in_artifacts`。它們只讀舊 A／B／C 的生成物、剪裁及全樹附件。作畫模板和目前 Slash 留有獨立 ORA／重組／腳底／握柄回歸。
- G3 移除 `test_openraster_default_composite_and_hidden_layers`、`test_original_head_foot_origin_and_grip`、`test_six_disjoint_layers_reproduce_full_pose_exactly`、`test_two_isolated_builds_and_checked_in_bytes_match` 和瀏覽器 `Windup F0 compares the source and fitted layers and holds its own grip in Forest Entrance`。當前 Slash 專屬回歸繼續驗證六片、鏡射、playback 與動態武器裝配，Staff 有獨立來源及掛載驗證。
- `validates the static Windup comparison sprites and keeps their metadata out of production` 由 `validates Slash 02 comparison sprites, attachments and draw order as development-only frames` 接替。共用 Python 程式使用現有 Staff／Slash isolated byte regression，Slash 測試改從新模組匯入共用合成與 reference helpers。無新增獨立 helper 測試。

## 23. Deterministic Rebuild Results

| Pipeline | Pre-cleanup | Phase A | 最終 |
| --- | ---: | ---: | ---: |
| Staff | 6 | 6 | 6 |
| Slash 02 | 41 | 41 | 41 |
| Production sheet | 6 項原測試通過 | G2 gate 6 項通過 | 40 份輸出與現檔相同 |

所有 Staff / Slash 的檔名、大小、SHA-256、各 PNG／GIF 影格的 decoded RGBA 與 alpha bbox、ORA 合成摘要均吻合。校正、圖集 JSON 與 deterministic evidence 的 bytes 相同。使用既有 CLI 帶隔離的 output／assets／evidence 路徑，原畫與已驗收成品未重寫。完整逐檔結果為外部備份 `pre-summary.json`、`phase-a-check-summary.json`、`final-summary.json`。Python 運行為 3.12.3／Pillow 10.3.0。

## 24. Browser and Gameplay Regression Results

| 檢查 | 結果 |
| --- | --- |
| `pnpm run validate:assets` | 通過。開發 catalog 從 102 到 94 sprites，恰少舊 F0 atlas 的 8 個 sprite，保留 5 張視差原畫 |
| `pnpm run typecheck`、`pnpm run lint`、`pnpm run format:check`、`git diff --check` | 全部通過，8 個 workspace package 依賴邊界通過 |
| `pnpm run test --maxWorkers=2` | 開工 42 檔／651 項，清理後 42 檔／651 項。開工初次並跑時 Staff manifest 案例超過 5 秒，固定兩個 workers 重跑通過 |
| `python -B -m unittest discover -s content/assets -p 'test_*.py' -v` | 開工 20／20，清理後 11／11 |
| `pnpm run build` | 外部驗證工作區編譯通過，原 repo 的 dist 未覆寫。正式 build 內三份 PNG 與署名逐位元相同。發行資料及 JS 無 Staff／Slash 或舊 F0 asset ID |
| `pnpm run test:visual`，`VIESMA_PARALLAX_HARDWARE=1` | 完整跑測 32 通過、1 失敗。保留原斷言單獨重跑 150 ms RTT 後通過，合計覆蓋 33／33 個案例。詳見下方初跑與重跑紀錄 |
| `pnpm run test:smoke`，`VIESMA_SERVER_PORT=4267` | 完整指令為 24／25，單人戰鬥案例遇到 `route.fulfill: Fetch response has been disposed`。清理後在同一份正式 build，預設 SwiftShader 開啟 trace 重跑 2／2，D3D11 重跑 1／1，合計覆蓋 25／25。最初的 2567 埠被既有服務占用，改用專案支援的 4267。 |

- Staff desktop 與 844 × 390 landscape touch 視覺測試 2／2。驗證 F0／F1／F2 與兩種時序、回 Idle 和連續呼吸、鏡射、定標與校正 JSON、PNG 比較、只由 nearArm 遮蓋、Cast Origin transform、固定長度、畫布外武器、衣物／髮臉、texture reuse 與卸載。前後 JSON 的定位、腳底穿透、圖層、atlas requests 和資源計數相同，比對排除每次啟動分配的 texture UID。原 SwiftShader 與最終 D3D11 截圖 bytes 不同，畫布外標記 110 → 109 個像素，兩者均通過可見性斷言，離線原圖和合成輸出 SHA 不變。
- Slash 02 拍攝了原 F0 Windup、Strike、Recovery，保留 150 ms RTT 本機／遠端 presentation、觸控、兩種比較時序，及 Sword、Hoodie、六片、資源、20 人房回歸。開工 SwiftShader 的 RTT case 曾因雙命中與遠端幀讀取逾時，開工 D3D11 單案通過。最終 D3D11 全套的 RTT 案曾在第一個雙命中樣本取得 F0 而非預期 F1，完全相同的 D3D11 單案用原斷言重跑通過。首輪失敗與重跑均保存，未調整時序、斷言或容差。
- 環境 Windows 11 build 26200、Intel Iris Xe（32.0.101.7076）、Chromium 159.0.8154.6／Playwright 1.65.1、Vite 8.3.8、Vitest 5.1.1、pnpm 11.19.0。現機 Node v24.18.0 低於 engine 宣告的 24.22.3，命令有版本警告並按表完成。正式 client build 保留原有 >500 kB chunk 警告。橫向觸控為 Chromium 模擬，待人工複查。
- 外部 `evidence/` 內保存實際命令記錄、失敗輸出與 Staff／Slash browser diagnostics。重點為 `pre-visual.log`、`pre-rtt-retry.log`、`pre-rtt-d3d11.log`、`final-visual.log`、`final-rtt-retry.log`、`staff-before-after.log` 與 `final-smoke-retry.log`。


- 清理前的原工作區 build 和由備份隔離重建的 build，各通過該單人案例 1／1。兩份清理前 client dist 全 16 檔相同。前後外部 server dist 全 13 檔相同，production multiplayer chunk 除雜湊 import 檔名外逐位元相同。更早的 VF.1 已記錄同一案例、同一錯誤及重跑通過。此次保留預設失敗、D3D11 通過及 SwiftShader trace 2／2 的結果，保護原有斷言。 [VF.1 驗證](VF1.md)

## 25. Remaining Technical Debt

舊 single-pose 的入口已移除。Staff、Slash 與 Idle 保留現有各自的 readiness／fallback。共用腳色生成仍以既有 production sheet 與 modular scripts 的 `run_path` 存取函式。後續若整併，應以 byte-equivalence 與瀏覽器資源回歸保護。保留的 Pixelorama 工作圖由美術確認外部匯入後另議。

## 26. Known Issues

PXO 對比原 `swing.png` RGBA 差仍為 219／537／174 px。100 WU 校正時 F0 杖尾低於基準 14.41 WU，Idle 與 F2 低 2.81 WU。現有衣物可於 Idle 繼續使用，Cast 的衣物支援有限。保留 [原驗收記錄](VF.Staff.1.md#idle-共用-f2-掛載)。

## 27. Recovery Instructions

1. 在外部備份目錄查 `RESTORE.md` 或將 `worktree.zip` 解壓至另一個空資料夾。 `files/` 也提供逐檔副本。
2. 依 §12 核對路徑及 `backup-manifest.json` 的 SHA-256。只復原指定檔案，遇現有版本先比對並保留後續的他人改動。
3. 恢復舊實驗時，應在隔離位置一起還原其原始程式、素材、registrations、tests 及文件。外部 `tracked-diff.patch` 可追查正式檔案的當時工作樹差異。
4. 人工複查 Staff 開發預覽後再決定下一步。本輪沒有 stage、commit、push 或變更 Staff.2。
