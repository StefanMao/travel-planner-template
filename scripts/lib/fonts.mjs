// 字型 subset：只擷取手冊中實際出現的字元，轉成 woff2 後以 base64 內嵌。
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const FONT_DIR = path.join(ROOT, 'template/fonts');
export const FONT_CONFIG = JSON.parse(readFileSync(path.join(FONT_DIR, 'fonts.json'), 'utf8'));

// 永遠包含的字元：ASCII 可見字元與常用全形標點，避免動態訊息缺字
const BASE_CHARS = (() => {
  let s = '';
  for (let c = 0x20; c < 0x7f; c++) s += String.fromCharCode(c);
  return s + '，。、；：？！「」『』（）《》〈〉—…・·～→←↑↓✦★☆○●◎□■';
})();

/** 字元集合，排序後回傳（確保輸出可重現） */
export function charset(...texts) {
  const set = new Set();
  for (const t of [BASE_CHARS, ...texts]) for (const ch of t) set.add(ch);
  return [...set].sort((a, b) => a.codePointAt(0) - b.codePointAt(0)).join('');
}

let subsetFont = null;
async function loadSubsetter() {
  if (subsetFont !== null) return subsetFont;
  try {
    subsetFont = (await import('subset-font')).default;
  } catch {
    subsetFont = false;
  }
  return subsetFont;
}

/**
 * 產生 @font-face。字型檔或套件缺少時回傳空字串並附警告（退回系統字型，不中斷 build）。
 * @param {{title: string, body: string}} texts 標題字與內文字的來源文字
 */
export async function buildFontFaces(texts, warnings) {
  const subset = await loadSubsetter();
  if (!subset) {
    warnings.push('找不到 subset-font 套件，改用系統字型。請先執行 npm install。');
    return { css: '', stats: [] };
  }
  const faces = [];
  const stats = [];
  for (const role of ['title', 'body']) {
    const cfg = FONT_CONFIG[role];
    const file = path.join(FONT_DIR, cfg.file);
    if (!existsSync(file)) {
      warnings.push(`找不到字型檔 template/fonts/${cfg.file}，改用系統字型。請執行 npm run fonts 下載。`);
      continue;
    }
    const chars = charset(texts[role]);
    const out = await subset(readFileSync(file), chars, { targetFormat: 'woff2' });
    stats.push({ role, family: cfg.family, chars: [...chars].length, bytes: out.length });
    faces.push(`@font-face { font-family: "${cfg.family}"; src: url(data:font/woff2;base64,${out.toString('base64')}) format("woff2"); font-weight: 100 900; font-style: normal; font-display: swap; }`);
  }
  return { css: faces.join('\n'), stats };
}
