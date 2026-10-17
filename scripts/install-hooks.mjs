#!/usr/bin/env node
// 安裝 git pre-commit hook（複製 scripts/hooks/pre-commit 到 .git/hooks/）。
import { copyFileSync, chmodSync, existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT } from './lib/paths.mjs';

let gitDir;
try {
  gitDir = execFileSync('git', ['rev-parse', '--git-dir'], { cwd: ROOT, encoding: 'utf8' }).trim();
} catch {
  console.log('這個目錄還不是 git repo，略過安裝 hook。');
  process.exit(0);
}
const target = path.resolve(ROOT, gitDir, 'hooks', 'pre-commit');
const source = path.join(ROOT, 'scripts/hooks/pre-commit');
if (existsSync(target) && readFileSync(target, 'utf8') !== readFileSync(source, 'utf8')) {
  console.log(`⚠ ${target} 已存在且內容不同，未覆蓋。請手動合併 scripts/hooks/pre-commit 的內容。`);
  process.exit(0);
}
copyFileSync(source, target);
chmodSync(target, 0o755);
console.log('✔ 已安裝 pre-commit hook：每次 commit 前會自動執行隱私掃描與簡體字檢查。');
