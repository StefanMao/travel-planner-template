# 色系（themes）

色系與模板是**不同的層**：

| 層 | 位置 | 負責 | 不能做 |
|---|---|---|---|
| 模板 | `template/` | 版面、排版、字型、元件結構 | 寫死任何色碼 |
| 色系 | `themes/<代號>.json` | 顏色 | 影響版面（只能填顏色，格式由 `schema/theme.schema.json` 限制） |

所以換色系只會改變顏色，版面完全不變；`npm test` 會實際用每個色系 build 範例，確認版面 HTML 一模一樣。

## 選擇色系

在 `trip.json` 指定：

```json
"trip": { "theme": "sage" }
```

沒有指定時使用 `terracotta`。也可以只試看不存檔：`node scripts/build.mjs <旅行> --theme indigo`。

```bash
node scripts/theme.mjs list        # 列出所有色系
node scripts/theme.mjs preview     # 用每個色系各產生一份範例手冊＋比較頁
```

## 新增色系

1. 以現有色系為基礎複製一份：

   ```bash
   node scripts/theme.mjs new ocean --from indigo --label "海港藍調" --description "一句話描述"
   ```

2. 修改 `themes/ocean.json` 裡 `colors` 的色碼。
3. 檢查格式與文字對比（每組文字與底色都需達 WCAG AA 4.5:1）：

   ```bash
   node scripts/theme.mjs check ocean
   ```

4. `node scripts/theme.mjs preview` 開比較頁看效果。

不需要修改模板、schema 或任何程式。

## 顏色欄位

| 欄位 | 用途 |
|---|---|
| `paper` | 頁面底色（紙張） |
| `paper-deep` | 較深的紙色：每日側欄、目錄底、索引標籤 |
| `card` | 卡片底色 |
| `ink` | 主要文字 |
| `ink-soft` | 次要文字 |
| `accent` | 主色：章節編號、Day 數字、按鈕、目前章節標籤、封底 |
| `accent-soft` | 主色淡色：封面左半、標籤 |
| `second` | 輔色：候選印章、雨天備案、提醒 |
| `second-soft` | 輔色淡色 |
| `line` | 框線、虛線、點格 |
| `tape` | 紙膠帶，可用 `rgba()` 半透明 |
| `on-accent` | 放在主色上的文字 |
| `desk` | （選填）書本後方的桌面背景；省略時由 `ink` 與 `accent` 混色 |

文字色與底色必須用 `#RRGGBB`；只有 `tape` 這類裝飾色建議使用半透明。
