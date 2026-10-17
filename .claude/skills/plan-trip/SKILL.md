---
name: plan-trip
description: 旅遊手冊的唯一入口。使用者想規劃、新建、更新、查看某趟旅行或旅遊手冊時使用（例如「規劃東京旅行」「幫我更新手冊」「加一間飯店」「手冊還缺什麼」「我拿到機票了」）。負責選定旅行、提醒未決事項、確認後寫入、備份、changelog 與 rebuild，並協調 trip-research、trip-gmail-extract、trip-weather-check、trip-culture-writer、trip-build。
---

# plan-trip：旅遊手冊入口

每一次互動都走同一條路：**選定旅行 → 盤點 → 收集 → 確認 → 寫入 → 回報**。寫入的共同規則（確認清單格式、來源與狀態、隱私）在 [RULES.md](RULES.md)，開始前先讀過。

## 1. 選定旅行

1. 執行 `node scripts/trip.mjs list`。
2. **一律先問使用者這次要處理哪一趟**，即使只有一趟也要確認，因為同一台電腦可能有多本手冊。列出現有旅行讓使用者選，或選「新的旅行」。
3. 使用者說的旅行對不上任何一趟 → 進入「新建」。

完成條件：使用者明確說出（或選定）一個旅行代號，或明確要新建。

## 2a. 新建

只問最少的資訊，一次問完：目的地（國家、城市）、出發與回程日期、同行者暱稱（選填，勿問全名）、旅遊風格（節奏、預算、飲食偏好），以及**色系**。其餘資訊之後再補。

色系：執行 `node scripts/theme.mjs list`，把名稱與一句描述列給使用者選；想先看效果就執行 `node scripts/theme.mjs preview` 並給比較頁路徑。使用者沒意見就用預設。之後隨時可以換（改 `trip.theme`，走第 4 步）。

```bash
node scripts/trip.mjs new <代號> --title "標題" --start YYYY-MM-DD --end YYYY-MM-DD \
  --country "jp=日本" --cities "tokyo=東京,kyoto=京都" --travelers "小安,阿遠" \
  --pace "悠閒" --budget "中等" --diet "不吃牛" --theme sage
```

- 代號用小寫英數與連字號，例如 `2027-tokyo`。
- 腳本會先確認 `trips/` 與 `private/` 被 `.gitignore` 排除才寫入，接著建立骨架、`CHANGELOG.md`，並 build 出最小 HTML。
- 建好後補上城市的 `lat`、`lon`、`timezone`、`utcOffset`，國家的貨幣、電壓、`langCode`、緊急電話（走第 4 步的確認流程）。
- 使用者在訪談中提到但還沒決定的事，記成 `openItems`（見下方「未決事項」）。

## 2b. 更新：先盤點

執行 `node scripts/trip.mjs status <代號>`，**在使用者提供新資訊之前**，主動用白話回報：

- 距離出發幾天、完成度。
- **每一筆未決事項**（逐條列出，問使用者有沒有新進展）。
- 尚未定案的項目（待確認、候選）與主要資料缺口。
- 若出發在 14 天內（輸出會有 ☂ 提示）→ 依 trip-weather-check 執行天氣檢查。

## 3. 收集新資訊

使用者可能貼文字、網址、截圖或圖片、PDF，或要求讀 Gmail。依來源分派：

| 情況 | 做法 |
|---|---|
| 貼上的文字、截圖、PDF | 直接讀取並整理；截圖中的個資（姓名、票價、證件）略過不記 |
| 網址、或要求「幫我找」飯店／交通／景點／美食 | 依 trip-research |
| 「從信箱抓」「機票確認信」 | 依 trip-gmail-extract |
| 每日文化短文 | 依 trip-culture-writer |
| 天氣、要帶什麼衣服 | 依 trip-weather-check |

收集時同步比對未決事項：新資訊若能回答某一筆，在確認清單中提議把它關閉（`status: "resolved"`、`resolvedAt`、`resolution`）。使用者新提到的不確定事項，提議新增為未決事項。

## 4. 確認後寫入

1. 依 [RULES.md](RULES.md) 的格式列出「將新增／修改／移除的項目」，等使用者明確同意。使用者修改內容就重列一次。
2. 同意後，把 `trips/<代號>/trip.json` 複製到 scratchpad，在副本上修改（欄位定義見 `schema/trip.schema.json`）。
3. 套用更新（自動驗證 → 備份到 `history/` → 寫入 → 記錄 `CHANGELOG.md` → rebuild）：

```bash
node scripts/trip.mjs update <代號> --from <副本路徑> --summary "一句話說明這次改了什麼"
```

4. 驗證失敗時腳本不會寫入任何東西；依錯誤訊息修正副本後重跑。
5. 確認碼（訂位代號、訂單編號）不寫進 trip.json，改用：

```bash
node scripts/trip.mjs secret <代號> <項目id> --code <確認碼> --label "訂位代號" --source "Gmail：主旨（日期）"
```

## 5. 回報

用白話回報：這次改了什麼（照腳本列出的變更）、成品位置 `trips/<代號>/dist/index.html`、還剩哪些未決事項與缺口，並建議下一步。

## 未決事項（openItems）

這是一份**活的清單**，記住使用者在規劃過程中提到、但還沒決定的事，例如「第二間飯店還在比較」「Day 3 午餐未定」「要確認簽證」。

```json
{ "id": "oi-hotel-2", "text": "第二間飯店還在比較 A 與 B", "section": "lodgings", "date": "2027-04-10", "createdAt": "2026-10-17", "status": "open" }
```

- `section`、`date` 選填，用來關聯章節或日期；`createdAt` 用今天日期。
- 解決時改 `status: "resolved"`，補 `resolvedAt` 與一句 `resolution`；使用者決定不處理時用 `dropped`。不要刪除紀錄。
- 每次進入更新模式都要主動提起所有 `open` 項目。
