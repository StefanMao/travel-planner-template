#!/usr/bin/env node
// 下載內嵌用的開源字型（SIL Open Font License 1.1）到 template/fonts/。
// 字型原始檔不進版控；build 時只擷取實際用到的字元（subset）後內嵌。
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ROOT } from './lib/paths.mjs';
import { FONT_CONFIG } from './lib/fonts.mjs';

const dir = path.join(ROOT, 'template/fonts');
for (const [role, cfg] of Object.entries(FONT_CONFIG)) {
  for (const [file, url] of [[cfg.file, cfg.url], [cfg.license, cfg.licenseUrl]]) {
    const dest = path.join(dir, file);
    if (existsSync(dest)) {
      console.log(`· 已存在 ${file}`);
      continue;
    }
    process.stdout.write(`↓ 下載 ${file}（${role}）… `);
    const res = await fetch(url);
    if (!res.ok) {
      console.log(`失敗（HTTP ${res.status}）`);
      process.exitCode = 1;
      continue;
    }
    const buf = Buffer.from(await res.arrayBuffer());
    writeFileSync(dest, buf);
    console.log(`${(buf.length / 1024 / 1024).toFixed(1)} MB`);
  }
}
