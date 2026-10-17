// 路徑工具：把使用者給的旅行名稱或路徑，解析成實際的旅行目錄。
import { existsSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const TRIPS_DIR = path.join(ROOT, 'trips');

/** 接受「旅行名稱」「trips/名稱」「examples/名稱」或絕對路徑 */
export function resolveTripDir(input) {
  if (!input) throw new Error('請指定旅行，例如：trips/2027-tokyo 或 examples/tokyo-sample');
  const candidates = [path.resolve(input), path.join(TRIPS_DIR, input), path.join(ROOT, input)];
  for (const c of candidates) {
    if (existsSync(path.join(c, 'trip.json'))) return c;
  }
  throw new Error(`找不到旅行「${input}」（需要該目錄內有 trip.json）。可用 node scripts/trip.mjs list 查看現有旅行。`);
}

/** 列出 trips/ 底下所有旅行目錄 */
export function listTrips() {
  if (!existsSync(TRIPS_DIR)) return [];
  return readdirSync(TRIPS_DIR)
    .filter((n) => !n.startsWith('.') && statSync(path.join(TRIPS_DIR, n)).isDirectory() && existsSync(path.join(TRIPS_DIR, n, 'trip.json')))
    .sort();
}

export const rel = (p) => path.relative(ROOT, p) || '.';
