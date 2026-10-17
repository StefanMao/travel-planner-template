# 通用旅遊手冊模板

把一趟旅行的資訊陸續收集起來，最後產出**一個 HTML 檔案**的旅遊手冊：

- 📖 **橫向翻頁的手冊**：一頁一張 A4 橫向，像翻日記一樣左右翻閱，有目錄頁與右緣的章節索引標籤
- 🖨 螢幕看到的就是印出來的：直接列印就是一本有封面、封底的旅行手札
- 📱 **完全離線**可用（字型、圖片、程式全部內嵌）；手機上仍可左右翻頁，頁內改為單欄捲動
- ✍️ 搭配 Claude Code 的 Skill，用聊天的方式一步步規劃、更新

> 範例：`examples/tokyo-sample/`（虛構的東京・鎌倉四天三夜）

## 快速開始

需要 [Node.js](https://nodejs.org/) 20 以上（建議 22）。

```bash
git clone <這個 repo>
cd travel-planner-template
npm run setup            # 安裝套件、下載開源字型、安裝 commit 前的隱私檢查
npm run build:example    # 產出範例手冊
open examples/tokyo-sample/dist/index.html
```

接著在專案目錄啟動 Claude Code，直接說「我想規劃一趟旅行」即可，`plan-trip` Skill 會接手。

## 手冊裡有什麼

封面 → 目錄 → 旅程總覽 → 行前待辦 → 行李清單 → 機票與航班 → 住宿總表 → 交通總覽 → **每日行程**（每日索引 → 每天一頁行程卡片 → 地址與資訊頁 → 風土小記）→ 美食口袋名單 → 購物清單 → 聯絡與緊急資訊 → 實用當地語句 → 預算 → 旅後筆記 → 封底

沒有資料的章節會自動省略；版面空出的地方會放「隨手記」筆記格，印出來可以手寫。

翻閱方式：

- 左右鍵、滑動、或畫面兩側的翻頁按鈕
- 目錄頁、右緣索引標籤、每日索引卡都能點，直接跳到該章或該天
- 待辦與行李清單可以勾選（只存在這台裝置）
- 旅途中打開，自動標出「今天」，一鍵翻過去
- 點行程卡片看地址、電話、營業時間
- 電話一鍵撥打、地址一鍵複製、Google 地圖搜尋與導航
- 「展示」按鈕：把當地語言的地址或句子放大到全螢幕，給司機或店員看
- 標示「待確認」「候選」的項目有明顯的印章，避免出發前誤當定案

## 和 Claude 一起規劃

| Skill | 做什麼 |
|---|---|
| `plan-trip` | **唯一入口**：選旅行、新建或更新、提醒還沒決定的事、確認後寫入、備份、記錄變更、重新產生手冊 |
| `trip-research` | 找飯店、交通、景點、美食，每筆附來源與查詢日期 |
| `trip-gmail-extract` | 從 Gmail 唯讀擷取航班、住宿時間地點（需先連接 Gmail；沒連接時可直接貼上信件內容） |
| `trip-weather-check` | 出發前 14 天內檢查天氣，建議要帶的東西 |
| `trip-culture-writer` | 每天一篇 250–400 字的文化短文，附延伸閱讀來源 |
| `trip-build` | 產出 HTML、列印版、換配色 |

所有 AI 查到或擷取的資料，都會先列給你確認才寫入。

## 指令一覽

```bash
node scripts/trip.mjs list                       # 列出所有旅行
node scripts/trip.mjs new 2027-tokyo --title "東京春日" --start 2027-04-08 --end 2027-04-11
node scripts/trip.mjs status 2027-tokyo          # 完成度、未決事項、資料缺口
node scripts/trip.mjs update 2027-tokyo --from 新資料.json --summary "加入飯店"
node scripts/build.mjs 2027-tokyo                # 產出 trips/2027-tokyo/dist/index.html
node scripts/build.mjs 2027-tokyo --print        # 列印優化版
node scripts/build.mjs 2027-tokyo --theme sage   # 試試其他配色
node scripts/weather.mjs 2027-tokyo              # 天氣檢查（只讀）
npm run scan                                     # commit 前隱私掃描
npm test                                         # 測試
```

## 資料放哪裡

```
trips/<代號>/                ← 整個目錄不進版控
├─ trip.json                主資料（格式見 schema/trip.schema.json）
├─ images/                  原始照片，build 時自動縮到 1200px、轉 WebP 內嵌
├─ private/secrets.json     訂位代號等確認碼（HTML 預設不顯示）
├─ history/                 每次更新前的備份
├─ CHANGELOG.md             變更紀錄
└─ dist/index.html          成品
```

## 隱私

這個 repo 設計成可以公開：

- 你的真實行程放在 `trips/`，**不會被 git 追蹤**。
- 票價、付款資訊、姓名、證件號碼不會被讀取或儲存。
- 每次 commit 前會自動掃描疑似護照號碼、訂位碼、電話、電子郵件、信用卡號，發現就中止。

## 色系

色系和版面是分開的兩層：換色系只會改變顏色，版面完全不變。在 `trip.json` 的 `trip.theme` 指定：

| 代號 | 名稱 | 風格 |
|---|---|---|
| `terracotta`（預設） | 赤陶手札 | 米白紙張配赤陶紅與鼠尾草綠 |
| `sage` | 鼠尾草晨光 | 淺灰綠紙配深鼠尾草與杏桃色 |
| `indigo` | 靛藍旅箋 | 暖紙色配靛藍與赭黃 |

```bash
npm run themes -- list       # 列出色系
npm run themes -- preview    # 產生所有色系的比較頁
npm run themes -- new ocean --from indigo --label "海港藍調"   # 新增色系
```

新增色系只要在 `themes/` 放一個新檔案，詳見 [`themes/README.md`](themes/README.md)。每個色系的文字對比都必須通過 WCAG AA。

## 字型與授權

- 標題：[霞鶩文楷 TC（LXGW WenKai TC）](https://github.com/lxgw/LxgwWenkaiTC) Bold
- 內文：[jf open 粉圓（Huninn）](https://github.com/justfont/Huninn)

兩者皆為 SIL Open Font License 1.1，允許內嵌與再散布。build 時只擷取手冊實際用到的字（subset）後內嵌，授權全文見 `template/fonts/OFL-*.txt`。字型原始檔由 `npm run fonts` 下載，不放進 repo。

程式碼以 MIT 授權釋出。範例插圖由 `scripts/make-sample-images.mjs` 程式繪製。
