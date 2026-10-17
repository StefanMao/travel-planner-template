# 專案治理規則：通用旅遊手冊模板

資料（`trips/<代號>/trip.json`）＋固定模板（`template/`）→ build（`scripts/`）→ 單一檔案、離線可用的**橫向翻頁手冊** HTML（一頁一張 A4 橫向，螢幕與列印同一套版面）。完整需求見 `docs/SPEC.md`。

## 語言

所有文件、檔名、程式碼註解、commit message 只能使用**繁體中文（台灣用語）**或英文，不得出現簡體字。`npm run check:zh` 會檢查；日文原文放在 JSON 的 `local`、`reading`、`mapQuery` 欄位即可通過。

## Skill 入口

所有 Skill 在 `.claude/skills/`。**入口只有一個：`plan-trip`**，使用者談到任何一趟旅行或手冊時都從它開始；它再依情況使用 `trip-research`、`trip-gmail-extract`、`trip-weather-check`、`trip-culture-writer`、`trip-build`。共用的寫入規則在 `.claude/skills/plan-trip/RULES.md`。

## 隱私（repo 會公開，最高優先）

- `trips/`、任何 `private/`、`secrets.json`、`history/`、`dist/` 都不進版控（`.gitignore` 已排除）。真實行程的日期與住宿也屬隱私。
- 票價、付款資訊、旅客姓名、護照與證件號碼：一律不讀、不存。
- 確認碼只透過 `node scripts/trip.mjs secret …` 寫入 `trips/<代號>/private/secrets.json`；HTML 預設不顯示（build 加 `--show-secrets` 才顯示）。
- 建立任何私密檔之前，先確認路徑被 `.gitignore` 涵蓋；沒有就先補規則。
- `examples/` 只放虛構或公開資料；範例電話用 `0000` 佔位，並登記在 `.privacy-allowlist`。

## Commit

- **不自動 commit。** 需要 commit 或建立遠端 repo 時先詢問使用者。
- commit 前必須通過 `npm run scan`（隱私掃描）與 `npm run check:zh`。`npm run hooks` 會安裝 pre-commit hook 自動執行兩者。

## 三層分離：資料、模板、色系

- **資料**（`trips/`、`examples/`）：每趟旅行只改資料。
- **模板**（`template/`、`scripts/lib/render.mjs`）：版面、樣式、互動。`template/styles.css` 不得寫死色碼，顏色只能用色系變數或由變數以 `color-mix()` 推導。
- **色系**（`themes/<代號>.json`）：只能定義顏色，新增色系＝新增一個檔案，不改模板與程式。說明見 `themes/README.md`。
- 資料格式唯一來源是 `schema/trip.schema.json`；新增欄位時同步更新 schema、`scripts/lib/validate.mjs` 的中文欄位名稱、渲染器與範例。
- 寫入任何 AI 擷取、查詢、建議的資料前，先列給使用者確認，並標示來源與狀態。

## 修改模板之後

修改 `template/`、`scripts/lib/` 或 schema 時，必須同步更新 `examples/tokyo-sample/` 並重跑：

```bash
npm run build:example
node scripts/check-layout.mjs examples/tokyo-sample/dist/index.html --width 1440 --height 900 --pdf <scratchpad>/print.pdf  # 書本模式＋每頁是否溢出
node scripts/check-layout.mjs examples/tokyo-sample/dist/index.html --width 375 --height 812                                # 手機精簡模式
npm test
```

分頁容量設定在 `scripts/lib/render.mjs` 的 `CAP`；版面改動導致某頁溢出時，調整容量或樣式，直到 check-layout 全部通過。
