// build 主流程：驗證 → 圖片壓縮 → 字型 subset → 模板渲染 → 輸出單一 HTML
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import path from 'node:path';
import { ROOT, rel } from './paths.mjs';
import { readJson, validateTrip, validateSecrets } from './validate.mjs';
import { createRenderer, esc } from './render.mjs';
import { collectImageSrcs, processImages } from './images.mjs';
import { buildFontFaces } from './fonts.mjs';
import { icon } from './icons.mjs';
import { loadTheme, themeCss, DEFAULT_THEME } from './themes.mjs';

const SIZE_WARN = 20 * 1024 * 1024;
const TEMPLATE_DIR = path.join(ROOT, 'template');

export class BuildError extends Error {
  constructor(message, details = []) {
    super(message);
    this.details = details;
  }
}

/**
 * @param {string} tripDir 旅行目錄（內含 trip.json）
 * @param {{showSecrets?: boolean, print?: boolean, out?: string, theme?: string, fonts?: boolean}} opts
 */
export async function build(tripDir, opts = {}) {
  const warnings = [];
  const data = readJson(path.join(tripDir, 'trip.json'));
  const result = validateTrip(data);
  if (!result.ok) throw new BuildError('trip.json 驗證失敗，未輸出 HTML。請修正以下問題：', result.errors);
  warnings.push(...result.warnings);

  let secrets = null;
  if (opts.showSecrets) {
    const f = path.join(tripDir, 'private', 'secrets.json');
    if (existsSync(f)) {
      secrets = readJson(f);
      const sr = validateSecrets(secrets, data);
      if (!sr.ok) throw new BuildError('private/secrets.json 驗證失敗：', sr.errors);
      warnings.push(...sr.warnings);
    } else {
      warnings.push('指定了 --show-secrets，但找不到 private/secrets.json，確認碼不會顯示');
    }
  }

  // 色系與模板分屬不同層：色系只提供顏色變數，模板版面不受影響
  const themeName = opts.theme ?? data.trip.theme ?? DEFAULT_THEME;
  let theme;
  try {
    theme = loadTheme(themeName);
  } catch (err) {
    throw new BuildError(err.message);
  }
  if (theme.errors.length) throw new BuildError(`色系「${themeName}」有問題，請先修正：`, theme.errors);

  const { map: images, stats: imageStats } = await processImages(tripDir, collectImageSrcs(data), warnings);
  const view = createRenderer(data, { images: (src) => images.get(src) ?? null, secrets });

  const template = readFileSync(path.join(TEMPLATE_DIR, 'index.html'), 'utf8');
  const styles = readFileSync(path.join(TEMPLATE_DIR, 'styles.css'), 'utf8');
  const script = readFileSync(path.join(TEMPLATE_DIR, 'app.js'), 'utf8');

  const fill = (tpl, fonts) => {
    const vars = {
      HTML_CLASS: opts.print ? 'print-edition' : '',
      THEME_COLOR: theme.colors.paper,
      TITLE: esc(data.trip.title),
      FONT_FACES: fonts,
      THEME_TOKENS: themeCss(theme),
      STYLES: styles,
      TRIP_ID: esc(data.trip.id),
      START: esc(data.trip.startDate),
      END: esc(data.trip.endDate),
      DAY_DATES: esc(view.dayDates.join(',')),
      BODY: view.body,
      TOC: view.toc,
      ICON_TOC: icon('toc'),
      ICON_TODAY: icon('today'),
      ICON_TOP: icon('top'),
      ICON_CLOSE: icon('close'),
      ICON_PREV: icon('prev'),
      ICON_NEXT: icon('next'),
      PAGE_COUNT: String(view.pageCount),
      SCRIPT: script,
    };
    // 用函式替換，避免內容中的 $ 符號被當成特殊字元
    return tpl.replace(/\{\{([A-Z_]+)\}\}/g, (m, k) => (k in vars ? vars[k] : m));
  };

  // 先渲染一次（不含字型），取得全部可見文字作為 subset 來源
  const draft = fill(template, '');
  const visible = draft
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'");
  const attrText = [...draft.matchAll(/data-show-(?:local|zh|hint)="([^"]*)"/g)].map((m) => m[1]).join('');
  const jsText = script.replace(/[\x00-\x7f]/g, '');
  const cssText = [...styles.matchAll(/content:\s*"([^"]*)"/g)].map((m) => m[1]).join('');

  let fontCss = '';
  let fontStats = [];
  if (opts.fonts !== false) {
    ({ css: fontCss, stats: fontStats } = await buildFontFaces({ title: view.titleText + cssText, body: visible + attrText + jsText + cssText }, warnings));
  }
  const html = fill(template, fontCss);

  const outFile = opts.out ? path.resolve(opts.out) : path.join(tripDir, 'dist', opts.print ? 'index.print.html' : 'index.html');
  mkdirSync(path.dirname(outFile), { recursive: true });
  writeFileSync(outFile, html);

  const bytes = Buffer.byteLength(html);
  if (bytes > SIZE_WARN) warnings.push(`輸出檔案 ${(bytes / 1024 / 1024).toFixed(1)}MB，超過 20MB，手機開啟可能較慢。建議減少或縮小圖片。`);

  return { outFile, bytes, warnings, theme: themeName, themeLabel: theme.label, imageStats, fontStats, chapters: view.chapters, pageCount: view.pageCount };
}

export function printReport(r) {
  console.log(`✔ 已輸出 ${rel(r.outFile)}（${r.pageCount} 頁，${(r.bytes / 1024).toFixed(0)} KB，色系：${r.themeLabel}（${r.theme}））`);
  console.log(`  章節：${r.chapters.map((c) => c.title).join('、')}`);
  if (r.fontStats.length) console.log(`  字型：${r.fontStats.map((f) => `${f.family} ${f.chars} 字 / ${(f.bytes / 1024).toFixed(0)} KB`).join('；')}`);
  if (r.imageStats.length) console.log(`  圖片：${r.imageStats.length} 張，共 ${(r.imageStats.reduce((a, b) => a + b.bytes, 0) / 1024).toFixed(0)} KB`);
  for (const w of r.warnings) console.log(`  ⚠ ${w}`);
}
