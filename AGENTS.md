# Viesma

這是原創 2D 橫向多人 RPG。以 [開發路線圖](docs/ROADMAP.md) 確認已授權範圍及驗收，依 [遊戲設計](docs/GAME_DESIGN.md) 和 [技術契約](docs/ARCHITECTURE.md) 實作。

- 伺服器擁有玩法結果。遵守既有 authority、交易與重送契約，私有資料只送 owner。
- 平衡設定集中在 game-data，調整既有規則時更新 balanceVersion。玩法改動同步規格與測試。
- 維持原創與資產權利證據。既定架構變更以 superseding ADR 記錄。
- 保留既有工作。僅在明確授權時提交或推送。
