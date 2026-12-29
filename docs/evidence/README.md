# 驗證證據索引

[開發路線圖](../ROADMAP.md) 定義任務、依賴、驗收與狀態。此處收錄各 milestone 的實作與驗證紀錄。

| 檔案                             | 內容                                                              |
| -------------------------------- | ----------------------------------------------------------------- |
| [M0](M0.md)                      | Workspace、domain、CI／開發服務、game-data                        |
| [M1](M1.md)                      | Physics、角色、Pixi、桌面／觸控及重生                             |
| [M2](M2.md)                      | Tiled、七圖、素材、NPC 及走訪                                     |
| [M3](M3.md)                      | Room、預測、插值、跨房／重連與網路初測                            |
| [M4](M4.md)                      | 共享戰鬥、death claim、10 分鐘耐久與延後驗證                      |
| [M5](M5.md)                      | 成長、個人掉落、背包與裝備，含本機及遠端驗收                      |
| [M5.6 CI 結案](M5.md#m56-遠端-ci-結案) | Village 商店的驗收基線、遠端通過及早期 smoke 失敗紀錄 |
| [M6.5](M6.5.md)                  | MVP-A 的 A1–A4 驗收矩陣、非組隊多受領者、橫向觸控專項及 CI 適用性 |
| [M7.1](M7.1.md)                  | PostgreSQL schema、Drizzle migrations、repository parity 與備份還原 |
| [M7.2](M7.2.md)                  | 帳號 HTTP 契約、Argon2id 基準、cookie／CSRF、真 PostgreSQL 與 Chromium |
| [M7.3](M7.3.md) | 角色建立與選角、遊玩租約、一次性票券、入房與 epoch 驗證 |
| [M7.4](M7.4.md) | 遊玩經濟持久化、角色交易序列化、COMMIT 恢復與回合投影 |
| [M7.5](M7.5.md) | 重連、跨圖租約、程序重啟與個人掉落恢復 |
| [M7.6](M7.6.md) | 帳號與持久化整合驗收、B1／B4 證據對照及 M8.1 交接 |
| [M8.1](M8.1.md) | GP 前多人與安全基線、真 PG 滿房／戰鬥競態、程序故障與網路條件 |
| [GP.1](GP.1.md) | 七圖小地圖、GP.1–GP.3 HUD 配置、桌面／橫向觸控及換圖重連驗證 |
| [GP.2](GP.2.md) | 正式 HUD、權威數值、交易、橫向觸控與生命週期驗證 |
| [PostgreSQL 契約 spike](PG-CONTRACT-SPIKE.md) | 背包換位、角色鎖、原子收據、COMMIT 恢復與非同步 tick              |
| [Early Capacity Spike](EARLY-CAPACITY-SPIKE.md) | M5.5 單程序 Colyseus 容量、席位、戰鬥／交易與保留量               |
| [CI 穩定化](CI-STABILIZATION.md) | Smoke 失敗調查、回歸修正與已查證的 GitHub Actions 結果            |
| [VF.1](VF1.md) | Forest Entrance 素材稽核、視差預覽、畫面與資源釋放 |
| [VF.2](VF2.md) | Forest Entrance 地形切片、前景限制、碰撞比對與畫面驗證 |
| [VF.2.1b](VF2.1.md) | Forest Entrance 原圖與內接點稽核、三模式截圖、權威地圖比對及硬體加速量測 |
| [VF.3.1](VF3.md) | Beginner 靜態原圖與腳點稽核、遊戲畫面、多人與資源釋放、硬體加速量測 |
| [VF.3.2a](VF3.md#vf32a-base-body-integration) | Base Body 頭身、朝向、碰撞與 Slime 比例、三種預覽模式、手機與多人畫面 |
| [VF.3.2b](VF3.md#vf32a-驗收及-vf32b-契約) | 使用者素體驗收、80 units 預設驗證、Idle 掛載點及動畫契約 |
| [VF.3.3a](VF3.md#vf33a-deterministic-idle-recovery) | 原稿稽核、靜態素體衍生、Idle 預覽、資源與效能取樣 |
| [VF.3.3b](VF3.md#vf33b-paper-doll-layer-renderer) | Idle 視覺驗收、Paper Doll 掛載與遮擋、鏡射及資源共用 |
| [VF.3.4a.1](VF3.md#vf34a1-face-01-校正與外觀連續性) | Face 01 校正、非 Idle 狀態的外觀連續性與多人複驗 |
| [VF.Staff.1](VF.Staff.1.md) | Thorn Staff 衍生、PXO 圖層比對、掛載、三幀校正與左右診斷 |
| [VF.Staff.5](VF.Staff.5.md) | Fire Burst 多人驗收 `DONE`，含權威戰鬥、正式版畫面、七房 soak、歷史失敗紀錄及 [TD.Runtime.01](VF.Staff.5.md#tdruntime01--intermittent-tick-wake-up-stall) |
| [VF.Character.V2.01–03](VF.Character.V2.01.md) | V2 素體、Lavender Long 01 與 Lavender Face 01 的來源、圖集比對與瀏覽器驗證 |

每次驗證記錄日期、環境與版本、指令或操作、結果與樣本數、量測條件、已知限制及未驗證項目。有遠端紀錄時連結實作 SHA 和對應 workflow run。保留歷史原值與當時結論，追加後續結果時標明適用提交與檢查範圍。當前的工具鏈 pins 見 [README 版本矩陣](../../README.md#版本矩陣)。
