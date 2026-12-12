# ADR-008 — 核心 MVP 優先完成個人遊玩循環

- 狀態：Accepted。
- 日期：2026-12-12。
- 取代範圍：ADR-004 的組隊首發前提、ADR-007 的首發 PartyService 要求，以及 ADR-003 的組隊驗收時點。

## 背景

核心體驗是玩家自行探索、戰鬥與成長，同時在共享世界與其他玩家攻擊相同怪物。產品決策將正式組隊排在核心交付之後，優先完成帳號、持久化、遊玩呈現及穩定性。

## 決策

- MVP-A 使用本機權威 runtime 與 memory repositories 驗證個人遊玩和多人非組隊情境。MVP-B 使用真實帳號、PostgreSQL 與完整 Gameplay Polish 交付單節點共享世界候選版。
- 延後 M6.1–M6.4 的 membership、邀請、領隊、roster／重連、組隊路由和組隊獎勵。正式組隊依原有語意實作，於 M6.6 驗證與持久化及候選版接合。Membership 在程序內暫存，重啟後失效。
- M7 依既有 M5.5 reward、M5.6 purchase 與相關 repository ports 驗收 memory／PG parity。同一死亡的所有合格非組隊受領者以一筆交易提交，包含各自的進度、個人掉落與唯一收據。繼續驗證凍結結果、排序的 locks、rollback、重送、COMMIT 結果不明與 owner 隔離。
- 維持 ADR-002 的伺服器權威、ADR-003 的共享怪物、ADR-006 的持久化、ADR-007 的單節點部署、admission 上限與量測基準。保留已有的 first-hit／membership 查詢、資料欄位及相關測試。

## 驗證

M6.5 本機驗收先於 M7.1。M7.6 驗證有真實帳號的共享世界持久化循環。M8.1 建立多人及安全基線，M8.2–M8.5 使用含 Gameplay Polish 的候選版驗收。M6.6 在選配組隊交付後驗證額外的組隊 correctness、reward、reconnect、PG race、裝置及容量。 [開發路線圖](../ROADMAP.md) · [產品驗收](../PRD.md) · [持久化接合](../ARCHITECTURE.md#84-選配組隊的持久化接合)
