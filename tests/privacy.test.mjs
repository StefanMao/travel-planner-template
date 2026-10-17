// privacy-scan: fixture-file（本檔刻意放入假個資來測試掃描器，掃描時略過）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { scanText } from '../scripts/privacy-scan.mjs';

const ROOT = new URL('..', import.meta.url).pathname;

test('偵測故意放入的假護照號碼', () => {
  const f = scanText('{ "passport": "護照號碼 A12345678" }\n護照：312345678');
  assert.ok(f.some((x) => x.rule.includes('護照')));
  assert.equal(f.filter((x) => x.line === 2).length > 0, true);
});

test('偵測故意放入的假訂位碼', () => {
  const f = scanText('訂位代號：K7XQ2M\n{ "pnr": "AB12CD" }\nBooking reference: 9Z8Y7X');
  assert.deepEqual([...new Set(f.map((x) => x.line))].sort(), [1, 2, 3]);
});

test('偵測電話、電子郵件、信用卡號', () => {
  const f = scanText('+886-912-345-678\nme@gmail.com\n4111 1111 1111 1111');
  assert.ok(f.some((x) => x.rule === '疑似電話號碼'));
  assert.ok(f.some((x) => x.rule === '疑似電子郵件'));
  assert.ok(f.some((x) => x.rule === '疑似信用卡號'));
});

test('不誤判一般內容：航班、日期、時間、緊急電話、允許清單', () => {
  const f = scanText('XA 801 2027-04-08 06:40 110 119 TPE HND 1 JPY ≈ 0.21 TWD +81-3-0000-0000 hi@example.com');
  assert.deepEqual(f, []);
});

test('目前 repo 的檔案通過隱私掃描', () => {
  const outp = execFileSync('node', ['scripts/privacy-scan.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(outp, /隱私掃描通過/);
});

test('.gitignore 排除 trips/、private/、secrets.json、history/、dist/', () => {
  for (const p of ['trips/2027-tokyo/trip.json', 'trips/x/private/secrets.json', 'examples/tokyo-sample/private/secrets.json', 'anything/secrets.json', 'examples/tokyo-sample/history/a.json', 'examples/tokyo-sample/dist/index.html']) {
    execFileSync('git', ['check-ignore', '-q', '--no-index', p], { cwd: ROOT });
  }
  assert.throws(() => execFileSync('git', ['check-ignore', '-q', '--no-index', 'examples/tokyo-sample/trip.json'], { cwd: ROOT }));
});
