#!/usr/bin/env node
// 用法：node scripts/build.mjs <旅行> [--show-secrets] [--print] [--out 檔案] [--theme terracotta|sage|indigo]
import { parseArgs } from 'node:util';
import { resolveTripDir } from './lib/paths.mjs';
import { build, printReport, BuildError } from './lib/build.mjs';

const HELP = `用法：node scripts/build.mjs <旅行目錄或名稱> [選項]

選項：
  --show-secrets   顯示 private/secrets.json 內的確認碼（預設不顯示）
  --print          輸出列印優化版 dist/index.print.html（展開區塊預設展開、隱藏導覽）
  --out <檔案>     指定輸出路徑
  --theme <名稱>   暫時改用其他配色：terracotta、sage、indigo
  -h, --help       顯示說明

範例：
  node scripts/build.mjs examples/tokyo-sample
  node scripts/build.mjs 2027-tokyo --print`;

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      'show-secrets': { type: 'boolean', default: false },
      print: { type: 'boolean', default: false },
      out: { type: 'string' },
      theme: { type: 'string' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
} catch (err) {
  console.error(`參數錯誤：${err.message}\n\n${HELP}`);
  process.exit(2);
}
if (args.values.help || args.positionals.length === 0) {
  console.log(HELP);
  process.exit(args.values.help ? 0 : 2);
}

try {
  const dir = resolveTripDir(args.positionals[0]);
  const r = await build(dir, {
    showSecrets: args.values['show-secrets'],
    print: args.values.print,
    out: args.values.out,
    theme: args.values.theme,
  });
  printReport(r);
} catch (err) {
  console.error(`✘ ${err.message}`);
  if (err instanceof BuildError) for (const d of err.details) console.error(`  · ${d}`);
  process.exit(1);
}
