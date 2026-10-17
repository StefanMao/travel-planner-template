import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import path from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = new URL('..', import.meta.url).pathname;
const SLUG = `zz-test-${process.pid}`;
const DIR = path.join(ROOT, 'trips', SLUG);
const run = (...args) => execFileSync('node', ['scripts/trip.mjs', ...args], { cwd: ROOT, encoding: 'utf8' });

after(() => rmSync(DIR, { recursive: true, force: true }));

test('plan-trip 流程：新建骨架 → 更新（備份、changelog、rebuild）→ 未決事項提醒', () => {
  // 新建
  const created = run('new', SLUG, '--title', '測試旅行', '--start', '2030-05-01', '--end', '2030-05-03', '--country', 'jp=日本', '--cities', 'osaka=大阪');
  assert.match(created, /已建立/);
  assert.ok(existsSync(path.join(DIR, 'dist/index.html')), '應 build 出最小 HTML');
  assert.match(readFileSync(path.join(DIR, 'CHANGELOG.md'), 'utf8'), /建立旅行骨架/);
  const ignored = execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: ROOT, encoding: 'utf8' });
  assert.ok(!ignored.includes(`trips/${SLUG}`), 'git status 不應出現 trips/');

  // 新增未決事項並更新
  const data = JSON.parse(readFileSync(path.join(DIR, 'trip.json'), 'utf8'));
  data.openItems.push({ id: 'oi-d3-lunch', text: 'Day 3 午餐未定', section: 'days', date: '2030-05-03', createdAt: '2030-01-01', status: 'open' });
  data.days[0].stops = [{ id: 'd1-castle', type: 'sight', name: { local: '大阪城', zh: '大阪城' } }];
  const next = path.join(tmpdir(), `${SLUG}-next.json`);
  writeFileSync(next, JSON.stringify(data));
  const updated = run('update', SLUG, '--from', next, '--summary', '加入大阪城與午餐待辦');
  assert.match(updated, /已備份舊版/);
  assert.match(updated, /新增「大阪城」/);
  assert.equal(readdirSync(path.join(DIR, 'history')).length, 1);
  const log = readFileSync(path.join(DIR, 'CHANGELOG.md'), 'utf8');
  assert.match(log, /加入大阪城與午餐待辦/);
  assert.match(log, /未決事項：新增「Day 3 午餐未定」/);
  assert.ok(readFileSync(path.join(DIR, 'dist/index.html'), 'utf8').includes('大阪城'), '應自動 rebuild');

  // 下次進入更新模式時主動提醒
  const status = run('status', SLUG, '--today', '2030-04-25');
  assert.match(status, /【未決事項】/);
  assert.match(status, /Day 3 午餐未定/);
  assert.match(status, /14 天內/);

  // 關閉未決事項
  data.openItems.find((o) => o.id === 'oi-d3-lunch').status = 'resolved';
  writeFileSync(next, JSON.stringify(data));
  const closed = run('update', SLUG, '--from', next, '--summary', '午餐決定了', '--no-build');
  assert.match(closed, /「Day 3 午餐未定」已解決/);
  assert.ok(!run('status', SLUG).includes('Day 3 午餐未定'));
  assert.equal(readdirSync(path.join(DIR, 'history')).length, 2);
});

test('更新資料不合法時，不寫入也不備份', () => {
  if (!existsSync(DIR)) return;
  const bad = path.join(tmpdir(), `${SLUG}-bad.json`);
  const before = readFileSync(path.join(DIR, 'trip.json'), 'utf8');
  const histBefore = readdirSync(path.join(DIR, 'history')).length;
  writeFileSync(bad, JSON.stringify({ schemaVersion: 1, trip: { id: SLUG, title: '', startDate: '2030-05-01', endDate: '2030-05-03' } }));
  assert.throws(() => run('update', SLUG, '--from', bad, '--summary', 'x'));
  assert.equal(readFileSync(path.join(DIR, 'trip.json'), 'utf8'), before);
  assert.equal(readdirSync(path.join(DIR, 'history')).length, histBefore);
});

test('確認碼寫進 private/secrets.json，且該檔被 git 忽略', () => {
  if (!existsSync(DIR)) return;
  run('secret', SLUG, 'd1-castle', '--code', 'QW12ER', '--label', '預約編號');
  const s = JSON.parse(readFileSync(path.join(DIR, 'private/secrets.json'), 'utf8'));
  assert.equal(s.confirmations['d1-castle'].code, 'QW12ER');
  assert.ok(!readFileSync(path.join(DIR, 'trip.json'), 'utf8').includes('QW12ER'));
  execFileSync('git', ['check-ignore', '-q', path.join('trips', SLUG, 'private/secrets.json')], { cwd: ROOT });
});
