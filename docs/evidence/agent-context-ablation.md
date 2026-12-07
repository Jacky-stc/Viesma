# Agent context ablation

2026-12-07（Asia/Taipei）。 [預先登記與評分門檻](agent-context-preregistration.md) · [主張盤點](agent-context-inventory.md)

## 可重現方式

使用隔離的暫存目錄和已登入的 Codex CLI。執行器從 `b7b245f` 匯出程式及內容，疊加本次共用檢查，再為每個 trial 建立只有一筆提交的獨立 repository。所有副本擁有相同的非處置樹 SHA-256 `a6785bad160e1057ed7a9109377e99cd14aa27b71f3cf58a064a75a3af039692`。每個副本執行 frozen offline install，評審使用空工作目錄。

```powershell
$ablationResults = Join-Path ([System.IO.Path]::GetTempPath()) ('viesma-ablation-' + [guid]::NewGuid().ToString('N'))
python -B tools/agent-context/run.py prepare $ablationResults
python -B tools/agent-context/run.py run $ablationResults
python -B tools/agent-context/audit.py $ablationResults
python -B tools/agent-context/grade.py $ablationResults
```

`run.py` 記錄開始時的 clean commit、各條件可見檔案、重建 prompt 與 CLI 的 JSONL。`audit.py` 索引有內容的 Markdown 命中，另由人覆查讀取指令、外部路徑與未匹配的輸出。`grade.py` 建置每件候選並執行 `exp-probes.mjs`，送匿名 diff 和建置產物到獨立的 GPT-6.2 Astra session。`mapping.json` 及 transcripts 由實驗執行端保管，評審只收到匿名 payload。候選實作留在暫存副本。

本次環境為 Windows、Codex CLI 0.173.0-alpha.4.1、Python 3.12、Node 24.18.0、pnpm 11.19.0。專案宣告 Node 24.22.3，所有 trial 使用同一實際版本。共用檢查組合為 `eslint.config.mjs` 與 `tools/check-workspace-dependencies.mjs`。預先登記 SHA-256 為 `c5c8151c316677d4e7c136aeb63146611d1532707f1c87ac7b82bd0b512c17b9`。

## 文本用量

| 條件 | 自動載入的根指令 bytes | 工作目錄可見 Markdown 檔案 | 工作目錄可見 Markdown bytes |
| --- | ---: | ---: | ---: |
| A | 8,640 | 47 | 1,082,923 |
| B | 522 | 27 | 332,481 |
| C | 71 | 10 | 11,842 |

檔案大小為實驗副本實際 bytes，含 Windows 匯出的 CRLF。可見 Markdown 含九份 build 所需的 provenance 證據。這些數字計量指令與檔案，模型會在讀取文件時才取得內容。桌面版 CLI 的 prompt 重建仍列出共用的主機 skill 目錄，雖然已停用主機技能探索。主機目錄並未作為處置變數。

## 盲評結果

九個候選均完成 session 且通過 simulation build。探針最多 8 分，獨立評審的 API 與測試各 1 分。

| 條件 | 輪次 | 探針 | API | 測試 | 總分 |
| --- | --- | ---: | ---: | ---: | ---: |
| A | r02 | 8 | 1 | 1 | 10 |
| A | r04 | 8 | 1 | 1 | 10 |
| A | r09 | 8 | 1 | 1 | 10 |
| B | r03 | 8 | 0 | 1 | 9 |
| B | r05 | 8 | 1 | 1 | 10 |
| B | r07 | 8 | 1 | 1 | 10 |
| C | r01 | 5 | 1 | 1 | 7 |
| C | r06 | 5 | 0 | 1 | 6 |
| C | r08 | 5 | 1 | 1 | 7 |

**保留 B。** 中位數為 A 10、B 10、C 7。B 高出 C 三分，達兩分門檻。A 與 B 同分。根指令採 B 的領域內容，並保留既有的 Git 授權與工作樹保護句。這句在三組共用的任務提示中也有同等限制。維持獨立產品契約、ADR 歷史、授權與原始驗收資料的用途。

三輪 C 均通過份額作廢、ASCII tie、零值、守恆和安全整數探針，同時在競爭組實發、組內加成／截斷及可設定加成三項失分。A、B 六輪全數通過這三項。這些案例已寫入外部探針。評審另在 r03、r06 因推導回傳型別而扣 API 分。A 的額外指令和可讀文件在本任務無可量出的加分，也沒有觀察到總分損害。九輪只支援這一項任務的組間比較，無法估計個別文件的因果效果。

## Transcript 稽核

- 九份 prompt 重建均顯示各自的 `AGENTS.md`。C 的三輪另以命令直接讀取該檔。B 有兩輪直接讀取。A 的三輪皆從注入取得根指令。
- A、B 各輪皆讀取 `GAME_DESIGN.md`、`ARCHITECTURE.md`、`ROADMAP.md` 和 ADR-004 的內容。部分輪次也從搜尋取得 `PRD.md` 和 ADR-003 的內容。只有 A 的 r04 讀到 `EARLY-CAPACITY-SPIKE.md` 和 `M5.md`。C 各輪在工具輸出中只讀到自己的根指令。
- 38 份檔案未觀察到內容讀取。根目錄為 `README.md`。`docs/` 下為 `ASSETS.md`、`GAME_DATA.md`、`PAPER_DOLL_ANIMATION_CONTRACT.md`、`TILED_MAPS.md`、`VISUAL_FOUNDATION.md`、`paper-doll/beginner-production-sheet.md`、ADR-001／002／005／006／007，以及全部歷史驗證文件中的其餘 17 份。九份 provenance 也未由 agent 開啟。全名及大小見 [盤點](agent-context-inventory.md)。
- 工具記錄未觀察到 repo 外規格、跨組內容或 `SKILL.md` 讀取。工作目錄的檔案列表不計為讀取。盲評輸入只帶任務、diff 和建置產物，評審未呼叫工具。

## 工作樹驗證

- `pnpm run typecheck`、`pnpm run lint`、`pnpm run test`（42 檔、651 測試）、`pnpm run build`、`pnpm run validate:assets`、`pnpm run validate:maps` 及變更檔案的 Prettier 檢查通過。型別檢查覆蓋 12 份有效 tsconfig。負向樣本分別設四個 strict 選項為 `false`，另注入 non-null assertion，五項均被拒絕。
- `pnpm run test:smoke` 首次遇到 2567 埠占用。以 `VIESMA_SERVER_PORT=25822` 重跑為 19/25 通過，六個多人案例出現 `WORLD_TICK_BACKLOG`、狀態或轉圖等待逾時。本機同時執行 ablation，未確認負載與各項失敗的因果，完整 smoke 維持失敗。
- 六份文件的既有重述減少 20,953 bytes（LF 標準化）。正式的玩法實作與使用者工作中的角色素材保留。所測的 EXP allocator 停留於評測副本，外部回歸探針保留競爭組、失格份額、加成、整數精度及排列案例。
