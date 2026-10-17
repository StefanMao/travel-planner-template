// 色系層：themes/<代號>.json，每個檔案一個色系，只能定義顏色。
// 新增色系 = 新增一個檔案；不需要修改模板、schema 或程式。
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './paths.mjs';
import { validateThemeFile } from './validate.mjs';

export const THEMES_DIR = path.join(ROOT, 'themes');
export const DEFAULT_THEME = 'terracotta';

// 必須達到 WCAG AA（4.5:1）的「文字色 / 底色」組合
export const CONTRAST_PAIRS = [
  ['ink', 'paper'], ['ink', 'card'], ['ink', 'paper-deep'], ['ink', 'accent-soft'], ['ink', 'second-soft'],
  ['ink-soft', 'paper'], ['ink-soft', 'card'], ['ink-soft', 'paper-deep'],
  ['accent', 'paper'], ['accent', 'card'], ['accent', 'paper-deep'],
  ['second', 'card'], ['second', 'second-soft'],
  ['on-accent', 'accent'],
];

function luminance(hex) {
  const c = hex.slice(1).match(/../g).map((h) => parseInt(h, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
export function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
}

/** 列出所有色系代號（檔名），依字母排序 */
export function listThemeIds() {
  if (!existsSync(THEMES_DIR)) return [];
  return readdirSync(THEMES_DIR).filter((f) => f.endsWith('.json') && !f.startsWith('_')).map((f) => f.slice(0, -5)).sort();
}

/** 讀取並檢查一個色系：格式＋文字對比。回傳 { id, label, description, colors, errors, contrasts } */
export function loadTheme(id) {
  const file = path.join(THEMES_DIR, `${id}.json`);
  if (!/^[a-z0-9][a-z0-9-]*$/.test(id) || !existsSync(file)) {
    const ids = listThemeIds();
    const e = new Error(`找不到色系「${id}」。可用的色系：${ids.join('、') || '（無）'}。新增色系請見 themes/README.md`);
    e.code = 'NO_THEME';
    throw e;
  }
  let data;
  try {
    data = JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return { id, errors: [`themes/${id}.json 不是合法的 JSON`], contrasts: [] };
  }
  const errors = validateThemeFile(data, id);
  const contrasts = [];
  if (!errors.length) {
    for (const [fg, bg] of CONTRAST_PAIRS) {
      const a = data.colors[fg];
      const b = data.colors[bg];
      if (!a.startsWith('#') || !b.startsWith('#')) {
        errors.push(`themes/${id}.json › colors › ${a.startsWith('#') ? bg : fg}：文字或底色需使用 #RRGGBB（不可半透明），才能確保對比`);
        continue;
      }
      const r = contrast(a, b);
      contrasts.push({ fg, bg, ratio: Math.round(r * 100) / 100, ok: r >= 4.5 });
      if (r < 4.5) errors.push(`themes/${id}.json：「${fg}」放在「${bg}」上的對比只有 ${r.toFixed(2)}:1，需至少 4.5:1（WCAG AA）`);
    }
  }
  return { id, label: data.label, description: data.description ?? '', colors: data.colors, errors, contrasts };
}

/** 產生注入 :root 的 CSS 變數 */
export function themeCss(theme) {
  return Object.entries(theme.colors).map(([k, v]) => `  --${k}: ${v};`).join('\n');
}
