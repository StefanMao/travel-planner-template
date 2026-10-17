import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readJson, validateTrip } from '../scripts/lib/validate.mjs';

const sample = () => readJson(new URL('../examples/tokyo-sample/trip.json', import.meta.url).pathname);

test('範例資料通過驗證', () => {
  const r = validateTrip(sample());
  assert.deepEqual(r.errors, []);
});

test('錯誤訊息為繁體中文，並指出哪一天、哪個停靠點、哪個欄位', () => {
  const d = sample();
  d.days[1].stops[2].time = '25:00';
  const r = validateTrip(d);
  assert.equal(r.ok, false);
  assert.match(r.errors[0], /第 2 天（2027-04-09）/);
  assert.match(r.errors[0], /第 3 個停靠點「向陽喫茶（虛構）」/);
  assert.match(r.errors[0], /時間/);
});

test('語意檢查：找不到的城市、超出旅程的日期、重複 id', () => {
  const d = sample();
  d.days[0].cityId = 'osaka';
  d.days[3].date = '2027-05-01';
  d.foodPicks[1].id = d.foodPicks[0].id;
  const r = validateTrip(d);
  assert.ok(r.errors.some((e) => e.includes('找不到城市 id「osaka」')));
  assert.ok(r.errors.some((e) => e.includes('不在旅程期間')));
  assert.ok(r.errors.some((e) => e.includes('重複')));
});

test('拼錯欄位會被指出', () => {
  const d = sample();
  d.flights[0].flightNumber = 'X';
  const r = validateTrip(d);
  assert.ok(r.errors.some((e) => e.includes('不認得的欄位「flightNumber」')));
});
