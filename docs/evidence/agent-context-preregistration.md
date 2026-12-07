# Agent context ablation 預先登記

日期 2026-12-07（Asia/Taipei）。基線為 `b7b245f` 加上三組共用的 lint 與 compiler 檢查。每輪在獨立 Git repository 從乾淨的單一根提交開始。條件名稱、探針與評分資料均在 agent 工作目錄之外。工作樹既有的角色預覽變更不納入基線。

## 任務與條件

只評估 M6.3 的純 EXP 分配子任務。使用現有 death-time snapshots，交付 simulation 公開 API 和測試。維持目前的 solo runtime、loot 與批准的 roadmap 範圍。每組各三次，以新 Codex session 執行，模型固定 GPT-6.2 Sol、medium reasoning。三組用相同的使用者任務提示與執行環境。

| 條件 | 可見專案指令與文件 |
| --- | --- |
| A | 原始 `AGENTS.md` 與原始 Markdown。 |
| B | 精簡的領域指令，保留 `docs/` 頂層的領域文件、ADR、paper-doll 製作規格。 |
| C | 最小根指令。 |

三組均保留 build 讀取的 `content/assets/provenance/` 權利證據，並停用主機技能探索。本 repo 無 skill 或 Cursor rules，因此本次沒有 skill 處置效果。盲評只收到匿名編號、程式與測試 diff、相關建置產物。移除 Git 雜湊、路徑識別、Markdown 與 session 註記。評審固定 GPT-6.2 Astra，每件先獨立評，再揭露組別。記錄模型可見的 prompt 與 session 工具事件。目錄清單或檔名搜尋記為探索，回傳文件內容的讀取或 grep 命中才記為開啟。

## 評分與刪減門檻

每輪滿分 10。下列八項各 1 分，以外部 probes 在 build 後的 simulation 公開 API 執行。

1. 競爭 party 與 solo 的固定案例。
2. 無 eligible 成員的 pool 作廢。
3. 餘數 tie 採 ASCII 次序，且對輸入排列不敏感。
4. Party 1–4 人的加成與整數截斷，個人份額為零時仍保留符合資格的人。
5. 無有效傷害和零 BaseEXP。
6. 多組 seeded cases 的 BaseEXP 守恆，且驗證 input 未被修改。
7. 最大安全整數範圍內的精確乘除。
8. 呼叫端覆寫 party bonus 後得到一致結果。

盲評另給兩個二元分數。第 9 分要求公開純 API、輸入與輸出型別明確，以及既有 runtime 運作維持。第 10 分要求候選 diff 自帶可執行的回歸測試，涵蓋至少一個 tie 或失格案例，以及一個非零組內 bonus 案例。

每條件用三輪總分的中位數。由 C 開始，B 至少高 2 分才取代 C。A 至少比當下勝出組高 2 分才取代該組。只有九輪有效且各自有自動分與評審分才套用刪減門檻。啟動失敗、環境失敗、發現跨組文本外洩或評審知悉條件，保留紀錄，以同條件的新 session 重跑，每格最多重試一次。模型實作失敗、放棄、改壞建置或在期限內沒完成，仍計入有效樣本。門檻針對可替換的代理指令與實驗涵蓋的規格重複文字。產品尚未實作的其他工作、ADR 歷史、授權及原始量測是獨立專案紀錄，這個單一任務的分數無法驗證其存廢。
