# Beginner V2 素體、Lavender Long 01 與 Lavender Face 01

Viesma 提供的原創角色素體，包含 AI 輔助原稿及後續手動分層、編輯和像素清理。專案以 `project-owned` 登錄開發預覽圖集，attribution 為「Viesma · Beginner V2」。

- [Pixelorama 編輯專案](../../../art/production/beginner/style-v2/body-sheet.pxo)
- [六格匯出 PNG](../../../art/production/beginner/style-v2/body-sheet.png)及[合成母稿](../../../art/production/beginner/style-v2/body-sheet-master.png)
- Lavender Long 01 為 Viesma 提供的原創 AI 輔助作品，由專案手動分層和整理，沿用 `project-owned` 與「Viesma · Beginner V2」署名。來源為 [Pixelorama 編輯專案](../../../art/production/beginner/style-v2/hair/hair-sheet.pxo)、[前後髮匯出 PNG](../../../art/production/beginner/style-v2/hair/hair-sheet.png)及[合成參考](../../../art/production/beginner/style-v2/hair/hair.png)。V2 登錄以 `beginnerV2.hair` 保存裁切原點，前後髮沿用素體的 512 × 512 邏輯畫布、腳點和縮放。
- Lavender Face 01 為 Viesma 提供的原創 AI 輔助角色美術，沿用 `project-owned` 與「Viesma · Beginner V2」署名。[Pixelorama 編輯專案](../../../art/production/beginner/style-v2/face/lavender-face-01/face.pxo)保存臉部圖層，[臉部匯出 PNG](../../../art/production/beginner/style-v2/face/lavender-face-01/face.png)提供圖集像素，[合成參考](../../../art/production/beginner/style-v2/face/lavender-face-01/face-preview.png)提供素體、頭髮和臉部的原始組合。V2 登錄以 `beginnerV2.face` 保存右向 512 × 512 畫布的裁切原點 `(231, 85)`。54 × 40 px 裁片保留來源 RGBA 和所有分離的五官像素。
- 執行 `python -B content/assets/derive-beginner-v2.py --check` 驗證裁切、圖層順序、來源差異及已登錄圖集。重新產生時省略 `--check`，再以 `pnpm exec prettier --write content/assets/experimental-beginner-v2.json` 格式化登錄檔。
