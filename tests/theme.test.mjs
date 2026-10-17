import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { listThemeIds, loadTheme, THEMES_DIR } from '../scripts/lib/themes.mjs';
import { validateThemeFile } from '../scripts/lib/validate.mjs';
import { build } from '../scripts/lib/build.mjs';

const SAMPLE = new URL('../examples/tokyo-sample', import.meta.url).pathname;
const out = (name) => path.join(tmpdir(), `trip-theme-${process.pid}-${name}.html`);

/** 移除色系注入的部分（:root 顏色變數、theme-color），剩下的就是模板產生的版面 */
const layoutOnly = (html) => html.replace(/<meta name="theme-color" content="[^"]*">/, '').replace(/:root \{\n(?: {2}--[\w-]+: [^;]+;\n)+\}/, ':root{}');

test('至少有三個色系，且每個色系格式正確、文字對比達 WCAG AA', () => {
  const ids = listThemeIds();
  assert.ok(ids.length >= 3);
  for (const id of ids) {
    const t = loadTheme(id);
    assert.deepEqual(t.errors, [], `${id}：${t.errors.join('；')}`);
    assert.ok(t.contrasts.every((c) => c.ratio >= 4.5));
  }
});

test('分層：模板樣式不寫死任何色碼，顏色全部來自色系變數', () => {
  const css = readFileSync(new URL('../template/styles.css', import.meta.url), 'utf8').replace(/url\("data:[^"]*"\)/g, '');
  const literal = css.match(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|:\s*(white|black|red|blue|green|gray|grey)\b/g);
  assert.equal(literal, null, `styles.css 出現寫死的顏色：${literal}`);
});

test('分層：換色系只改變顏色，版面 HTML 完全相同', async () => {
  const builds = [];
  for (const id of listThemeIds()) {
    const r = await build(SAMPLE, { theme: id, out: out(id) });
    builds.push({ id, html: readFileSync(r.outFile, 'utf8') });
  }
  const base = layoutOnly(builds[0].html);
  for (const b of builds.slice(1)) {
    assert.notEqual(b.html, builds[0].html, `${b.id} 的顏色應該不同`);
    assert.equal(layoutOnly(b.html), base, `${b.id} 的版面與 ${builds[0].id} 不同`);
  }
});

test('新增色系只需新增一個檔案，不必改程式或 schema', async () => {
  const id = `zz-test-${process.pid}`;
  const file = path.join(THEMES_DIR, `${id}.json`);
  const base = JSON.parse(readFileSync(path.join(THEMES_DIR, 'indigo.json'), 'utf8'));
  writeFileSync(file, JSON.stringify({ ...base, label: '測試色系', colors: { ...base.colors, accent: '#2F5D3A' } }));
  try {
    assert.ok(listThemeIds().includes(id));
    const r = await build(SAMPLE, { theme: id, out: out('new') });
    assert.match(readFileSync(r.outFile, 'utf8'), /--accent: #2F5D3A;/);
  } finally {
    rmSync(file, { force: true });
  }
});

test('色系只能定義顏色：非顏色的值或額外欄位會被拒絕', () => {
  const base = JSON.parse(readFileSync(path.join(THEMES_DIR, 'sage.json'), 'utf8'));
  assert.ok(validateThemeFile({ ...base, layout: 'wide' }).some((e) => e.includes('不認得的欄位「layout」')));
  assert.ok(validateThemeFile({ ...base, colors: { ...base.colors, 'font-size': '20px' } }).some((e) => e.includes('font-size')));
  assert.ok(validateThemeFile({ ...base, colors: { ...base.colors, accent: '20px' } }).some((e) => e.includes('accent')));
});

test('trip.json 指定不存在的色系時，build 給出可用色系清單', async () => {
  await assert.rejects(build(SAMPLE, { theme: 'no-such-theme', out: out('x') }), /找不到色系「no-such-theme」。可用的色系：/);
});
