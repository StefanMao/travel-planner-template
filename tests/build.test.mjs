import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';
import { build } from '../scripts/lib/build.mjs';
import { tempTrip, minimalTrip } from './helpers.mjs';

const SAMPLE = new URL('../examples/tokyo-sample', import.meta.url).pathname;
const out = (name) => path.join(tmpdir(), `trip-build-${process.pid}-${name}.html`);

test('範例 build：單一 HTML、資源全部內嵌、無外部載入', async () => {
  const r = await build(SAMPLE, { out: out('a') });
  const html = readFileSync(r.outFile, 'utf8');
  assert.match(html, /^<!doctype html>/);
  assert.ok(!/<link\b/i.test(html), '不可有 <link>');
  assert.ok(!/<script[^>]+src=/i.test(html), '不可有外部 script');
  assert.ok(!/<img[^>]+src="(?!data:)/i.test(html), '圖片必須是 data URI');
  assert.ok(!/url\(\s*["']?(https?:|\/\/)/i.test(html), 'CSS 不可引用外部 url()');
  assert.ok(!/@import/i.test(html));
  assert.match(html, /@font-face/);
  assert.ok(r.bytes < 20 * 1024 * 1024);
});

test('build 結果可重現（相同輸入產生相同輸出）', async () => {
  const a = await build(SAMPLE, { out: out('r1') });
  const b = await build(SAMPLE, { out: out('r2') });
  assert.equal(readFileSync(a.outFile, 'utf8'), readFileSync(b.outFile, 'utf8'));
});

test('橫向手冊：一頁一張 A4 橫向，有封面、目錄、封底與章節索引標籤', async () => {
  const r = await build(SAMPLE, { out: out('p') });
  const html = readFileSync(r.outFile, 'utf8');
  assert.match(html, /@page \{ size: A4 landscape; margin: 0; \}/);
  assert.match(html, /--pw: 297mm;/);
  assert.match(html, /--ph: 210mm;/);
  const pages = [...html.matchAll(/<section class="page page--(\w[\w-]*)" id="page-(\d+)"/g)];
  assert.equal(pages.length, r.pageCount);
  assert.equal(pages[0][1], 'cover');
  assert.equal(pages[1][1], 'toc');
  assert.equal(pages.at(-1)[1], 'back');
  // 每一頁內文頁都有索引標籤，且標示目前章節
  const tabbed = html.match(/<nav class="tabs"/g).length;
  assert.equal(tabbed, r.pageCount - 2);
  assert.match(html, /class="tab tab--\d is-current" href="#ch-days" aria-current="true"/);
});

test('所有頁內連結（目錄、索引標籤、每日索引卡）都指向存在的目標', async () => {
  const r = await build(SAMPLE, { out: out('links') });
  const html = readFileSync(r.outFile, 'utf8');
  const ids = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((m) => m[1]));
  const hrefs = [...new Set([...html.matchAll(/href="#([^"]+)"/g)].map((m) => m[1]))];
  assert.ok(hrefs.length >= 15);
  for (const h of hrefs) assert.ok(ids.has(h), `找不到連結目標 #${h}`);
  // 目錄列出每一章與每一天，並附頁碼
  for (const c of r.chapters) assert.ok(html.includes(`<a href="#ch-${c.id}"><span class="toc-no">`), `目錄缺少 ${c.title}`);
  for (const d of ['2027-04-08', '2027-04-09', '2027-04-10', '2027-04-11']) assert.ok(html.includes(`href="#day-${d}" data-day-link`));
});

test('列印樣式：所有頁面都會印出，互動元件不印，勾選框印成空白方框', async () => {
  const r = await build(SAMPLE, { out: out('pp') });
  const html = readFileSync(r.outFile, 'utf8');
  assert.match(html, /\.page \{ display: grid !important;[^}]*break-after: page;/);
  assert.match(html, /\.no-print, \.dock, \.turn, dialog/);
  assert.match(html, /\.check input:checked \+ \.box::after \{ display: none; \}/);
});

test('--print 列印優化版：不進入翻頁模式', async () => {
  const r = await build(SAMPLE, { out: out('pe'), print: true });
  const html = readFileSync(r.outFile, 'utf8');
  assert.match(html, /<html lang="zh-Hant-TW" class="print-edition">/);
  assert.match(html, /if \(d\.classList\.contains\('print-edition'\)\) return;/);
});

test('資料幾乎全空時優雅省略章節，不報錯', async () => {
  const dir = tempTrip(minimalTrip());
  const r = await build(dir, { fonts: false });
  const html = readFileSync(r.outFile, 'utf8');
  // 只剩由日期推算出的旅程總覽（天數），以及封面、目錄、封底
  assert.deepEqual(r.chapters.map((c) => c.id), ['overview']);
  assert.equal(r.pageCount, 4);
  assert.ok(html.includes('極簡旅行'));
  for (const id of ['todo', 'packing', 'flights', 'lodgings', 'days', 'food', 'budget', 'journal']) {
    assert.ok(!html.includes(`id="ch-${id}"`), `${id} 應被省略`);
  }
});

test('空陣列與空物件也會省略章節', async () => {
  const dir = tempTrip(minimalTrip({
    countries: [], cities: [], flights: [], lodgings: [], transport: [], days: [],
    checklists: { todo: [], packing: [] }, foodPicks: [], shopping: [], contacts: [], phrases: [],
    budget: { items: [] }, journal: [], openItems: [], overview: {},
  }));
  const r = await build(dir, { fonts: false });
  assert.deepEqual(r.chapters.map((c) => c.id), ['overview']);
});

test('有日期但沒有停靠點的一天仍可顯示', async () => {
  const dir = tempTrip(minimalTrip({ days: [{ date: '2027-01-01' }] }));
  const r = await build(dir, { fonts: false });
  assert.ok(readFileSync(r.outFile, 'utf8').includes('這一天還沒有安排行程'));
});

test('缺圖顯示佔位圖並警告，不中斷 build', async () => {
  const dir = tempTrip(minimalTrip({ trip: { ...minimalTrip().trip, coverImage: { src: 'nope.jpg', alt: '封面' } } }));
  const r = await build(dir, { fonts: false });
  assert.ok(r.warnings.some((w) => w.includes('nope.jpg')));
  assert.match(readFileSync(r.outFile, 'utf8'), /class="ph" role="img" aria-label="封面"/);
});

test('確認碼預設不顯示，--show-secrets 才顯示', async () => {
  const data = minimalTrip({ flights: [{ id: 'f1', flightNo: 'XA 1', from: { airport: 'TPE' }, to: { airport: 'HND' } }] });
  const dir = tempTrip(data, { 'private/secrets.json': JSON.stringify({ confirmations: { f1: { label: '訂位代號', code: 'ZZ9TST' } } }) });
  const hidden = await build(dir, { fonts: false, out: out('s1') });
  assert.ok(!readFileSync(hidden.outFile, 'utf8').includes('ZZ9TST'));
  const shown = await build(dir, { fonts: false, out: out('s2'), showSecrets: true });
  assert.ok(readFileSync(shown.outFile, 'utf8').includes('ZZ9TST'));
});

test('驗證失敗時不輸出 HTML', async () => {
  const dir = tempTrip({ schemaVersion: 1, trip: { id: 'Bad Id', title: 'x', startDate: '2027-01-01', endDate: '2027-01-01' } });
  await assert.rejects(build(dir, { fonts: false }), /驗證失敗/);
});
