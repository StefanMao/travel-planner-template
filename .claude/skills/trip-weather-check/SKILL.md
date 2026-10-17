---
name: trip-weather-check
description: 出發前天氣檢查，依預報或氣候概況建議雨具、防曬、保暖等待辦，經使用者確認後寫入並標記「依天氣加入」。plan-trip 偵測到出發在 14 天內、或使用者問「天氣如何」「要帶什麼衣服」時使用。
---

# trip-weather-check：天氣檢查

## 流程

1. 確認 `cities` 有 `lat`、`lon`（沒有的話腳本會用城市 id 或讀音猜座標，結果要跟使用者確認並補進資料）。
2. 執行：

```bash
node scripts/weather.mjs <旅行代號>          # 白話報告
node scripts/weather.mjs <旅行代號> --json   # 結構化結果，含建議待辦
```

   - 出發在 16 天內：每日預報。7 天內標「預報」，8 天以上標「僅供參考」。
   - 更久以後：過去 5 年同期平均，標示「氣候概況（非預報）」。
   - 網路或 API 失敗：改用網路搜尋，同樣標示來源、查詢日期、是否為預報。
3. 把結果轉成白話：每天或整體的溫度、降雨，以及建議。
4. 依 [共用規則](../plan-trip/RULES.md) 列確認清單，可能寫入：
   - `checklists.todo` 新項目：`"tag": "weather"`、`"group": "天氣"`、`note` 寫原因（HTML 會顯示「依天氣加入」，日後好移除）
   - `days[].weather`：例如「多雲，12–19°C，降雨 30%（預報，10/20 查詢）」
   - `overview.weather` 與 `overview.weatherSource`（`kind: "weather"`）
5. 使用者同意後，交回 plan-trip 第 4 步寫入。

重跑天氣檢查時，先列出既有的 `tag: "weather"` 項目，提議更新或移除已不適用的。

完成條件：使用者已決定每一條建議要不要寫入；寫入的每筆天氣描述都註明是預報或氣候概況，以及查詢日期。
