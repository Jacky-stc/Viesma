# Agent text 盤點

盤點基線為 `b7b245f`。大小為 Git blob 的 UTF-8 位元組數，計入 Markdown 格式。工作樹原有三個 Markdown 改動另外標示。範圍含 tracked 及未忽略的 repo 檔案，找到 47 份 Markdown，沒有 repo skill、Cursor 規則、巢狀 `AGENTS.md`、Copilot 指令或其他此類規則檔。主機技能位於 repo 外。

- **R**：以程式、型別、設定、測試或另一份權威文件為準，可刪除重述。
- **E**：可執行的契約。已有相符檢查時刪除重述，缺少相符檢查時保留需求至實作或驗證就緒。
- **J**：需要人核准或判斷的範圍、產品意圖、未來契約、實機觀察、取捨或歷史事實。領域事實與證據按其原本用途保留，代理提示則納入評測。

## 文件與規則

| 檔案 | Bytes | 條文或主張與處置 |
| --- | ---: | --- |
| `AGENTS.md` | 8,558 | 下表逐條。 |
| `README.md` | 14,944 | 開發環境、操作及疑難排除 J；工具版本、manifest 結構、workspace 實作與測試發現規則 R；建置與 CI 有效契約 E。 |
| `docs/ARCHITECTURE.md` | 73,916 | §1、§3 權威切分及未實作的擁有者 J；§2 tree、allowlist、渲染歷史 R；§4–5 既有純 step、wire、安全數值、預測與順序 E，跨系統時間語意 J；§6 既有 room/transfer 檢查 E、容量取捨 J；§7 既有死亡/獎勵管線 E、未實作多人承諾 J；§8–9 正式 SQL、復原和 auth 契約 J，之後以真 DB 或整合測試 E；§10 手感及裝置 J、既有輸入和初始化 E；§11–12 驗證命令、工具 pins R，部署目標與選型依據 J。 |
| `docs/ASSETS.md` | 9,346 | §目錄與格式的欄位、尺寸、ID、路徑、hash 與 frame 規則 R／E；§授權與來源紀錄的法律判斷、取得過程 J，登錄欄位與 license allowlist E；§新增或更新素材的製作步驟與可重建入口 J、驗證條件 E；§載入與限制、VF 輸出型式 R，製作參數與驗收方式 J。 |
| `docs/GAME_DATA.md` | 7,626 | API、現行 schema／wire 值、初值、上限、公式、hash canonical order 及載入保護 R／E；版本提升、穩定 ID 語意與部署節奏 J；資料修改及驗證入口 J。 |
| `docs/GAME_DESIGN.md` | 33,118 | §1–5 已實作數值、圖與狀態轉移 E；手感、產品選擇、尚未做的內容 J。§6.1 party 流程待 M6.1 J／E；§6.2–3 ledger、快照及 eligibility E，正式 room integration 待 M6 J；§6.4 rounding、bonus、淘汰池案例 E，屬本次單獨試做；§7–9 現有 solo 掉落、背包與死亡 E，跨重啟 rebind 及正式 session 的未實作契約 J；§10 文字、玩法取捨、藥水定價 J，待落地的購買交易 E。 |
| `docs/PAPER_DOLL_ANIMATION_CONTRACT.md` | 39,625 | 畫布、anchor、layer key、clip/frame metadata、回退、pose 排序 R／E；製作原畫、剪裁與遮擋的審美取捨和範例 J；舊 renderer 交付順序及核定契約為決策記錄 J。 |
| `docs/PRD.md` | 17,756 | §1–3 目標、使用者旅程和 release 階段 J；§4–8 可重播產品驗收 E、真實裝置／效能與 release 核准 J；§9–10 範圍、風險、未決事項 J，工具 pin R。 |
| `docs/ROADMAP.md` | 55,122 | 已實作的 scope、測試細節與固定版本 R；task ID、依賴與狀態詞彙可做結構檢查 E；授權、轉換狀態及 CI 證據、未完成依賴／驗收、後續優先序 J。現有工作樹 55,428 bytes。 |
| `docs/TILED_MAPS.md` | 10,348 | §七圖／Portal 走訪、編輯與匯出流程 J；實際 topology、GID、幾何及 parser 格式限制 R／E；地圖編輯的入口規則與意圖 J。 |
| `docs/VISUAL_FOUNDATION.md` | 44,684 | 美術方向、預覽操作、對照方法、未完成順序與手感 J；metadata、layer 數值、初始化與 render 路徑的重述 R；已驗收的視覺邊界 E，依實機或畫面人工驗收的部分 J。 |
| `docs/paper-doll/beginner-production-sheet.md` | 6,709 | 畫布、命名與格式 E；繪製、分層定位、交件與看圖方式 J；與 manifest 數值相同的表 R。 |
| `docs/decisions/001-pixijs-over-phaser.md` | 2,446 | 技術取捨、替代方案、重評時點 J；現用依賴與版本 R。 |
| `docs/decisions/002-server-authoritative-architecture.md` | 2,656 | authority 選型與後果 J；目前 wire 驗證及可重播權威限制 E。 |
| `docs/decisions/003-shared-monsters-over-private-pve.md` | 2,383 | 多人 PvE、容量與產品取捨 J；單房共享死亡／HP E。 |
| `docs/decisions/004-party-exp-and-personal-loot.md` | 3,237 | 歸因制度與個人掉落的選擇理由、替代項 J；公式／資格與 [GAME_DESIGN](../GAME_DESIGN.md#6-party) 重覆 R，待落地的可重播約束 E。 |
| `docs/decisions/005-pure-typescript-simulation.md` | 2,691 | 選型與重評 J；已存在的 package／注入限制 E。 |
| `docs/decisions/006-postgresql-persistence.md` | 3,149 | 方案、取捨及上線前重評 J；交易與故障恢復等正式驗收 E。 |
| `docs/decisions/007-single-node-mvp-deployment.md` | 2,896 | 單節點選擇、擴縮觸發點、容量估計 J；可測 health／部署驗收 E。 |
| `content/assets/provenance/beginner-character.md` | 5,145 | 來源、作品權利、像素稽核、創作紀錄 J；可重做的尺寸與 hash E。 |
| `content/assets/provenance/beginner-one-hand-slash-02.md` | 508 | 來源、作者、改作記錄 J；manifest 權利欄位可驗證 E。 |
| `content/assets/provenance/beginner-v2.md` | 1,305 | 素體及髮型來源、權利與製作歷史 J；可重建素材 E。現有工作樹 1,995 bytes。 |
| `content/assets/provenance/beginner-windup-f0.md` | 773 | 原畫權利與衍生記錄 J。 |
| `content/assets/provenance/forest-entrance.md` | 1,888 | 來源、作者、授權及改作記錄 J。 |
| `content/assets/provenance/graybox.md` | 552 | 來源、作者與生成方式 J。 |
| `content/assets/provenance/staff-cast-01.md` | 636 | 原畫與衍生權利 J；再生一致性 E。 |
| `content/assets/provenance/staff-flame-01.md` | 94 | 原畫來源與權利 J。 |
| `content/assets/provenance/training-sword-01.md` | 786 | 原畫與衍生權利 J；再生一致性 E。 |

## 歷史驗證文件

某次執行觀察到的輸出、環境、測量、提交與畫面都是 J。測試結果無法由讀取目前的測試程式推出。下表另標出可由現有程式重建的主張或可以持續驗證的程序。基線檔案均保留歷史記錄用途。

| 檔案 | Bytes | 歷史以外的可執行內容 |
| --- | ---: | --- |
| `docs/evidence/CI-STABILIZATION.md` | 7,442 | Smoke batching、延遲環境、現有 scripts 與驗收 E／R；失敗條件與取樣 J。 |
| `docs/evidence/EARLY-CAPACITY-SPIKE.md` | 39,336 | 重跑入口與 workload E；觀測、解釋及承載決定 J。 |
| `docs/evidence/M0.md` | 3,952 | 初始 checks、安裝及 fixture 輸出 E；當時的版本與結果 J。 |
| `docs/evidence/M1.md` | 5,015 | Physics、輸入、生命週期檢查 E；互動觀察 J。 |
| `docs/evidence/M2.md` | 7,794 | Tiled 匯入、走訪、GUI 與資產驗收 E；實測 J。 |
| `docs/evidence/M3.md` | 9,148 | 網路環境、版本、重連與同步檢查 E；曾測條件與結果 J。 |
| `docs/evidence/M4.md` | 15,322 | Combat、credit、death、耐久驗收 E；實際多客戶端觀測 J。 |
| `docs/evidence/M5.md` | 31,581 | 掉落、道具／consume、故障壓力驗收 E；提交證據與後續假設 J。 |
| `docs/evidence/PG-CONTRACT-SPIKE.md` | 16,208 | DB 建置入口、測試 SQL、交易範例 E；對正式 M7 的差異和觀測 J。 |
| `docs/evidence/README.md` | 3,182 | 連結有效性 E；驗收紀錄分工、人工證據口徑 J。現有工作樹 3,210 bytes。 |
| `docs/evidence/VF.Character.V2.01.md` | 6,804 | 衍生、preview 和像素回歸 E；視覺評估與驗收 J。現有工作樹 9,575 bytes。 |
| `docs/evidence/VF.Cleanup.01.md` | 283,969 | 指定 baseline 的檔案與 dependency inventory 可重建 R；清理範圍、原因、既有證據取捨 J。 |
| `docs/evidence/VF.Cleanup.02.md` | 36,176 | 指定 baseline 的檔案與 hash 可以重建 R；備份、復原及回歸證據 J。 |
| `docs/evidence/VF.Staff.1.md` | 9,887 | 再生入口、座標與 calibration E／R；選用的姿勢與人工畫面 J。 |
| `docs/evidence/VF1.md` | 11,473 | 可重跑的 asset、smoke 及效能入口 E；當時檔案、畫面和效果 J。 |
| `docs/evidence/VF2.1.md` | 13,684 | 圖集驗證和重建 E；接縫、裝置與效能的驗收 J。 |
| `docs/evidence/VF2.md` | 12,599 | 切片、資產與測試可重建 E；歷史量測 J。 |
| `docs/evidence/VF3.md` | 127,642 | 相同來源的再生、像素與瀏覽器回歸 E；手動校正、截圖與歷史結果 J。 |
| `docs/evidence/VF4.md` | 82,340 | 已實作時間軸／fallback E／R；原圖、姿勢取捨、效能和未來交付 J。 |

## 根規則至現有檢查

以下行號對應基線 `AGENTS.md`。同一條含不同屬性時，分開記錄對應的主張。

| 基線行 | 分類與證據 |
| --- | --- |
| 3、7–10 | Task 0 初始狀態 R，以 roadmap 為準。授權範圍、暫緩功能與原創權利 J。登錄完整與署名 E，由 `asset-manifest.ts` 驗證。 |
| 14–15 | pnpm／ESM／TS 與 pins R；lockfile 授權 J；嚴格度 E，由 effective tsconfig 檢查。 |
| 16–17 | `any`、non-null assertion、`@ts-ignore` E，由 ESLint；runtime wire validation 與安全整數 E，由 domain guards 與 parsers。新增的未知邊界、語意型別選擇與明確 error case J。 |
| 18–21 | 抽象層級、英文命名的適用性、繁中說明 J；ESLint 與 Prettier 分工及 Task 0 時序 R；UI 預設 rem J；PRD 的觸控命中範圍 E，需按裝置情境實測。 |
| 25–26 | workspace import、時間／亂數注入、DOM 型別邊界 E；如何注入 ID 與 domain owner J。 |
| 27–30 | Schema 及 DB 依賴方向由 import lint E；權威結果與 repository port 的設計歸屬 J；伺服器及客戶端職責以 architecture ownership matrix 為準 R。 |
| 31 | 公開 entry 與 acyclic graph E，`workspace-boundaries.mjs` 加 `check-workspace-dependencies.mjs`。 |
| 35–36 | 權威 mutation、command queue、拒絕無效參數 E，現有 gameplay regression 部分涵蓋；新 authority 是否該擁有資料 J。 |
| 37–38 | Idempotency、commit-then-publish、鎖順序 E；現行 memory 與真 PG spike 提供部分證據。正式 M7 repository 語意保留在 architecture。 |
| 39–40 | EXP group allocation E，基線尚未完成。現行 owner-only 掉落由 server regression E，禁止在 client 隱藏取代授權是設計意圖 J。 |
| 41 | 初始資料與 `balanceVersion` R；發布值與公式變更的意圖和覆核 J。 |
| 45–48 | Vitest 模式、注入可重播、現有 network／combat／inventory cases R／E；未開始的 party／正式 DB 驗收 E，既定驗收保留在 roadmap。 |
| 49–51 | 效能及手機人工取樣 J；CI 檢查 E；人工執行、限制披露與證據足夠性 J。 |
| 55–63 | 授權和依賴、衝突的決策權、交接與證據、CI 後的狀態轉換 J；狀態 enum R，已有 roadmap 流程。 |
| 67–72 | 文件分工及機械引用有效性 R／E；產品數字、ADR 覆寫政策、Git 授權、資料敏感性的人工判斷 J。 |
| 76–83 | 測試 helper 分工、故障注入語意、退役條件和覆蓋範圍 J；test/production boundary E，現有 package build 與測試入口支援部分檢查。 |
