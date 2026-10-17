#!/usr/bin/env node
// 簡體字檢查：本專案文件、程式碼註解只能用繁體中文（台灣用語）或英文。
// 例外：JSON 中標示為當地語言原文的欄位（local、reading），以及含假名的日文片段，
// 因為日文新字體與簡體字形常常相同，屬於「當地原文」而非中文。
// 地圖搜尋字串（mapQuery）通常也用當地文字，同樣略過。
// 單行例外：行內含有 check-zh-ignore 註記即略過（僅用於刻意列出的當地語言關鍵字）。
// 用法：node scripts/check-zh.mjs [--staged] [檔案...]
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIST_FILE = 'scripts/lib/simplified-chars.txt';
const SIMPLIFIED = new Set([...readFileSync(path.join(ROOT, LIST_FILE), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).join('')]);
const TEXT_EXT = new Set(['.md', '.mjs', '.js', '.json', '.css', '.html', '.txt', '.yml', '.yaml', '']);
const SKIP = new Set([LIST_FILE, 'package-lock.json']);
// 正體中文中合法使用、但字形與簡體相同的詞
const ALLOW_WORDS = /皇太后|皇后|太后|后土|后羿|王后/g;
const KANA = /[぀-ヿㇰ-ㇿ]/;

/** 移除含假名的日文片段（連續的漢字＋假名），剩下的才檢查 */
function stripJapanese(s) {
  return s.replace(/[぀-ヿㇰ-ㇿ㐀-鿿々ー]+/g, (run) => (KANA.test(run) ? ' '.repeat(run.length) : run));
}

/** JSON：把 local / reading / mapQuery 欄位的值清空後再檢查，保留行號 */
function blankLocalFields(src) {
  return src.replace(/"(local|reading|mapQuery)"\s*:\s*"((?:[^"\\]|\\.)*)"/g, (m, k, v) => m.replace(v, ' '.repeat(v.length)));
}

export function findSimplified(text, file = '') {
  const out = [];
  let src = file.endsWith('.json') ? blankLocalFields(text) : text;
  src.split('\n').forEach((line, i) => {
    if (line.includes('check-zh-ignore')) return;
    const clean = stripJapanese(line).replace(ALLOW_WORDS, ' ');
    const hits = [...clean].filter((ch) => SIMPLIFIED.has(ch));
    if (hits.length) out.push({ file, line: i + 1, chars: [...new Set(hits)].join('') });
  });
  return out;
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function main() {
  const args = process.argv.slice(2);
  const staged = args.includes('--staged');
  const explicit = args.filter((a) => !a.startsWith('--'));
  let files;
  if (explicit.length) files = explicit.map((f) => path.relative(ROOT, path.resolve(f)));
  else if (staged) files = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean);
  else files = git(['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean);
  // 檔名本身也要檢查
  const found = [];
  for (const rel of files) {
    if (SKIP.has(rel) || !TEXT_EXT.has(path.extname(rel).toLowerCase())) continue;
    const nameHits = [...stripJapanese(rel)].filter((ch) => SIMPLIFIED.has(ch));
    if (nameHits.length) found.push({ file: rel, line: 0, chars: nameHits.join('') });
    let text;
    try {
      text = staged && !explicit.length ? git(['show', `:${rel}`]) : readFileSync(path.join(ROOT, rel), 'utf8');
    } catch {
      continue;
    }
    found.push(...findSimplified(text, rel));
  }
  if (!found.length) {
    console.log(`✔ 簡體字檢查通過（${files.length} 個檔案）`);
    return 0;
  }
  console.error(`✘ 發現疑似簡體字（${found.length} 處）：`);
  for (const f of found) console.error(`  ${f.file}${f.line ? `:${f.line}` : '（檔名）'}  ${f.chars}`);
  console.error('請改為繁體中文（台灣用語）。若是日文原文，請放在 JSON 的 local 欄位。');
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main());
