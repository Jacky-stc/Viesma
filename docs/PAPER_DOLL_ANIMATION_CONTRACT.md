# VF.3.2b Paper Doll Animation Contract

Beginner 採逐幀 RGBA 素體與同姿勢的外觀圖層。使用者已確認此版作為美術交付與 VF.3.3 試作的規格。 [Visual Foundation](VISUAL_FOUNDATION.md) · [VF.3 驗證](evidence/VF3.md)

## 固定畫布與腳底基準

| 欄位                 | Beginner v1                                                                                                                                          |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `originalSizePx`     | 所有動畫、幀與全畫布圖層共用 384 × 384 px                                                                                                            |
| Frame origin         | 左上角 (0, 0)，X 向右，Y 向下。矩形以左上含、右下不含表示。錨點可使用小數像素                                                                        |
| `pivotPx`            | 固定 (192, 320)，為雙腳的角色根基準。站立接地基線為 y = 320                                                                                          |
| `worldUnitsPerPixel` | 80／256 = 0.3125。各幀、各圖層固定同一倍率，預覽倍率 `height / 256` 也整組套用                                                                       |
| `sourceFacing`       | left。只製作左向原稿                                                                                                                                 |
| 透明外距             | 每格四邊至少 8 px 為 alpha 0，包含武器與前後片。Idle 中性素體的可見邊界約為 x = 116.61–281.53、y = 64–320，預留約左 116.6、右 102.5、上 64、下 64 px |

角色根基準對齊既有 body 底邊中點 `(position.x + width / 2, position.y + height)`。目前權威碰撞盒 24 × 48 world units。跳落的腳可離開作畫基線，Run 以該幀的著地腳校對接觸，Attack、Hurt 和 Death 允許輪廓及重心變化。所有姿勢的根基準固定，依位移與姿勢保留正確的作畫偏移。每幀縮放禁止依可見輪廓、裁切大小、頭高或武器大小重新計算。預設 80 對應中性素體可見高，其他姿勢可用不同的可見高度。

現行單格是 180 × 256 px，腳底為 (90, 256)。將該格原樣放到作畫格的 (102, 64) 即重現已驗收尺寸，重取樣後的非零 alpha 外框為 (114, 64)–(282, 320)。原圖的校準轉換為 `(192 + (x − 740.5) × 256/579, 320 + (y − 783) × 256/579)`。原圖 `α ≥ 16` 的可見外框為 (570, 204)–(943, 783)，頭頸分界約 y = 537，素體約 1.74 頭身。後續原畫以中性姿態的頭、軀幹和腿長維持此比例。 [原圖稽核](evidence/VF3.md#原圖稽核) · [現行衍生圖](../content/assets/images/beginner-base-body.png)

## 中性 Idle 掛載點

`foot` 與全幀共用的 `pivotPx` 相同。`nearSole` 與 `farSole` 記錄個別鞋底接觸點，供製作與驗收使用。掛載點由素體每幀提供，外觀素材引用同一份資料。表內頭、臉、軀幹與掌心為實圖目視定標，鞋底點為最低可見像素列的兩段中點投影至鞋底下緣。近側手暫作主手，遠側手作副手，鏡射時維持該身份。

| ID         | 位置用途                     | 原圖 px      | 384 × 384 畫布 px | `rotationDeg` |
| ---------- | ---------------------------- | ------------ | ----------------- | ------------: |
| `head`     | 顱部，前髮、後髮與頭飾定位   | (750, 346)   | (196.20, 126.78)  |             0 |
| `face`     | 朝左臉部平面，五官與臉飾定位 | (650, 415)   | (151.99, 157.29)  |             0 |
| `torso`    | 胸腹，服裝與軀幹配件定位     | (738, 588)   | (190.89, 233.78)  |             0 |
| `mainHand` | 畫面右側近掌心，主手握柄基準 | (819, 641)   | (226.71, 257.22)  |            61 |
| `offHand`  | 畫面左側遠掌心，副手握點     | (667, 641)   | (159.50, 257.22)  |           129 |
| `foot`     | 雙腳共用的接地基準           | (740.5, 783) | (192, 320)        |             0 |
| `nearSole` | 畫面右側的鞋底接觸點         | (789, 783)   | (213.44, 320)     |             0 |
| `farSole`  | 畫面左側的鞋底接觸點         | (688, 783)   | (168.79, 320)     |             0 |

![現有素體 Idle 掛載點、旋轉軸與腳底基線](evidence/vf3/base-body/idle-attachments.png)

`rotationDeg` 以原生朝左畫布的 +X 為 0°，順時針增加，序列化為 [0, 360) 內有限數值。手部角度以腕至掌心的方向定標，近側主手與遠側副手分別約為 61° 與 129°。頭、臉、軀幹與鞋底的中性校準軸為水平，其他幀依姿勢明確標記。武器與配件繪製時以該幀位置及角度校對抓握和遮擋，素材自身握柄的方向差在作畫時處理。VF.3.3 先合成已畫好位置與旋轉的圖層，掛載資料用於製作、校驗與除錯。

## Clip 與畫格資料

- `clips` 的 key 為 animation ID，直接使用 `idle`、`run`、`jump`、`fall`、`attack`、`hurt`、`death`。沿用 `SpriteClip` 的 `clips`、`frames`、`loop` 命名與既有呈現狀態。Paper Doll 每幀使用 `index` 和正整數 `durationTicks`（30 ticks/s），因此能分配不等長的姿勢。舊 atlas 保持 `ticksPerFrame`。
- `frames` 依序從 0 連續編號。素體 pose set 為唯一計時來源。每次狀態起始以既有 `visualTick` 記錄相位，經過時間最低取 0，再依累計時長的左閉右開區間取幀。循環對總長取餘數，非循環到末幀後保持。所有外觀一次共用 animation ID 和 frame index，朝向及外觀切換不重啟當前 clip。
- 每幀記錄 `attachments`、由後往前的 `drawOrder` 及必需的 `layers.baseBody` 圖框。每種 slot 在 `drawOrder` 至多出現一次，前後片使用不同 slot。外觀使用 `clips[animationId].frames` 記錄已交付的 `{ index, layers }`。`layers` 以 slot 為 key，值是圖框或代表當幀明確空白的 `null`。外觀不得宣告獨立時長、根基準、縮放或順序，只在素體當幀的 `drawOrder` 啟用的 slot 提供圖框。
- 每個圖框使用 `atlasId`、既有 `AtlasFrame` 形狀的 `rectPx`，及裁切圖左上在 `originalSizePx` 內的 `offsetPx`。圖集只平移裁切，不旋轉或縮放圖塊。矩形須在 atlas 內，且 `offsetPx + rectPx.size` 須在邏輯格內。打包保留至少 2 px 擠邊及 2 px 圖塊間距，兩者在 `rectPx` 之外。未裁切格使用 `offsetPx = (0, 0)`。
- 每片以左上角繪製，未鏡射時相對根節點平移 `(offsetPx − pivotPx) × worldUnitsPerPixel`，尺寸為 `rectPx.size × worldUnitsPerPixel`。整個角色圖層根節點共用水平符號，朝左 +1、朝右 −1。相對座標 (dx, dy) 鏡射為 (−dx, dy)。若需要將掛載軸轉成朝右角度，使用 `(180° − rotationDeg) mod 360°`。鏡射一次即可帶動圖層、掛載軸與已繪製配件，前後順序和主副手身份維持一致。

[最小 JSON 範例](paper-doll/beginner-idle-reference.json) 引用現行單格 atlas，以一幀、1 tick、非循環示範欄位。範例使用獨立的 `beginner-idle-reference` pose set，首批四幀素材使用 `beginner` 的 poseVersion 1，依下方規格製作。 [現有 atlas API](../apps/client/src/rendering/assets/catalog.ts) · [呈現時鐘](../apps/client/src/rendering/player-view.ts)

## 外觀部件與遮擋

VF.3.3b 也支援共用一張紋理的靜態外觀。每個靜態片指定素體掛載點與片內原點（相對裁切圖左上，允許在圖框外），在該幀掛載點的位置套用掛載角度。裁切時從未裁切原點減去裁切左上偏移。這類片沿用素體的畫布倍率、幀索引、遮擋及鏡射。姿勢專屬逐幀片仍使用上節的畫布相對 offset。診斷外觀在開發預覽使用自己的遮擋測試序列，以保留已驗收的 Idle pose metadata。

開發用靜態素材登錄在 sprite 的 `attachedAppearance`。每片包含 `appearanceId`、`label`、`slot`、`attachment`、pose 相容性、裁切 offset、局部原點與預設校正。髮型以同一 ID 和標籤共用 `backHair`／`frontHair`，允許其中一個 slot 缺席。五官以 `face` slot 獨立選擇。角色的 `hairId`／`faceId` 為 null 或查無登錄時，該類別略過。解析器將選擇、每素材校正與開發診斷可見性轉成圖層資料，Renderer 依當幀的掛載點及 `drawOrder` 套用。兩片都有啟用時在紋理就緒後同時呈現，診斷單片隱藏或顯式空白保留單片呈現能力。

| 部件           | v1 slot                               | 作畫規則                                       |
| -------------- | ------------------------------------- | ---------------------------------------------- |
| Back hair      | `backHair`                            | 從頭後到肩後。繞到胸前的髮束交給前側片         |
| Base body      | `baseBody`                            | 完整素體，所有姿勢必備，也是無外觀時的呈現     |
| Face           | `face`                                | 與頭部表面同姿勢，前髮與位於前側的手可遮住五官 |
| Front hair     | `frontHair`                           | 瀏海及胸前髮束，依姿勢與前手、武器、配件排序   |
| Upper clothing | `upperClothing`、`upperClothingFront` | 上衣與主要袖片為一層。跨到胸前的袖片依幀拆出   |
| Lower clothing | `lowerClothing`                       | 與腿及軀幹對位。依當幀決定腰線與上衣的覆蓋     |
| Shoes          | `shoes`                               | 一張包含兩鞋的同幀圖層。鞋底依各自接觸點校對   |
| Accessories    | `accessoryBack`、`accessoryFront`     | 一件配件可交前後兩片。v1 每個 slot 允許一片    |
| Weapon         | `weaponBack`、`weaponFront`           | 依每幀握點繪製，跨過角色或握手時可分成前後兩片 |
| 素體遮擋補片   | `bodyForeground`                      | 同幀素體的可選手指或手臂前片，放在武器之前景   |

`drawOrder` 每幀由素體規格明定。Idle 初始由後往前為 `accessoryBack → backHair → weaponBack → baseBody → lowerClothing → shoes → upperClothing → face → frontHair → upperClothingFront → weaponFront → bodyForeground → accessoryFront`。例如 Attack 蓄勢可讓 `weaponBack` 位於身後，跨身揮擊把 `weaponFront` 移到前髮前方，並以手指補片遮住握柄。Run 可讓近側袖片跨身覆蓋衣襟。Death 依倒地姿勢重排武器、髮梢及肢體。畫格素材應預先按遮擋作畫，並以排序與拆片表達前後關係。單一片一旦需要同時位於另一片前後，就拆為已定義的前後片或使用當幀手部補片。素體提供 `bodyForeground`，只有當幀的武器部件到齊且至少一片可見時才使用。補片只覆蓋須遮住武器的手部區域。

### VF.4.1b 單手武器試貼

開發武器用 `weaponAppearance` 登錄一個靜態裁切格、`mainHand`、相容 pose、`originPx`（握柄支點）、`bladeTipPx`、初始尺寸、預設校正及遮擋 slot。兩點均用裁切圖框內座標，獨立於母稿 crop offset 及 atlas padding。用兩點差算原生劍刃軸，Sprite 角度取 `mainHand.rotationDeg + calibration.rotationDeg − nativeAxisDeg`。X／Y 以鏡射前邏輯 px 加到當幀掛載，之後由同一腳底根做等比縮放及整組鏡射。非 Idle 取現有中性掛載。 [登錄](../content/assets/experimental-training-sword-01.json) · [試貼與驗證](evidence/VF4.md#vf41b-training-sword-01-integration)

單張武器使用 `weaponBack` 或 `weaponFront`，另一片用顯式空白，保留既有成組可見性規則。六片素體的靜態掛載武器在 `weaponBack` 時置於 `torso` 與 `nearArm` 之間，跟六片一起合成。離屏範圍包含旋轉後的整張劍片。Training Sword 01 的素材基準為 48 WU，預覽預設尺寸由 `defaultLengthWorldUnits` 另定。跨身姿勢若改變握拳或透視，先以實際畫格試貼前後武器 slot 與 `bodyForeground`。

歷史 VF.4.2a-F0 曾以中性頭片像素高度將單格母稿定標至 0.3125 WU／px，並比較六片與整張素體的武器遮擋。現行近戰開發入口為 Slash 02。早期單格預覽與原始作畫檔已退役，其定標與驗證仍可查閱。 [作畫與驗收](evidence/VF4.md#vf42a-f0-windup-asset-fitting)

VF.Staff.1 的 `staffCastPose` 依 PXO 圖層順序組合六片素體，頭髮及五官跟隨當幀頭片原點。每幀定義 `mainHand` 的 X／Y、以 +X 為零度的畫面角度、固定的 `weaponBack` slot 和來源時序。整套姿勢在 384 × 384 邏輯畫布、(192, 320) 腳底原點及 0.3125 WU／px 呈現。PXO 原始 offset 和 PNG 比對差異另存於素材稽核，原始 PNG 以原樣對照顯示。

Staff `weaponAppearance.staff` 以裁切後的 texture px 定義 `bottomPx`、`gripPx`、`castOriginPx`、`nativeAxis: "+X"` 及供地面警示使用的 Alpha 輪廓凸包。武器資產定義基準長度和預設長度，施法和持杖 Idle 共用單張 texture 及一個長度倍率。Staff 的 `weaponBack` 畫在所有其他圖層前方，再由 `nearArm` 覆蓋。Staff 和 `nearArm` 各自繪製，以保留遮擋順序和超出素體的武器範圍。武器與診斷點使用同一 Sprite 矩陣，再套用角色腳底、等比縮放和整組鏡射。施法播完一輪後回到 Idle 素體與外觀，所有 Idle 呼吸幀直接使用 F2 Recovery 的長杖掛載座標和角度。 [素材稽核與預覽](evidence/VF.Staff.1.md)

VF.4.2 的 `one-hand-slash-02` 採 Windup、水平 Strike、Recovery 三張完整原畫。每格的 `farArm` 可明確為 `null`，相應 slot 省略於繪製順序，必要部件就緒判定略過這一片。當格刻意隱藏的手仍可保留來源參考錨點。Frame root 為 (192, 320)，保留原畫雙腳高度差，一側的可見鞋底可比基線高至 3 邏輯 px。武器或髮片超界時按素材 bounds 延伸，仍繞同一腳底根鏡射。 [原畫與試貼](evidence/VF4.md#vf42-revised-three-keyframe-attack-animation)

開發版的 Gameplay Attack 選定 B `4/3/7` 視覺時序，比較模式另支援 A `4/1/9`。伺服器只在被接受後第 4 tick 結算一次命中。線上攻擊起點由已收到的公開狀態切換估算，命中回饋按確認事件的 tick 在呈現時間軸顯示。公開 HP、prediction、reconciliation 和中斷維持既有來源。現有 wire 資料可對齊呈現窗口，精確 swing 身分及開始 tick 仍由 server 持有。

## 相容性與回退

- `schemaVersion` 管 metadata 形狀與語意。外觀包宣告精確相同的 `poseSetId` 和 `poseVersion`。版本包含方向、畫布、縮放、根基準、clip 幀序與時長、姿勢、掛載點和 slot／遮擋契約。任一相容性條件改動都提升 `poseVersion`，共同重做受影響外觀。只更換顏色或重新打包且對位契約相同時，可以保留版本，PNG 仍照現有管線更新雜湊。
- 外觀可只交部分 clip 或幀。缺少、不相容、圖集載入失敗或圖框無效時，略過該外觀部件，保留同幀素體。若同一部件在該幀同時啟用前後片，兩片都需要有效圖框或顯式空白值才能呈現。顯式空白無須打包透明圖塊。外觀缺件始終使用該幀，並略過缺件的部件。
- 素體 clip 或所需圖框缺失時，使用現有開發版單格 Base Body。單格也無法取得時使用現有 Beginner Legacy 對應狀態，再沿用向量圖示。回退時隱藏整組 Paper Doll 部件。VF.3.3 可先只支援 Idle，其他狀態走同一條回退路徑。

## 動畫素材製作目標

以下為首輪美術打樣格數與時長。現有 simulation 與網路投影決定狀態以及狀態切換。素材時間只決定當下畫哪格，玩法時間由既有資料和 runtime 維持。 [呈現狀態優先序](../packages/simulation/src/player.ts) · [玩家戰鬥數值](../packages/game-data/src/player-combat.ts) · [受擊時間](../packages/game-data/src/initial-physics.ts)

表中的 Attack 配格保留為初期草案。現行第一組攻擊使用上節的三格與 B `4/3/7` 視覺時序。 [VF.4.2 驗證](evidence/VF4.md#vf42-revised-three-keyframe-attack-animation)

| 動畫 ID  | 目標幀數 | Loop | 作畫與時長起點                                                                                                                                                     |
| -------- | -------: | ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `idle`   |        4 | 是   | 中性、吸氣、峰值、回落，每幀 6 ticks，循環 0.8 s                                                                                                                   |
| `run`    |      6–8 | 是   | 雙側各自踏地、承重及跨步。0.4–0.53 s 起測（約每幀 2 ticks），在權威跑速下檢查足滑                                                                                  |
| `jump`   |      1–2 | 否   | 蹬離和上升伸展。2 格可用 3 ticks 起拍後保持第 2 格，由既有上升狀態切換                                                                                             |
| `fall`   |      1–2 | 否   | 過頂後收腿及準備接地。2 格可用 3 ticks 起拍後保持第 2 格，由既有下降狀態切換                                                                                       |
| `attack` |      5–6 | 否   | 基礎攻擊 4 蓄勢／1 生效／9 恢復 ticks。5 格可用 [2, 2, 1, 4, 5]，6 格可用 [2, 2, 1, 3, 3, 3]。第 2 號格畫出揮擊關鍵姿勢。既有命中 tick、18 tick 冷卻與中斷規則照舊 |
| `hurt`   |        2 | 否   | 受力及收回，每格 3 ticks 作為現行 6 tick 受擊窗口的起點                                                                                                            |
| `death`  |      4–6 | 否   | 失衡、倒下、落地並保持末格至既有重生。首輪可每格 4 ticks，重生仍由現行 90 tick 延遲控制                                                                            |

對 Attack，以上配置是對齊既有 windup／active／recovery 的製作用參考。現行 client 的起始相位依本機預測／校正或遠端快照觀察到狀態的時間，與 server 接受的 tick 可能有差距。VF.3.3 可驗證正常播放與截斷，若未來需要逐 tick 對齊遠端生效格，另外提出狀態起始相位的設計及授權。

## Idle sprite sheet 交件

1. 交付一份原生朝左 8-bit RGBA PNG，四格由左至右排列。單格 384 × 384 px，整張 1536 × 384 px，原稿格之間無額外 gutter。格左上為 (0, 0)、(384, 0)、(768, 0)、(1152, 0)。每格先按自己的左上角量座標，對應 sheet 腳點為 (192, 320)、(576, 320)、(960, 320)、(1344, 320)。
2. frame 0 採現在的中性左向實圖作姿勢和比例準線。frame 1 吸氣，胸肩開始抬升。frame 2 為呼吸峰值，頭和胸肩上移約 2–4 畫布 px。frame 3 回落並接回 frame 0。雙腳在同一對 x 接觸點與 y = 320 留地。只讓頭、肩、軀幹、手臂及對應外觀有溫和位移，固定畫格、頭身與整體縮放。四格各 6 ticks。
3. 每格四邊至少留 8 px 全透明安全距，無投影、背景、格線及標註。以本文件的中性實圖邊界作對位起點，保留整個邏輯原尺寸供不同外觀與姿勢使用。每格交附掛載點資料和當幀 `drawOrder`。未來各外觀 sheet 沿用相同尺寸、排列、姿勢與 frame index。使用原始 PNG 做原畫參考時另交新的工作檔或輸出。
4. 驗收時先量 PNG 尺寸、alpha 邊界與腳底接觸。將四格裁切後按 offset 放回畫布與未裁切輸出比對像素。以 80 world units 和 24 × 48 碰撞框在平地預覽兩方向，循環多次逐格核對腳點、頭身、剪影、亮邊以及第 3 格接回第 0 格時的跳動。後續有外觀試件時再驗證戴／卸時的同步取幀、髮束與袖口遮擋、握點、缺件與左右鏡射。

VF.4.0b 由現有圖集、Idle metadata 和六片素體資料衍生作畫模板。`guide_*` 與 `editable_asset*` 只用於 authoring 文件。交件仍以當幀的正式 slot、掛載、`drawOrder` 與裁切 offset 為準。Attack 草稿格提供作畫座標，日後以實際原畫確認各姿勢對應的掛載點與排序。 [Production Sheet 使用說明](paper-doll/beginner-production-sheet.md)

## VF.3.3 renderer 實作順序

1. 在契約確認並取得真實 Idle 交件後，延伸開發資產登錄及現有 validator，保留 atlas ID、rect、雜湊、來源及署名。檢查固定畫布／腳點／倍率、版本、連續索引、時長、矩形及當幀遮擋 slot 對應。範例 metadata 先供驗證規則對照。 [資產規則](ASSETS.md#vf3-開發用角色素材)
2. 沿用共用 Beginner view、atlas scope、資產生命週期及現行 position／facing／visualTick。以一個 Idle 幀解析結果更新其部件及 draw order，角色圖層根節點套用單一縮放與鏡射，碰撞和腳底標記仍用世界座標。VF.3.3b 以幾何測試圖驗證前髮、後髮及臉的 slot。
3. 聚焦測試涵蓋時間邊界、循環、失效版本、圖集裁切還原、部件缺件、排序與鏡射，並驗證狀態變更時所有部件同時切換。瀏覽器驗證使用本機、同房遠端、手機橫向和反覆切圖／卸載，記錄畫格對位及 atlas 釋放。其餘 clip 按實際素材交件逐步接入。

## VF.3.4b.1a Modular Base Body & Clothing

本節保留 VF.3.4b.1a 的方案比較與設計理由。實際 metadata 與已核定的 MVP 鏡射規則見 [VF.3.4b.1b 核定契約](#vf34b1b-核定契約)。整組共用 384 × 384 邏輯畫布、(192, 320) 腳底、0.3125 world unit／px、80 world units 中性高度、左向原稿和現有掛載點。Idle 四幀各 6 ticks／800 ms，預覽 0.5x／1600 ms。部件裁切記錄各自的 `offsetPx`，以 `(offsetPx − pivotPx) × scale` 放回同一畫布。五官與髮型沿用現有圖框、原點、錨點及校正。 [程式與素材稽核](evidence/VF3.md#vf34b1a-modular-base-body--clothing-contract)

### 素體拆分選擇

| 方案             | 服裝、動作與武器適用性                                                                                                                                                                                                                                     | Idle 可拆性、美術與執行成本                                                                                                                                 |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A · 4 片         | `head`、`torsoAndLegs`、`farArm`、`nearArm`。可獨立排序雙袖，雙腿分開時可疊褲鞋。Run 跨步或 Jump 收腿時，近側裸腿若需遮住遠側鞋面，合併的素體無法把鞋放在兩腿之間。Attack 可將武器放在軀幹與手臂之間，握柄跨過同一隻手時需另畫補片。整手套可對位在手臂上。 | Idle 只需標記下顎及兩側臂線，避開骨盆接縫。每人 4 個素體 Sprite，成本最低。日後一旦出現跨腿遮擋，需再拆素體、褲鞋及回填受影響的畫格。                       |
| B · 6 片（建議） | `head`、`torso`、`farArm`、`nearArm`、`farLeg`、`nearLeg`。Run 可在遠鞋後續畫近腿，Jump 可把膝腿排至衣襬之前，Attack 可將武器排到手臂前或後。手套覆在同側臂片，手指夾握以現有 `bodyForeground` 的局部補片處理。                                            | 多一組骨盆／雙腿邊界，Idle 已驗證可確定性分配可見像素。走跑新姿勢需各自作畫。每人 6 個素體 Sprite，排序及快取沿用現有機制。日後有具體握持需求才加局部前片。 |
| C · 7 片以上     | 在 B 加掌、前臂、腳等。能在同一手臂內穿插更多遮擋，適合確實需要跨過腕掌的武器或手套變體。Run、Jump 的褲鞋及一般 Attack 握持可先用 B。                                                                                                                      | Idle 在腕、踝及手指都缺獨立輪廓，更多共用陰影與描邊須人工分配。每幀輸出、圖集框及 Sprite 隨拆片增加，另需驗證更多視覺接縫和排序關係。                       |

B 是本提案滿足雙袖和雙側褲鞋深度的最小拆分。臂片含手，腿片含腳，頭片含耳，頸部露出部分歸軀幹。以目前一張 `baseBody` 為基準，A 每角色多 3 個、B 多 5 個素體 Sprite，20 人分別多 60、100 個，服裝及其他外觀另計。沿用 atlas 可共享 texture source。實際批次、GPU 配置及 frame time 須量測。

### 位置、持握與鏡射

| 概念                  | 契約                                                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Anatomical left/right | 角色自身的左右。畫面 X、朝向或 slot 名稱皆無法證明解剖身份。                                                                    |
| Visual near/far       | 原生姿勢中靠近／遠離觀者的作畫身份，作為手臂、袖、腿、褲、鞋的配對依據。交叉動作可逐幀重排，部件身份由原畫標記。                |
| `mainHand`／`offHand` | 主／副持握掛載身份。現行 Idle 為近手主握、遠手副握。未來若姿勢中的對應改變，由該幀原畫／掛載資料給定握點，避免依 X 或深度推算。 |
| `drawOrder`           | 素體逐幀決定由後至前的 slot 順序。繪製深度可隨姿勢變化，鏡射保留同一份順序及同一 slot 身份。                                    |

整組繞腳底鏡射一次。右向點位為 `x' = 2 × pivotPx.x − x`、`y' = y`，若需要匯出右向角度，使用 `(180° − rotationDeg) mod 360°`。武器沿用當幀主／副握點與握柄作畫方向，當幀手指補片一起鏡射。左右不對稱的單袖、徽記、文字與武器也會反轉，畫面側會交換。若未來美術要求文字在兩向都正讀、徽記保持解剖側，或固定角色慣用手在不同視角下仍保有解剖身份，需另立朝向素材或欄位契約。此提案以現行鏡射的視覺一致性為準。

`head`、`face`、`torso`、`mainHand`、`offHand`、`foot`、`nearSole`、`farSole` 已足以驗證此拆分。只有實際試件需要固定於骨盆並獨立轉動時，才增列 `pelvis`。若袖口需有相對掌心獨立的旋轉軸，再由該素材提出腕掛載點。

### Clothing Layer Contract

一件服裝依 `appearanceId` 解析成一組可用片，玩家選一個服裝 ID。依類別允許下列 slot，服裝只宣告自己提供的片。每一 slot 當幀至多一片，素體提供順序，服裝提供圖框或掛載，沿用相同 pose set、clip 和幀索引。V1 原 slot 及其排序繼續服務舊路徑。

| 服裝 | 提案 slot                                                                        | 作畫與定位                                                                                                                           |
| ---- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 上衣 | `upperClothing`（軀幹衣片，對應候選 `torsoClothing`）、`farSleeve`、`nearSleeve` | 無袖、短袖、單袖、長袖皆可以零至兩個同側袖 slot 表示，覆蓋長度由圖框畫法決定。每片袖排在對應手臂前方，兩者共同參與與軀幹衣片的遮擋。 |
| 下身 | `farLegClothing`、`nearLegClothing`                                              | 對應褲腿，長短與有無單側由圖框決定。跨腰連片可依同幀遮擋分配到兩片。若一個跨腰片確實需有獨立深度，再針對該畫格決定拆片。             |
| 鞋   | `farShoe`、`nearShoe`                                                            | 跟隨各自腿的姿勢與接觸點。完整覆蓋鞋底時保留腳底基準。                                                                               |
| 手套 | `farGlove`、`nearGlove`（預留）                                                  | 薄手套可直接覆在同側手，整掌變形或指節遮擋時使用姿勢片評估。實際素材出現後再接入。                                                   |

- **Static attached layer** 適用於整片相對既有掛載點只平移／旋轉的部件。沿用 `spriteId`、`attachment`、`originPx` 與可選校正。胸前徽章可以跟 `torso`，Idle 鞋只有在形狀及接觸點固定時可跟自己的 sole。覆蓋骨盆、褲腿、鞋或雙臂的衣片各自選擇合適的座標，Idle 固定區（y ≥ 274 與骨盆核心）不能跟著胸肩呼吸滑動。
- **Pose-specific frame layer** 用於袖口變形、跨腰衣襬、屈膝褲形、腳踝及鞋尖轉動等情形。每幀以獨立裁切框與畫布 `offsetPx` 對位。先試作診斷長袖和短袖所需的外形；實際 Run、Jump、Attack 衣片隨該姿勢的原畫製作。
- **Explicit empty frame** 使用 `null` 表示已交付的 slot 於該幀刻意無像素，例如袖口完全被軀幹遮住。整件從未提供的 slot 直接省略，例如背心的兩袖。某 clip 一旦宣告交付一個姿勢片，該 clip 每幀應給有效圖框或 `null`。未交付的 clip 可省略。這三種情形與圖框缺失、版本不合或載入失敗分別處理。單件服裝當幀應呈現的有效片就緒後一起可見，顯式空白視為已就緒。載入失敗時略過該件，其他有效外觀與完整素體繼續顯示。

### 逐幀排序示例

以下每列只示範一個畫姿，由後往前。成品每幀按實際遮擋提供 `drawOrder`，同版本衣物共用該幀順序。表中省略與示例無關的可選片。

| 畫姿                      | 概念順序                                                                                                                                                                            | 驗證重點                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| Idle · 站姿               | `backHair → farArm → farSleeve → farLeg → farLegClothing → farShoe → nearLeg → nearLegClothing → nearShoe → torso → upperClothing → nearArm → nearSleeve → head → face → frontHair` | 上衣遮遠臂／袖及褲腰，近臂仍在上衣前，袖蓋對應上臂並露出掌心。無服裝時保留現有後髮、頭、臉、前髮的相對順序。 |
| Run · 近腿交叉向前        | `backHair → farArm → farSleeve → farLeg → farLegClothing → farShoe → torso → upperClothing → nearLeg → nearLegClothing → nearShoe → head → face → frontHair → nearArm → nearSleeve` | 近側裸腿可遮遠鞋。若抬起的近膝壓過衣襬，此幀把近腿放在衣片前。其他步態可改雙腿與衣襬關係。                   |
| Jump · 雙腿後收、近臂抬起 | `backHair → farArm → farSleeve → farLeg → farLegClothing → farShoe → nearLeg → nearLegClothing → nearShoe → torso → upperClothing → head → face → frontHair → nearArm → nearSleeve` | 腰與長襬蓋住收起的褲腰，兩鞋跟各自腳形。抬手可遮臉或髮束。                                                   |
| Attack · 主手跨身揮擊     | `backHair → farArm → farSleeve → farLeg → nearLeg → torso → upperClothing → head → face → frontHair → nearArm → nearSleeve → weaponFront → bodyForeground`                          | 揮擊片位於身體前，局部手指覆在握柄上。蓄勢幀可把 `weaponBack` 放在所有素體片之前，當幀可省略前武器片。       |

如果同一幀的劍刃在軀幹前、同一把武器的柄尾同時在軀幹後，用現有 `weaponBack`／`weaponFront`。握柄覆在掌面且手指又覆在握柄上時，使用當幀的 `bodyForeground`。長衣襬若必須在同一幀同時覆住遠腿並繞到近腿後，先用腿片與衣片的相對排序驗證。只有同一衣片確實需要位於同一部位的前後兩處時，才評估以已保留的 `upperClothingFront` 作局部衣片。這些拆片由畫姿資料決定。

### 建議 metadata 結構

在開發 manifest 的原 Idle sprite 旁加選用的 `modularIdlePose` 資料，提議使用 `schemaVersion: 2`、`poseSetId: "beginner"`、`poseVersion: 2`。沿用原 `idlePose` 的頂層畫布、腳底、方向與 `clips.idle.frames` 欄位。V2 每幀的 `layers` 包含六個必要 slot，`drawOrder` 各列一次，且沿用同幀的 `index`、`durationTicks` 和 `attachments`。下例為欄位摘錄，`head` 的中性 offset 使用本次量測值。

```json
{
  "schemaVersion": 2,
  "poseSetId": "beginner",
  "poseVersion": 2,
  "clips": {
    "idle": {
      "loop": true,
      "frames": [
        {
          "index": 0,
          "durationTicks": 6,
          "layers": {
            "head": { "spriteId": "beginner-modular-head", "offsetPx": { "x": 114, "y": 64 } }
          }
        }
      ]
    }
  }
}
```

`spriteId` 指向已驗證 atlas sprite 的 `clips[animationId].frames[index]`。`atlasId` 及 `rectPx` 由該引用解析，metadata 無須重複圖集座標。每張框依裁切尺寸檢查邏輯畫布範圍與 atlas 邊距。衣服可沿用 `appearanceId`、`label`、pose 相容欄位，建議一件服裝的 `attachedLayers[slot]` 使用現有靜態片形狀，`clips[animationId].frames[index].layers[slot]` 使用上例的圖框引用或 `null`。若圖集省略空白幀或重用相同圖框，該引用可提供 `textureFrameIndex` 指向同 clip 緊湊圖框陣列的索引，預設為 pose 的 `index`。選擇畫姿仍由素體的時鐘決定。每個 slot 在同一件服裝採 static 或 pose 其中一種。下例為同件上衣的片段。

```json
{
  "appearanceId": "diagnostic-shirt",
  "label": "Diagnostic shirt",
  "poseSetId": "beginner",
  "poseVersion": 2,
  "clips": {
    "idle": {
      "frames": [
        {
          "index": 0,
          "layers": {
            "upperClothing": { "spriteId": "diagnostic-shirt-body", "offsetPx": { "x": 169, "y": 214 } },
            "farSleeve": null,
            "nearSleeve": { "spriteId": "diagnostic-shirt-near-sleeve", "offsetPx": { "x": 209, "y": 217 } }
          }
        }
      ]
    }
  }
}
```

保留 v1 髮與臉的登錄及校正。在驗證器核對 v2 各幀的既有錨點／角度、圖層相對關係與中性對位後，為已驗證的靜態外觀明確宣告可用於 poseVersion 2，避免對所有 v1 外觀做隱式放行。其餘外觀須交相容版本。中性回退作畫資料明確引用 `idle` 第 0 幀，與 live Run 等呈現狀態分開。 [VF.3.4b.1b 實作與驗收計畫](VISUAL_FOUNDATION.md#vf34b1a-modular-base-body--clothing)

## VF.3.4b.1b 核定契約

採六片素體方案，主副手與視覺近遠維持原契約。MVP 整組以腳底為根水平鏡射，非對稱服裝、飾品及武器隨方向翻轉。手與腳各留在臂片、腿片。握柄若需要獨立遮擋，可由具體武器姿勢評估 `bodyForeground`。

模組化 sprite 與 `modularIdlePose` 放在獨立的開發圖集登錄，由 head sprite 持有資料。v2 的畫布、腳底、比例、每幀時長及八個 attachment points 直接沿用已驗收的 v1 pose。v2 frame 保存 `index`、新增 slot 的 `drawOrder` 與六筆 `layers`。每筆引用同畫格索引的 sprite 框與獨立 `offsetPx`。同姿勢的 v1 路徑使用 v1 order，v2 使用 v2 order，切換原始或模組化時一次切換整個素體。三個診斷上衣 slot 由同一件 `diagnostic-shirt` 的逐幀資料定義，允許顯式 `null`。當幀已宣告的其他衣片可繼續呈現。必要素體片缺圖則整組退回 v1，並略過診斷上衣。

Idle 的 v2 素體與診斷衣片占一段連續的排序區間。先以邏輯像素位置合成該段，再沿用整組比例和線性取樣，以避免分層邊界各自線性過濾後重疊混合。後髮留在區間後方，臉和前髮留在前方，沿用原本的掛載與取樣。非 Idle 的模組化取幀固定為 `idle/0`。

### 首件正式上衣交件規格

- 以已驗收四個左向 Idle 畫姿為參考，逐幀在 384 × 384 邏輯格畫 8-bit RGBA。各片分別交四格圖及同畫格索引，足點 (192, 320)，畫布倍率 0.3125 world unit／px，四邊至少 8 px 透明。提供可編輯分層工作稿，以便修整袖口或衣襬。
- 一件上衣交一個 ID。使用 `upperClothing` 作軀幹衣身，按服裝剪裁交 `farSleeve`／`nearSleeve`。袖口應蓋同側上臂並按設計露出掌心。從未供應的片應在正式服裝登錄設計中明確標記為不使用。已供應但於某幀刻意隱藏的片交 `null`。VF.3.4b.1b 的診斷格式對每幀要求三個 slot 都有值或 `null`。
- 以素體當幀順序檢查遠袖在衣身後、近袖在衣身前及頭髮／五官層次。衣身與袖片對位使用逐幀像素或與已驗證姿勢一致的描線，衣襬跨固定骨盆須逐幀定位。交件需附原始片、合成參考及裁切座標，評估黑白底接縫與原生／鏡射觀感。
- 診斷上衣使用純色覆蓋測試。正式服裝需另行審核輪廓、縫線、描邊、髮尾和衣領的重疊。現有來源只提供已露出的素體像素。若設計露出當前被遮住的腋、掌背或骨盆表面，須先提交補繪需求和對位圖。新動作素材依各動作的原畫另行交付。

### VF.3.4b.2 開發服裝資產與校正

實際美術服裝可由獨立開發 atlas 的衣身 sprite 登錄 `poseClothing`。以 `poseSetId: "beginner"`、`poseVersion: 2` 明定相容性，沿用三個上衣 slot、四個 `idle` 索引與原素體的逐幀順序。同幀已登錄的非空衣片全部就緒才可顯示。衣物來源以最近鄰取樣放到既有 1x 離屏群組，合成後維持整組線性取樣。

同件服裝的三片共用校正，以中性邏輯畫布中的 `originPx` 為縮放中心。偏移與等比縮放在角色鏡射之前套用，五官與髮型各自沿用原校正。Hoodie 01 的帽兜歸衣身，頭、臉和髮使用原順序。
