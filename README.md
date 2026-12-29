# Viesma

Viesma 是原創 2D 橫向多人 RPG。M0.1 提供可獨立建置的 React client 與 Node.js／Colyseus server。開發順序見 [開發路線圖](docs/ROADMAP.md)，套件責任見 [系統架構](docs/ARCHITECTURE.md)。

## 開發環境

使用 `.node-version` 和 `package.json` 指定的 Node.js 及 pnpm。若已安裝 Corepack，可執行 `corepack enable` 讓 `pnpm` 依專案的 `packageManager` 選用版本。

```sh
node --version
pnpm --version
pnpm install --frozen-lockfile
pnpm dev
```

`pnpm dev` 啟用本機帳號驗證時會先準備 PostgreSQL，再建置共用套件、套用 migrations，最後平行啟動兩個遊戲服務。Vite 會使用 `VIESMA_AUTH_ORIGIN` 指定的本機主機名稱與連接埠，該埠被占用時會在終端機報錯。匿名測試場預設使用 `http://127.0.0.1:5173`，若連接埠被占用會使用下一個可用的連接埠。Colyseus server 預設監聽 `127.0.0.1:2567`。匿名測試場只需 Node.js 和 pnpm。

Beginner 平台測試場需要支援 WebGL 的瀏覽器。角色自動循環示範移動、跳躍和動作，場景下方顯示碰撞圖例與目前狀態。使用「卸載場景」釋放畫面資源，再按「載入場景」從腳本起點播放。可用 `pnpm --filter @viesma/client run dev` 或 `pnpm --filter @viesma/server run dev` 單獨啟動一個服務，兩個入口都會先建置共用套件。渲染契約見 [ARCHITECTURE §10.1](docs/ARCHITECTURE.md#101-m13-平台測試場)。

### PostgreSQL 開發與測試服務

需要資料庫時，啟動支援 Linux 容器的 Docker 與 Docker Compose v2。將 [`.env.example`](.env.example) 複製為根目錄的 `.env`，填入自己的本機開發密碼 `POSTGRES_PASSWORD`。Compose 預設在 `127.0.0.1:5432` 提供 PostgreSQL 18.7，可用 `POSTGRES_PORT` 更換主機埠。使用 `POSTGRES_USER` 與 `POSTGRES_DB` 指定初次建立 volume 時的使用者與資料庫。

```sh
docker compose config --quiet
docker compose up --detach --wait --wait-timeout 90
docker compose ps
```

`up --wait` 會等待 healthcheck 透過容器內的 TCP 連線驗證帳密並執行 `SELECT 1`。`docker compose ps` 應顯示 `healthy`。啟動失敗可用 `docker compose logs postgres` 查看原因。`docker compose down` 停止服務並保留 named volume。

`.env` 與其他本機 env 檔由 Git 忽略。資料庫設定使用 `POSTGRES_*`，請保留 `VITE_*` 給可公開到瀏覽器的設定。使用 `config --quiet` 驗證 Compose，避免在終端或 CI 印出解析後的憑證。

```sh
pnpm run db:migrate
pnpm run db:check
pnpm run test:postgres
```

`db:migrate` 讀取根目錄 `.env` 或 shell 的 `POSTGRES_*` 設定，並對指定資料庫套用尚未執行的 migrations。`POSTGRES_HOST` 預設為 `127.0.0.1`。修改 schema 後以 `pnpm run db:generate --name <change>` 產生並審查下一段 SQL 與 journal。已套用的 SQL 與 journal 保持原樣，後續修正新增前向 migration。遷移是獨立部署步驟。

`test:postgres` 使用同一份 Compose 配置建立一次性 project、volume、憑證和本機連接埠，驗證後清理。原生 PostgreSQL 18.7 可將 `VIESMA_TEST_POSTGRES_BIN` 設為包含 `initdb`、`pg_ctl`、`createdb`、`pg_dump` 和 `pg_restore` 的絕對目錄。資料庫不可用時測試命令會失敗。 [驗收與重現](docs/evidence/M7.1.md)

### 本機帳號驗證

在根目錄的 `.env` 設定 `POSTGRES_PASSWORD`、`VIESMA_AUTH_ORIGIN=http://127.0.0.1:5173` 與 `VIESMA_AUTH_LOOPBACK_HTTP=1`。使用 `pnpm run dev` 會啟動或沿用 Compose 的 PostgreSQL，等資料庫通過健康檢查並套用待執行的 migrations，才啟動遊戲服務。Windows 上若 Docker Desktop 尚未啟動，指令會嘗試開啟預設位置的安裝並等待 Linux 容器引擎。帳號驗證未啟用時可直接啟動匿名測試場。

明確設定 `POSTGRES_HOST` 時，由開發者管理該資料庫的啟動與遷移。結束 `pnpm run dev` 後，Compose 的 PostgreSQL 容器會繼續運行，下次啟動可直接沿用。若 Vite 改用其他連接埠，請將 `VIESMA_AUTH_ORIGIN` 調整成瀏覽器使用的 origin 並重啟服務。生產環境的 origin 必須使用 HTTPS。

`pnpm run dev` 的首頁 `/` 提供開發測試場。透過同一連接埠的其他本機名稱開啟首頁或 `/account` 時，Vite 會先導向 `VIESMA_AUTH_ORIGIN`，讓帳號請求使用正確來源。在 `/account` 登入並選角進入 Forest Entrance 後，即可看到 GP.2 正式 HUD。使用「返回選角」可釋放遊玩租約。已確認的進度、貨幣、背包、裝備與個人掉落保存在 PostgreSQL。下一次選角會在 Forest Entrance 由已儲存的角色狀態開始。 [GP.2 正式 HUD](docs/evidence/GP.2.md) · [角色 API 與租約](docs/evidence/M7.3.md) · [遊玩經濟驗收](docs/evidence/M7.4.md)

帳號 UI 的重現指令為 `pnpm run build`、`pnpm exec playwright install chromium`、`pnpm run test:auth:browser`。瀏覽器測試啟動隔離的 PostgreSQL 及臨時 HTTP 埠，使用桌面與橫向手機 Chromium 設定檔。 [帳號驗證契約](docs/evidence/M7.2.md)

## 版本矩陣

執行環境由 [`.node-version`](.node-version) 和 [根 package.json](package.json) 指定，應用依賴見 [client](apps/client/package.json) 與 [server](apps/server/package.json)。持久化採 PostgreSQL 18.7、Drizzle ORM 0.45.4、Drizzle Kit 0.31.11 及 `pg`／`@types/pg` 8.23.1。 [Compose](compose.yaml) · [persistence catalog](pnpm-workspace.yaml) · [lockfile](pnpm-lock.yaml) · [初次相容性驗證](docs/evidence/M0.md#m01)

## 後續採用的基線

- **Colyseus adapter** 使用 `Server` 搭配 `WebSocketTransport`。M3.1 的 `Room` 負責 Schema 投影，`patchRate` 設為 100 ms。單一應用層排程器驅動 30 Hz simulation，room 以排程結果更新投影。相關 API 見 [Colyseus Server](https://docs.colyseus.io/server)及 [Colyseus Rooms](https://docs.colyseus.io/room)。
- **瀏覽器與裝置** 暫定 desktop 為 Windows 11 和 macOS 15，mobile 為 iOS 18.4 和 Android 12。實機取樣暫定 iPhone 11／Safari 和 Pixel 6a／Chrome，landscape 參考 viewport 為 667 × 375 CSS pixels，WebGL 為基線且 DPR 上限為 2。M8.2 實測並鎖定裝置與版本。
- **部署** 採單一 region、單一 Node.js 程序，由 reverse proxy 提供 HTTPS／WSS，PostgreSQL 18.7 使用 durable volume 或同區 managed service。實際 hosting 和備份演練由 M8.4 決定。

## 驗證

以下為 GitHub Actions `verify` job 和本機共用的檢查順序。CI 在 push、pull request 與手動觸發時執行，每個檢查各有獨立步驟。

```sh
pnpm install --frozen-lockfile
pnpm run typecheck
pnpm run lint
pnpm run format:check
pnpm run test
pnpm run build
```

Client build 會檢查輸出的 JavaScript chunks 是否含 server 或 persistence 模組。成功時兩個 app 各自在 `dist/` 產出建置結果。

### Domain 與 simulation 驗證

```sh
pnpm --filter @viesma/simulation run test
pnpm run check:boundaries
```

依賴方向與 strict 型別檢查已納入 `pnpm run lint`。測試檔案位置與公開入口解析見 [Vitest 設定](vitest.config.mjs)。

### Game data

Server 在啟動時驗證初始 game data，並記錄 protocol 版本、balance 版本與 map manifest hash。資料修改方式及版本相容性見 [Game data 載入與版本](docs/GAME_DATA.md)。

地圖編輯、匯出及 `pnpm run validate:maps` 用法見 [Tiled 地圖製作指南](docs/TILED_MAPS.md)。

圖集登錄、授權與署名、`pnpm run validate:assets` 用法見 [視覺資產管線](docs/ASSETS.md)。正式建置會執行同一套資產檢查。

### App smoke

Build 完成後，先安裝 Chromium，再執行 smoke 測試。

```sh
pnpm exec playwright install chromium
pnpm run test:smoke
```

`test:smoke` 先用一個 worker 執行 `multiplayer.spec.mjs`，待 Playwright 清理該批的瀏覽器與伺服器後，再用預設 worker 配置執行其餘測試。第一批失敗時仍會執行第二批，任一批失敗都會使整體失敗。可用 `pnpm run test:smoke --list` 檢查分批範圍。測試涵蓋 WebGL、鍵盤七圖走訪、橫向觸控、M1 同房與 `/__healthcheck`。

六 worker 重疊時，測試主機資源競爭延遲 Node.js 喚醒，導致多人入房觸發 `WORLD_TICK_BACKLOG`。分批保留入房保護、固定 30 Hz 步進與每次喚醒最多 5 ticks、10 Hz 公開 patch、輸入佇列與 200 ms TTL，以及 ACK 與校正契約。需要重現整套平行負載時，可直接執行 `pnpm exec playwright test --workers=6`。

Chromium 測試可使用 SwiftShader，預設連接埠為 4173 和 2567。若 2567 已有開發伺服器，PowerShell 可在同一個終端設定 `$env:VIESMA_SERVER_PORT = '25822'` 再執行 smoke。CI 或缺瀏覽器系統套件的 Linux 可用 `pnpm exec playwright install --with-deps chromium` 安裝 Chromium 和系統套件。Windows 驗證結果與負載限制見 [Pre-M3.4 維護紀錄](docs/evidence/CI-STABILIZATION.md#pre-m34-維護)。

### Visual Foundation 瀏覽器驗證

使用專案指定版本的 Node.js 與 pnpm，安裝 workspace 依賴及 Playwright Chromium 後，可從 repository 根目錄執行下列指令。

```powershell
pnpm run test:visual --reporter=line
```

這個入口會先建置 shared packages 與 server，再啟動 Playwright。可直接在已安裝依賴、尚無 `dist/` 的工作目錄執行。需要指定開發連接埠時，先設定 `$env:VIESMA_PARALLAX_PORT`。預設使用 SwiftShader，Windows 可設定 `$env:VIESMA_PARALLAX_HARDWARE = '1'` 驗證 ANGLE Direct3D11。

### M1 多人測試

使用 `pnpm dev` 啟動 client 與本機 server。啟用帳號驗證時，首頁選取「多人測試」會開啟帳號頁，登入並選角後即可入房。在匿名開發模式下，以兩個分頁開啟 Vite 網址，將場景模式切到「多人測試」。點選場景取得焦點後，以 ←／→ 或 A／D 移動、Space 跳躍。兩端的「同房角色數」會更新。切換模式或卸載場景就會離開房間。

Vite dev 與 preview 以 `/multiplayer` 代理本機的 matchmaking 與 WebSocket。自訂連接埠時，讓兩個程序使用相同的 `VIESMA_SERVER_PORT`。`pnpm dev` 在未配置帳號驗證時預設提供開發用匿名角色，可用 `VIESMA_DEV_GUEST=0` 關閉。若直接啟動非 production 的建置版 server，使用 `VIESMA_DEV_GUEST=1` 明確啟用匿名角色。配置帳號驗證後一律使用帳號入房。入房會比對 protocol／balance／地圖內容版本。本人的移動由瀏覽器以 30 Hz 即時預測，再依伺服器確認重播。瀏覽器以 10 Hz 公開 patch 和 100 ms 的緩衝畫出同伴的移動與房內共用的巡邏 Slime。 [房間與同步契約](docs/ARCHITECTURE.md#5-input-protocol-與同步)

多人畫面診斷預設關閉。需要檢查瀏覽器取樣或 sprite 清理時，可用 `/?multiplayerDiagnostics=1` 開啟頁面，再切到「多人測試」。

開發版「多人測試」在 Forest Entrance 預設顯示自然地形與視差背景。用 `/?parallax=graybox` 可切回灰盒比較。

CI 接著以一次性密碼執行上述 PostgreSQL health smoke，並清理由該 job 建立的容器與 volume。

### 平台測試場操作

測試場預設為「互動操作」。桌面可點擊場景或用 Tab 移入焦點。手機請橫向握持，用左側的方向鍵和右側的動作鍵，可多指同時移動與跳躍或攻擊。

| 操作                   | 桌面鍵位       | 橫向觸控           |
| ---------------------- | -------------- | ------------------ |
| 向左／向右             | ← 或 A／→ 或 D | ←／→               |
| 進入傳送門             | ↑ 或 W         | ↑                  |
| 跳躍／攻擊             | Space／J       | 跳／攻             |
| 互動／拾取             | E／F           | 互動／拾取         |
| HP／MP 藥水            | 1／2           | HP／MP             |
| 物品欄／隊伍／能力點數 | I／P／K        | 由後續面板任務接入 |

進入 Village 的 Guide 互動範圍會顯示提示。按 E 或觸控「互動」可開關對話，也可點對話內的「關閉」。對話時可繼續移動，走遠會自動關閉。面板控制項取得焦點時，遊戲快捷鍵會停止接收。

攻擊使用既有場景的測試動作。拾取、藥水和面板鍵的輸入結果會顯示在 HUD，對應的玩法由後續任務接入。開啟「操作說明」會清除遊戲輸入，關閉後可重新聚焦場景。

鍵盤和觸控的同向輸入會合併，任一來源仍按住就維持該方向。左右同時按為中立並維持朝向。動作只在合併後的新按下觸發一次。失焦、切到背景、轉為直向以及卸載場景會清除按住的控制與待取樣動作。被取消或失去擷取的指標會各自釋放。

測試場從 Village 開始。站在金色的傳送區，再按 ↑／W 或觸控 ↑ 可傳送。Village 的門從西往東通往 M3、M1、M2、M4，另可經 M1 走到 M5、經 M2 走到 M6。返回時走進反向門並重新按下。切換「場景模式」會重開場景。「腳本播放」自動重播七種角色狀態，包含進入 Forest Entrance、倒地及 3 秒後返村。HUD 顯示目前與最大 HP／MP，角色站在重生位置時顯示「安全區生成點」。

Vite 開發模式的「開發用傷害測試」在 Forest Entrance 可送出 10 點傷害或一次致死傷害，並遵守受傷免疫及抵達保護。Village 會擋下傷害效果。倒地與重生會清除按住的控制及待送動作。正式建置可用「腳本播放」觀察同一套生命週期。

鍵盤和觸控的瀏覽器 smoke 包含 667 × 375 橫向多指操作、指標取消及直橫向切換。取樣與序號契約見 [ARCHITECTURE §10.2](docs/ARCHITECTURE.md#102-m14-平台測試場輸入)。
