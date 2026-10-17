#!/usr/bin/env node
// 色系管理：列出、檢查、新增、預覽。色系只定義顏色，與模板（版面）分屬不同層。
//
//   node scripts/theme.mjs list                          列出所有色系
//   node scripts/theme.mjs check [代號...]                檢查格式與文字對比（WCAG AA）
//   node scripts/theme.mjs new <代號> --from terracotta --label "名稱" [--description "描述"]
//   node scripts/theme.mjs preview [旅行]                 用每個色系各產生一份手冊，並輸出比較頁
import { parseArgs } from 'node:util';
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { THEMES_DIR, listThemeIds, loadTheme, DEFAULT_THEME } from './lib/themes.mjs';
import { resolveTripDir, rel } from './lib/paths.mjs';
import { build } from './lib/build.mjs';
import { esc } from './lib/render.mjs';

const SWATCH_KEYS = ['paper', 'card', 'paper-deep', 'accent', 'accent-soft', 'second', 'second-soft', 'ink', 'line', 'tape'];

function cmdList() {
  const ids = listThemeIds();
  if (!ids.length) {
    console.log('themes/ 裡沒有任何色系');
    return 1;
  }
  for (const id of ids) {
    const t = loadTheme(id);
    const mark = t.errors.length ? '⚠' : '·';
    console.log(`${mark} ${id}${id === DEFAULT_THEME ? '（預設）' : ''}　${t.label ?? ''}　${t.description ?? ''}${t.errors.length ? `　← 有 ${t.errors.length} 個問題，請執行 check` : ''}`);
  }
  return 0;
}

function cmdCheck(ids) {
  let bad = 0;
  for (const id of ids.length ? ids : listThemeIds()) {
    let t;
    try {
      t = loadTheme(id);
    } catch (err) {
      console.log(`✘ ${err.message}`);
      bad++;
      continue;
    }
    if (t.errors.length) {
      bad++;
      console.log(`✘ ${id}（${t.label ?? ''}）`);
      for (const e of t.errors) console.log(`   · ${e}`);
    } else {
      const min = Math.min(...t.contrasts.map((c) => c.ratio));
      console.log(`✔ ${id}（${t.label}）格式正確，文字對比最低 ${min.toFixed(2)}:1（AA 需 4.5:1）`);
    }
  }
  return bad ? 1 : 0;
}

function cmdNew(id, v) {
  if (!id || !/^[a-z0-9][a-z0-9-]*$/.test(id)) throw new Error('色系代號只能使用小寫英文、數字與連字號，例如 ocean-blue');
  const file = path.join(THEMES_DIR, `${id}.json`);
  if (existsSync(file)) throw new Error(`色系「${id}」已存在：themes/${id}.json`);
  const base = loadTheme(v.from ?? DEFAULT_THEME);
  const data = { $schema: '../schema/theme.schema.json', label: v.label ?? id, description: v.description ?? '', colors: { ...base.colors } };
  writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
  console.log(`✔ 已以「${base.label}」為基礎建立 themes/${id}.json`);
  console.log('  接著修改 colors 內的色碼，再執行：');
  console.log(`  node scripts/theme.mjs check ${id}`);
  console.log(`  node scripts/theme.mjs preview`);
  return 0;
}

async function cmdPreview(tripArg) {
  const dir = resolveTripDir(tripArg ?? 'examples/tokyo-sample');
  const outDir = path.join(dir, 'dist', 'themes');
  mkdirSync(outDir, { recursive: true });
  const cards = [];
  for (const id of listThemeIds()) {
    const t = loadTheme(id);
    if (t.errors.length) {
      console.log(`⚠ 略過 ${id}：${t.errors[0]}`);
      continue;
    }
    const r = await build(dir, { theme: id, out: path.join(outDir, `${id}.html`) });
    console.log(`✔ ${id}（${t.label}）→ ${rel(r.outFile)}`);
    const c = t.colors;
    cards.push(`<a class="card" href="${esc(id)}.html" style="--p:${c.paper};--c:${c.card};--a:${c.accent};--i:${c.ink};--s:${c['ink-soft']};--l:${c.line};--o:${c['on-accent']};--t:${c.tape}">
<div class="mock"><span class="mock-bind"></span><span class="mock-title">Day 1</span><span class="mock-card"></span><span class="mock-card"></span><span class="mock-tab"></span></div>
<div class="meta"><h2>${esc(t.label)}</h2><code>${esc(id)}</code><p>${esc(t.description)}</p>
<div class="sw">${SWATCH_KEYS.map((k) => `<span title="${k} ${esc(c[k])}" style="background:${c[k]}"></span>`).join('')}</div></div></a>`);
  }
  const html = `<!doctype html><html lang="zh-Hant-TW"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>色系比較</title>
<style>
body{margin:0;padding:32px 16px 48px;font-family:system-ui,"PingFang TC","Microsoft JhengHei",sans-serif;background:#f4f2ee;color:#222}
h1{max-width:1100px;margin:0 auto 6px;font-size:26px}p.lead{max-width:1100px;margin:0 auto 24px;color:#555}
.grid{max-width:1100px;margin:0 auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(300px,1fr));gap:20px}
.card{display:block;text-decoration:none;color:inherit;background:#fff;border-radius:14px;overflow:hidden;box-shadow:0 8px 24px -16px #0006;border:1px solid #ddd}
.card:hover{outline:3px solid var(--a)}
.mock{position:relative;aspect-ratio:297/210;background:var(--p);margin:14px;border:1px solid var(--l)}
.mock-bind{position:absolute;left:0;top:0;bottom:0;width:7%;border-right:1px dashed var(--l)}
.mock-title{position:absolute;left:11%;top:10%;font:700 22px/1 serif;color:var(--a)}
.mock-card{position:absolute;top:32%;width:26%;height:52%;background:var(--c);border:1px solid var(--l);border-radius:6px}
.mock-card:nth-of-type(3){left:11%}.mock-card:nth-of-type(4){left:40%;border-style:dashed;border-color:var(--a)}
.mock-tab{position:absolute;right:0;top:20%;width:5%;height:16%;background:var(--a);border-radius:0 4px 4px 0}
.meta{padding:0 18px 18px}.meta h2{margin:0;font-size:19px}.meta code{color:#666;font-size:13px}.meta p{margin:6px 0 10px;color:#555;font-size:14px}
.sw{display:flex;gap:4px}.sw span{flex:1;height:22px;border-radius:4px;border:1px solid #0001}
</style></head><body><h1>色系比較</h1><p class="lead">點任一色系可開啟完整手冊。色系只改變顏色，版面完全相同。要套用某個色系，把代號填進 trip.json 的 trip.theme。</p>
<div class="grid">${cards.join('\n')}</div></body></html>`;
  writeFileSync(path.join(outDir, 'index.html'), html);
  console.log(`\n比較頁：${rel(path.join(outDir, 'index.html'))}`);
  return 0;
}

const [cmd, ...rest] = process.argv.slice(2);
const { values: v, positionals: p } = parseArgs({ args: rest, allowPositionals: true, options: { from: { type: 'string' }, label: { type: 'string' }, description: { type: 'string' } } });
try {
  let code;
  if (cmd === 'list') code = cmdList();
  else if (cmd === 'check') code = cmdCheck(p);
  else if (cmd === 'new') code = cmdNew(p[0], v);
  else if (cmd === 'preview') code = await cmdPreview(p[0]);
  else {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 7).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
    code = cmd ? 2 : 0;
  }
  process.exit(code);
} catch (err) {
  console.error(`✘ ${err.message}`);
  process.exit(1);
}
