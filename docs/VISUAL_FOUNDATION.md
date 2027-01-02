# Visual Foundation

## 正式版 Gameplay Polish

Gameplay Polish 承接可重用的 VF 預覽、素材、校正與證據。GP.4–GP.6 以既有權威 combat／progression 事件驗收正式視聽回饋。GP.7 使用目前正式版的 V1 Paper Doll 方向與動畫契約。GP.8 從代表圖驗收地形和背景，再套用至七圖。V2 預覽的既有交付與待驗收狀態維持獨立，恢復 V2 開發須另行授權。

下文的任務狀態與 29／46 為各次 VF 交付當時紀錄。正式版進度、所需檢查及候選版驗收時點以路線圖為準。 [Gameplay Polish](ROADMAP.md#gameplay-polish9-tasks) · [V1 畫布與掛載契約](PAPER_DOLL_ANIMATION_CONTRACT.md) · [素材與授權](ASSETS.md)

## VF.0 方向

Forest Entrance 採原創暖橘手繪奇幻森林。由逆光天空、霧中的廢墟、遠林、近林及較深的前景形成層次，讓角色、平台邊線及出入口在樹影中仍易辨識。六張交件以原始 PNG 保存在 `art/source/environments/forest-entrance/`。L4 是地形／裝飾圖塊來源。 [素材來源](../content/assets/provenance/forest-entrance.md) · [實際素材稽核](evidence/VF1.md)

## VF.1 實驗場景

由本機工作區執行 `pnpm --filter @viesma/client run dev --port 4175 --strictPort`，開啟 `http://127.0.0.1:4175/parallax.html`。預覽以 Forest Entrance 的地形、入口出生點與既有 Beginner 角色顯示遊玩比例。桌面與手機橫向預設分別為 1280 × 720 和 667 × 375 CSS 像素，視窗較窄時等比縮小。相機 X/Y 是視窗左上角的世界座標，縮放倍率乘上既有相機的視窗比例。可用負座標檢查地圖外緣。自動移動沿 X 軸在入口至東側往返，JSON 匯出包含 `mapId` 與各層當前設定。

遊戲測試場使用 `http://127.0.0.1:4175/?parallax=1`，由 Village 進 Forest Entrance 即可檢視實驗圖層。預覽與實驗圖片由 Vite 開發伺服器提供。正式建置保持灰盒背景和走訪流程。

檢查接縫時，可勾選單層的「水平重複」並調整 X 位移，將接合處移進畫面。預覽表單只在操作時更新 React state，畫布由共用 renderer 更新，FPS 讀數每約 500 ms 更新。

| 層／`assetId`          | 平面／順序 | 對齊             | `factorX`／`factorY` | `scale` | `offsetX`／`offsetY` | `opacity` | `repeatX` |
| ---------------------- | ---------- | ---------------- | -------------------- | ------- | -------------------- | --------- | --------- |
| L0 `forest-sky`        | 背景／0    | `viewport-cover` | 0／0                 | 1       | 0／0                 | 1         | 否        |
| L1 `forest-ruins`      | 背景／10   | `map-bottom`     | 0.1／1               | 1       | −380／−195           | 1         | 是        |
| L2 `forest-far-trees`  | 背景／20   | `map-bottom`     | 0.3／1               | 1       | −300／−115           | 1         | 是        |
| L3 `forest-near-trees` | 背景／30   | `map-bottom`     | 0.6／1               | 1       | −160／−25            | 1         | 是        |
| L5 `forest-foreground` | 前景／50   | `map-bottom`     | 1.1／1               | 0.72    | −220／100            | 0.64      | 是        |

預設全部可見。`map-bottom` 以地圖範圍底緣對齊原始圖像畫布，位移以 world units 為單位。`viewport-cover` 等比放大並約束偏移量，天空會隨視窗比例裁到可視區域。這些值可在 [Forest Entrance 預設](../apps/client/src/rendering/forest-parallax.ts) 調整。整體渲染順序為視差背景、地形、視差前景、角色／怪物／掉落／傷害數字，HUD 仍為 React DOM。

## VF.2 地形與前景

預覽的「VF.2 矩形」保留 VF.2 的 L4 地形與 L5 前景。開發遊戲可用 `?parallax=rectangular` 開啟相同模式。「碰撞邊界」疊上現行碰撞矩形。相機可接續檢查西岸、中央裂隙及東側高台。 [VF.2 證據](evidence/VF2.md)

L4 使用九個 32 × 32 像素圖塊、每格對應 32 world units。左／右端貼齊碰撞矩形，中段與較薄平台裁到矩形的實際寬高。L5 對齊方式改為 `ground-band`，Y 位移調整為 80 world units，X 因子仍為 1.1。以兩段主地板的內部區帶限制前景繪製，首格草面和兩岸間的裂隙保持可讀。上節表格保留 VF.1 的驗收基線。 [Tiled 製作流程](TILED_MAPS.md) · [素材切片](../content/assets/forest-terrain-slices.json)

## VF.2.1b 自然地形

VF.2.1b 已於 2026-11-27 取得使用者視覺驗收，本機技術驗證狀態為 `LOCAL_VERIFIED`。`/parallax.html` 預設顯示自然地形，同一個鏡頭可以切換灰盒、VF.2 矩形和 VF.2.1 自然地形。開發版匿名「多人測試」進入 Forest Entrance 時預設使用自然地形，也可用 `/?parallax=graybox` 比較。開發版其他遊玩入口可用 `/?parallax=1` 預覽，正式建置使用灰盒。

九個不等寬部件分別對應主地板、實體踏台和單向平台。渲染器對齊既有碰撞上緣，以完整端蓋加上重複中段涵蓋各段寬度。草葉、土層和根系共用地形的世界相機，L0–L3 沿用 VF.2 設定。自然地形模式的前景由 L4 內嵌植被提供，獨立 L5 及區帶留在 VF.2 比較模式。 [素材與接點](../apps/client/src/rendering/forest-organic-terrain-slices.json) · [VF.2.1b 驗證](evidence/VF2.1.md)

長地板的重複與內接點、薄平台的草葉與藤蔓輪廓、世界底緣的露底、L1／L2 背景接縫，以及森林在實機上的可讀性延後處理。 [VF.2.1b 驗證與延後項目](evidence/VF2.1.md) · [VF.1 接縫稽核](evidence/VF1.md#原始素材稽核)

## VF.3 逐幀 Paper Doll

Beginner 採逐幀繪製的完整素體。髮型、服裝與配件以同姿勢的逐幀圖層疊在素體上，共用幀序與腳底基準。Base Body 先以實際 Idle 單格確認頭身、腳點、左右方向、碰撞盒與怪物的畫面比例。 [VF.3 驗證](evidence/VF3.md)

| 子階段                                                      | 範圍                                                       | 狀態                                           |
| ----------------------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------- |
| VF.3.1 Character Master                                     | 靜態開發圖集與 Legacy 比較，預設高 64 world units          | `LOCAL_VERIFIED`，保留比較模式                 |
| VF.3.2a Base Body                                           | 驗收約 1.74 頭身的 Idle 素體，鎖定預設高度 80 world units  | `LOCAL_VERIFIED`，使用者已確認素體比例         |
| VF.3.2b Animation Contract                                  | 固定畫布、掛載點、逐幀合成契約及 Idle 素材製作規格         | `LOCAL_VERIFIED`，使用者已確認契約             |
| VF.3.3a Idle Base Body Animation                            | 從已驗收靜態素體衍生呼吸動畫並接入開發預覽                 | `LOCAL_VERIFIED`，使用者已完成視覺驗收並結案   |
| VF.3.3b Paper Doll Layer Renderer                           | 以幾何測試圖驗證後髮、素體、臉、前髮的同步取幀、遮擋與鏡射 | `LOCAL_VERIFIED`，使用者視覺驗收通過           |
| VF.3.3c Appearance Switching                                | 依外觀 ID 選擇成組髮片與獨立五官，保留素材級診斷校正       | `LOCAL_VERIFIED`，等待使用者視覺驗收           |
| VF.3.4a.1 Face Asset Integration                            | 接入 Face 01 美術、校正工具及中性 pose 的外觀連續性        | `LOCAL_VERIFIED`，使用者視覺驗收通過           |
| VF.3.4a.2a Back Hair 01 Integration                         | 接入 Hair 01（red-01）的後片與獨立校正                     | `LOCAL_VERIFIED`，使用者視覺驗收通過           |
| VF.3.4a.2b Front Hair 01 Integration & Hair Set Calibration | 接入前片與三圖層校正組合                                   | `LOCAL_VERIFIED`，使用者視覺驗收通過           |
| VF.3.4b.1a Modular Base Body & Clothing                     | 稽核現有實作與素材，提出六片素體、服裝 slot 及回退契約     | `DESIGN_REVIEW` 完成，使用者已核定方案         |
| VF.3.4b.1b Modular Base Body Integration                    | 接入六片素體與診斷上衣，核對逐幀像素與房間資源             | `LOCAL_VERIFIED`，等待使用者視覺驗收           |
| VF.3.4b.2 Hoodie 01 Integration                             | 接入 Hoodie 01、整組校正、視覺與離屏更新驗證               | `LOCAL_VERIFIED`，等待使用者手動校正與視覺驗收 |
| VF.3.4b Clothing                                            | 服裝系統及尚未進行的外觀驗收                               | `DEFERRED`，保留既有子項記錄                   |
| VF.3.4c Accessories                                         | 飾品系統                                                   | `DEFERRED`                                     |
| VF.3.5 General Character Animation                          | 一般人物動作動畫                                           | `DEFERRED`，普攻動畫移至 VF.4.2                |

### VF.3.2a Base Body 預覽

2026-11-27，使用者已確認素體約 1.74 頭身符合預期。開發遊戲以 `/?parallax=1&character=1` 預覽自然地形與 Beginner。僅加 `?character=1` 可在灰盒場景比較。畫布右上角的「角色預覽」可切換 Base Body、Character Master 或 Legacy。前兩者可選 48、56、64、72、80、90 world units，切換時分別回到預設值 80 或 64。Legacy 使用原有動畫和尺寸。可開啟 24 × 48 角色碰撞框與腳底十字，並讓本機角色跟隨操作或固定朝向。

Base Body 與目前的 Character Master 都原生朝左，朝右時繞腳底中心水平鏡射。兩者各只有一張 Idle 圖框，所有角色呈現狀態暫時共用。等比縮放後，腳底中心對齊既有角色 body 的底邊中點。「多人測試」的本機與遠端角色共用 sprite view 與圖集，遠端依插值後的狀態呈現朝向。開發圖集載入失敗時依序使用既有 Beginner 圖集與向量圖示。 [資產重建](ASSETS.md#vf3-開發用角色素材) · [VF.3.2a 稽核與畫面](evidence/VF3.md#vf32a-base-body-integration)

Base Body 與 Character Master 的現行原圖 SHA-256 同為 `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca`，兩份原圖各自保留在現有來源路徑。 [使用者驗收與 80 units 驗證](evidence/VF3.md#vf32a-驗收及-vf32b-契約)

### VF.3.2b 動畫契約

Beginner 各狀態共用 384 × 384 px 邏輯畫布、(192, 320) 腳底基準及 0.3125 world unit／px。素體提供唯一幀序與時長，外觀依相同姿勢和幀索引對位。每幀提供掛載點及自己的遮擋順序，裁切圖以 offset 還原至同一作畫座標後，整組繞腳底基準鏡射。首批製作規格為原生朝左的四格 Idle。 [動畫契約與 VF.3.3 計畫](PAPER_DOLL_ANIMATION_CONTRACT.md) · [實圖掛載點](evidence/vf3/base-body/idle-attachments.png) · [JSON 範例](paper-doll/beginner-idle-reference.json)

### VF.3.3a Idle 素體稽核

原四格稿的第 2 格胯部到腳底比第 0 格長約 17%，頭頂升幅等比換算後約 9.8 px，因此當時停在原稿稽核。Recovery 依使用者方向改由已驗收的靜態素體衍生，四格頭、肩與掌心上移量為 0、1、3、1 px。胸腹以原像素過渡至固定骨盆，保留腿腳、腳底基準及原生朝向。兩份原稿與原稽核均保留。 [原稿量測](evidence/VF3.md#vf33a-idle-素體稽核) · [衍生量測與結果](evidence/VF3.md#vf33a-deterministic-idle-recovery)

### VF.3.3a 動畫預覽

用開發模式的 `/?character=1` 開啟「角色預覽」，在「角色素材」選 Animated Base Body。Static Base Body 仍為預設比較模式，Character Master 和 Legacy 也可切換。Animated Base Body 預設 80 world units。Metadata 四格各 6 ticks，30 Hz 的基準週期為 800 ms。使用者完成呼吸動畫視覺驗收後，預設播放速率設為 0.5x，實際週期為 1600 ms。預覽可暫停、手選第 0–3 格、選 0.5x／1x／2x、顯示掛載點，並可調整尺寸、朝向及顯示腳底十字與 24 × 48 碰撞框。

本機與遠端共用 atlas，各角色進入 Idle 時建立自己的播放相位。其他呈現狀態使用靜態素體，載入失敗依序回退到既有 Legacy atlas 和向量圖示。 [衍生與資產規則](ASSETS.md#vf3-開發用角色素材)

### VF.3.3b Paper Doll 預覽

在同一個「角色素材」選單切換 Paper Doll。藍色折線佔用後髮 slot，綠色十字佔用臉 slot，洋紅折線佔用前髮 slot。手選第 2 格可看到臉與前髮交換前後關係，第 3 格展示缺少前髮。可關閉整組測試外觀、開啟掛載點，或顯示本機角色當幀實際可見的圖層順序。紙娃娃模式沿用相同的 80 world units、0.5x 預設和播放控制。

各角色沿用同一個 Idle 時鐘，先決定幀索引，再取同幀素體、掛載點和遮擋順序。靜態片用裁切圖內原點對齊當幀的頭／臉掛載點，姿勢專屬片可用同幀索引及畫布 offset。整組在 PixiJS Container 共用比例與腳底鏡射。同一畫布的本機和遠端角色各有自己的 Sprite 組和播放相位，共用 atlas 紋理。 [素材製作契約](PAPER_DOLL_ANIMATION_CONTRACT.md#外觀部件與遮擋) · [VF.3.3b 驗證](evidence/VF3.md#vf33b-paper-doll-layer-renderer)

### VF.3.4a.1 Face 01

開發模式使用 `/?character=1`，在「角色預覽」選 Paper Doll。Face 01 預設可見，掛在正式 pose 的 `face` slot，素體高度 80 world units，Idle 預設 0.5x／1600 ms。「Face 01 校正」使用已驗收的素材預設值 `{"xPx":5.5,"yPx":27.5,"scale":1.3}`，重置回到同一組值。偏移相對於當幀 face anchor，以 384 × 384 邏輯畫布 px 表示，每次調整 0.5 px，於角色鏡射前套用。可隱藏 Face 01 或複製 JSON，手動設定保留於當次預覽。

勾選「測試外觀圖層」可切回 VF.3.3b 幾何診斷。 [原稿稽核與畫面](evidence/VF3.md#vf34a1-face-asset-integration)

Run、Jump、Fall、Attack、Hurt、Death 暫用中性靜態素體。Paper Doll 使用中性的掛載點與正式遮擋順序持續合成外觀，回到 Idle 再由四幀呼吸動畫取幀。使用者已確認 VF.3.3b 診斷預覽與 VF.3.4a.1 修正後的實際遊玩觀感，兩項視覺驗收通過。 [重現與修正前後紀錄](evidence/VF3.md#vf34a1-face-01-校正與外觀連續性)

### VF.3.4a.2a Back Hair 01

開發模式使用 `/?character=1`，在「角色預覽」選 Paper Doll。Back Hair 01 預設可見，跟隨當幀 head anchor。後髮位於素體後方，五官位於素體前方。Idle 共用原有呼吸幀及 0.5x／1600 ms 時鐘，預設角色高度 80 world units。其餘呈現狀態共用中性姿勢的掛載點。全組以腳底為基準鏡射。

「Back Hair 圖層」可獨立切換。「Back Hair 校正」的 X／Y 為相對於 head anchor 的 ±64 邏輯 px，以 0.5 px 調整，等比縮放可選 0.5x–1.5x。偏移與縮放在角色鏡射前套用。重置及複製 JSON 使用後髮自己的數值，使用者試玩確認預設值 `{"xPx":-37.5,"yPx":6.5,"scale":1.18}`，已寫入開發素材 metadata，使用者已完成整組視覺驗收。 [原稿稽核與本機證據](evidence/VF3.md#vf34a2a-back-hair-01-integration)

### VF.3.4a.2b Front Hair 01 與整組校正

Front Hair 01 與 Back Hair 01 同屬 `red-01`，各使用一張靜態圖層及當幀 head anchor。Face 01 沿用 face anchor。現有 Idle 與中性姿勢依 pose metadata 合成 `backHair → baseBody → face → frontHair`。兩張髮片各自具備獨立的顯示開關、校正值與重置，切換任一髮片後其餘圖層繼續合成。合成共用原有角色時鐘及鏡射。

Front Hair 01 的已驗收預設為 `{"xPx":1.5,"yPx":0.5,"scale":1.1}`，存於開發素材登錄的 `beginner-front-hair-red-01` → `attachedAppearance.defaultCalibration`。前後髮偏移範圍為 ±64 邏輯 px，步進 0.5 px。使用者確認實際遊戲觀感正常。少量髮片交疊描邊及瀏海遮擋列為後續美術精修。 [素材登錄](../content/assets/experimental-character.json) · [稽核與遊戲證據](evidence/VF3.md#vf34a2b-front-hair-01-integration--hair-set-calibration)

### VF.3.3c Appearance Switching

開發模式以 `/?character=1` 進入「角色預覽」，選 Paper Doll。**Hair** 可選 None／Red 01，**Face** 可選 None／Face 01，預設 Red 01 + Face 01。選 Hair 會一同更新前後髮，Face 獨立更新。None 或未知 ID 略過對應類別。多人預覽時，本機選擇與校正只作用於本機角色，遠端角色仍以同一份素材登錄取預設外觀。

各素材仍可用圖層核取方塊暫時隱藏。顯示狀態與校正依素材 ID 保留於本次預覽，重選同一素材可恢復調整值，各素材的「重置校正」讀取自己的 metadata 預設值。「複製完整外觀校正 JSON」包含 `hairId`、`faceId`，及以目前所選素材的 sprite ID 為鍵的 `calibrations`，包含診斷隱藏的已選素材。「測試外觀圖層」顯示既有幾何診斷。

新增髮型或五官時，在開發素材登錄加入可驗證的 atlas 和 sprite。靜態片登記 `attachedAppearance` 與 `appearanceId`、`label`、`slot`、`attachment`、`poseSetId`、`poseVersion`、`offsetPx`、`originPx`、`defaultCalibration`。同一組前後髮使用相同 ID 與標籤，可只交一片。五官使用 `face` slot 與獨立 ID。預覽選項由素材登錄生成，共用現有 Renderer。 [外觀契約](PAPER_DOLL_ANIMATION_CONTRACT.md#外觀部件與遮擋) · [驗證紀錄](evidence/VF3.md#vf33c-appearance-switching)

### VF.3.4b.1a Modular Base Body & Clothing

**Proposed contract · DESIGN_REVIEW**。建議採 B 的六片素體。可見像素在共用畫布內分派唯一部件，讓遠臂／袖在上衣後、近臂／袖在上衣前，也可把遠鞋畫在近側裸腿後。首批驗證使用已驗收四幀 Idle 及一件幾何診斷上衣。原圖四幀的可見像素均可還原，畫姿變更若露出目前被遮擋的頸、腋下或骨盆區域，需由美術決定輪廓及補繪。 [Proposed contract](PAPER_DOLL_ANIMATION_CONTRACT.md#vf34b1a-modular-base-body--clothing) · [程式稽核與像素證據](evidence/VF3.md#vf34b1a-modular-base-body--clothing-contract)

#### VF.3.4b.1b 最小實作計畫

審核通過後，在開發 Paper Doll 預覽加入可切回 v1 的模組化路徑。範圍為四幀 Idle、同一第 0 幀的中性回退、現有髮型與五官，以及可開關的一件診斷上衣。Run、Jump、Attack 等狀態繼續採中性畫姿。

1. **素材。** 以已驗收 Idle PNG 為像素來源，審過 F0 的手工邊界後以同一欄映射搬運分類至 F1–F3，再逐幀目視確認腕、腋、下顎與褲腰。原 PNG 留作回退與像素比對。拆片沿用非零 Alpha 與原描邊的唯一歸屬，禁止在兩片重複混色，零 Alpha RGB 的驗收採 [像素證據](evidence/VF3.md#像素歸屬與合成量測) 的雙重比對。新增獨立開發圖集，依各片的 trim 裝箱並保留擠邊與間距。診斷上衣用可識別純色標記軀幹、遠袖、近袖，保留袖口外的手臂／掌心供核對。若診斷片暴露缺像素或共用描邊出現接縫，先記錄差異、判斷可否只微調診斷遮擋。確需補繪時保留標記供美術確認，再以獨立工作稿處理。
2. **Metadata 與驗證。** 在 [開發登錄](../content/assets/experimental-character.json#L139) 加可選的 v2 pose、六片 sprite 引用／offset、逐幀 order 及一個診斷服裝 ID。延伸 [catalog.ts](../apps/client/src/rendering/assets/catalog.ts#L28) 的 slot、frame、appearance 型別與 [asset-manifest.ts](../apps/client/tools/asset-manifest.ts#L213) 的 v2 reader／cross-reference 檢查。驗證完整六片、同幀索引、來源圖框、offset 範圍、版本和掛載點等值、重複 slot、顯式空白，以及無 v2 資料時的 v1 相容性。
3. **解析與繪製。** 在 [character-appearance.ts](../apps/client/src/rendering/assets/character-appearance.ts#L19) 沿用依 ID 成組解析方式，把當幀的診斷上衣轉成既有 `pose`／`attached`／`null` 形狀。在 [paper-doll-view.ts](../apps/client/src/rendering/assets/paper-doll-view.ts#L50) 把 v1 完整素體與 v2 六片正規化為同一組 slot 圖層；六片到齊才呈現。沿用 Sprite 按 slot 重用、child index、offset、掛載轉換與腳底鏡射。既有 `upperClothing`／`upperClothingFront` 配對保留在 v1 路徑。於 [sprite-views.ts](../apps/client/src/rendering/assets/sprite-views.ts#L97) 預載六片與診斷圖，沿用 Idle 時計。非 Idle 用 v2 中性 `idle/0` 資源鍵，保留對外 render state，避免以 `run/0` 查 Idle atlas。若要接預覽選項，只在 [world-renderer.ts](../apps/client/src/rendering/world-renderer.ts#L218) 的既有開發準備與選擇路徑傳遞。
4. **回退與資源。** 維持原 v1 開發比較入口。v2 未選用、驗證失敗或缺任何必要素體片時，整組退回同幀 v1 完整 Idle 或現有中性 Paper Doll，保留相容髮／臉並略過 v2 診斷衣片。Idle atlas 也不可用時，現有 v1 Idle 回退為靜態素體、Legacy、向量。沿用 [atlas scope](../apps/client/src/rendering/assets/atlas-scope.ts#L33) 的共享載入、預建與釋放；每個角色只擁有 Sprite。維持現有開發專用資產邊界。
5. **修改量估計。** 以 5 個主要 TypeScript 位置（catalog、驗證器、外觀解析、Paper Doll view、角色 view）估計約 150–260 行程式差異。開發開關若需穿過 world／preview，估再加 20–50 行。另有圖集打包／登錄與測試。這是設計估算，首個增量先完成素體、同幀回退與純色上衣。

#### VF.3.4b.1b 驗收

- 以實際打包圖框解碼六片並依 offset 回貼，四幀逐一比對原 384 × 384 RGBA。保存 raw 與 Alpha 為 0 時歸零 RGB 的差異數、位置和差異圖。若有可見差異，量化範圍並送審。以淺／深底、原生比例與放大畫格檢查接縫、重複描邊及 Alpha 光暈。
- 核對原生及鏡射兩方向的腳底 (192, 320)、每腳接觸區、80 world units 預設比例及 y ≥ 274 固定區。逐幀核對臉與前後髮實際位置、校正、順序，覆蓋 0.5x 播放、暫停、手選與 F3 接 F0。
- 使用診斷上衣在可重疊的像素位置檢查軀幹衣片遮住遠臂／袖、近臂及近袖位於衣前、袖在對應手臂之上。核對缺袖、顯式空白與 atlas 失敗。以 Run、Jump、Fall、Attack、Hurt、Death 中性取幀確認換狀態和轉向時外觀連續。
- 在現有 Vitest manifest／rendering 與 Playwright 角色視覺測試接續驗證。測同畫布兩名角色各自相位與同一 texture source、遠端離開後本機繼續使用、地圖轉場重用及卸載釋放。記錄 Sprite／Texture source 數量與桌面／橫向預覽 frame time，涵蓋開發專用資產及正式資產 smoke，並跑對應 typecheck、lint、test、build。

使用者已核定六片方案。MVP 採整組水平鏡射，非對稱服裝、飾品與武器隨朝向翻轉。VF.3.3c 保持 `LOCAL_VERIFIED` 並等待獨立視覺驗收。正式 roadmap 進度維持 29／46。

### VF.3.4b.1b Modular Base Body Integration

2026-11-27，`LOCAL_VERIFIED`，等待使用者視覺驗收。兩次隔離重建一致，原始與分層各幀的可見像素及實際 WebGL 輸出一致，完整視覺套件 23／23。正式 roadmap 維持 29／46。

開發模式以 `/?character=1` 進入「角色預覽」，選 Paper Doll。勾選「六片素體」比較原始與分層素體，勾選「診斷上衣」顯示軀幹、遠袖及近袖，勾選「圖層順序」查看當幀實際順序。原始完整素體為預設比較模式，切換時沿用同一 Idle 相位。舊版「測試外觀圖層」使用原始素體。Hair、Face、個別素材校正、80 world units 起始高度、0.5x／1600 ms 播放與停播／手選幀仍可操作。

Idle 使用原有四幀時計，Run、Jump、Fall、Attack、Hurt、Death 使用同組第 0 幀與相容上衣。若必要模組素材未就緒，整組回退至原始 Paper Doll，診斷衣片隨之略過。多人開發預覽共享圖集，各角色保留自己的動畫相位。診斷上衣只套用本機。 [核定契約與正式上衣交件規格](PAPER_DOLL_ANIMATION_CONTRACT.md#vf34b1b-核定契約) · [可重現驗證](evidence/VF3.md#vf34b1b-modular-base-body-integration)

### VF.3.4b.2 Hoodie 01 Integration

2026-11-28，`LOCAL_VERIFIED`。完整視覺套件 26／26，等待使用者手動校正與視覺驗收。

在開發版 `/?character=1` 的「角色預覽」選 Paper Doll，再從 Clothing 選 None、Diagnostic Clothing 或 Hoodie 01。選服裝會啟用六片素體，取消「六片素體」可比較完整素體，再啟用時會恢復所選服裝。服裝呈現及校正只套用本機角色，遠端各自保有預設外觀。

「Hoodie 01 校正」的 X、Y 為 ±24 邏輯 px，步進 0.5 px。等比縮放為 0.75–1.25，步進 0.01。三片繞同一原點校正，於鏡射前套用，重置回 `{"xPx":0,"yPx":0,"scale":1}`，可複製 JSON。同一次預覽切換服裝時保留數值。母稿初始試貼倍率為 0.31×，預覽 scale 1 代表使用這個已衍生尺寸。

Idle 沿用既有四幀、800 ms 基準與 0.5x／1600 ms 預覽。非 Idle 沿用分層中性幀。上衣圖集缺失時保留完整外觀的六片素體，省略整件上衣。VF.3.4b.1b 與 VF.3.3c 仍各自等待使用者視覺驗收，正式 roadmap 維持 29／46。 [契約](PAPER_DOLL_ANIMATION_CONTRACT.md#vf34b2-開發服裝資產與校正) · [素材與畫面](evidence/VF3.md#vf34b2-hoodie-01-integration)

## VF.4 Combat Visual & Game Feel

VF.4.0 已交付線上 Forest Entrance 的 Beginner 普攻稽核。使用者同意先進行 VF.4.0b，建立製作 Training Sword 與攻擊姿勢所需的模板。正式 roadmap 仍為 29／46。VF.3.4b、VF.3.4c 與 VF.3.5 延後。Hoodie 01 的袖口包覆與手部遮擋另列為延後處理的美術問題，恢復服裝工作時可評估前後袖口片、手部遮擋及姿勢專屬製作。 [VF.4.0 流程、畫面與量測](evidence/VF4.md) · [既有服裝證據](evidence/VF3.md#vf34b2-hoodie-01-integration)

### VF.4.0b Avatar Production Sheet

本機生成並驗證了角色基準、四格 Idle、武器持握及 Attack 空白稿，狀態為 `LOCAL_VERIFIED`。使用者已通過 Character Reference Sheet 與 Weapon Fitting Sheet 的 PNG 圖像驗收。Idle、Attack 模板的人工驗收和 OpenRaster 編輯器實作操作仍待完成。Attack 空白稿預留 Windup、Strike、Follow-through 三個核心姿勢，後續以實際試作確認播放格數與時長，並與六格設計比較。 [使用說明](paper-doll/beginner-production-sheet.md) · [生成與驗證](evidence/VF4.md#vf40b-avatar-production-sheet)

### VF.4.1b Training Sword 01 Integration

`LOCAL_VERIFIED`。依使用者指定的校正更新 Training Sword 01 預設。正式 roadmap 維持 29／46。

開啟 Vite 開發版 `/?parallax=1&character=1`，在「角色預覽」選 Paper Doll，再於 Weapon 選 Training Sword 01。初次選擇會開啟六片素體。可獨立隱藏劍、顯示握柄支點或劍刃軸、手選 Idle 幀，並切換 36／48／64 WU 與武器遮擋。尺寸選項以 80 WU 素體為基準，其他角色預覽高度等比縮放。 [素材與試貼比較](evidence/VF4.md#vf41b-training-sword-01-integration)

「Training Sword 01 校正」可改 X／Y 偏移（±32 邏輯 px，步進 0.5）、等比縮放（0.5–1.5，步進 0.01）和腕掌座標的角度偏移（±180°，步進 1°）。重置回登錄的 +8／+0.5 px、1.03×、107°、64 WU 及 `weaponBack`。複製 JSON 同時提供尺寸與遮擋 slot。選擇作用於本畫布的本機與同房遠端比較，其他客戶端各自選擇外觀。 [坐標與遮擋](PAPER_DOLL_ANIMATION_CONTRACT.md#vf41b-單手武器試貼)

六片素體的中性持握依 `torso → weaponBack → nearArm` 繪製，劍在軀幹前方、近側手臂後方。Idle 共用四幀掛載，Run、Jump、Attack、Hurt 採現有中性姿勢掛載。若 Attack 原畫改變握拳、跨身遮擋或劍刃透視，VF.4.2a 再按姿勢評估手指前景補片或獨立武器片。 [校正後紀錄](evidence/VF4.md#vf41b-預設校正更新)

### VF.4.0 Training Sword 與第一組攻擊素材

本節保留初期六格草案。現行第一組攻擊採 VF.4.2 的三格原畫和水平 Strike。 [新版素材與時間軸](evidence/VF4.md#vf42-revised-three-keyframe-attack-animation)

以原創單手練習劍、清楚的護手與鈍刃輪廓開始。先完成一個由低位收腕、後引、快速跨身揮砍到自然收招的動作。視覺節奏以早段可讀的後引與短生效姿勢區分蓄勢、揮空、普通命中和暴擊。 [現行畫面比較](evidence/VF4.md#畫面觀察) · [Paper Doll 契約](PAPER_DOLL_ANIMATION_CONTRACT.md)

- **劍的原稿。** 交分層母稿和透明 8-bit RGBA PNG，建議首稿 128 × 40 邏輯 px，劍尖朝左。圖上另記握柄樞軸與劍尖，例如 `gripPx=(108,20)`、`tipPx=(8,20)`，約 31.25 world units 握點至劍尖。標示護手、握柄可見區及主手覆蓋區，交附來源、作者、license、attribution、輸出路徑及雜湊。尺寸與握點是打樣的候選值，依 80 world units 原尺寸的剪影與持握送審。
- **姿勢交件。** 六個素體 slot 各一份同序 2304 × 384 RGBA strip 或六張 384 × 384 單格。額外交未裁切合成參考、每格武器前後片及必要的 `bodyForeground` 手指補片。每格給 `index`、`durationTicks`、`drawOrder`、八個掛載點及武器握點／劍尖、角度、裁切框和 `offsetPx`。`mainHand.rotationDeg` 保留腕掌方向，另記劍刃相對腕掌的角度偏移與基準，以 +X 為 0°、順時針。對位後整組繞腳底水平鏡射，主副手身份、遮擋順序共用，右向軸用 `(180° − θ) mod 360°`。
- **比例與驗收。** 邏輯格 384 × 384，腳底基準 (192, 320)，0.3125 world unit／px，中性可見高 80 world units，原稿一律朝左。每邊至少 8 px 全透明，圖集沿用圖框外 2 px 擠邊及 2 px 間距。著地承重腳以接觸點對線，允許重心、抬腳及輪廓變化，整段共用同一尺度。核對裁切回貼、髮臉對位、握柄至補片接縫、兩方向的實際畫面，另交一張把劍尖行程與生效判定疊合的校對圖。判定仍沿用 simulation 的目標中心與遮擋。
- **六片與空中版本。** 六片素體已有逐幀排序與缺片回退。首輪可用同六片畫新姿勢，在一隻手同時跨握柄前後時加當格補片。現有六片 Idle 像素只作比例參考。地面優先，空中先共用上半身揮擊節奏、全程跟隨原鏡頭與物理；若地面承重腿在空中太僵硬，再交同幀序的空中雙腿變體。首輪預覽沿用現有臉與前後髮，逐格核對 head／face 掛載及前後順序。頭形改變可先修 anchor 和遮擋，若仍露出臉片邊緣或髮束穿手，再另列姿勢專屬前髮、後髮或臉片需求。服裝姿勢適配維持延後。 [現有掛載和 slot](../apps/client/src/rendering/assets/catalog.ts#L27) · [目前排序與補片](../apps/client/src/rendering/assets/paper-doll-view.ts#L103) · [素材版本規則](PAPER_DOLL_ANIMATION_CONTRACT.md#相容性與回退)

以下是 30 Hz、非循環的六格打樣。順序由後向前，表內採素體與武器的完整最小集合，`backHair` 置於素體後方，`face → frontHair` 放在 `head` 後，若遮擋跨越則逐格明定。只在握柄穿越手指時加 `bodyForeground`。格索引以 F0 起算，動作不跟隨 Idle 的 0.5x 預覽速度。

| 格  | 權威相對 tick | 時長       | 草稿姿勢           | 建議素體與武器順序                                                                  |
| --- | ------------- | ---------- | ------------------ | ----------------------------------------------------------------------------------- |
| F0  | 0–1           | 2／66.7 ms | 收腕並壓低重心     | `farLeg → nearLeg → farArm → torso → head → nearArm → weaponFront → bodyForeground` |
| F1  | 2–3           | 2／66.7 ms | 後引至可辨識的頂點 | `weaponBack → farLeg → nearLeg → farArm → torso → head → nearArm → bodyForeground`  |
| F2  | 4             | 1／33.3 ms | 朝鎖定方向跨身揮砍 | `farLeg → farArm → nearLeg → torso → head → nearArm → weaponFront → bodyForeground` |
| F3  | 5–7           | 3／100 ms  | 過揮並承重         | `farLeg → nearLeg → farArm → torso → head → nearArm → weaponFront → bodyForeground` |
| F4  | 8–10          | 3／100 ms  | 回腕、身體回正     | `farLeg → nearLeg → farArm → torso → head → nearArm → weaponFront → bodyForeground` |
| F5  | 11–13         | 3／100 ms  | 重心收回到中性     | `farLeg → nearLeg → farArm → torso → head → nearArm → weaponFront → bodyForeground` |

F5 後回到當下的 locomotion。第 14–17 tick 是仍在冷卻的間隔，第 18 tick 才能接受新 edge。作畫時以第 4 tick 的生效格為基準，遠端觀察時能否對齊則由實際網路驗收決定。 [現行時間設定](../packages/game-data/src/player-combat.ts#L19) · [結算與終止](../packages/simulation/src/combat.ts#L45)

### VF.4.0 視覺時間軸與回饋規則

1. **輸入與蓄勢。** 首輪以本人 checkpoint 確認 Attack 後開始播放。若現場延遲仍明顯，再以單一待確認 edge 打樣立即收腕、短促後引等純本機預備姿勢，記錄 input seq 並跟隨目前呈現朝向。收到同房同生命的確認後銜接 Attack；ACK 已越過待確認 edge 又無可辨認的新 Attack、傳送、Hurt、Death 或逾時，立即收掉預備姿勢。ACK＋Attack 只在可辨認的單一進入邊界下作視覺銜接。若快照合併導致不確定，就回到 checkpoint 顯示。
2. **揮砍。** F2 為揮砍軌跡的出生點，一次動作最多一次。可短暫淡出至 F3，揮空也有同一劍軌與揮砍音。F2 對應權威設計的 T+4，現有 projection 只提供 `attack` 狀態和朝向。從觀察到 Attack 起算的 F2 只能當作近似相位。晚到、跳幀或取消時允許直接前往相符姿勢或略過過時軌跡。以同 room／生命的呈現轉換記錄一次軌跡，重播移動與短暫停格均不重新消費格事件。
3. **命中與暴擊。** 由已通過現有世代、房間及 event ID 檢查的 `CombatDamage` 分流，每目標一次短爆點、亮度閃白、傷害數字與可選命中音。傷害數字直接取 `amount`，含尾刀上限。開場可用事件固定座標，若目標仍可見且世代吻合，閃白與局部反作用跟著插值 sprite；若數字和 sprite 距離過大，優先貼合對應目標的顯示錨點，再向上飄。暴擊用同事件的 `critical` 增加對比、外圈或字重，避免單靠色相傳達。玩家 Hurt／Death、怪物死亡與重生沿用權威狀態，優先覆蓋局部姿勢。
4. **遠端與延遲。** 遠端在插值時間軸觀察到 Attack 時開始，維持鎖定方向。`CombatDamage.tick` 和同場景的 remote visual tick 可先比對，再試最長 100 ms 的呈現等待，讓事件和目標視覺位置更接近。本人已確認的數字可立刻顯示。若事件晚到、已看不到 Attack 或目標進入新世代，以世代驗證後呈現短回饋或依既有規則丟棄，避免補放舊軌跡。斷線／換房清除待確認姿勢、計時器與特效。事件沒有 attacker／swing ID，旁觀畫面只能保證目標與結果一致，逐 tick 遠端相位與來源關聯列為待決策。

現行數字以事件位置繪製，HP 與數字資料隨公開 patch 及緊接訊息送達，遠端人物／怪物位姿由另一條時間軸取樣。攻擊命中、HP、死亡和獎勵繼續由伺服器決定。 [checkpoint 與重播](../apps/client/src/multiplayer/local-prediction.ts#L65) · [遠端時間軸](../apps/client/src/multiplayer/remote-presentation.ts#L160) · [命中事件](../packages/protocol/src/combat-damage.ts#L11) · [數字與目標](../apps/client/src/rendering/world-renderer.ts#L328)

### VF.4.0 局部 Hit Stop 與 Camera Shake

- **局部停格。** 先以已確認的怪物命中測 30–60 ms 的局部受擊姿勢短停，再試暴擊 55–75 ms、閃白 60–100 ms。只保留所選受擊 pose 或局部形變值，位置、相機追蹤、輸入收集、網路、固定 tick、預測／校正及其他角色照常更新。每格用最新 foot anchor 畫保留姿勢。期限到回到當前時間軸取樣，Death、轉場與新世代立即釋放，避免位置瞬移或補播過去姿勢。
- **連擊與來源。** 同目標同批只取一次最強短停候選，對已播放 event ID 做單次消費。多目標各自計時，避免每個目標重新累加全畫面停頓。首輪可以安全識別本文角色的 incoming damage；本人 outgoing hit 的姿勢停格或震動留待來源可驗證時評估。旁觀者只看到目標局部效果。
- **相機。** 使用現有 follow 計算基礎相機與 clamp。另對渲染的場景變換施加短促的 screen-space offset，先以 2–4 CSS px 峰幅、80–120 ms 衰減打樣，場景幾何和 actor 一起偏移，視差效果維持同一畫面變換或在覆蓋不足時衰減，HUD 穩定。畫面邊界限制 offset，離房歸零。多次來訊取峰值或短期限幅，避免震動累加。預設遵從 `prefers-reduced-motion`，加本機關閉震動開關。關閉時保留文字與短色階回饋，局部停格／移動幅度可用同一 reduced-motion 預設縮短或停用。 [相機追蹤](../apps/client/src/rendering/camera.ts#L23) · [世界畫面變換](../apps/client/src/rendering/world-renderer.ts#L268)

### VF.4.1–VF.4.7 實作順序草案

VF.4.1b 的 Training Sword 01 比例及中性持握已通過遊戲畫面驗收。VF.4.2a-F0 原畫試貼保有 `LOCAL_VERIFIED` 的歷史紀錄。VF.4.2 三格 `one-hand-slash-02` 為 `LOCAL_VERIFIED`，等待整套攻擊動畫人工驗收。開發預覽提供實際 Gameplay Attack、A／B 比較及逐幀校正。正式 roadmap 維持 29／46。 [歷史 F0](evidence/VF4.md#vf42a-f0-windup-asset-fitting) · [新版三格與同步驗證](evidence/VF4.md#vf42-revised-three-keyframe-attack-animation)

| 任務與依賴                                                          | 目標、重用與最小修改                                                                                                                                                            | 美術／測試與視覺驗收                                                                                                                                                   | 效能與多人風險                                                                                                                    |
| ------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| VF.4.1 Training Sword Asset & Weapon Attachment · VF.4.0b           | 用現有 `mainHand`、attached sprite、slot、atlas scope 將劍試裝在中性／Idle；新增劍的登錄與本機／遠端預覽選擇。先用明確的 Training Sword 開發預設，正式配裝顯示另驗證 identity。 | 原創練習劍交件及握柄遮罩。驗證四格、雙向、前後片、缺圖 fallback、房間多角色；80 world units 不漂浮、不露出不該露出的握柄。                                             | 紋理共用，限制新增 Sprite 數；旁觀者使用同預覽資產，跨房無殘留。                                                                  |
| VF.4.2 Basic Attack Animation · VF.4.1                              | 共用 Beginner view 接入三格 Attack，以六片排序和逐幀持握呈現。B 的視覺窗口為 4／3／7 ticks，伺服器仍於 T+4 生效。 | 使用完整原畫及可隱藏的遠臂。比較 A／B、左右、Hurt／Death 中止、本人與遠端、150 ms RTT、揮空、複數命中與轉場。 | 共用 pose atlas。VF.Combat.Timeline.01 使用公開快照的權威起點，並由同一畫面時鐘取樣揮擊與已確認命中。 |
| VF.4.3 Slash Trail & Attack Effects · VF.4.2                        | 從 F2 的握點／劍尖畫一條短弧，沿用 actor layer 與現有清理，一個 Attack 入口消費一次。                                                                                           | 原創短劍弧或少量 RGBA 格。測空揮、左右、空中、取消、變幀、換圖、多人同時；弧線貼合當幀劍尖且收得快。                                                                   | 控制透明覆繪、每次一個短生命物件；插值越格時略過過時劍弧。                                                                        |
| VF.4.4 Hit Impact & Monster Feedback · VF.4.2，可與 VF.4.3 各自驗收 | 以既有受驗證 damage event 驅動短爆點、閃白／短 pose、文字對比與目標定位。沿用 renderer 物件生命週期與世代檢查。                                                                 | 普通與暴擊各一種原創爆點，Slime／Mushroom 可共用首版閃白規則。測多目標、尾刀、死亡、重複、亂序、重連，核對每 ID 只顯示一次、每目標數值可讀。                           | 多目標間距、文字生成與 overdraw；目標插值和事件世界座標可能不同，量測畫面誤差與延遲。                                             |
| VF.4.5 Hit Stop & Camera Shake · VF.4.4                             | 目標 pose 的局部時限及 render-only camera offset，最小動態設定。沿用 camera follow 與現有效果時鐘。                                                                             | 無新美術，調整普通／暴擊短停、縮減動態及幅度。測時限內 position/input/network 連續、死亡和轉場優先、HUD 穩定。                                                         | 高刷新與掉幀下短停可能不可見，禁止 pause 全世界。缺傷害來源時只用可辨認對象。                                                     |
| VF.4.6 Combat Audio · VF.4.3、VF.4.4                                | 新增使用者互動後解鎖的短音效播放，Swing 從 F2，impact／crit 從已確認事件。既有輸入 edge、去重和房間清理可重用。                                                                 | 授權或自製的練習劍揮砍、普通命中、暴擊短音，附來源、作者、license。測靜音、未解鎖、分頁切換、多人攻擊、多目標音量和音效數上限；三種節奏可辨識。                        | 解碼先準備，限制音源數與峰值。權威事件缺 source 時，旁觀音依安全的畫面範圍與目標觸發。                                            |
| VF.4.7 Combat Experience Integration Gate · VF.4.1–VF.4.6           | 整合一種完整普攻，沿用目前 M4 Browser／Vitest 與 VF 預覽，比對有無延遲及回退，完成使用者視覺驗收。                                                                              | 桌面鍵盤與手機橫向實機，Forest Entrance 左右、移動、空中、空揮、Slime、Mushroom、三目標、暴擊、死亡、玩家受擊、兩端時間軸。重跑 150 ms RTT、jitter、重複、重連／換圖。 | 記錄 2／20 人 frame time、Sprite／Texture／Text 數、音源、tick cost／bandwidth 與測試環境；以同設備基線比較，房間清理後回到基線。 |

### VF.4.0 待確認

- 確認 Training Sword 的剪影、木質或鈍金屬外觀，以及以上六格的斬擊方向、停頓和收招節奏。
- 同意首輪使用純本機預備打樣的條件，或先量 checkpoint 起拍的結果。若需要精確對齊遠端命中格、辨識本人 outgoing critical、正式顯示遠端目前武器，另確認同步範圍與契約。
- 確認空中首輪共用姿勢是否足夠、髮臉需要姿勢專屬片的判定，以及局部停格、震動與聲音候選的接受程度。

## VF.Staff.1 Staff Asset Pipeline & Pose Calibration

美術優先序轉向長杖施法。沿用 VF.3 的六片 Paper Doll、80 WU 定標，以及 VF.4.1 的共用武器掛載和 atlas scope。交付包含 100 WU 的 Thorn Staff、PXO 分層匯入及原始 PNG 對照、三格校正、雙向與地面基準診斷。三個候選持杖姿勢等待人工校正與視覺驗收。 [實作與驗證](evidence/VF.Staff.1.md)

## VF.Staff.2B Fire Impact & Damage Feedback

啟動開發版後開啟 `/?character=1&parallax=1`，進入 Forest Entrance，打開「角色預覽」，將「角色素材」設為 Paper Doll、「姿勢」設為 Staff Cast Preview。面向入口右側的史萊姆，再按 `Play Staff Cast`。PXO 來源時序在第 10 tick 進入 F1，候選時序在第 4 tick 進入 F1。手動選 F1 可校正姿勢。Staff Flame 在 F0、F1 顯示，F2 隱藏。跨過 F1 時取一次目標，若當次畫面跳過 F1 則在偵測到跨越的畫面顯示。 [施法播放](../apps/client/src/rendering/assets/sprite-views.ts)

由角色碰撞盒中心向前取 240 WU、上下各 40 WU。用既有戰鬥命中偏移求怪物中心，沿中心連線排除實心地形遮擋，依距離取最近三個存活目標，等距時依 ID 排序。單機預覽取場景已放置的靜態怪物，連線時取用戶端當下的怪物畫面資料。爆炸以 100 × 100 WU 顯示六格，播放 1／1／3／3／3／4 ticks，共 0.5 秒。浮字從命中點升起，沿用現有文字樣式、淡出與 800 ms 壽命，並以青色「預覽 100」標記。換圖與卸載會清除現有爆炸和浮字。 [目標與效果](../apps/client/src/rendering/staff-fire-impact.ts) · [素材稽核](../content/assets/provenance/fire-impact-01.md)

本階段是開發版即時範圍攻擊的視覺預覽。正式魔法仍需伺服器技能指令、命中與資源結算，以及多人同步契約。既有權威戰鬥時間線由獨立任務處理。

### VF.Staff.2B.1 施法播放與目標附著

播放期間停用 `Play Staff Cast`，渲染器也會丟棄重複請求。F2 播完即可再次施法。離開 Staff Cast Preview、換圖或卸載場景時取消施法。爆炸依命中時的怪物 ID 與世代追蹤畫面上的怪物中心，目標消失或世代更換時在最後位置播完。浮字獨立從原命中點升起。

### VF.Staff.3 Fire Burst 與怪物硬直

L 與線上觸控 Fire Burst 送出權威施法邊緣。伺服器管理 MP、命中與 9 ticks 怪物硬直與擊退。 [玩法規格](GAME_DESIGN.md#43-fire-burst)

### VF.Staff.4 正式版魔法特效

V1 Staff Cast、Thorn Staff、Staff Flame 和 Fire Impact 使用同一套正式版與預覽圖集。Fire Burst 選用 4／3／7 ticks 的施法姿勢，F0 與 F1 的 Staff Flame 跟隨長杖的校正 castOrigin。正式裝備整合前，Fire Burst 暫時顯示 Thorn Staff，收招、中斷或離開場景即恢復原本的武器呈現。

每筆權威 Fire Burst 命中釋放一次 100 × 100 WU 的 Fire Impact 與實際傷害浮字。爆炸維持 15 ticks，依目標 ID 與世代跟隨畫面上的怪物中心。浮字從原始命中座標上升並淡出，沿用原有暴擊樣式。`Play Staff Cast` 保留手動選姿、來源及候選時序、預覽目標和青色預覽浮字。 [技術契約](ARCHITECTURE.md)

### VF.Staff.5 多人負載與穩定性

VF.Staff.5 `DONE`。正式版 V1 Fire Burst 通過多人權威傷害、MP、獎勵、效果去重與資源清理。140 人／7 個 M1 房連續量測 600.079 秒，零積欠或交接失敗。20 人正式版密集施法在 Intel Iris Xe／D3D11 測得 59.83 FPS，rAF p95／p99 16.80／17.10 ms，CPU callback p95 4.50 ms，幀間隔達修訂門檻。早期積欠中斷記錄與未知的喚醒停頓根因保留於驗收證據及 TD.Runtime.01。 [量測與結案](evidence/VF.Staff.5.md#vfstaff5-結案--2026-12-09)
