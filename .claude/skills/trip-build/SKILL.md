---
name: trip-build
description: 驗證旅行資料並產出單一檔案的旅遊手冊 HTML，並管理色系。使用者要求「build」「產生／重新產生手冊」「輸出列印版」「顯示訂位代號」「換色系／配色」「新增色系」，或修改了 template/ 之後需要重跑範例時使用。
---

# trip-build：產出手冊 HTML

## 指令

```bash
node scripts/build.mjs <旅行代號或路徑> [--print] [--show-secrets] [--theme terracotta|sage|indigo] [--out 檔案]
```

| 需求 | 參數 |
|---|---|
| 橫向翻頁手冊（預設） | 無，輸出 `dist/index.html` |
| 列印優化版 | `--print`，輸出 `dist/index.print.html`，不進入翻頁模式，所有頁面直接排開 |
| 顯示確認碼 | `--show-secrets`，讀 `private/secrets.json`。**只在使用者明確要求時使用**，並提醒這份檔案不要分享給別人 |
| 試其他色系 | `--theme <代號>`；要永久更換，改 `trip.json` 的 `trip.theme`（走 plan-trip 第 4 步） |

成品是一頁一張 A4 橫向的手冊：寬螢幕一次一頁、可翻頁；手機上一樣左右翻，頁內改單欄捲動。直接列印就是一頁對一頁的手札（封面、封底、勾選框印成空白方框）。

## 色系

色系（`themes/<代號>.json`）與模板（`template/`）是不同層：色系只能填顏色，換色系不會改變版面。完整說明與欄位見 `themes/README.md`。

| 需求 | 指令 |
|---|---|
| 列出色系 | `node scripts/theme.mjs list` |
| 比較所有色系 | `node scripts/theme.mjs preview [旅行]`，給使用者 `dist/themes/index.html` 路徑 |
| 新增色系 | `node scripts/theme.mjs new <代號> --from <基礎色系> --label "名稱"`，依使用者想要的氛圍修改 `colors`，再跑 `check` 直到通過 |

使用者描述想要的色系時（例如「海邊的藍綠色」），提出一組色碼與預覽，確認後才寫入檔案。對比不足時調整色碼直到 `check` 通過，不要放寬標準。版面需求（字型大小、排版）屬於模板層，不放進色系。

## 流程

1. 執行 build。驗證失敗時，錯誤訊息會指出哪一天、哪個項目、哪個欄位；用白話轉述給使用者並提議修正方式（走 plan-trip 的確認流程）。
2. 讀警告：缺圖（會顯示佔位圖，不中斷）、缺字型（退回系統字型，請執行 `npm run fonts`）、超過 20MB。
3. 若修改的是 `template/` 或 `scripts/lib/`：重跑範例並做版面檢查，兩者都要通過：

```bash
node scripts/build.mjs examples/tokyo-sample
node scripts/check-layout.mjs examples/tokyo-sample/dist/index.html --width 1440 --height 900 --pdf <scratchpad>/print.pdf
node scripts/check-layout.mjs examples/tokyo-sample/dist/index.html --width 375 --height 812
npm test
```

`check-layout` 用本機 Chrome 檢查：每一頁內容都在 A4 版面內、沒有橫向超出、手機模式觸控目標至少 44px、沒有外部資源請求，並輸出列印 PDF 頁數與尺寸。加 `--shots <資料夾>` 可輸出每一頁截圖。

資料很多的旅行若出現「內容超出版面」，回報是哪一頁，並調整 `scripts/lib/render.mjs` 的 `CAP` 容量後重跑。

完成條件：輸出檔案存在、沒有錯誤；告訴使用者檔案路徑，以及可用瀏覽器直接開啟、或傳到手機（AirDrop、雲端硬碟）離線使用。
