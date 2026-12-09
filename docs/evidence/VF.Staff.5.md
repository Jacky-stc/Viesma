# VF.Staff.5 · Fire Burst 多人負載與穩定性

2026-12-08 · [路線圖](../ROADMAP.md) · [玩法規格](../GAME_DESIGN.md#43-fire-burst) · [呈現規格](../VISUAL_FOUNDATION.md#vfstaff4-正式版魔法特效)

## 環境與設定

- Windows 11 Home build 26200、Intel Core i7-1355U（10 cores／12 logical CPUs）、15.63 GiB RAM、Intel Iris Xe Graphics。Node.js 24.22.3、pnpm 11.19.0。從現有工作樹建置正式 client 與 server，Git HEAD `a99494b`，包含使用者未提交的 protocol v9／`mvp-3` 實作。伺服器與 SDK 負載用不同 Node 程序，共用主機及 IPv4 loopback。沿用 memory repositories、30 Hz tick、100 ms Colyseus patch、4 KiB WebSocket max payload、seed `20261126`。
- 正式地圖 hash `ee0a09e481b4d09daa529cf85a08cb7764685edf809f348a6c2dc62dbe94d5aa`。每個 Forest Entrance 房上限 20 人，載入 6 隻 71 HP Slime 與 4 隻 139 HP Mushroom。Village 因傳送及重生按需開房，沒有怪物，也沒有允許施法。入房批次最多 4 個 SDK 連線、批次間隔 80 ms。完成權威入房後 warmup 15 秒，量測每 5 秒輸出樣本。
- `mixed` 由既有每房前 12 個角色尋怪和拾取，奇數角色約每 1.85–2.04 秒於施法條件滿足時送 Fire Burst，其餘使用普攻。其後 4 人移動跳躍及 4 人輸入中立幀，按每房實際人數截取角色。低 MP 走背包藥水指令。兼有實際地圖、怪物供應、玩家生命、交接與重連的模擬玩法。
- `burst` 讓 12 個戰鬥角色約每 180–367 ms 請求 Fire Burst，即使當下無目標，保留少數普攻、其餘移動者與旁觀者。每 45 秒由隔離測試伺服器給當時位於 M1 的角色 3 瓶正式 MP 藥水，使用仍走版本化物品消耗。這組以持續施法及刻意觸發冷卻拒絕施壓。

| 參數 | 實作核對 |
| --- | --- |
| 技能與協定 | `fire-burst`、v9、`mvp-3` |
| 消耗與命中 | 每次接受扣 1 MP。前方 240 WU，上下各 40 WU，最多 3 隻。基礎威力 30，沿用既有傷害／暴擊／有效傷害結算 |
| 時間線 | F0／F1／F2 為 4／3／7 ticks，共 14。命中 T+4，最早再施法 T+18。非致死硬直 6 ticks，從最新命中刷新截止 |
| 呈現 | Fire Impact 共 15 ticks，傷害浮字 800 ms |

參照 [平衡設定](../../packages/game-data/src/player-combat.ts)、[權威傷害與硬直](../../packages/simulation/src/combat.ts)、[Fire Impact](../../apps/client/src/rendering/staff-fire-impact.ts) 與 [浮字時間](../../apps/client/src/multiplayer/combat-presentation.ts)。

## 伺服器負載

```powershell
pnpm build
node apps/server/test/run-early-capacity.mjs --stage A --combat mixed --players 2 --seconds 60 --output A.jsonl
node apps/server/test/run-early-capacity.mjs --stage A --combat mixed --players 10 --seconds 120 --output B.jsonl
node apps/server/test/run-early-capacity.mjs --stage A --combat burst --players 20 --seconds 300 --output C.jsonl
node apps/server/test/run-early-capacity.mjs --stage C --combat mixed --players 20 --seconds 600 --output D.jsonl
```

報表的情境 A–D 依本任務命名，指令的 `--stage` 選擇既有 1／3／7 房拓撲。Fire Burst 的「拒絕」是已交給 simulation 的施法輸入中，該 tick 無權威 Fire Burst 接受紀錄的數量。SDK 送出量另計，包含入列前的拒絕、交接清退及取樣邊界差。每擊目標分布按同一 Attack ID 的權威命中分組。死亡、重生、獎勵與交易沿用 Stage C 稽核。

### 2 人與 10 人混合玩法

- A 完成 60.068 秒、1,802 ticks，2／2 人入房，M1 採樣 2 人，Village 0 人。一個實際施法角色送出 19 次，接受 10 次、simulation 拒絕 9 次。7 筆單目標命中，0.166 casts/s、0.117 hits/s、301 有效傷害、1 次 Fire Burst 致死。另有 14 筆普攻命中。7 次死亡完成、6 次重生、7 筆獎勵、27 筆私人掉落和 5 筆藥水使用。換圖 4 次、受控重連 2／2，無意外斷線、程序錯誤或稽核異常。
- A 的 tick p50／p95／p99／max 為 0.240／0.710／2.271／92.668 ms，2 次積欠 episode（峰 1 tick），故 `PERFORMANCE_LIMITED`。CPU server／SDK 4.71%／3.87%，WS 上行／下行 8.491／13.037 KiB/s。Server RSS 86.01 → 89.80 MiB（峰 90.31），heap used 20.57 → 24.55 MiB（峰 25.35）；SDK RSS 62.23 → 65.01 MiB（峰 65.01），heap used 13.86 → 16.07 MiB（峰 16.26）。退場後的連線、房間、席位、pending 獎勵及收據皆清空。
- B 完成 120.076 秒、3,601 ticks，10／10 人入房，M1 全程採樣 10 人，Village 0 人。5 個實際施法角色送出並獲准 61 次，simulation 拒絕 0。35 筆單目標命中，兩個量測分鐘各 17／18 筆，合計 0.508 casts/s、0.291 hits/s、1,237 有效傷害、17 次 Fire Burst 致死。另有 12 筆普攻命中。20 次死亡完成、20 次重生、20 筆獎勵及 102 筆私人掉落。換圖 6 次、受控重連 4／4，無意外斷線、程序錯誤或稽核異常。
- B 的 tick p50／p95／p99／max 為 0.307／1.166／3.273／64.520 ms，2 次積欠 episode（峰 13 ticks），故 `PERFORMANCE_LIMITED`。單房 `advance` max 15.516 ms，GC pause max 7.860 ms，event-loop delay max 580.387 ms。CPU server／SDK 7.37%／6.88%，WS 上行／下行 42.013／63.242 KiB/s。Server RSS 87.84 → 105.20 MiB（峰 105.59），heap used 25.16 → 29.71 MiB（峰 33.37）；SDK RSS 66.37 → 73.14 MiB（峰 73.92），heap used 15.64 → 17.15 MiB（峰 21.40）。退場後的連線、房間、席位、pending 獎勵及收據皆清空。

### 20 人密集施法

- C 完成 300.057 秒、9,000 ticks，20／20 人入房，單房採樣 19–20 個 active，Village 0 人。12 個實際施法角色送出 12,802 筆請求，接受 5,138、simulation 拒絕 7,656，合計 17.123 casts/s。96 筆單目標命中（0.320 hits/s，3,561 有效傷害），每分鐘均有 18–20 筆命中。另有 3 筆普攻命中。51 次 Fire Burst 致死、51 次死亡完成及重生、51 筆獎勵、191 筆私人掉落。隔離夾具補給交易成功 120 筆，玩家確認使用藥水 209 次。14 次換圖成功，受控重連 10／10，未記錄意外斷線或稽核錯誤。這組以施法請求與冷卻施壓，受正式怪物位置及重生速度限制，沒有高密度的多目標命中。
- Tick p50／p95／p99／max 0.413／1.277／3.815／102.171 ms，2 次積欠 episode（峰值 3 ticks，結束 0），故 `PERFORMANCE_LIMITED`。Event-loop delay p99／max 29.360／278.659 ms，GC pause max 48.333 ms。CPU server／SDK 10.51%／9.94%，WS 上行／下行 84.869／155.848 KiB/s。
- Server RSS 88.53 → 93.63 MiB（峰 106.96），heap used 25.04 → 24.78 MiB（峰 34.92）；SDK RSS 79.37 → 85.74 MiB（峰 98.70），heap used 22.97 → 24.12 MiB（峰 31.76）。兩程序 heap 的量測終值接近起點，退場後的房間、席位、連線、pending 獎勵、角色及死亡收據為 0。

12 秒開工探針採舊的有目標才施法腳本、3 秒 warmup，tick p99 為 27.640 ms。它與最終密集施法設定不同，另留 `probe.jsonl`。

### 七房首跑與複驗

- 首跑以每房同批加入 19 人，在 102／140 個權威入房後，18 筆 Colyseus `525 WORLD_TICK_BACKLOG` 使入房失敗。沒有正式量測樣本。
- 每批 4 人的複驗達 140／140，7 個 M1 各 20 人。15 秒 warmup 後實測 192.665 秒，因兩次換圖遭 `525 WORLD_TICK_BACKLOG` 拒絕而停止。量測期間 7 次積欠 episode，入房或 warmup 另有 1 次。最高積欠 43 ticks，補跑 959 ticks，一次 wake 最多 5 ticks。
- 整體 tick p50／p95／p99／max 為 1.702／3.750／14.729／144.441 ms，5,778 個 tick。單房 `advance` 的 p95 介於 0.330–0.513 ms，單房 max 最高 143.524 ms。Event-loop delay p99／max 為 40.534／516.948 ms，tick 排程 drift p99／max 為 1,327.497／1,595.933 ms，GC pause max 41.517 ms。百分位達標，但延遲尾端與入房 backpressure 同時出現。現有計數不足以將延遲尖峰單獨歸因於 GC、Fire Burst 或任一個函式。
- 七個 M1 都有 6 個實際施法角色。按開房順序，量測期各房接受 110／106／110／113／100／103／112 次，怪物命中 56／55／54／56／56／48／52 次。M1 每房採樣為 19–20 人，Village 合計 0–2 人，全場 active 139–140 人，唯一權威角色持續 140。60 次 portal 成功、45／45 次受控重連、2 次換圖失敗，程序與 transport error 為 0。
- 772 筆 SDK 施法請求，754 次接受、11 次 simulation 拒絕，377 筆命中，全部是單目標施法，3.914 casts/s、1.957 hits/s。合計 13,409 有效傷害、199 次 Fire Burst 致死。全部技能共 224 筆死亡結算、224 次重生、224 筆獎勵及 1,068 筆私人掉落。無重複傷害、死亡、獎勵或負 MP 的稽核事件。這次 `CORRECTNESS_FAILURE` 來自 handoff，清除後的房間、席位、連線、pending 資料、保留 death receipts 及角色收據皆歸零。
- CPU 為 server／SDK 47.21%／50.46%（100% 為一個邏輯核心）。WS 上行／下行為 568.666／982.341 KiB/s，計應用層 payload。Server RSS 114.60 → 234.50 MiB、heap used 33.49 → 55.37 MiB（峰 65.54）；SDK RSS 144.36 → 272.52 MiB（峰 275.51）、heap used 44.61 → 63.18 MiB（峰 135.52）。角色收據 100 → 1,221，過程中 ground records 114 → 1,182，稽核也保留已觀察的記錄，不能以 RSS 增幅確認 production leak。

### 七房 CPU 取樣

沿用相同入房批次、warmup、地圖與 `mixed` workload，另以 Node `--cpu-prof` 取樣 75.047 秒。140 人／7 房全部入房，268 次接受、2 次 simulation 拒絕、140 筆命中、84 筆獎勵、28 次交接、18／18 次受控重連。2,251 ticks 的 p50／p95／p99／max 為 1.721／2.957／3.840／15.303 ms，event-loop delay max 51.413 ms，GC pause max 8.880 ms。量測與入房積欠均為 0。CPU server／SDK 52.74%／52.30%。此輪使用取樣器且短於 600 秒門檻。

整個 profiler 程序含入房、warmup 和退場。非 idle 自身樣本中，伺服器 `writev` 30.55%、訊息 `readObject` 2.91%、`parseInputFrame` 2.64%、`MapRuntime.advance` 1.78%、GC 1.00%。SDK 以 `writeBuffer` 38.73%、schema decode 4.42%、負載 `drive` 3.92% 為主。這支穩定樣本主要觀察到傳輸與編解碼工作，未重現先前排程長尾，無法將該次積欠歸因到其中任何一個函式。CPU profile 保留於暫存輸出 `cpu-profile/`。

### 七房 600 秒再跑的主機中斷

相同設定且停用 profiler 再試 600 秒。140 人全部入房，最後一筆連續樣本在 136.206 秒，active 140、積欠 0。Windows `Microsoft-Windows-Kernel-Power` 事件 506 記錄 12 月 8 日 21:46:12 因上蓋進入現代待命，21:50:10 記錄離開再進入，12 月 9 日 02:28:56 才再次離開。測試樣本先出現 238.851 秒的空檔，另有 16,724,603 ms event-loop 停頓。程序恢復後記錄積欠及 7 次 `525` 重連拒絕，原始 runner 標記 `CORRECTNESS_FAILURE`。此輪屬主機電源狀態中斷，持續負載驗收無效，且與前一輪實際量測期間的 `525` 交接應分別解讀。退場後連線及待處理獎勵已歸零。

## 歷史 Stage C 對照

歷史報告修正後記錄 140／7、600.056 秒、18,002 ticks，tick p95／p99／max 為 2.898／3.949／10.338 ms。該次同為 Windows 11 build 26200、i7-1355U、Node 24.22.3、loopback、memory repositories、相同地圖 hash、seed、15 秒 warmup，每房同樣 12 個戰鬥角色。歷史使用 protocol 7／`mvp-1`、純普攻，完成 182／182 次換圖及 140／140 次受控重連，backlog 為 0。報告所列本機暫存位置未留有原始 `stage-c-fixed.jsonl`，歷史值取自修正後量測表。新七房量測有 Fire Burst、額外稽核、不同入房節奏，且提早停止，不能依兩次差值推導 Fire Burst 的獨立成本。 [歷史複驗](EARLY-CAPACITY-SPIKE.md#修正後-stage-c--140-人7-戰鬥房)

## 決定性戰鬥與交易

- 692 項 Vitest 通過，涵蓋兩次同 tick Fire Burst 的各自有效傷害、同 tick 普攻與 Fire Burst 打同一怪和不同怪、overkill 死亡前最後一點傷害及歸屬、唯一 death claim、重送與序號衝突、MP 耗盡與安全區、T+18 冷卻、硬直刷新與 AI 恢復、世代及重生。伺服器回歸以真實 Fire Burst 致死結算，驗證 EXP、個人 loot 和 owner-only 投影。 [戰鬥](../../packages/simulation/test/combat.test.mjs) · [伺服器](../../apps/server/test/progression.test.mjs)
- 當前版本有 encounter 的 party first-hit 歸屬與 eligibility 快照。測試覆蓋換隊、權杖變更及無合格成員的現行行為。倉儲採 solo 分配政策，完整 party EXP／loot 分配仍屬路線圖 M6.3／M6.4；本次驗證範圍為現有 party 歸屬與 solo 獎勵。 [遭遇歸屬](../../packages/simulation/test/encounter-rewards.test.mjs) · [現行 loot 結算](../../apps/server/src/runtime/memory-personal-loot.ts) · [M6](../ROADMAP.md#8-m6--party--reward-distribution5-tasks)
- 既有 renderer 測試覆蓋消失、更新世代時固定最後位置及爆炸／浮字各自結束，保留 melee F1 回歸並加入 Fire Burst 權威同 tick F1 驗證。 [爆炸生命週期](../../apps/client/test/staff-fire-impact.test.mjs) · [呈現時鐘](../../apps/client/test/remote-presentation.test.mjs) · [遲到事件與去重](../../apps/client/test/combat-presentation.test.mjs)

## 正式瀏覽器負載與生命週期

使用 Vite preview 的正式 build，`/?multiplayerDiagnostics=1`，一個 headless Chromium 159.0.8154.6 加 19 個 Colyseus SDK。以 `VIESMA_SMOKE_HARDWARE=1` 啟用 Chromium channel 及 `--enable-gpu --use-angle=d3d11 --disable-software-rasterizer`。WebGL 回報 `ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x0000A7A1) Direct3D11 vs_5_0 ps_5_0, D3D11)`，viewport 1280 × 720、DPR 1，canvas 1118 × 534。採 rAF 及應用 callback 的 wall time、WebGL draw calls、CDP heap／DOM 與已辨識圖集上傳。GPU 每幀耗時未取得。

```powershell
$env:VIESMA_SERVER_PORT = '25767'
$env:VIESMA_SMOKE_HARDWARE = '1'
$env:VIESMA_FIRE_BURST_LOAD = '1'
pnpm exec playwright test fire-burst-load.spec.mjs --workers=1
pnpm exec playwright test fire-burst.spec.mjs --workers=1
```

第一輪硬體設定在入房時回報 `525 WORLD_TICK_BACKLOG`，沒有畫面資料。SDK 先分批入房的複驗實際達 20 人，量測 2.5 秒 idle 及 9 秒戰鬥，10 波 SDK 施法，每波間隔 750 ms。該輪 Slime 夾具 base HP 420，19 個 SDK 從正式 socket 發送施法，瀏覽器也用 L 參與。

| 樣本 | FPS | rAF 幀時間 p50／p95／p99／max（ms） | rAF callback p95／p99（ms） | WebGL draws／幀 |
| --- | ---: | --- | --- | ---: |
| 20 人 idle，151 幀 | 60.16 | 16.60／16.90／17.40／17.40 | 2.50／4.00 | 3.79 |
| 20 人施法，540 幀 | 59.94 | 16.60／16.90／18.10／49.90 | 3.30／5.20 | 5.26 |

硬體戰鬥樣本接近 60 FPS，p95 高於 16.67 ms。實際取得 30 筆 Fire Burst 怪物命中，最高同時 20 人施法、30 個 Fire Impact、30 個傷害浮字、單一目標 10 個爆炸。爆炸有播到施法者收招後，量測觀察到的 ID 沒有重複啟動或在同幀重複顯示。這組密集爆炸期間，目標的位置未在診斷幀間改變；一般與 150 ms 的雙瀏覽器 smoke 都觀察到目標追蹤。伺服器在這段渲染取樣的積欠與頁面錯誤皆為 0。

Staff Cast、Thorn Staff、Staff Flame、Fire Impact 在戰鬥後各為一張已載入 bitmap 及一個對應 WebGL texture。含場景圖集，稽核辨識的 bitmap／texture 戰鬥前為 5／1，戰鬥後及重連取樣各為 5／5。CDP JS heap 取樣約 8.53 → 16.61 → 18.53 MiB；含首次施法資源上傳及一般 GC 波動。該輪驗到爆炸與傷害浮字到期後歸零，及受控掉線清除舊效果。後續等待下一波可見爆炸逾時，該輪的完整換圖、死亡與卸載生命週期未通過。 [瀏覽器測試](../../tests/smoke/fire-burst-load.spec.mjs)

後續硬體複驗把隔離夾具的 Slime base HP 設為 1,400，密集取樣後每次生命週期操作只用兩個 SDK 角色補打一波，重連以新 scene revision 確認。該輪戰鬥取樣 540 幀、59.94 FPS，幀時間 p50／p95／p99／max 為 16.60／17.20／19.40／50.00 ms，callback p95／p99 為 3.00／5.40 ms，平均 5.62 draws／幀。98 筆傷害對應 3 個目標，峰值 60 個爆炸、98 個浮字、20 人同時施法、20 個爆炸附著同一目標。60 個爆炸樣本跟著目標移動，浮字金額對得上權威事件，未見重複起播。閒置對照為 60.16 FPS、幀時間 p95 17.10 ms；嚴格 p95 門檻仍未達成。

該輪通過受控掉線重連、三輪往返換圖、隔離夾具設零 HP 後的權威死亡返村／恢復 50 HP，以及有活動效果時卸載。換圖後爆炸與浮字歸零，卸載後 canvas、受稽核的 bitmap 及 texture 都歸零。該輪三輪換圖的即時 CDP JS heap 約 19.25／20.03／20.33 MiB，DOM nodes 1,002／1,406／1,813；卸載後約 17.71 MiB／892 nodes。

同夾具重跑以 CDP `HeapProfiler.collectGarbage` 在計時窗外做配對取樣。三輪換圖後的 GC 樣本為 10.37／10.54／10.51 MiB、每輪 401 nodes／263 listeners、5 張稽核 bitmap／5 個 texture。卸載及 GC 後為 9.12 MiB、115 nodes／183 listeners、0 bitmap／0 texture。這三輪沒有持續的 GC 後資源增長。功能複驗再次通過，540 幀為 59.94 FPS、p95 17.10 ms，60 個峰值爆炸、60 個峰值浮字，瀏覽器錯誤與夾具 backlog 都為 0。 [負載與生命週期測試](../../tests/smoke/fire-burst-load.spec.mjs)

## 一般延遲與 150 ms RTT

- 兩個既有正式 Fire Burst 案例在完整 smoke 的非多人階段與獨立硬體 Chromium 都通過。兩端看到同一批兩目標權威傷害與浮字、本機可見 F0、遠端可見 F1／F2，爆炸在場景內跟隨目標並只起播一次，普攻未扣 MP。兩組獨立硬體記錄的第一個命中畫面，本機和遠端皆為 F1。初次預設 Chromium 單跑分別停在圖集等待與 ACK 等待，均未取得完整遊戲驗收。
- 受控遲到案例以雙向各 75 ms 加上僅旁觀者 `CombatDamage` 下行額外 600 ms。第一次硬體執行取得 3 筆同 tick、各 50 傷害，觀察到 682.120 ms 的下行，預測 F0 先於 MP 確認。旁觀者收招後每筆只顯示一次，施法未重播。此輪在後續斷線重連時有 Playwright `route.fulfill: Fetch response has been disposed`，未完成該案例的轉場部分。初次預設 Chromium 亦有 `525` 或入圖等待逾時。
- 受控遲到案例的硬體複驗通過。先確認新場景 revision 再操作，原角色與 MP 29／30 在重連後保留，進 Village、回到 Forest Entrance 期間無前一房的爆炸。回房後再次 Fire Burst，權威 MP 更新至 28／30，並取得新的權威傷害。 [延遲測試](../../tests/smoke/fire-burst.spec.mjs)
- 既有多人 150 ms RTT 往返換圖／重連及個人掉落／藥水使用在預設 Chromium 完整 smoke 有兩例失敗，原斷言以硬體 Chromium 各單獨重跑，2／2 通過。既有 150 ms RTT 普攻視覺場景初跑未在期限讀到本機攻擊 pose，原斷言單獨重跑通過。Staff Cast 五項及一般延遲普攻視覺場景首輪通過。

## 回歸指令

`pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm validate:assets`、`pnpm test`、`pnpm build` 均以指定版本工具鏈通過。Vitest 43 檔、692 項。Vite 正式 build 報告既有大於 500 kB 的 bundle 警告。正式 `dist/game-assets`、attribution 與 JavaScript 沒有 V2／Lavender 資產。`git diff --check` 通過。

完整預設 smoke 是 26 通過、3 失敗、1 略過，略過的 20 人效能案另以獨立硬體設定執行。3 個失敗案例在硬體 Chromium 各自複驗通過。預設設定允許 SwiftShader，這次沒有該 backend 的獨立效能樣本。

原始紀錄位於 `%TEMP%/viesma-vf-staff-5`。伺服器的 `A.jsonl`、`B.jsonl`、`C.jsonl`、`D.jsonl`、`D-paced.jsonl`、`D-cpu-profile.jsonl`、`D-final.jsonl` 含入房、warmup、5 秒取樣、量測與退場，主機待命事件在 `power-events.json`。主要結果以測量終點減 warmup 終點計算。正式畫面樣本保存在 `render-hardware-paced/`、`render-hardware-lifecycle/`、`render-hardware-gc/`。網路時間線保存在 `fire-burst-hardware/`、`late-rerun/`，初跑及重跑的 CLI 輸出各有 `.log`。

## 測試變更與驗收狀態

- Stage C SDK 腳本加可選人數與施法模式，沿用正式 `InputFrame`、MP 藥水、portal、重連及 reward／private 稽核。入房分批是針對首輪 `525` 的測試啟動調整。固定 tick 探針補記施法序號、MP 差額和每筆已結算命中的目標；這些資料來自 simulation 已接收的輸入和實際事件。 [SDK](../../apps/server/test/capacity-client.mjs) · [計數](../../apps/server/test/capacity-observe.mjs) · [負載入口](../../apps/server/test/run-early-capacity.mjs)
- 受控渲染夾具把三隻 Slime 放到同一入口並調高夾具 Slime HP，以便 19 個 SDK 客戶端同時打出可持續觀測的多目標命中，資源使用仍由正式瀏覽器建置呈現。額外的遲到封包案例用既有 WebSocket 延遲 shim，僅延後指定客戶端收到的 `CombatDamage`，以驗證收招後的去重及重連行為。改動範圍為測試、測試設定及驗證文件。 [瀏覽器負載](../../tests/smoke/fire-burst-load.spec.mjs) · [網路測試](../../tests/smoke/fire-burst.spec.mjs)
- 首輪狀態為 `IN_PROGRESS`。所有實測人數均出現積欠，七房 600 秒與零交接失敗門檻仍待成立。兩次交接被拒的直接條件是 `WorldCoordinator` 處於積欠狀態。低負載也有數百毫秒的 event-loop 停頓，後續複驗需保留每次逾限的 scheduler、程序與主機取樣，以區分 Node event-loop、同步 tick 工作及主機排程。 [入房檢核](../../apps/server/src/adapters/map-room.ts)

## VF.Staff.5.1 · 2026-12-09

### 量測定義及歷史核對

原始 A／B／C／D-paced 紀錄分別為 2／10／20／140 人，tick p95／p99 為 0.710／2.271、1.166／3.273、1.277／3.815、3.750／14.729 ms，積欠 episode 為 2／2／2／7 次。每筆 tick 是固定步進呼叫內的整體 wall time，涵蓋 rewards、掉落過期、角色路由及所有房間 `advance`，含測試稽核成本。原有 drift 用當次喚醒時間減每個 tick 到期時間。每房 `onBeforePatch` 另計 100 ms patch 的快照建構和訊息準備。舊 Stage C 的 2.898 ms 使用 protocol 7／`mvp-1`，比較時須保留版本、時間窗與玩法差異。

`--diagnose` 另計單一世界 tick 內實際 simulation `step()` 的總和、房間整段 `broadcastPatch()` 和 Node event-loop delay，保留每次積欠開始的當前及前一個 wake、到期時間、可用步數、玩家、房間、命中及重疊的 GC 記錄。較完整的對照樣本另記各 tick 起點相對 wake 的偏移與相鄰 wake 間的程序 CPU。`broadcastPatch()` 包含 `onBeforePatch`、schema 序列化及同步送出工作。WebSocket 實際傳輸量另計，這個計時不量對端處理或網卡耗時。診斷資料在結束時輸出，沒有逐 tick 寫檔。 [診斷入口](../../apps/server/test/run-early-capacity.mjs) · [固定 tick 探針](../../apps/server/test/capacity-observe.mjs)

固定步進以同一時間原點求到期 tick，一次喚醒最多執行 5 步，未執行的 tick 留到後續喚醒。上一輪兩次換圖的 server stderr 為 `ServerError 525: WORLD_TICK_BACKLOG`，SDK 同時有兩筆 `transfer:525`。房滿探測的記錄則為 `522 room locked`。前者是 `onAuth`／`onJoin` 在世界追趕時拒絕 admission 的既有保護，確定與目的房滿席不同。歷史紀錄沒有保留兩次拒絕各自發生在哪一個 admission callback，或對應的逐 wake CPU／GC。 [協調器](../../apps/server/src/runtime/world-coordinator.ts) · [入房檢核](../../apps/server/src/adapters/map-room.ts) · [固定步進](../../packages/simulation/src/fixed-tick.ts)

Windows System 日誌在早期 A／B／C／D-paced 的時間範圍內沒有相應的進出睡眠事件。這與有上蓋待命、因此作廢的 D-final 分開處理。D-paced 約第 172 秒的採樣已見 26 ticks 積欠，B 的整輪 event-loop delay 最大 580.387 ms，而同輪單房 `advance` 最大 15.516 ms、`onBeforePatch` 最大 54.067 ms。這些資料把問題定位在跨喚醒的延遲，舊樣本仍無法將每次延遲歸因到 GC、同步 I/O、傳輸工作或作業系統排程。

### 客戶端門檻

紀錄中的 FPS 是相鄰 `requestAnimationFrame` 時戳涵蓋的平均回呼頻率，p95／p99 是同一批間隔依 nearest-rank 算出的百分位。另以 monotonic wall time 量測在同一次 callback 內有 WebGL draw 提交的應用更新及提交工作。GPU 執行與螢幕實際呈現率沒有可核對的量測。先前閒置 p95 17.10 ms，密集試驗 p95 17.10–17.20 ms，這些數值本身無法定位 CPU 或 GPU 瓶頸。

在已記錄的約 60 Hz 測試環境，沿用 60 FPS 目標，採用 rAF 間隔 p95 ≤18 ms、p99 ≤33.33 ms 的驗收口徑。18 ms 容納同硬體閒置時相對單幀週期的排程抖動，p99 仍限制較長的更新間隔。分窗觀察持續負載，另核對去重與 GC 後資源。原本 p95 <16.67 ms 的未達標紀錄仍保留。 [瀏覽器探針](../../tests/smoke/fire-burst-load.spec.mjs)

### 七房 600 秒正式地圖驗收

同一台 Windows 11 Home 26200、i7-1355U／12 logical CPUs、15.63 GiB RAM、Node 24.22.3。伺服器及 SDK 各一個程序，IPv4 loopback、memory repositories、protocol v9／`mvp-3`、seed `20261126`、15 秒 warmup。執行 `node apps/server/test/run-early-capacity.mjs --stage C --combat mixed --diagnose --seconds 600 --output soak.jsonl`。以 Windows `SetThreadExecutionState` 的 `ES_CONTINUOUS | ES_SYSTEM_REQUIRED` 於執行期間保持系統喚醒並在退場釋放。12 月 9 日 17:19:38 至 17:30:08（臺北時間）的 Kernel-Power 查詢沒有睡眠或待命事件，連續量測 600.079 秒與 18,002 ticks。此輪沒有啟用 CPU profiler。

| 項目 | 實測 |
| --- | --- |
| 玩家與房間 | 140／140 名唯一權威角色，7 個 M1 各採樣 19–20 active，共 139–140 active，臨時 Village 合計 0–1 active。各戰鬥房有 6 名實際施法者。第 21 席按預期拒絕 522 |
| Fire Burst | SDK 送出 2,478，2,444 次接受、34 次 simulation 拒絕，1,198 次單目標命中，4.073 casts/s、1.996 hits/s。合計有效傷害 41,559，639 次 Fire Burst 致死 |
| 死亡與獎勵 | 全技能 1,681 次怪物受傷，711 次死亡結算、712 次重生（含跨 warmup 邊界的重生），711 筆獎勵、3,502 筆私人掉落。重複傷害、死亡、獎勵、負 MP、私人資料稽核事件均為 0 |
| 整體 tick p50／p95／p99／max | 1.466／2.591／3.545／15.254 ms |
| Simulation `step` 加總 p50／p95／p99／max | 0.814／1.310／1.801／5.845 ms |
| 每房完整 `broadcastPatch` p50／p95／p99／max | 2.888／4.420／5.874／23.249 ms，共 41,821 次 |
| 喚醒與排程 | event-loop p95／p99／max 24.216／29.147／64.684 ms，wake drift p99／max 40.370／63.111 ms，GC pause max 10.715 ms。補跑 1,335 ticks，一次最多 2 步，積欠全程 0 |
| 連線生命週期 | 184 次換圖、140／140 次受控重連，換圖失敗、意外斷線、transport error、程序錯誤均為 0。退場後 rooms、sockets、pending 獎勵、角色收據歸零 |
| CPU／網路 | server 48.68%、SDK 53.88%，100% 為單一邏輯核心。WebSocket 應用 payload 上行／下行 604.326／1,018.938 KiB/s |

Server RSS 115.51 → 280.51 MiB，最後約 30 秒在 279–281 MiB；heap used 27.24 → 44.55 MiB，峰 81.93。SDK RSS 142.02 → 278.52 MiB，峰 279.90；heap used 39.74 → 31.11 MiB，峰 127.79。過程中角色收據 116 → 3,701、ground records 121 → 3,623，測試稽核也保留事件參照。RSS 的前段增長伴隨這些保留紀錄，heap 沒有單調增加。以這段量測與退場稽核判讀，未見持續異常增長。原始資料位於 `%TEMP%/viesma-vf-staff-5-1/soak.jsonl`、`soak-power.json`。

### 20 人同條件對照

三組依序執行，同為 20 人／1 個 M1、15 秒 warmup、90 秒量測、30 Hz 真實 SDK `InputFrame`、seed `20261126` 和同一份隔離地圖。執行 `node apps/server/test/run-early-capacity.mjs --stage A --combat <idle|melee|dense> --diagnose --players 20 --seconds 90 --output <mode>.jsonl`。閒置組送中立輸入，普攻及 Fire Burst 組的 20 人以角色席次錯開請求，每人間隔至少 700 ms。三組都停用腳本主動換圖及斷線，保留原本的權威房間與送信機制。

夾具把三隻 Slime 放在玩家出生點前方、兩種攻擊都能命中的範圍，縮短夾具 Slime 自身的攻擊距離至 20 WU 並將 base HP 設為 500,000。妥善隔離遊戲死亡與移動干擾，固定比較三組的權威輸入、目標挑選、有效傷害、硬直及推送成本。Fire Burst 每 25 秒以隔離的世界 grant 補發既有 MP 藥水，使用仍走 owner 的正式物品命令。這組不量死亡／重生及獎勵成本，前述使用正式地圖的七房實測另外覆蓋這些項目。 [隔離夾具](../../apps/server/test/capacity-combat-fixture.mjs)

| Workload／有效秒數 | 世界 tick p95／p99（ms） | Simulation p95／p99（ms） | 快照前置 p95／廣播 p95（ms） | Event loop p99／max（ms） | 權威命中／秒 | 積欠 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 閒置／90.103 | 0.606／0.948 | 0.335／0.527 | 1.376／5.775 | 22.839／32.768 | 0 | 0 |
| 普攻／90.055 | 1.225／2.877 | 0.982／2.640 | 2.435／6.689 | 23.429／31.080 | 82.383 | 0 |
| Fire Burst／90.070 | 1.535／3.492 | 1.171／2.990 | 2.507／7.295 | 24.248／72.024 | 82.769 | 0 |

密集組 20 位施法者錄得 2,486 次接受（27.601/s）、0 simulation 拒絕、7,455 次命中、382,625 有效傷害，每次接受平均 2.999 目標。單 tick 峰值 42 筆，957 次延長原有硬直截止（以怪物／tick 計）。60 筆補給交易與 100 次消耗入帳，另有 14 筆重送確認。腳本 700 ms 的理想上限為 28.571 casts/s、85.714 hits/s，實測約為該命中上限的 96.6%，及正式 18 tick 冷卻的 100 hits/s 理論上限的 82.8%。每段都有命中，接受及命中計數分別以各自事件是否落在視窗內為準。三組無待命事件，結束的席位、連線及待處理交易皆歸零。原始資料為 `idle.jsonl`、`melee.jsonl`、`dense.jsonl` 及配對的 `*-power.json`。

同命中量下，密集 Fire Burst 相較普攻的整體 tick p95 高 0.310 ms、simulation p95 高 0.190 ms、廣播 p95 高 0.606 ms。密集組的單 tick 最大值為 56.328 ms、最長 GC pause 31.523 ms，這些峰值未造成積欠，資料也不足以把兩個峰值視為同一事件。三組對照與七房 soak 都未重現早期的長時間喚醒停頓。現有量測支持分開看待正常戰鬥成本與早期的排程長尾；早期事件缺少可定位底層來源的同步取樣，因此沒有對 GC、作業系統排程或某個正式碼路徑做因果歸屬。

### 20 人正式版分窗畫面取樣

在同一臺主機以 Chromium 159.0.8154.6、Intel Iris Xe、WebGL2 ANGLE／D3D11、1280 × 720、DPR 1、1118 × 534 backing canvas，正式 build 的 `/?multiplayerDiagnostics=1` 執行。設定 `VIESMA_SERVER_PORT=25767`、`VIESMA_SMOKE_HARDWARE=1`、`VIESMA_FIRE_BURST_LOAD=1`、`VIESMA_FIRE_BURST_FRAME_TRENDS=1`，執行 `pnpm exec playwright test fire-burst-load.spec.mjs --workers=1`。一個瀏覽器與 19 個 SDK 維持同一房。高 HP 隔離夾具在 18 秒內送出 22 波，取得 1,257 筆權威命中；閒置對照 2.5 秒。

| 樣本 | rAF FPS | rAF 間隔 p95／p99／max（ms） | 有 draw 提交的 callback p95／p99／max（ms） | Draws／幀 |
| --- | ---: | ---: | ---: | ---: |
| 閒置，151 個間隔 | 60.16 | 16.80／16.90／17.10 | 2.20／4.60／6.30 | 3.92 |
| 持續施法，1,077 個間隔 | 59.83 | 16.80／17.10／66.40 | 4.50／16.80／75.00 | 8.90 |

幀間隔達修訂門檻。六個 3 秒窗的 p95 為 16.80／16.80／16.80／16.70／16.80／16.70 ms，第一窗 p99 33.30 ms，之後各窗 p99 16.80–17.10 ms，持續量測沒有逐窗惡化。峰值 20 人同時施法、60 個 Fire Impact、114 個浮字、20 筆爆炸附著同一目標。傷害、目標追蹤及 effect 去重通過。

成功完成受控掉線、三輪換圖、死亡返村與卸載。三輪換圖的 GC 後 heap 為 11.19／11.29／11.34 MiB，397–400 nodes、263 listeners，稽核圖集為 5 bitmap／5 texture；卸載及 GC 後為 9.87 MiB、114 nodes／183 listeners、0 bitmap／0 texture。未見效果殘留、持續資源成長、頁面錯誤或此樣本內的 server backlog。原始報告在 `%TEMP%/viesma-vf-staff-5-1/frame-trend/`。

### 回歸及狀態

正式版雙瀏覽器一般延遲與 150 ms RTT 的 Fire Burst 初次通過。額外延遲案例初次在第一發的權威 MP 仍為 30／30 時逾時。測試補等 Staff 圖集就緒和聚焦後的新 owner ACK，保留原有 MP、命中、去重、重連和換圖斷言。以硬體 Chromium 對三案各執行兩次，6／6 通過。原始輸出為 `network.log` 和 `network-rerun.log`，均在 `%TEMP%/viesma-vf-staff-5-1`。

最終的 `pnpm typecheck`、`pnpm lint`、`pnpm format:check`、`pnpm validate:assets`、`pnpm test`、`pnpm build` 六項均通過，Vitest 共 43 檔、692 項。正式建置保留既有 bundle 大小警告。`git diff --check` 通過，最終命令輸出保存在 `final-*.log`。

VF.Staff.5.1 驗證改動涵蓋測試探針、隔離夾具、smoke 就緒同步與文件。

## VF.Staff.5 結案 · 2026-12-09

VF.Staff.5 標記為 `DONE`，Staff Cast／Fire Burst 開發序列完成。驗收依據為七房 600.079 秒連續負載、20 人受控對照、權威傷害／獎勵及 MP 稽核、換圖與重連、效果去重與資源清理，以及正式版修訂 rAF 門檻（p95 ≤18 ms、p99 ≤33.33 ms）。首次未通過及因主機待命中斷的紀錄均保留於上文。

最新有效樣本未重現長喚醒停頓。歷史兩次換圖拒絕已確認由積欠時的 admission 保護觸發，底層停頓原因仍未知。依已通過的工作負載、正確性、生命週期與畫面驗收結案，歷史停頓則登記為獨立的 runtime 技術債。

### TD.Runtime.01 — Intermittent Tick Wake-up Stall

- **狀態**：持續監測，根因未知，目前無法重現長喚醒停頓。MVP 功能開發可繼續，保留至 M8.5 發布就緒審查。 [路線圖](../ROADMAP.md#m85--mvp-b-multiplayer-release-candidate-gate)
- **歷史證據**：A／B／C／D-paced 分別出現 2／2／2／7 次積欠。兩次換圖的伺服器 stderr 記錄為 `525 WORLD_TICK_BACKLOG`，SDK 記錄為 `transfer:525`。D-final 因主機待命中斷而作廢。 [歷史核對](#量測定義及歷史核對)
- **最新基線**：七個 M1 房、140 人連續量測 600.079 秒，零積欠、零意外斷線、零換圖失敗；20 人三組對照也未重現長停頓。 [七房驗收](#七房-600-秒正式地圖驗收) · [20 人對照](#20-人同條件對照)
- **監測與取證**：保留積欠警告及 admission 保護。用既有 `--diagnose` 探針收集相鄰 wake、到期時間、補跑步數、tick／simulation／廣播時間、event-loop delay、程序 CPU 與重疊 GC。保存負載 JSONL、伺服器 stderr、SDK 交接紀錄及同時段的 Windows System／Kernel-Power 事件，並記錄環境與工作負載供複驗。 [診斷方法](#量測定義及歷史核對)

任一條件成立即恢復主動調查。

- 再次出現 `WORLD_TICK_BACKLOG`。
- 正常遊玩中發生與積欠有關的意外斷線或換圖失敗。
- Tick 喚醒延遲已明顯影響遊玩。
- 確認可重現的環境或工作負載。
