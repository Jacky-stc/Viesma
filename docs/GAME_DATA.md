# Game data 載入與版本

初始平衡規格見 [GAME_DESIGN](GAME_DESIGN.md)。發行內容見 [fixture](../packages/game-data/src/fixture.ts)、[地圖](../packages/game-data/src/maps/) 和 [各類資料型別](../packages/game-data/src/types.ts)。 [載入驗證](../packages/game-data/src/validation.ts) 與 [測試](../packages/game-data/test/game-data.test.mjs) 定義 schema、安全數值邊界和引用檢查。

- 不相容的資料形狀或欄位語意變更須提高 `schemaVersion`，並明確更新舊資料。已發行的平衡或內容變更須更新 `balanceVersion`，部署時整份換版。
- 不相容的 wire 變更須提高 [protocol 版本](../packages/protocol/src/join-version.ts)。入房核對 protocol、balance 和由 [server 啟動程式](../apps/server/src/index.ts) 計算的地圖 hash。
- 新增資料時配置新的穩定 ID，已發行的 ID 保留原語意。圖層順序有繪製語意，調整時需檢查實際畫面。地圖與圖片各有獨立驗證入口。 [Tiled 製作](TILED_MAPS.md) · [資產製作](ASSETS.md)

## 更新資料

```sh
pnpm run test
pnpm run validate:maps
pnpm run build
pnpm run test:smoke
```

`GameDataValidationError` 回報 `code` 與資料路徑，例如 `world.maps[1].portals[0].destinationSpawnId`。編輯後可重新啟動 `pnpm dev`，由 dev 入口重建 server 手上的資料。
