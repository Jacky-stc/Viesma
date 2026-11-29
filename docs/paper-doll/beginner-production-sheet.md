# Beginner Avatar Production Sheet

在 repository 根目錄使用 Python 3.12 與 Pillow 10.3 執行以下指令。預設輸出到 `art/production/beginner/`。若要隔離重建，可傳 `--output-dir` 指向 `art/production` 下的其他資料夾，或指向工作區外的路徑。工作稿請先另存，重跑會覆寫同名模板。

```sh
python -B content/assets/derive-beginner-production.py
python -B -m unittest discover -s content/assets -p "test_production_sheet.py" -v
```

生成器讀取原有作品的開發登錄及 PNG。完整中性素體與四格 Idle 沿用 `derive-beginner-character.py` 的既有產物，六片由 `derive-modular-beginner.py` 產物依來源裁切框及當幀 offset 還原。角色比例、腳底位置、8 個掛載、Idle 時長、兩套 `drawOrder` 與臉髮校正都以登錄為準。單格 `beginner-idle-reference.json` 用來說明契約，實際四格時長取自 Idle atlas 的 metadata。 [角色登錄](../../content/assets/experimental-character.json) · [六片登錄](../../content/assets/experimental-modular-character.json) · [素材來源與權利](../../content/assets/provenance/beginner-character.md)

| 模板        | 作畫資料尺寸                                                        | 預覽與分層文件                                                                                                                  |
| ----------- | ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| 角色基準    | 384 × 384。完整中性、六片、重組與透明剪影。                         | [PNG](../../art/production/beginner/character/annotated.png) · [OpenRaster](../../art/production/beginner/character/layers.ora) |
| Idle        | 1536 × 384。左向 F0–F3，各 384 × 384、6 ticks；完整及六片各一條。   | [PNG](../../art/production/beginner/idle/annotated.png) · [OpenRaster](../../art/production/beginner/idle/layers.ora)           |
| 武器        | 768 × 384。F0 左向與右向鏡射各一格，另有 96 × 40 的兩手部視角參考。 | [PNG](../../art/production/beginner/weapon/annotated.png) · [OpenRaster](../../art/production/beginner/weapon/layers.ora)       |
| Attack 草稿 | 1152 × 384。Windup、Strike、Follow-through 各一個空白作畫格。       | [PNG](../../art/production/beginner/attack/annotated.png) · [OpenRaster](../../art/production/beginner/attack/layers.ora)       |

## 開啟與匯出

- 可用支援 OpenRaster 的編輯器開啟 `layers.ora`，或按 `manifest.json` 的 `layersBottomToTop` 以透明 PNG 建立圖層。每片 PNG 已放回完整畫布，匯入位置為 (0, 0)，來源裁切另記在 `trim`。角色與 Idle 的完整參考層預設隱藏，預設可見的是六片和診斷輔助層。武器稿則預設顯示完整角色。 [圖層、尺寸與 SHA-256 清單](../../art/production/beginner/manifest.json)
- `guide_grid` 和 `guide_origin` 控制格線和腳底，`guide_anchors` 控制掛載或持握標記，`guide_character` 是既有角色。關閉所有 `guide_*`，從 `editable_asset*` 匯出自己的稿件。各資料夾的 `annotated.png` 用於檢查，`clean.png` 與六片 PNG 可直接用作透明參考。
- PNG＋JSON 是基本交件。OpenRaster 可同時攜帶圖層、預設可見性及合成預覽，使用 Pillow、ZIP 與 XML 即可重建。PSD 需額外的分層寫入及相容性驗證，因此這一版採 OpenRaster。 [OpenRaster 檔案佈局](https://www.openraster.org/baseline/file-layout-spec.html) · [圖層堆疊](https://www.openraster.org/baseline/layer-stack-spec.html)

## 新姿勢與武器試貼

1. 用 Attack 空白稿在左向 384 × 384 格內作畫，腳底原點固定 (192, 320)，倍率 0.3125 world unit／px。先試 Windup、Strike、Follow-through 的剪影與重心，再判斷是否需補過渡格；VF.4.0 的六格時間表保留比較。空白稿的掛載、排序和時長為 `null`，待實際姿勢核定後從同一份姿勢 metadata 衍生，不沿用 Idle 幀資料。 [現有時間表](../VISUAL_FOUNDATION.md#vf40-training-sword-與第一組攻擊素材)
2. 試貼武器先在 `editable_asset` 畫左向獨立稿，標記武器自身的握柄 pivot 與局部 +X 軸，再將 pivot 對齊當格 `mainHand`。金色箭頭示範該格腕掌方向，實際刀刃角度由武器相對腕掌的偏移決定。藍框是依現有裁切範圍畫出的工作區，粉色圈只提示可能需覆蓋握柄的手部區域。右向整組繞腳底鏡射，座標用 `x′ = 2 × x_foot − x`，角度用 `(180° − θ) mod 360°`。
3. 若單張武器旋轉會造成透視、握柄穿手或跨身遮擋不合理，先按該姿勢畫獨立武器片，評估現有 `weaponBack`、`weaponFront` 與 `bodyForeground` 能否表達。手指補片及 Hoodie 01 的袖口遮擋留待實際試貼。若發現所需深度仍無法表示，保留可重現畫格再評估契約。 [現有遮擋](../PAPER_DOLL_ANIMATION_CONTRACT.md#外觀部件與遮擋)

### VF.4.2a-F0 Windup 離線打樣

A／B／C 離線打樣已退役。原作畫輸出、參數與重建程式存於 [外部備份](../evidence/VF.Cleanup.02.md#g2-retire-windup-abc-prototype)。原始對照板與姿勢取捨保存在 [VF.4 驗證](../evidence/VF4.md#vf42a-f0-windup-pose-prototype)。

### VF.4.2a-F0 Windup 原畫試貼

早期單格原畫試貼已退役。原畫、作畫檔、登錄、圖集和重建工具存於 [外部備份](../evidence/VF.Cleanup.02.md#g3-legacy-entry-retirement)。當時的定標、分層、持握和 Forest Entrance 畫面保留於 [VF.4 驗證](../evidence/VF4.md#vf42a-f0-windup-asset-fitting)。

### VF.4.2 One-hand Slash 02

三張原畫的描線、接地量測、隱藏圖層與持握校正由同一份 [姿勢資料](../../content/assets/one-hand-slash-02-poses.json) 定義。執行 `python -B content/assets/derive-beginner-attack.py`，使用 `character_pose_common.py` 處理頭高、局部接合、畫格裁切與裝備。三個 `--output`、`--evidence`、`--assets` 可指定隔離重建目的地。每格附 384 × 384 的素體層及裝配後的 OpenRaster，後者依 manifest 裡的 `fit.canvasOffsetPx` 對回邏輯格。

開發版選「角色預覽 → Paper Doll → Attack · One-hand Slash 02」。Gameplay Attack 跟隨既有 J／觸控攻擊鍵。Attack Loop 和 Play Once 比較 A、B 或自訂視覺幀長，Frame Step 與 Attack Frame 用來檢查單格及匯出持握值。遊戲中的 B 時序獨立於手動播放速率與幀長。 [交付與驗收](../evidence/VF4.md#vf42-revised-three-keyframe-attack-animation)
