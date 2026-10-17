import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { findSimplified } from '../scripts/check-zh.mjs';

const ROOT = new URL('..', import.meta.url).pathname;

test('全部文件與程式碼無簡體中文字元', () => {
  const outp = execFileSync('node', ['scripts/check-zh.mjs'], { cwd: ROOT, encoding: 'utf8' });
  assert.match(outp, /簡體字檢查通過/);
});

test('簡體字檢查能抓到簡體字，並放過日文原文欄位', () => {
  assert.equal(findSimplified('这是一个测试').length, 1); // check-zh-ignore：刻意放入的簡體字
  assert.equal(findSimplified('{ "local": "東京都台東区浅草" }', 'a.json').length, 0); // check-zh-ignore：日文原文測試資料
  assert.equal(findSimplified('皇太后').length, 0);
});
