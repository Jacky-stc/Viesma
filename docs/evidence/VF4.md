# VF.4.0 Combat Visual & Game Feel Audit

2026-11-28，`DESIGN_REVIEW`。以下使用現行工作樹，基準 Git HEAD 為 `8ff5459`，包含原先未提交的六片素體與外觀預覽。設計提案、素材交件及後續任務另列在 Visual Foundation。M4 歷史測試作為相容基線，這次的實際時間以程式與新取樣為準。 [設計與任務](../VISUAL_FOUNDATION.md#vf4-combat-visual--game-feel) · [M4 證據](M4.md) · [遊戲規則](../GAME_DESIGN.md#4-combat) · [架構與 wire 契約](../ARCHITECTURE.md#52-server--client)

## 權威流程與現行時間軸

T 是 server 在固定步進接受 swing 的 tick。Simulation 與本地 physics 都以 30 Hz（每 tick 約 33.33 ms）運行，房間公開 patch 為 100 ms。輸入到 T 包含本地取樣、傳輸及 server dequeue，畫面的下一幀還受 patch、傳輸和瀏覽器渲染時間影響。 [tick](../../packages/domain/src/simulation-time.ts#L1) · [世界固定步進](../../apps/server/src/runtime/world-coordinator.ts#L720) · [房間 patch](../../apps/server/src/adapters/map-room.ts#L46)

| 時點                                   | 現行行為與程式位置                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 鍵盤／觸控                             | J 和「攻」走相同 attack edge。按住或鍵盤自動重複沒有追加 edge。每次固定步進消費 edge，交給帶 seq、connectionEpoch、mapEpoch 的 `InputFrame`。 [按鍵及觸控](../../apps/client/src/input/browser-input.ts#L4) · [edge](../../apps/client/src/input/input-state.ts#L25) · [取樣／送出](../../apps/client/src/multiplayer/run-multiplayer.ts#L781)                                                                                                                                                                                                                                                                                                                                                                                              |
| 本機預測                               | 本機記錄並送出 `attackPressed`。Controller 只以輸入預測位移與跳躍，沒有 attack start event。收到 checkpoint 後驗證房間、epoch、life、tick 及 ACK 邊界，恢復 controller，剪掉已結案輸入並重播其餘輸入；重播不再發送，也不結算攻擊。線上本人畫面採 checkpoint 恢復後的 Attack／Hurt，位置校正與 pose 各自取樣。本地測試場的 action fixture 是另一條路徑。 [記錄與重播](../../apps/client/src/multiplayer/local-prediction.ts#L33) · [checkpoint](../../apps/client/src/multiplayer/run-multiplayer.ts#L642) · [呈現](../../apps/client/src/multiplayer/run-multiplayer.ts#L862) · [本地場 fixture](../ARCHITECTURE.md#102-m14-平台測試場輸入)                                                                                                 |
| T，接受（0 ms）                        | Room 驗證綁定、格式、序號、epoch、限流及角色狀態，六幀 FIFO 每角色每 tick 取最多一幀，過期門檻 200 ms，淘汰／衝突不重入。Simulation 要求當前 fresh edge、cooldown 到期、角色有權開始，並由控制器解析 Hurt／Death。建立 `swing = { attackId, acceptedTick, inputSeq }`，解除 spawn protection，從 T 計冷卻。接受當 tick 的 `moveX` 定朝向，`moveX=0` 採前一朝向。 [輸入佇列](../../apps/server/src/runtime/map-runtime.ts#L351) · [出隊](../../apps/server/src/runtime/map-runtime.ts#L406) · [攻擊准入](../../packages/simulation/src/combat.ts#L45) · [建立 swing](../../packages/simulation/src/step.ts#L126) · [朝向與動作](../../packages/simulation/src/player-controller.ts#L58)                                                      |
| T–T+3，windup（0–133.33 ms）           | Attack facing 保持鎖定，角色內部 facing 可隨移動輸入更新。地面與空中仍步進水平移動與跳躍物理，可同 tick jump＋attack，也可在空中另按 Attack。有效傷害可把 windup 改成 Hurt 並取消後續 active；死亡或墜入 void 也會清除攻擊。 [動作與物理](../../packages/simulation/src/player-controller.ts#L19) · [取消與傷害](../../packages/simulation/src/combat.ts#L138) · [死亡／void](../../packages/simulation/src/step.ts#L139)                                                                                                                                                                                                                                                                                                                   |
| T+4，active（133.33–166.67 ms）        | 現有程式只判定一次，條件是 `tick - acceptedTick === windupTicks`。先步進角色和怪物，再依 accepted tick、character ID、input seq 結算玩家 swing，目標以 monster ID 順序，最多三個成功命中。判定矩形由**當 tick 玩家 body 中心**沿鎖定朝向延伸 0–48 world units，高度為中心 Y ±20，邊界含等號。目標取怪物錨點上方 12 world units，檢查中心連線的 solid 遮擋；dead、return、spawning、已記錄 swing 及不符 encounter boundary 的怪物跳過。 [平衡](../../packages/game-data/src/player-combat.ts#L19) · [步進順序](../../packages/simulation/src/step.ts#L69) · [判定與排序](../../packages/simulation/src/combat.ts#L64) · [玩家中心](../../packages/simulation/src/player.ts#L127) · [目標中心](../../packages/simulation/src/monster.ts#L100) |
| T+4，傷害／HP                          | 每個合法目標以 `max(1, attackPower − defense)` 計算，依 server RNG 各自判暴擊，Beginner starter 為 500 bps，暴擊取 `floor(raw × 1.5)`，有效傷害以剩餘 HP 封頂。權威先扣 HP 及更新帳本，首次歸零時轉 RewardPending 並記 death claim，然後留存公開傷害事件。同 tick 玩家先結算，已死亡怪物不會再打。 [屬性及暴擊](../../packages/game-data/src/player-combat.ts#L42) · [命中](../../packages/simulation/src/combat.ts#L108) · [HP 與死亡](../../packages/simulation/src/encounter-rewards.ts#L142) · [玩家先結算](../../packages/simulation/src/combat.ts#L190)                                                                                                                                                                               |
| T+4 之後的 patch／client               | Server snapshot 帶已更新公開 HP／state。Colyseus 在 patch 後發 `CombatDamage` batch 和 owner checkpoint，各用當次 snapshot 的 tick。Client 先學到世代與生命，按房間、同 tick、event ID、生命／世代接收，之後下一次 render 取樣顯示數字與怪物受擊色。緊接的公開 HP 與 event 到帳時點很近，遠端 actor pose 另用 3 ticks（100 ms）的插值延遲，兩者可錯相。 [公開投影與事件](../../apps/server/src/runtime/map-runtime.ts#L518) · [發送](../../apps/server/src/adapters/map-room.ts#L148) · [接收](../../apps/client/src/multiplayer/run-multiplayer.ts#L525) · [遠端取樣](../../apps/client/src/multiplayer/remote-presentation.ts#L160) · [畫面](../../apps/client/src/rendering/world-renderer.ts#L328)                                      |
| T+5–T+13，recovery（166.67–466.67 ms） | 保持 `attack` 及鎖定朝向，沒有後續 active hit。T+14 回到現行 locomotion，Hurt／Death 可能提早切換；冷卻起點保留 T。 [結束條件](../../packages/simulation/src/combat.ts#L59) · [呈現優先序](../../packages/simulation/src/player.ts#L144) · [受擊與死亡](../../packages/simulation/src/combat.ts#L157)                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| T+18，重新可用（600 ms）               | CD 自接受計 18 ticks，新 edge 才能啟動下一次。按在 cooldown 或無法開始的 Hurt 階段會被消費，沒有排到日後。實作在 Hurt 剩 1 tick 時可依當 tick 新 edge 離開 Hurt；受傷本身為 6 ticks，且只在有效傷害時中止，30 ticks 傷害免疫會捨棄後續傷害。Village 不啟用 combat；authority 亦可因 reward admission 停止接新 swing。 [cooldown](../../packages/simulation/src/combat.ts#L45) · [Hurt 遞減與動作優先序](../../packages/simulation/src/player-controller.ts#L19) · [Hurt 時長](../../packages/game-data/src/initial-physics.ts#L21) · [傷害免疫](../../packages/simulation/src/player-lifecycle.ts#L87) · [房間准入](../../apps/server/src/runtime/map-runtime.ts#L469) · [Village](../../packages/simulation/src/step.ts#L75)               |

怪物以目標角色及其生命鎖定，前搖 9 ticks、單次 active 1 tick、恢復 8 ticks、冷卻 30 ticks。Active 檢查存活、保護、射程及遮擋，按物防／魔防計算後進現有玩家 Hurt／Death。Monster 公開只投影一個 `attack`，不公開此三段、target 或 encounter；Chase／Return 皆投影 `patrol`。擊殺後由 receipt 驗證進 Dead，屍體 30 ticks，隨後隱藏並等 300 ticks，重生更新 ID／generation。 [AI 平衡](../../packages/game-data/src/monster-ai.ts#L43) · [AI 分段與生命週期](../../packages/simulation/src/monster-ai.ts#L185) · [怪物命中](../../packages/simulation/src/combat.ts#L135) · [公開狀態](../../apps/server/src/runtime/map-runtime.ts#L535)

### 身分與同步邊界

- **Simulation。** 每次接受的玩家 swing 取得 `nextAttackId()`，從 runtime 的 ID 工廠取得。Active 當 tick 去重，對同一怪 encounter 帳本也記住 `attackId`；同一 swing 命中兩隻怪會有兩份命中事件，各含 attackId、目標和 encounterId。怪物攻擊的 simulation 事件使用 `attackStartedTick`、目標角色、怪物和 encounter。 [ID 工廠](../../apps/server/src/runtime/map-runtime.ts#L126) · [命中事件與去重](../../packages/simulation/src/combat.ts#L21) · [帳本](../../packages/simulation/src/encounter-rewards.ts#L142)
- **Wire。** `CombatDamage` 使用 room-local 遞增 `id`，一個 target/結果一筆，batch 包 `mapInstanceId` 與 `serverTick`。Event 含結算 tick、有效傷害、critical、目標資料與結算當時位置。怪物綁 generation，玩家綁 lifeStartedTick／mapEpoch。沒有 attacker、attackId、acceptedTick 或 phase。自己的 checkpoint 只給 Attack kind／facing，遠端只取狀態／朝向；兩路皆無精確的 swing 起點。 [公開事件](../../packages/protocol/src/combat-damage.ts#L7) · [事件產生](../../apps/server/src/runtime/map-runtime.ts#L167) · [checkpoint](../../apps/server/src/runtime/map-runtime.ts#L555) · [公開角色](../../packages/protocol/src/map-room.ts#L37)
- **消費。** Server 短暫保留 12 ticks／至多 128 筆，依上一個 patch tick 選出新增資料。Client 驗證範圍、排序、世代、同房同 snapshot tick、新綁定基線及高水位 ID。同樣的 batch 重送只播一次；若資料落後既有快照或目標已換世代則略過。重連／轉場清理事件及 Sprite。這是純視覺事件，無歷史重播。 [限制／驗證](../../packages/protocol/src/combat-damage.ts#L4) · [保留與選取](../../apps/server/src/runtime/map-runtime.ts#L477) · [事件接收與清理](../../apps/client/src/multiplayer/combat-presentation.ts#L19) · [場景啟用與重置](../../apps/client/src/multiplayer/run-multiplayer.ts#L350)

## 戰鬥視覺能力

分類 1 為已存在且可重用，2 為已存在且需改善，3 為尚未實作，4 為 MVP 暫時不需要。

| 能力                  | 分類 | 現況                                                                                                                                                                                                                                                                                                                                                                                                                             |
| --------------------- | ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 攻擊動畫狀態          | 2    | 本人 checkpoint 與遠端快照皆有 Attack。Legacy 是兩格、每格 5 ticks、末格 hold。開發 Paper Doll、Animated Base Body 於非 Idle 固定中性，畫面缺少攻擊專屬姿勢。 [角色 view](../../apps/client/src/rendering/assets/sprite-views.ts#L111) · [Legacy atlas](../../content/assets/manifest.json#L81)                                                                                                                                  |
| 每幀武器掛載          | 2    | Idle 有逐格 `mainHand`／`offHand` 及角度，其他動作取 F0。Training Sword 是裝備及攻擊屬性，外觀 resolver 沒有武器實裝。 [掛載](../../apps/client/src/rendering/assets/catalog.ts#L27) · [裝備來源](../../packages/game-data/src/player-combat.ts#L9) · [外觀解析](../../apps/client/src/rendering/assets/character-appearance.ts#L63)                                                                                             |
| 武器前後遮擋          | 1    | `weaponBack`／`weaponFront` 成組依當格 drawOrder 選取，至少一片有紋理才畫 `bodyForeground`。持握素材需提供對應圖層。 [排序與回退](../../apps/client/src/rendering/assets/paper-doll-view.ts#L112)                                                                                                                                                                                                                                |
| 攻擊軌跡              | 3    | Legacy 已把劍畫在攻擊幀裡，向量回退也有臨時劍。沒有獨立動作軌跡、active 標記或 swept 匯出。 [Legacy 圖源](../../content/assets/draw-graybox.mjs#L62) · [向量劍](../../apps/client/src/rendering/world-graphics.ts#L106)                                                                                                                                                                                                          |
| 命中特效              | 3    | 已有權威入口和傷害圖層，當前只新建文字並令目標短暫染色。 [效果繪製](../../apps/client/src/rendering/world-renderer.ts#L328)                                                                                                                                                                                                                                                                                                      |
| 怪物 hit flash        | 2    | `progress < 0.2` 驅動粉紅 tint `0xff9b94`，在 800 ms 顯示時長下名義 160 ms，隨 render 取樣。非亮度閃白；怪物無受擊 pose。 [觸發](../../apps/client/src/rendering/world-renderer.ts#L328) · [著色](../../apps/client/src/rendering/assets/sprite-views.ts#L286) · [計時](../../apps/client/src/multiplayer/combat-presentation.ts#L3)                                                                                             |
| 怪物視覺受擊動作      | 3    | 怪物取 idle sprite clip。自身 Attack 才有固定傾斜和橘 tint，屍體旋轉，RewardPending／Dead 降低透明度。被打只觸發上列 tint。 [怪物 view](../../apps/client/src/rendering/assets/sprite-views.ts#L286)                                                                                                                                                                                                                             |
| Damage number         | 2    | 有效傷害以白字帶深色描邊，字體 render 環境單位 20，由事件座標向上 32 world units、約後半段淡出，800 ms 到期。怪物腳底上方 22 world units 是起點；怪物視覺跟遠端插值，事件文字採結算 pos，可能稍有偏離。同區多目標沒有額外避碰。公開 HP 可在診斷讀取；目前怪物 view 無血條。 [文字與生命週期](../../apps/client/src/rendering/world-renderer.ts#L328) · [怪物投影](../../apps/client/src/multiplayer/remote-presentation.ts#L179) |
| Critical hit feedback | 2    | Event 有 critical flag。文字從白色切到金色，另有的字形、衝擊造型、閃白時序和聲音尚未出現。 [critical 標記](../../packages/protocol/src/combat-damage.ts#L11) · [字色](../../apps/client/src/rendering/world-renderer.ts#L334)                                                                                                                                                                                                    |
| Camera shake          | 3    | 攝影機依位置 follow、clamp 和縮放；目前無戰鬥位移。 [follow](../../apps/client/src/rendering/camera.ts#L23) · [世界變換](../../apps/client/src/rendering/world-renderer.ts#L268)                                                                                                                                                                                                                                                 |
| Visual hit stop       | 3    | rAF 依現有 pose 與 clock 取樣，無任何受擊停格控制。 [rAF 呈現](../../apps/client/src/multiplayer/run-multiplayer.ts#L862)                                                                                                                                                                                                                                                                                                        |
| Audio playback        | 3    | 線上 attack 與 damage callback 沒有音效播放器、音量或靜音路徑。 [輸入至 render](../../apps/client/src/multiplayer/run-multiplayer.ts#L781) · [damage callback](../../apps/client/src/multiplayer/run-multiplayer.ts#L566)                                                                                                                                                                                                        |
| Effect lifecycle      | 1    | Event aging、目標失效剔除及以 ID 建立／銷毀 Text 都可重用。 [事件時間](../../apps/client/src/multiplayer/combat-presentation.ts#L38) · [Text 回收](../../apps/client/src/rendering/world-renderer.ts#L333)                                                                                                                                                                                                                       |
| Effect pooling        | 4    | 同 ID 跨 rAF 重用既有 Text；結束後 destroy，沒有跨事件 pool。先量多目標及房間並發的分配成本。 [Text map](../../apps/client/src/rendering/world-renderer.ts#L333)                                                                                                                                                                                                                                                                 |
| 多人 event 去重       | 1    | Room、snapshot 基線、單調 event ID、世代和生命篩選都可重用；無 swing-level wire identity。 [去重](../../apps/client/src/multiplayer/combat-presentation.ts#L29)                                                                                                                                                                                                                                                                  |
| 地圖轉場清理          | 1    | Scene 切換、重連及 renderer reset 清空 active events、Text、怪物與遠端角色。 [scene 生命周期](../../apps/client/src/multiplayer/run-multiplayer.ts#L350) · [room Sprite 回收](../../apps/client/src/rendering/world-renderer.ts#L158)                                                                                                                                                                                            |

## 實際遊戲證據

### 環境與重現

Windows 11、Intel i7-1355U、Node v24.18.0、pnpm 11.19.0、Vite 8.3.8、PixiJS 8.23.0、Playwright 1.65.1、Chromium 159.0.8154.6。兩個獨立 browser context，viewport 1080 × 675 CSS px、DPR 1，沿用 WebGL，使用 SwiftShader。場景是開發版 Forest Entrance 灰盒地形。兩端以 `?character=1&appearanceDiagnostics=1&multiplayerDiagnostics=1` 進入「多人測試」、選 Paper Doll、六片素體與 gameplay 朝向，最後將本人切到 Legacy 比較。沒有頁面執行錯誤。

- 建置 shared 及 server，執行 `pnpm --filter @viesma/client run dev:serve --port 4184 --strictPort`。用現有 [browser fixture](../../apps/server/test/browser-fixture-server.mjs#L72) 接上真實 room 及兩套 client，沿用 [以瀏覽器攔截 room 流量](../../tests/smoke/multiplayer.spec.mjs#L12) 的方式。取樣用的 fixture 副本保留 M1 碰撞，沿用 Slime 1 巡邏範圍 464–466，將 Mushroom 2 移至 (499, 896)，巡邏範圍 498–500。各場景前於 tick 邊界定位角色、回滿 HP 並重設生成保護，角色 J 攻擊後依現有邏輯解除保護。實際輸入、AI、RNG（seed 1）、命中、血量、事件與 renderer 沿用原程式。兩隻怪物相鄰是刻意的測試場景。
- 本機分別由 (411, 848) 左右揮擊、由 (367, 848) 向左跳起揮擊、由 (533, 848) 向左打 Mushroom。移動測試從 X=403 按住右鍵 110 ms，停下後按 J。多目標由 (443, 848) 向右，玩家受擊由 (510, 848) 向右揮空後等 Mushroom 出招。另一個角色由 (533, 848) 朝左用 J 重做 Mushroom 命中，兩端各向 WebSocket 上下行加 75 ms，並原樣重送該 batch 一次給攻擊端。後段取消網路加延遲並重複普通攻擊，觀察原 RNG 產生的暴擊和擊殺。傷害 case 之間等待完整 18-tick cooldown，獨立測試驗證 cooldown 邊界。 [測試地形原始出生點](../../packages/game-data/src/maps/m1.json#L273) · [既有 150 ms 模擬](../../tests/smoke/multiplayer.spec.mjs#L41) · [冷卻測試](../../packages/simulation/test/combat.test.mjs#L155)
- 25.28 秒有效紀錄，761 筆 server tick、兩端分別 268／276 筆 rAF 取樣、19 個輸入 edge。Record 以同機 `performance.timeOrigin + performance.now()` 對照實際 keydown、server receipt、tick 和 client 畫面首次取樣。截圖由既有 Pixi 畫布讀回，僅為保存畫格開啟 WebGL `preserveDrawingBuffer`。`shots` 有採樣當下的 snapshot tick、狀態和數字。`cases` 有接受／active tick，配合 `authority`、`inputEdges`、`clients` 和 `wire` 可逐筆追蹤。兩端 rAF 間隔中位數約 92 ms、p95 約 132 ms，時間解讀受軟體渲染及量測負擔影響。此數據適合比對事件先後與此樣本的節奏，正式 FPS、硬體渲染、手機實機、20 人及線上 jitter／loss 仍由 VF.4.7 驗收。 [逐 tick、逐 rAF 與網路紀錄](vf4/forest-entrance.json)

### 權威與呈現觀測

| 實際案例                          | Server 結果                                                                                              | 畫面或逐幀證據                                                                                                                                                                                |
| --------------------------------- | -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 原地向右命中 Slime                | T=123、active=127、T+14=137。Slime 71 → 51，event 1。                                                    | 本人首見 Attack 為 F0 中性，白字 20 與 HP 更動在 snapshot 128 一起被取樣。 [Idle](vf4/paper-doll-idle.png) · [命中](vf4/slime-hit.png)                                                        |
| 原地向左揮空                      | T=158、active=162，無 damage event。                                                                     | 擷取到 snapshot 160 的 Attack／F0；朝向鏡射、手與武器畫面未改，沒有數字。 [揮空](vf4/left-whiff.png)                                                                                          |
| 空中向左揮空                      | T=201 跳起、active=205 時仍離地，角色位置 (367, 760)，無 damage event。                                  | Runtime 記錄接受時 `grounded=false`、`vy=-180`。本人及旁觀 Attack 仍用同一中性 F0，跳躍的位置有更新。 [取樣 `airborne`](vf4/forest-entrance.json)                                             |
| 原地向左命中 Mushroom             | T=233、active=237，Mushroom 139 → 122，event 2。                                                         | 蘑菇上的白字 17 及短染色，Paper Doll 仍為中性。 [畫格](vf4/mushroom-hit.png)                                                                                                                  |
| 移動後攻擊                        | 從 X=403 移動至 436.999 後停下，T=281、active=285，Slime 51 → 31，event 3。                              | 本人與旁觀都出現右向 Attack，怪物回擊在 tick 291 提早中斷 recovery。 [取樣 `move-then-attack`](vf4/forest-entrance.json)                                                                      |
| 同一揮擊命中兩目標                | T=313、active=317，Slime 31 → 11、Mushroom 122 → 105，同 tick event 5／6。                               | 兩端均同時取樣到 20／17 且目標各自扣 HP。此場景用兩目標；三目標上限與排序另由單元測試覆蓋。 [同幀畫面](vf4/multi-hit.png) · [三目標測試](../../packages/simulation/test/combat.test.mjs#L219) |
| 玩家被 Mushroom 打中              | tick 358，本人 HP 50 → 36、event 8，權威 Hurt 涵蓋 358–363。                                             | 兩端都顯示 14。本次本機 rAF 未取到 Hurt，旁觀約在命中後 171 ms 首次取到 Hurt；本機截圖是仍有數字的 Idle 畫格。 [畫格](vf4/player-hurt.png) · [兩端時間軸](vf4/forest-entrance.json)           |
| 同房另一玩家攻擊，目標 150 ms RTT | T=408、active=412，Mushroom 105 → 88，event 9。                                                          | 兩端同一 HP 與 17。攻擊端收到重複 batch，兩端累計顯示計數皆只從 8 到 9；旁觀截圖時遠端仍呈現 Idle。 [旁觀畫格](vf4/remote-hit-150ms.png)                                                      |
| 暴擊                              | T=526、active=530，Mushroom 122 → 97，event 12，`critical=true`。                                        | 金色 25，怪物沿用普通命中的粉紅 tint。 [畫格](vf4/critical.png)                                                                                                                               |
| 怪物死亡                          | T=739、active=743，Mushroom 12 → 0，event 18 有效傷害 12。RewardPending 743、Dead 745、RespawnWait 775。 | 可看到死亡旋轉與尾刀數字 12。M4 回歸另外實跑到 generation 更新。 [屍體](vf4/monster-death.png) · [生命週期回歸](../../tests/smoke/multiplayer.spec.mjs#L221)                                  |
| Legacy 向右揮空                   | T=793、active=797，無 damage event。                                                                     | snapshot 797 顯示烙在角色 sprite 裡的暫用劍。 [比較畫格](vf4/legacy-whiff.png)                                                                                                                |

以下時點以每次 J 實際 keydown 為 0 ms，四捨五入至毫秒。HP 以 client 公開 projection 首次取樣計，與該列同端的傷害數字恰好落在同一取樣；兩者資料流仍各自更新。

| 樣本                    | Server 收到 edge／接受／命中 | 攻擊端首見 Attack／HP 與數字 | 旁觀端首見 Attack／HP 與數字 |
| ----------------------- | ---------------------------- | ---------------------------- | ---------------------------- |
| Slime，無注入 delay     | +99／+173／+321 ms           | +242／+481 ms                | +398／+563 ms                |
| Mushroom，加 75 ms 單向 | +126／+212／+327 ms          | +488／+488 ms                | +725／+505 ms                |

RTT 場景兩端各取 36 筆上行 `InputFrame` 與 12 筆下行 checkpoint／damage relay。實際單程中位數為 78.83–82.25 ms，p95 為 89.55–104.21 ms。此為 Playwright relay 等待時間，另有輸入／步進／patch／渲染等開銷。該次旁觀先見數字約 221 ms 才取到遠端 Attack，攻擊端則同一次 rAF 首見 Attack 和數字。重送未刷新文字；由首次取樣到離開取樣序列為旁觀 799 ms、攻擊端 771 ms，與 800 ms 時標相符。 [時間戳與重送](vf4/forest-entrance.json) · [固定 nominal 時間](../../apps/client/src/multiplayer/combat-presentation.ts#L3)

本人 Hurt 的 checkpoint 路徑會在 rAF 前重播待結案輸入，而每次 controller 步進都可能消耗 Hurt 剩餘 ticks。當時資料確認權威 Hurt、旁觀 pose 與本人傷害數字。這次 recorder 未逐個解碼 checkpoint 的 controller，因此目前無法把差異歸因至 checkpoint 時點、重播消耗或 rAF 取樣。 [重播迴圈](../../apps/client/src/multiplayer/local-prediction.ts#L91) · [Hurt 剩餘時長](../../packages/simulation/src/player-controller.ts#L19)

## 畫面觀察

以下為桌面畫格的主觀評估。遊戲視窗可辨識左右鏡射，但 Paper Doll 蓄勢、揮砍、收招的輪廓相同。揮空尤其像原地站著，單看人物很難判斷是否出手。Legacy 有短劍形狀可參考攻擊方向，持握和跨身重量感仍受兩格剪影與烙在圖上的劍限制。 [Idle](vf4/paper-doll-idle.png) · [Paper Doll 向左揮空](vf4/left-whiff.png) · [Legacy](vf4/legacy-whiff.png)

靜止目標旁的單一白字易找；已貼近玩家時，第一幀常貼在怪物頂部與人物下半身附近。兩個近距目標同時命中仍可讀出 20／17，間隔很小，向上飄後才較從容。粉紅染色短促，但輪廓沒被推動，缺少劍打中實體的訊號。金色 25 在灰盒地形上可辨，若要靠同一色相在暖橘森林或小畫面區隔暴擊，需要後續實機與自然地形驗證。死亡旋轉比平常受擊醒目。 [Slime](vf4/slime-hit.png) · [兩目標](vf4/multi-hit.png) · [暴擊](vf4/critical.png) · [Mushroom 死亡](vf4/monster-death.png)

## 後續驗收風險與查核

- **最先處理，缺少攻擊本體。** Paper Doll 有完整狀態流程，卻沒有任何新剪影、持劍、手掌遮擋或跨身動作。先依 VF.4.1／VF.4.2 建立 Training Sword 與關鍵幀，讓個別攻擊在命中前就可辨識。 [現行中性路徑](../../apps/client/src/rendering/assets/sprite-views.ts#L130)
- **接著處理，命中和揮空的區別太窄。** 差異多集中在一個靜態配色的數字和短暫染色。VF.4.3／VF.4.4 加可讀的劍軌與目標上的一次命中反應，並用尺寸或外圈區隔暴擊。多目標應逐筆對上 HP 與數字。 [現有效果](../../apps/client/src/rendering/world-renderer.ts#L328)
- **相位是同步問題。** 位置預測敏捷，普攻確認取 checkpoint，傷害以 patch 後事件呈現，遠端姿勢從插值時間軸播放，四條時間線可彼此錯開。當前協議無法直接對同一遠端 swing 精確校正 active 格，或辨識本人輸出的 damage 來源。先量容忍度，再由使用者決定是否有同步契約工作。 [本機 checkpoint](../../apps/client/src/multiplayer/local-prediction.ts#L65) · [遠端插值](../../apps/client/src/multiplayer/remote-presentation.ts#L160) · [公開事件形狀](../../packages/protocol/src/combat-damage.ts#L11)
- **Gameplay 留案。** 現行 single-tick hit 按結算時的中心、碰撞及阻擋判定，位置仍可在蓄力期間移動；高延遲觀察不能以觀感回推「應命中」。本輪保留現行規則。若後續出現看似穿過目標的揮擊，先用兩端 trace 對照 T+4 的 pose、兩個中心和是否遮擋，再交付 gameplay 決策。 [實際判定](../../packages/simulation/src/combat.ts#L74)
- **最後調整重量感。** 局部 hit stop、相機回饋與短音屬建立清楚攻擊及命中訊號後的增量。先驗一次普通命中、空揮和暴擊，再做多人及實機驗收。 [參數與順序](../VISUAL_FOUNDATION.md#vf40-局部-hit-stop-與-camera-shake)

## 本機驗證

| 檢查                                                                                                                                                                                                                                                                                                                         | 結果                                                                                                                                                                   |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `pnpm run build:shared`、`pnpm --filter @viesma/server run build`、`pnpm --filter @viesma/client run build`                                                                                                                                                                                                                  | 全部成功。Node 低於 package 的 `>=24.22.3` 下限，pnpm 顯示 engine warning，client Vite 另提示既有產物 chunk 大於 500 kB。                                              |
| `pnpm exec vitest run packages/simulation/test/combat.test.mjs packages/simulation/test/monster-ai.test.mjs apps/client/test/combat-presentation.test.mjs apps/client/test/local-prediction.test.mjs apps/client/test/remote-presentation.test.mjs apps/client/test/camera.test.mjs apps/server/test/shared-combat.test.mjs` | Vitest 5.1.1，7 檔 88 測試通過。涵蓋攻擊邊界、順序、Hurt／死亡、去重與預測／插值。                                                                                     |
| `pnpm exec playwright test --config playwright.config.mjs tests/smoke/multiplayer.spec.mjs --grep 'share combat feedback\|150 ms RTT' --workers=1`                                                                                                                                                                           | 2／2 通過。預設 health port 2567 已被占用，設定 `VIESMA_SERVER_PORT=4188` 後重跑。覆蓋同房 HP、重複傷害封包、死亡／換代、150 ms 模擬的鍵盤與橫向觸控場景、轉場、重連。 |
| `pnpm exec prettier --ignore-path .gitignore --check docs/VISUAL_FOUNDATION.md docs/evidence/VF4.md`、`git diff --check`                                                                                                                                                                                                     | Prettier 3.10.1，兩份 Markdown 通過。Git 無空白錯誤。                                                                                                                  |

本輪驗證用桌面 Chromium 與本機 in-memory room。延後服裝、飾品和一般動作的畫面維持既有證據，使用者尚未驗收的 VF.3 項目保留原技術狀態與待驗收註記。正式 roadmap 仍為 29／46。VF.4.0 留在 `DESIGN_REVIEW`。 [後續任務及使用者決策](../VISUAL_FOUNDATION.md#vf40-待確認)

## VF.4.0b Avatar Production Sheet

2026-11-28，`LOCAL_VERIFIED`，等待使用者檢查模板。模板採用 Viesma 原創素體及已登錄外觀資料，輸出到 `art/production/beginner/`。此路徑位於美術來源與 asset catalog 之外，便於另外保存工作稿。 [使用說明](../paper-doll/beginner-production-sheet.md) · [產物清單](../../art/production/beginner/manifest.json)

### 來源與格式

- 由 `derive-beginner-character.py` 產物取中性單圖、Idle 全條及 `idlePose`。由 `derive-modular-beginner.py` 產物取六片、逐格 `drawOrder`、圖集裁切與 offset。從 metadata 複製臉與前後髮校正；作畫模板顯示裸素體。單格參考 JSON 作為契約示例，實際時長和座標以開發登錄為準。 [Idle 衍生](../../content/assets/derive-beginner-character.py) · [六片衍生](../../content/assets/derive-modular-beginner.py) · [單格參考](../paper-doll/beginner-idle-reference.json)
- 生成重用既有 atlas 裁切與透明合成方式。PNG＋JSON 作為基本交件，另輸出 OpenRaster 以保留圖層和可見性。現有 Pillow 10.3.0 無 PSD encoder，採用標準庫 ZIP／XML 的 OpenRaster 避免額外圖檔依賴。專用測試經由 ZIP、XML 及 PNG 讀回驗證分層結構和合成；編輯器實際開圖留待模板檢查。 [OpenRaster 0.0.6 格式](https://www.openraster.org/baseline/file-layout-spec.html) · [OpenRaster 圖層規格](https://www.openraster.org/baseline/layer-stack-spec.html)

| 模板   | 分層畫布          | 獨立 PNG                                                       | 註解預覽                                                            |
| ------ | ----------------- | -------------------------------------------------------------- | ------------------------------------------------------------------- |
| 角色   | 384 × 384，10 層  | 13 份，含潔淨 F0、六片、重組、外輪廓及獨立 guides              | [1152 × 755](../../art/production/beginner/character/annotated.png) |
| Idle   | 1536 × 384，10 層 | 11 份，含同位置四格原圖、六片 strip 及獨立 guides              | [1536 × 892](../../art/production/beginner/idle/annotated.png)      |
| 武器   | 768 × 384，5 層   | 7 份，含左右向、持握示意、空白編輯層及 96 × 40 手部細節        | [768 × 703](../../art/production/beginner/weapon/annotated.png)     |
| Attack | 1152 × 384，3 層  | 4 份，含三個空白格、腳點及格線。姿勢時長、掛載及順序待原畫確認 | [1152 × 492](../../art/production/beginner/attack/annotated.png)    |

共 40 份輸出，包含 35 個 PNG、4 個 OpenRaster 及 1 個 manifest。各檔尺寸及 SHA-256 由 manifest 索引，其 SHA-256 為 `80d4e001d1caaa9b061a0ee5a231f6f58f04e822fde05b354ea8f000fd4351c3`。

### 本機驗證

Windows 11、Python 3.12.3、Pillow 10.3.0、Node.js 24.22.3、pnpm 11.19.0。測試在同一環境以兩個獨立目錄重新生成，40 份輸出逐檔 SHA-256 相同。另讀回四份 OpenRaster 的 ZIP、圖層順序、名稱、可見性、offset、各 PNG 和預設合成。四格 Idle 的六片重組可見像素與 alpha 差異皆為 0；純透明區 RGB 差異依序為 190、191、220、191 px。四格完整 clean strip 與原 Idle 解碼 RGBA 完全相同。

前後比對 20 個現有來源／登錄檔案，包含角色原稿、已登錄衍生 PNG、臉髮及 Hoodie 01，SHA-256 全數一致。原始 Base Body 為 `66d9c4ebeef10db49fd1495b23d5a091368f608d3e254a389ad0d3dc476f3bca`，完整 Idle PNG 為 `65b15865a21b13553401dbb1121f8bee628edbe887e7de9e512b9ab23d19aa4c`，六片圖集為 `22a0c5182d9347b0594a7c61e9580f04aef4f66509ed3c9af753e79ef7416591`。握點以 F0 的 (226.71, 257.22)、61° 鏡至 (157.29, 257.22)、119°。武器與 Attack 可編輯層為全透明。

| 指令                                                                                                      | 結果                                                                                                  |
| --------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `python -B content/assets/derive-beginner-production.py`                                                  | 預設資料夾成功重建 40 份檔案。                                                                        |
| `python -B -m unittest discover -s content/assets -p "test_production_sheet.py" -v`                       | 6／6。涵蓋獨立重建、座標、像素、空白稿、OpenRaster 與錯誤輸入。                                       |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs` | Vitest 5.1.1，48／48。                                                                                |
| `pnpm run validate:assets`、`pnpm run typecheck`、`pnpm run lint`、`pnpm run check:boundaries`            | 通過。資產驗證讀到 46 個既有 sprites，8 個 workspace package 的依賴界線通過。                         |
| `pnpm --filter @viesma/client run build`                                                                  | Vite 8.3.8 成功。掃描 `apps/client/dist`，共 0 份 authoring 產物。Vite 仍提示既有 chunk 超過 500 kB。 |
| `pnpm run format:check`、指定 Markdown 的 Prettier 檢查與 `git diff --check`                              | 通過。產出 manifest 由生成器固定格式及測試檢查。                                                      |

本輪新增生成器 462 行、獨立測試 170 行和使用說明 29 行。Visual Foundation 淨增 4 行，Paper Doll 契約淨增 2 行，本證據增 37 行，Prettier 忽略規則新增 1 行，生成並新增 manifest 1,483 行及 39 個二進位產物。正式 roadmap 仍為 29／46。

後續以實際握柄試貼驗證手指／袖口遮擋，並判斷哪些姿勢需要前後拆片或獨立武器原畫。三個 Attack 核心姿勢與六格草案留待作畫比較。 [草稿與提案](../VISUAL_FOUNDATION.md#vf40b-avatar-production-sheet)

## VF.4.1b Training Sword 01 Integration

2026-11-28，`LOCAL_VERIFIED`。等待使用者驗收持握與校正。正式 roadmap 維持 29／46。

VF.4.0b 的 Character Reference Sheet 與 Weapon Fitting Sheet 已通過使用者 PNG 圖像驗收。Idle、Attack 模板的人工檢查及 OpenRaster 編輯器實際開啟與操作仍待完成。

### 原稿與衍生

原稿為 1024 × 1536、PNG color type 6、8-bit RGBA，SHA-256 為 `51797d43d1ea6a65b179f99c6600eaf047032d1ddbf97c68ee593767701823f6`。原始非零 alpha 外框為 (49, 53)–(824, 1478)，右下邊界不含。有 1,388,736 全透明像素、184,128 半透明像素、0 個 alpha 255；其中 173,420 px 落於 α=250–254。劍原稿直立朝上，劍尖 (511, 240.5)、護手中心 (513, 948)、皮革握柄中心 (513, 1093)、柄尾中心 (513, 1230)。 [母稿](../../art/source/characters/beginner/weapons/training-sword-01/master.png) · [Alpha 逐級統計](vf4/training-sword-01/audit.json)

使用握柄內部作種子，取 α≥4 的四連通主元件，再保留一像素的鄰接圈。該範圍逐像素保留原 RGBA。範圍外清除 3,334 個非零 alpha 像素，其中 α=1／2／3／4／5 分別為 2,589／665／70／9／1，最後兩級對應 10 個孤立像素。清理保留原劍身深色描邊、半透明邊緣及內部明暗，沒有覆寫原稿。 [清理前後與軸線](vf4/training-sword-01/source-and-axis.png)

以主輪廓高度 1,030 px 對應 153.6 邏輯 px，等比縮放係數約 0.149126。衍生檔以 (298, 239) 為母稿裁切原點，使用 64 × 154 的圖框與 2 px atlas 外圍，整張 atlas 68 × 158。圖框內握柄為 (32.062136, 127.353786)、劍尖為 (31.763883, 0.223689)，導出原生劍刃軸約 −90.1344°。初始 48 WU 指整把單手劍的標稱長度。 [衍生工具與驗證數值](../../content/assets/derive-training-sword-01.py) · [開發登錄](../../content/assets/experimental-training-sword-01.json)

### 遮擋與校正

| 試貼                 | 觀察與決定                                                                                                             |
| -------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A · `weaponFront`    | 皮革握柄與護手清楚，但橫過掌面，會讀成把武器貼在手外。保留作比較。                                                     |
| B · `weaponBack`     | 推薦 48 WU、X +8、Y +5 邏輯 px、1×、腕掌相對角 −117°。手掌遮住中央握柄，護手與柄尾兩側仍露出。左右共用同一握點及遮擋。 |
| C · `bodyForeground` | 中性姿勢先採 B。若 VF.4.2a 的跨身 Strike 必須同時露出握柄和遮住部分手指，再就此幀畫遮擋補片及按姿勢試配武器片。        |

F0 原生左向的 `mainHand` 為 (226.71, 257.22)、61°。推薦值以邏輯座標 (234.71, 262.22) 放置武器支點，劍刃畫面指向 −56°，Sprite 轉角約 34.1344°。右向繞相同腳底鏡射後，握點是 (149.29, 262.22)，劍刃指向 236°。四格 Idle 逐格使用其原有掛載，非 Idle 使用 F0。校正值先用於本機評估，仍待使用者驗收。 [前後、左右和 3× 手部](vf4/training-sword-01/occlusion-and-mirror.png) · [36／48／64 WU](vf4/training-sword-01/sizes.png) · [四格 Idle](vf4/training-sword-01/idle.png)

於開發版用 `pnpm --filter @viesma/client run dev:serve --port 4185 --strictPort` 啟動，[遊戲預覽](http://127.0.0.1:4185/?parallax=1&character=1&appearanceDiagnostics=1) 由 Village 進 Forest Entrance。選「角色預覽 → Paper Doll → Weapon → Training Sword 01」。可切換獨立可見性、握柄支點、劍刃軸、尺寸和手臂前後，校正區可改 X／Y、倍率及相對腕掌角並複製 JSON。另開多人測試時，預覽武器套用到當前畫布的本機與遠端，另一個客戶端仍使用自己的畫布選擇。 [操作方式](../VISUAL_FOUNDATION.md#vf41b-training-sword-01-integration)

### 驗證與行數

Windows 11、Node.js 24.22.3、pnpm 11.19.0、Python 3.12.3／Pillow 10.3.0、Playwright 1.65.1、Chromium 159.0.8154.6／ANGLE D3D11。隔離重跑產生相同的 7 份衍生檔。母稿 SHA-256 與工作開始前一致，VF.4.0b 留存的 20 個素材與登錄雜湊也一致。劍 atlas SHA-256 為 `d5bc75af2f7d0e605f6ca5c7a2956f24a3e4bea5e783ee7d70dae9ba2b5300ec`。

- **遊戲內。** 本機從 Village 實際進 Forest Entrance，核對四格 Idle 隨腕掌的 Y 走 −57.78／−58.78／−60.78／−58.78（相對腳底邏輯 px）。左右移動、跳躍、測試 Attack 及 Hurt 都保留 F0 的武器位置、遮擋與外觀。移除 Hair／Face 後武器仍可見。驗證三種尺寸、前後 slot、獨立隱藏、校正 JSON 與重置。 [Forest Entrance](vf4/training-sword-01/game-forest-entrance.png) · [握點與劍刃軸](vf4/training-sword-01/game-grip-diagnostics.png) · [Hurt](vf4/training-sword-01/game-hurt-neutral.png) · [逐狀態紀錄](vf4/training-sword-01/sword-preview.json)
- **同房與資源。** 本畫布的本機／遠端兩個 Paper Doll 共用同一把劍，獨立瀏覽器可維持 None。單機換圖、雙人畫布都各請求 1 次武器 atlas，各量到 1 個劍 bitmap／紋理，卸載後 bitmap／紋理歸零。焦點測試用同一裁切 frame 與 Texture 參照驗證各姿勢；只變位置、鏡射、武器深度、尺寸及顯示時，六片素體快取失效 0 次。 [同房畫面](vf4/training-sword-01/game-local-and-remote.png) · [同房與資源紀錄](vf4/training-sword-01/sword-multiplayer.json)
- **既有快取複驗。** Hoodie 01 在 D3D11 的 60 幀位置／倍率／鏡射樣本為 0 次失效、0 次離屏 draw；切幀及服裝校正等變更各為 1 次。SwiftShader 的嚴格像素鏡射初跑出現 4 個差異像素，另以作業開始前的 renderer 和本次 renderer 各重播，皆為 4 個像素、最大單通道差 65。 [D3D11 原始指標](vf3/hoodie-01/hoodie-gpu.json)

| 指令                                                                                                                                              | 結果                                                                                                                                  |
| ------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| `python -B content/assets/derive-training-sword-01.py`，另以 `--output-dir` 與 `--evidence-dir` 隔離重跑                                          | 7／7 衍生檔逐位元一致。                                                                                                               |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs`                                         | 50／50。                                                                                                                              |
| `pnpm run test`                                                                                                                                   | 42 檔，646／646。                                                                                                                     |
| `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs` 篩選 Training Sword 與 Hoodie 01 鏡射 | D3D11、port 4187，3／3。另在 port 4189 重跑單機，等待自然地形與視差就緒後擷取畫面，1／1。                                             |
| `pnpm run validate:assets`、`pnpm run typecheck`、`pnpm run lint`、`pnpm run check:boundaries`                                                    | 通過，47 個已登錄 sprite、8 個套件依賴邊界。                                                                                          |
| `pnpm --filter @viesma/client run build`、`pnpm exec playwright test --config playwright.config.mjs tests/smoke/assets.spec.mjs --workers=1`      | 建置成功，保留原有大 chunk 提示。正式素材與 fallback smoke 2／2，使用 port 4188 供應 server。正式遊戲請求、署名與登錄皆排除武器素材。 |
| `pnpm run format:check`、修改 Markdown 的 Prettier 檢查及 `git diff --check`                                                                      | 通過。                                                                                                                                |

行數相對本輪開始時的工作樹。

| 檔案                                                                                                                   | 新增／刪除               |
| ---------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| `src/playground/character-preview-controls.tsx`                                                                        | +161／−9                 |
| `src/rendering/assets/catalog.ts`、`character-appearance.ts`                                                           | +22／−0、+38／−1         |
| `src/rendering/assets/paper-doll-view.ts`、`sprite-views.ts`                                                           | +30／−3、+28／−0         |
| `src/rendering/character-preview.ts`、`world-renderer.ts`                                                              | +9／−1、+13／−4          |
| `tools/asset-manifest.ts`、`asset-project.ts`                                                                          | +94／−2、+4／−4          |
| `test/asset-manifest.test.mjs`、`asset-rendering.test.mjs`                                                             | +35／−0、+82／−1         |
| `tests/visual/character-preview.spec.mjs`、`tests/smoke/assets.spec.mjs`                                               | +194／−0、+2／−0         |
| `content/assets/derive-training-sword-01.py`、`experimental-training-sword-01.json`、`provenance/training-sword-01.md` | +224、+68、+7            |
| `docs/VISUAL_FOUNDATION.md`、`PAPER_DOLL_ANIMATION_CONTRACT.md`、本檔                                                  | +13／−3、+6／−0、+61／−0 |
| `audit.json`、`hoodie-gpu.json`（重用 VF.3.4b.2 的原始指標）、`sword-multiplayer.json`、`sword-preview.json`                                        | +94、+102、+170、+660    |

另新增 68 × 158 atlas 與 8 張 PNG 證據。表內以 `src/`、`tools/`、`test/` 起始的路徑皆位於 `apps/client`。VF.4.2a 待使用者驗收後另行試畫，著重以真實 Windup、Strike、Follow-through 複核腕掌軸、柄尾辨識和是否需要姿勢專屬劍片。Hoodie 01 的袖口問題保留原待辦。

### VF.4.1b 預設校正更新

依使用者指定，選擇 Training Sword 01 或重置校正時，使用 `{"xPx":8,"yPx":0.5,"scale":1.03,"rotationDeg":107,"lengthWorldUnits":64,"slot":"weaponBack"}`。素材仍以 48 WU 作換算基準。本節以前的對照保留初次試貼數值。

六片素體中，武器層移到 `torso → weaponBack → nearArm` 的中間，與角色一起合成。調整或切換這層會更新快取，單純移動及水平鏡射可沿用快取。 [現行登錄](../../content/assets/experimental-training-sword-01.json) · [合成](../../apps/client/src/rendering/assets/paper-doll-view.ts)

聚焦 Vitest 50／50，D3D11 Playwright 3／3。瀏覽器核對重置後複製的 JSON 與指定值一致，並在 Forest Entrance 擷取預設畫面。 [校正後畫面](vf4/training-sword-01/game-calibrated-default.png)

## VF.4.2a-F0 Windup Pose Prototype

2026-11-30 已退役離線 A／B／C 管線。下方保留當時的取捨與驗證。作畫 PNG、ORA、manifest、生成器、測試及復原方式見 [清理報告](VF.Cleanup.02.md#g2-retire-windup-abc-prototype)。

狀態為 `DESIGN_REVIEW`。使用者已驗收 Training Sword 01 在遊戲中的武器比例和中性持握，並選定左向 Overhead Slash。這批輸出以原有 Idle F0 六片素材驗證下劈前的單一蓄勢姿勢。作品來源與權利沿用 Viesma 原創母稿。 [角色來源](../../content/assets/provenance/beginner-character.md) · [武器來源](../../content/assets/provenance/training-sword-01.md)

### 候選與建議

| 候選 | 輪廓與支撐 | 素體高度 | 圖層文件 |
| --- | --- | --- | --- |
| A Compact | 蓄勢收得近，劍最陡。拳與護手靠近耳側，前手伸幅較小。 | 78.13 WU | 透明合成（歸檔） · 附註（歸檔） · 六層（歸檔） · OpenRaster（歸檔） |
| **B Standard** | **推薦。** 劍尖、護手、前伸的平衡手與前後腳間距在遊戲尺寸已有辨識度，後傾仍適中，後膝和鞋面的接縫較 C 容易補畫。 | 76.56 WU | 透明合成（歸檔） · 附註（歸檔） · 六層（歸檔） · OpenRaster（歸檔） |
| C Heavy | 後引最大，拳與護手離眼睛更遠，雙腳最開。後膝低、下腿較平，接鞋處需要補出較大的轉折。 | 75.31 WU | 透明合成（歸檔） · 附註（歸檔） · 六層（歸檔） · OpenRaster（歸檔） |

同一腳底基線的合成圖上排是完整前後髮、臉、劍，下排是六片素體剪影。遊戲尺寸離線用 `viewportScale` 與 0.3125 WU／px 換算，分別對照 1118 × 628 與 1280 × 720 的 CSS px。 [中性與三候選並排](vf4/windup-prototype/comparison.png) · 遊戲尺寸（歸檔） · 左右鏡射（歸檔）

### 座標、六片變換與武器遮擋

以下使用原生左向的 384 × 384 邏輯座標。`foot` 固定 (192, 320)，鏡射沿 `x = 192`。輸出 448 × 384 PNG，邏輯畫布在 (32, 0)，左右各延伸 32 px。頭部可見外框保持 168 × 150 px。下沉來自髖位與屈膝，素體及武器各沿用自己的原始比例。正角順時針，平移以邏輯 px 表示。 完整掛載、各關節 pivot、裁切與 PNG 清單（歸檔）

| 片 | A Compact | B Standard | C Heavy |
| --- | --- | --- | --- |
| `head`／Face 01／Red 01 前後髮 | 平移 (+7, +6) | 平移 (+15, +11) | 平移 (+21, +15) |
| `torso` | 髖平移 (+2, +6)，轉 +5° | (+6, +11)，+9° | (+8, +15)，+13° |
| `farArm` | 隨肩平移，轉 +24° | 隨肩平移，+35° | 隨肩平移，+43° |
| `nearArm` | 上臂 −75.71°、前臂／拳 +125.76° | −72.71°、+145.76° | −66.71°、+165.76° |
| `farLeg`（前腳） | 大腿 +34.88°、小腿 +5.61°、鞋沿 X −8 | +48.85°、+16.34°、鞋 −9 | +55.17°、+26.69°、鞋 −10 |
| `nearLeg`（後腳） | 大腿 +5.50°、小腿 −32.83°、鞋沿 X +8 | +9.80°、−52.14°、鞋 +13 | −3.77°、−58.10°、鞋 +19 |

近臂從來源 `y = 241` 分兩段，腿在來源 `y = 285` 及 `299`／`300` 分開並各自剛體轉動。內部段落合回原手臂和左右腿片。近腿遮掉 Idle 疊腿所留細線，範圍為來源 `188,278,196,310)`。頭、前後髮及臉同時作整像素平移，各自保留原始校正。這版保留頭部原來的角度，以維持臉髮相對座標。

| 候選 | `mainHand` 與腕角 | 實際握柄 pivot | 劍尖 | 劍刃方向／姿勢偏移 |
| --- | --- | --- | --- | --- |
| A | (230.56, 204.25)，−173.24° | (238.56, 204.75) | (357.63, 77.06) | −47°／+19.24° |
| B | (243.72, 208.22)，−153.24° | (251.72, 208.72) | (381.47, 91.89) | −42°／+4.24° |
| C | (255.98, 214.70)，−133.24° | (263.98, 215.20) | (407.00, 115.05) | −35°／−8.76° |

武器仍使用校正 `{"xPx":8,"yPx":0.5,"scale":1.03,"rotationDeg":107,"lengthWorldUnits":64,"slot":"weaponBack"}`，來源握柄到劍尖等比縮放後長 174.59248 邏輯 px。候選共用 `backHair → farArm → farLeg → nearLeg → torso → head → face → frontHair → weaponBack → nearArm`。對照樣本顯示劍排在手前時皮革柄覆住掌面，排在頭髮後時護手被遮；採劍在頭髮前與近臂後，保留護手和拳的輪廓。後續先在 `nearArm` 內畫手指輪廓，再依實際交錯評估額外前景補片。 [四種遮擋的實際疊圖（歸檔） · 掌與握柄 3×（歸檔）

### 待補畫區域

以下是推薦 B 的作畫範圍，座標與半徑用邏輯 px。另兩個候選的同名標記隨各自關節移動。粉圈以獨立 PNG 和 ORA 隱藏層輸出。 肩、肘、膝、腳底 3×（歸檔） · B 補畫標記（歸檔） · 全部精確座標（歸檔）

| 標記 | B 中心／半徑 | 作畫規格 |
| --- | --- | --- |
| S 近肩 | (228.65, 233.81)／15 | 補出從軀幹右上接到後拉上臂的三角肌外緣，肩片往胸廓內搭接 2–4 px，重描腋下單一內輪廓。 |
| E 近肘 | (251.25, 225.13)／14 | 補出屈肘外輪廓的連續弧、內側折角與前臂起點，移除截面重複的描邊，保留上臂和前臂原本的長度。 |
| G 近腕掌 | (251.72, 208.72)／12 | 以握柄軸 −42° 為準畫拇指與收指輪廓，補掌根到前臂的接合，讓掌遮住柄心並露出護手及柄尾。手指是否需要額外前景補片在新稿上判定。 |
| K1 遠膝、K2 近膝 | (172.22, 284.61)、(214.46, 296.50)／12 | 分別補出前腿膝蓋朝左的外緣與後腿承重側的折角。封合分段造成的透明缺口，接成同一條描邊並保留腿段長度。 |
| F1 遠踝、F2 近踝 | (168, 299)、(232, 300)／12 | 鞋頭仍朝左，接回斜向小腿與水平鞋面，移除踝部孤立線及三角缺口。鞋底保持原寬與 `y = 319` 最末有效像素列，地面線為 `y = 320`。 |

### 驗證

Windows 11、Python 3.12.3／Pillow 10.3.0、Node.js 24.22.3／pnpm 11.19.0。原始角色、前後髮、臉、武器、既有 atlas 與相關登錄在施工前後共 23 筆 SHA-256 相同。10 筆直接生成輸入亦逐項記錄在 manifest。三個頭片與既有頭片逐像素一致，臉髮平移對齊後逐像素一致。每個握柄落在 α=253 的近手像素，雙腳最末列各有 30／31 個 α≥128 像素，地面線下方透明。B、C 的劍 alpha 超出邏輯右邊界，保留在輸出延伸內，C 最右可見邊界為邏輯 x=409（不含）。

| 檢查 | 結果 |
| --- | --- |
| `python -B -m unittest discover -s content/assets -p 'test_*.py' -v` | 11／11，52.6 秒。兩次獨立生成的 59 份檔案逐位元一致，驗證腳底、握柄、來源、鏡射、遮擋、ORA 結構及重組。 |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs` | 兩檔，50／50。 |
| `pnpm run validate:assets` | 通過，47 個 sprite。 |
| `pnpm --filter @viesma/client run build` | 成功，保留既有大 chunk 提示。16 個正式 build 檔案比對檔名、雜湊與可讀 bundle 的候選識別字串，皆無對應。 |
| `pnpm run format:check`、`git diff --check` | 通過。依專案慣例，生成的 JSON 保留 Python 序列化格式。 |

當時的審查範圍為離線成品，建議在 A／B／C 中選定姿勢後補畫。OpenRaster 已驗證檔案結構及分層合成，繪圖軟體手動開啟與操作留待美術接稿時確認。正式 roadmap 完成數維持 29／46。後續以新母稿進行下節的原畫試貼。

## VF.4.2a-F0 Windup Asset Fitting

2026-11-30 已退役獨立單格 F0 預覽及素材管線。下方保留當時的定標、持握與驗證。母稿、作畫檔、舊圖集、生成器和測試見 [退役清單與復原方式](VF.Cleanup.02.md#g3-legacy-entry-retirement)。

2026-11-28，`LOCAL_VERIFIED`。新交付的完整原畫已在本機開發預覽與 Forest Entrance 驗證，等待人工視覺驗收。舊候選保留於上一節供歷史比對。正式 roadmap 完成數為 29／46。

### 母稿稽核與定標

母稿為 1254 × 1254、8-bit RGBA PNG（color type 6），SHA-256 為 `c3ef7deff4e0bbe619d5a29e90c4b3030f60771d417168dc7efdbbde47abe983`。1,315,180 px 完全透明，256,507 px 半透明，829 px 完全不透明。非零 alpha 外框為 25, 91, 1176, 1150)，α≥16 外框為 [371, 260, 929, 949)。保留 α≥4 主連通區和一像素鄰接圈，清除 3,106 個外圍像素，最高 α 為 11。其中 α≥4 的外圍孤立單像素有 13 個。清理後的非零外框為 [370, 259, 930, 950)。 [母稿（歸檔） · [稽核圖](vf4/windup-f0/source-audit.png) · 逐級 alpha、外圍元件與量測（歸檔）

人工沿顱部、耳後與顎下到頸線追蹤頭部，α≥16 頭框為 [371, 260, 835, 720)，即 464 × 460 px。原畫頭寬高比 1.009，中性頭片 168 × 150 px，寬高比 1.120。採 150／460 ≈ 0.326087 等比定標。換頭前原畫邏輯高度為 225 px，約 1.50 頭身。換頭後是 227 px，約 1.51 頭身及 70.94 WU。中性素體 256 px，約 1.71 頭身及 80 WU。屈膝將腳底接觸點間距從中性約 44.65 px 拉到 67 px。

母稿肩至同側髖的投影長約 146.51 px，定標後 47.77 px。近臂肩肘、肘腕約 39.78／23.19 px，遠臂約 19.89／11.58 px。近腿髖膝、膝踝約 21.48／13.39 px，遠腿約 20.13／11.42 px。數值由可見輪廓估算，上臂、髖、腿的投影包含這一幀的屈膝與遮擋。中性雙手垂在胸廓下方，Windup 的主手中心上提 63.09 px 且向後 46.89 px，副手中心下移約 5.06 px 且向前 10.79 px。腳底以 α≥128 的末列定標，原稿近／遠腳接觸中心 (735, 948)／(528.5, 948)，末列各 100／101 px。邏輯近／遠腳均接觸 y=320，各有 33 px 接觸寬度。 [原畫定標前後](vf4/windup-f0/neutral-vs-windup.png)

### 六片與掛載

頭片沿用 Idle F0 的完整 168 × 150 RGBA bitmap，位移 (−16, +29) px。Face 01 與 Red 01 的前後髮保留各自的現有校正，同步平移。沿顎下肩緣以相鄰肩片顏色補回 26 個接合像素，範圍在原畫剪影內。軀幹、四肢與腳的可見區依手描關節線歸屬，保留原畫肘、腕、膝及踝輪廓。六片與標準化完整圖重組的可見 RGBA 差異為 0，重複歸屬為 0。遮住的耳後臂段、遠側肩髖等區域仍需由下一次交件取得完整原畫。 [標準化姿勢](vf4/windup-f0/normalized-windup.png) · [六片](vf4/windup-f0/six-parts.png) · [像素差異](vf4/windup-f0/recomposition.png) · OpenRaster（歸檔）

| Anchor | X px | Y px | 順時針角度 |
| --- | ---: | ---: | ---: |
| head | 180.20 | 155.78 | 0° |
| face | 135.99 | 186.29 | 0° |
| torso | 190.125 | 262.608696 | 4° |
| mainHand | 273.603261 | 194.130435 | 302° |
| offHand | 148.711957 | 262.282609 | 202° |
| foot | 192 | 320 | 0° |
| nearSole | 225.5 | 320 | 0° |
| farSole | 158.5 | 320 | 0° |

邏輯格為 384 × 384，原生朝左，0.3125 WU／px。標準化可見框 191 × 227、offset (98, 93)，原畫對位可見框 182 × 225、offset (107, 95)。完整比較圖框內各保留 2 px 透明邊，圖框分別為 195 × 231、offset (96, 91) 及 186 × 229、offset (105, 93)。六片裁切順序為遠臂 42 × 38、遠腿 49 × 43、近腿 58 × 49、軀幹 56 × 53、近臂 82 × 78、頭 168 × 150。圖集為 884 × 235，包含 2 px 擠邊和 2 px 圖塊間距。瀏覽器比對發現部分輪廓超出 Idle 離屏範圍，已由 F0 的六片裁切導出自己的離屏範圍。完整比較圖留透明邊以匹配六片合成的線性取樣。 [掛載診斷](vf4/windup-f0/anchors.png) · 裁切與資產雜湊（歸檔）

### 武器與遊戲預覽

Training Sword 01 沿用既有 64 WU、等比校正 1.03。Windup 專屬校正為 `{"xPx":3,"yPx":-1,"scale":1.03,"rotationDeg":-13,"lengthWorldUnits":64,"slot":"weaponBack"}`。握柄支點 (276.603261, 193.130435) 的近拳 α=253，劍尖 (333.445013, 28.050002)，劍刃 −71° 朝後上。這個角度讓柄尾從近腕右下露出。武器可見框為 [243, 27, 344, 231)，預設持握落在邏輯格內。

比較整身後方、軀幹前且近臂後、以及拳頭前方。選用 `backHair → farArm → farLeg → nearLeg → torso → weaponBack → nearArm → head → face → frontHair`，護手、柄尾保留，拳頭蓋住中段；`weaponFront` 是預覽對照選項。這一幀武器主要與近臂相交，所以整身後方與軀幹前的握柄區接近。拳前版本可看到握柄跨過掌面。左右方向共用腳底原點與畫布鏡射。 [握柄細節](vf4/windup-f0/grip-detail.png) · [排序比較](vf4/windup-f0/draw-order.png) · [鏡射](vf4/windup-f0/mirrored.png) · [遊戲比例](vf4/windup-f0/game-scale.png)

當時在 `/?character=1&parallax=1` 的 Paper Doll 中以 Windup F0 選項切換原畫對位、標準化完整素體及六片重組。測試另操作髮臉、劍、鏡射、掛載、圖層順序及持握校正匯出。Idle 與 Windup 各自保有校正，該選項僅改變本機的靜止姿勢。

D3D11 實際遊戲畫布為 1118 × 628 CSS px，鏡頭倍率約 0.8722 CSS px／WU。關閉三種外觀後，標準化完整與六片重組在截圖的 702,104 個像素中有 2 個像素差一個色階。切換左右、臉髮、圖層順序與武器 JSON 均在同一場景操作。將腕掌相對角增加 22° 時，劍尖到達邏輯 x≈391.15，使用既有旋轉武器離屏範圍。還原校正後由 Village 走入 Forest Entrance 擷取遊戲畫面。F0 atlas 在切換各種檢視及地圖期間只請求一次。 [Forest Entrance](vf4/windup-f0/game-forest-entrance.png) · [瀏覽器原始數值](vf4/windup-f0/windup-preview.json)

### 驗證與變更

Windows 11、Node.js 24.22.3、pnpm 11.19.0、Python 3.12.3／Pillow 10.3.0、Vitest 5.1.1、Playwright 1.65.1、Chromium 159.0.8154.6。開發視覺跑 Intel Iris Xe／ANGLE D3D11。正式素材 smoke 使用 Chromium。

| 指令或檢查 | 結果 |
| --- | --- |
| `python -B content/assets/derive-windup-f0.py`、`python -B -m unittest discover -s content/assets -p 'test_*.py' -v` | 完整 15／15，114.4 秒，F0 專屬 4／4。兩個隔離目錄的 27 份生成輸出各自 SHA-256 相同，且與交件相符。OpenRaster 層序、隱藏層及預設合成可讀回。 |
| 施工前後 `Get-FileHash -Algorithm SHA256` | 24 個來源、已核定 atlas 與相應登錄完全相同。F0 atlas SHA-256 為 `0bca6f1db294a5e59ee8fc722b612c0c78a6ef5f97f7300042f9f3e727d44c34`。 |
| `pnpm exec vitest run apps/client/test/asset-manifest.test.mjs apps/client/test/asset-rendering.test.mjs`、`pnpm run test` | 聚焦 51／51。完整 42 檔、647／647。 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs --grep 'Windup F0'` | Port 4194，1／1。含完整和六片像素比對、超界校正、畫面轉向及 Forest Entrance。 |
| 同一視覺測試檔篩選 `Training Sword`、`Hoodie 01 mirrors`、`keeps Hoodie 01 through landscape touch` | Port 4187，4／4。涵蓋 Idle 握柄、同房紋理、鏡射及手機橫向觸控轉場回歸。 |
| `pnpm run validate:assets`、`pnpm run typecheck`、`pnpm run lint`、`pnpm run check:boundaries` | 通過。55 個已登錄 sprite、8 個套件依賴邊界。 |
| `pnpm --filter @viesma/client run build`、`pnpm exec playwright test --config playwright.config.mjs tests/smoke/assets.spec.mjs --workers=1` | 建置成功，保留既有 500 kB chunk 提示。正式資產 smoke 2／2，server 使用 port 4188。16 份正式 build 檔案比對檔名、SHA-256、可讀 bundle 及署名，皆無 F0 資產或預覽標記。 |
| `pnpm run format:check`、`git diff --check` | 通過。生成的登錄與作畫 manifest 保留可重建的 Python 序列化。 |

行數相對本輪開始時的工作樹。二進位交付包含 13 份作畫 PNG、1 份 OpenRaster、11 份驗收 PNG 和 1 份開發圖集。

| 檔案 | 新增／刪除 |
| --- | ---: |
| `apps/client/src/playground/character-preview-controls.tsx` | +91／−45 |
| `apps/client/src/rendering/character-preview.ts`、`world-renderer.ts` | +6／−0、+31／−5 |
| `apps/client/src/rendering/assets/catalog.ts`、`paper-doll-view.ts`、`sprite-views.ts` | +11／−0、+1／−1、+46／−16 |
| `apps/client/tools/asset-manifest.ts`、`asset-project.ts` | +165／−63、+2／−1 |
| `apps/client/test/asset-manifest.test.mjs`、`tests/visual/character-preview.spec.mjs`、`tests/smoke/assets.spec.mjs` | +31／−0、+191／−0、+2／−0 |
| `content/assets/derive-windup-f0.py`、`test_windup_f0.py`、`provenance/beginner-windup-f0.md` | +456、+108、+6 |
| `content/assets/experimental-windup-f0.json`、`art/production/beginner/attack/windup-f0/manifest.json`、`.prettierignore` | +326、+788、+2／−0 |
| `docs/PAPER_DOLL_ANIMATION_CONTRACT.md`、`docs/paper-doll/beginner-production-sheet.md`、`docs/VISUAL_FOUNDATION.md` | +2／−0、+12／−1、+1／−1 |
| `docs/evidence/VF4.md`、`docs/evidence/vf4/windup-f0/windup-preview.json` | +71／−1、+326 |

F0 的持握、頭頸接合與遊戲比例下的輪廓待人工驗收。OpenRaster 的自動驗證涵蓋 ZIP、XML、PNG、圖層及合成，繪圖軟體的實際開啟與編輯留待美術接稿。

## VF.4.2 Revised Three-Keyframe Attack Animation

2026-11-28 開始，2026-11-29 達 `LOCAL_VERIFIED`，等待整套攻擊動畫人工視覺驗收。以 `one-hand-slash-02` 的三張原創素體製作後方舉劍、近水平揮擊與下收動作。前輪 F0 與 `one-hand-slash-01` 留作歷史樣本。正式 roadmap 維持 29／46。

### 原畫、拆片與裝備

| 幀 | 母稿 SHA-256 | 非零 alpha bounds | α≥16 bounds | 清除外圍像素 |
| --- | --- | --- | --- | ---: |
| F0 Windup | `932e2cb7e06ffdb510e86054b9b5c69912a0a93c91555b00f8c55fd2a3375913` | [43,19,1218,1254) | [370,231,968,1070) | 6,159 |
| F1 Strike | `e8a3325475b1da4100d9fc57fc6f1b42fd0397a6620ee3ca2ea8444ffdf27d26` | [0,29,1222,1214) | [309,292,922,1018) | 13,299 |
| F2 Recovery | `98ccf7e67728af4958063cd9da0c5029c8cad58ccc36df6d4429eb6d5678b27b` | [0,73,1226,1254) | [350,241,829,1062) | 5,592 |

三份均為 1254 × 1254 RGBA PNG。保留 α≥4 的四連通主體與一像素外圈。描量原畫的描邊、頭頸線、肩／肘／腕、髖／膝／踝和兩隻腳底，再由頭高 448／451／446 px 等比縮放到 150 px。替換成既有 168 × 150 RGBA 頭片，保留臉髮校正。換頭後局部補接 244／74／72 個肩頸像素。頭片左上依序為 (90,33)、(45,76)、(94,38)，素體高度分別 89.69、76.25、88.13 WU。三格共用固定脚底根 (192,320) 和 0.3125 WU／px。原畫最末有效鞋底近腳／遠腳 y 為 1069／1064、1017／1013、1061／1059，邏輯遠腳為 y=318／319／319，近腳均在 y=320。這保留來源的支撐差，並顯示 F1 的重心下降與 F2 回升。 [原畫對位](vf4/one-hand-slash-02/source-comparison.png) · [標準化](vf4/one-hand-slash-02/normalized.png) · [逐級 alpha、關節、trim 和錨點](../../art/production/beginner/attack/one-hand-slash-02/manifest.json)

F1 背側小拳與 F2 腋後圓形突起的剪影容易讀成多出的關節。沿原有內側描邊移除可疑的外露區域，兩格登錄為刻意遮擋的 `farArm: null`。其餘五片仍以正常方式載入。離線重組三格的可見 RGBA 差異均為 0。F2 持劍手相對軀幹再向下約 17 邏輯 px，前伸距離也明顯縮短。 [F2 原畫局部及修改](vf4/one-hand-slash-02/recovery-arm.png) · [F0 分層](vf4/one-hand-slash-02/windup-parts.png) · [F1 分層](vf4/one-hand-slash-02/strike-parts.png) · [F2 分層](vf4/one-hand-slash-02/recovery-parts.png)

每幀武器尺寸取 64 WU × 1.03。劍的支點由近拳測量，`weaponBack` 位於軀幹與近臂間，護手及可見柄尾沿用原劍。F0 劍刃約 −69°、F1 為 186°（水平向左略上）、F2 為 156°（向左下收）。F0 劍尖超出上界約 45 px，F1 超出左界約 94 px，F2 髮束也超出上界。離線裝配會把劍與臉髮的 bounds 納入延伸區，遊戲合成使用現有旋轉武器離屏 bounds 和整組鏡射。 [三格試貼](vf4/one-hand-slash-02/equipped.png) · [握柄放大](vf4/one-hand-slash-02/grip.png) · [劍尖軌跡](vf4/one-hand-slash-02/blade-path.png) · [錨點](vf4/one-hand-slash-02/anchors.png) · [鏡射](vf4/one-hand-slash-02/mirrored.png) · [遊戲比例](vf4/one-hand-slash-02/game-scale.png)

### 播放與同步

A `4/1/9` 把水平劍只留約 33 ms。B `4/3/7` 將握柄、劍刃及前衝輪廓維持約 100 ms，收招仍保留 7 ticks。開發版實際攻擊採 B，比較模式提供 A、B 與自訂幀長。單機使用可取得的 swing 起點或已觀察的動作切換。線上在連續公開樣本中，以前一非 Attack tick 加一估算起點，正常 3-tick patch 的估計誤差最多 2 ticks。缺前樣本或斷續時自第一次觀察起算。Owner 仍以已接受 checkpoint 的狀態及既有校正位置呈現，遠端持續由位置插值取樣。共用呈現 clock 對已確認事件的 tick 放行傷害文字，HP 在公開快照到達時更新，事件去重與世代驗證沿用原路徑。事件目前沒有攻擊者 ID，對齊能力以 tick 窗口為準。 [A 動畫](vf4/one-hand-slash-02/attack-a.gif) · [B 動畫](vf4/one-hand-slash-02/attack-b.gif) · [權威戰鬥時序](#權威流程與現行時間軸)

單機 Forest Entrance 使用 1118 × 628 CSS px 和預設 80 WU 中性參考倍率，以正常攻擊鍵擷取實際三幀。單機測試場仍使用既有 15-tick 動作 fixture，最後一格保持到動作結束。比較模式驗證了 B 播放一次、A 循環、單步、素材比較、臉髮與劍開關、左右鏡射及逐幀武器校正匯出。共用一張圖集，卸載後 bitmap 和紋理歸零。 [遊戲 F0](vf4/one-hand-slash-02/game-forest-f0.png) · [遊戲 F1](vf4/one-hand-slash-02/game-forest-f1.png) · [遊戲 F2](vf4/one-hand-slash-02/game-forest-f2.png) · [單機預覽紀錄](vf4/one-hand-slash-02/attack-preview.json)

兩瀏覽器以每程 75 ms relay 模擬 150 ms RTT，四條方向實測中位數為 78.99–81.74 ms。以時序樣本的攻擊者為準，伺服器在 183 接受揮空，沒有命中事件。下一揮在 222 接受，兩個目標均於 226 各扣一次（17 和 20）。本機在呈現 tick 226.398、旁觀端在 227.115 首次顯示兩筆已確認傷害，兩端均為 F1。旁觀端於呈現 tick 231.108 進入 Hurt 並取消收招，兩端死亡後使用既有死亡呈現。之後實際返回 Village（map epoch 1），同房斷線重連後角色身分不變、session 更新、舊傷害呈現為空。此量測未用固定毫秒偏移校準。 [Local／Remote 與伺服器時序](vf4/one-hand-slash-02/local-remote-timing.json)

開發圖集為 1042 × 841 RGBA，收錄 22 個可見裁切格，包含每幀的原畫對位和標準化合成。SHA-256 為 `397b3fd2c917b8d087979c4006016817232b99aaf1f87ea8d310a0d87e208aa3`。F1、F2 的 farArm 使用明確空白，免打包全透明圖框。候選圖集、比較、校正面板及 Attack 視覺時序以開發 opt-in 驗收。 [圖集登錄](../../content/assets/experimental-beginner-attack.json) · [姿勢製作資料](../../content/assets/one-hand-slash-02-poses.json) · [生產與重建方式](../paper-doll/beginner-production-sheet.md#vf42-one-hand-slash-02)

### 本機驗證

Windows 11、Node.js 24.22.3、pnpm 11.19.0、Python 3.12.3／Pillow 10.3.0、Vitest 5.1.1、Playwright 1.65.1。開發視覺使用 Chromium 和 Intel Iris Xe／ANGLE D3D11，正式 smoke 使用 Playwright Chromium。

| 檢查 | 結果 |
| --- | --- |
| `python -B -m unittest discover -s content/assets -p 'test_*.py' -v` | 18／18。最後調整 F2 劍角後再重跑 `test_beginner_attack.py`，3／3。兩次隔離重建的 41 個產物 SHA-256 相同，逐檔與交件比較。 |
| 工作開始與交付的素材 SHA-256 | 49 份既有素材與對應登錄相同，含本輪三張母稿、先前一版與原有 F0。 |
| 聚焦 Vitest，`asset-manifest`、`asset-rendering`、`combat-presentation`、`remote-presentation` | 69／69。 |
| `pnpm run test --maxWorkers=2` | 42 檔、649／649。初次預設併發和兩組瀏覽器同跑時有 13 個測試達到 timeout，降低本機併發後全數通過。 |
| `pnpm exec playwright test --config playwright.parallax.config.mjs tests/visual/character-preview.spec.mjs` | D3D11、port 4196，三個 One-hand Slash 02 案例（單機、觸控、150 ms RTT）及舊 Windup F0 回歸均通過。開發場景卸載 atlas 後資源歸零。 |
| `pnpm run validate:assets`、`pnpm run typecheck`、`pnpm run lint`、`pnpm run check:boundaries`、`pnpm run format:check`、`git diff --check` | 通過，77 個 sprite，8 個套件依賴邊界。 |
| `pnpm run build`、正式 bundle 掃描 | 8 個套件建置通過，保留原有 500 kB chunk 提示。16 個 client 產物的檔名、雜湊與可讀內容比對均無候選素材與 Attack 預覽診斷標記。 |
| `pnpm exec playwright test --config playwright.config.mjs tests/smoke/assets.spec.mjs --workers=1` | 正式資產 smoke 2／2，server port 4188。 |

另外重跑兩個既有 production multiplayer smoke。屍體／重生案例錯過 `dead` 的可見窗口，150 ms RTT 長案例完成首次進 Village 和同房重連後，在返程 `p_to_m1` 的位置斷言失敗。以同一測試夾具及正式配置，在隔離的產物中載入 `8ff5459` 的 `run-multiplayer.ts`、`remote-presentation.ts`、`combat-presentation.ts` 與 `player-view.ts` 重跑，分別仍錯過 `dead`（已到 `respawnWait`）及未停在返程 portal。新版 Attack 專屬雙瀏覽器案例獨立驗證了死亡、返回 Village、重連與清除舊傷害。兩個長案例仍記為失敗。

三格圖層只交付各幀原有的可見面。姿勢和持握待人工核可，OpenRaster 的繪圖軟體操作另由美術驗收。
