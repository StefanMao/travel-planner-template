import { mkdtempSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/** 在暫存目錄建立一趟旅行，回傳目錄路徑 */
export function tempTrip(data, files = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'trip-test-'));
  writeFileSync(path.join(dir, 'trip.json'), JSON.stringify(data, null, 2));
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

export const minimalTrip = (extra = {}) => ({
  schemaVersion: 1,
  trip: { id: 'mini', title: '極簡旅行', startDate: '2027-01-01', endDate: '2027-01-02' },
  ...extra,
});
