#!/usr/bin/env node
// commit 前隱私掃描：偵測疑似護照號碼、訂位碼、電話、電子郵件、信用卡號，以及不該進版控的路徑。
// 用法：
//   node scripts/privacy-scan.mjs            掃描所有會進版控的檔案（已追蹤＋未被忽略的新檔）
//   node scripts/privacy-scan.mjs --staged   只掃描已 git add 的內容（pre-commit hook 使用）
//   node scripts/privacy-scan.mjs 檔案...     掃描指定檔案
// 發現問題時以結束碼 1 中止。
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 檔案開頭含有此標記者略過內容掃描（僅限測試用的假資料，例如 tests/privacy.test.mjs）
const FIXTURE_MARK = 'privacy-scan: fixture-file';
const BINARY_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif', '.ttf', '.otf', '.woff', '.woff2', '.pdf', '.ico', '.zip']);
const SKIP_FILES = new Set(['package-lock.json', '.privacy-allowlist']);

// 不得進版控的路徑
const FORBIDDEN_PATHS = [
  { re: /^trips\//, why: '真實行程目錄 trips/ 不可進版控' },
  { re: /(^|\/)private\//, why: 'private/ 私密目錄不可進版控' },
  { re: /(^|\/)([^/]*\.)?secrets\.json$/, why: 'secrets.json 私密檔不可進版控' },
  { re: /(^|\/)history\//, why: 'history/ 備份不可進版控' },
  { re: /(^|\/)\.env(\.|$)/, why: '.env 環境變數檔不可進版控' },
];

function luhn(digits) {
  let sum = 0;
  let alt = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let n = Number(digits[i]);
    if (alt) {
      n *= 2;
      if (n > 9) n -= 9;
    }
    sum += n;
    alt = !alt;
  }
  return sum % 10 === 0;
}

const KW_PASSPORT = '(?:passport|護照|旅券|パスポート)';
const KW_BOOKING = '(?:PNR|booking\\s*(?:reference|ref|code|no\\.?|number)?|confirmation\\s*(?:code|no\\.?|number)?|reservation\\s*(?:code|no\\.?|number)|record\\s*locator|訂位代號|訂位代碼|訂位碼|訂單編號|訂單號碼|確認碼|確認號碼|預約編號|予約番号|確認番号)'; // check-zh-ignore：含日文關鍵字

const RULES = [
  {
    name: '疑似護照號碼',
    re: new RegExp(`${KW_PASSPORT}[^\\n]{0,30}?\\b([A-Z]{0,2}\\d{7,9})\\b`, 'gi'),
    pick: 1,
  },
  {
    name: '疑似台灣護照號碼格式',
    re: /\b(3\d{8})\b/g,
    pick: 1,
    check: (m, line) => /passport|護照|"(no|number|id)"/i.test(line),
  },
  {
    name: '疑似訂位碼',
    re: new RegExp(`${KW_BOOKING}["'\\s:：=＝#-]{0,6}([A-Z0-9]{5,12})\\b`, 'gi'),
    pick: 1,
    check: (m) => /\d/.test(m) && /[A-Z]/i.test(m) || /^\d{6,12}$/.test(m),
  },
  {
    name: '疑似 JSON 確認碼欄位',
    re: /"(?:pnr|bookingRef|bookingCode|confirmation(?:Code|No|Number)?|reservation(?:Code|No|Number)|recordLocator|code)"\s*:\s*"([A-Z0-9-]{5,})"/g,
    pick: 1,
    check: (m) => !/^[A-Z]{3}$/.test(m),
  },
  {
    name: '疑似電話號碼',
    re: /(?<![\w.:/-])(\+\d{1,3}[\s-]?\(?\d{1,4}\)?[\s-]?\d{2,4}[\s-]?\d{3,4}|0\d{1,2}-\d{3,4}-\d{3,4}|09\d{2}-?\d{3}-?\d{3})(?![\w-])/g,
    pick: 1,
  },
  {
    name: '疑似電子郵件',
    re: /\b([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g,
    pick: 1,
  },
  {
    name: '疑似信用卡號',
    re: /(?<![\d.])((?:\d{4}[ -]){3}\d{1,7}|\d{13,19})(?![\d.])/g,
    pick: 1,
    check: (m) => {
      const d = m.replace(/\D/g, '');
      return d.length >= 13 && d.length <= 19 && luhn(d) && !/^(\d)\1+$/.test(d);
    },
  },
];

function loadAllowlist() {
  const f = path.join(ROOT, '.privacy-allowlist');
  if (!existsSync(f)) return [];
  return readFileSync(f, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'))
    .map((l) => new RegExp(`^(?:${l})$`, 'i'));
}

/** 掃描一段文字，回傳發現的問題 */
export function scanText(text, file = '(text)', allow = loadAllowlist()) {
  const findings = [];
  const lines = text.split('\n');
  lines.forEach((line, i) => {
    if (line.length > 4000) return; // 跳過壓縮過的長行（例如 base64）
    for (const rule of RULES) {
      rule.re.lastIndex = 0;
      let m;
      while ((m = rule.re.exec(line))) {
        const hit = m[rule.pick].trim();
        if (rule.check && !rule.check(hit, line)) continue;
        if (allow.some((a) => a.test(hit))) continue;
        findings.push({ file, line: i + 1, rule: rule.name, hit: mask(hit) });
      }
    }
  });
  return findings;
}

function mask(s) {
  if (s.length <= 4) return s;
  return s.slice(0, 2) + '*'.repeat(Math.max(s.length - 4, 1)) + s.slice(-2);
}

export function checkPath(rel) {
  return FORBIDDEN_PATHS.filter((p) => p.re.test(rel)).map((p) => ({ file: rel, line: 0, rule: '禁止進版控的路徑', hit: p.why }));
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
}

function main() {
  const args = process.argv.slice(2);
  const staged = args.includes('--staged');
  const explicit = args.filter((a) => !a.startsWith('--'));
  const allow = loadAllowlist();
  let files;
  if (explicit.length) files = explicit.map((f) => path.relative(ROOT, path.resolve(f)));
  else if (staged) files = git(['diff', '--cached', '--name-only', '--diff-filter=ACMR', '-z']).split('\0').filter(Boolean);
  else files = git(['ls-files', '-co', '--exclude-standard', '-z']).split('\0').filter(Boolean);

  const findings = [];
  for (const rel of files) {
    if (!explicit.length) findings.push(...checkPath(rel));
    if (BINARY_EXT.has(path.extname(rel).toLowerCase()) || SKIP_FILES.has(path.basename(rel))) continue;
    let text;
    try {
      text = staged && !explicit.length ? git(['show', `:${rel}`]) : readFileSync(path.join(ROOT, rel), 'utf8');
    } catch {
      continue;
    }
    if (text.slice(0, 400).includes(FIXTURE_MARK) && rel.startsWith('tests/')) continue;
    findings.push(...scanText(text, rel, allow));
  }

  if (findings.length === 0) {
    console.log(`✔ 隱私掃描通過（${files.length} 個檔案）`);
    return 0;
  }
  console.error(`✘ 隱私掃描發現 ${findings.length} 個疑似個資，已中止：`);
  for (const f of findings) console.error(`  ${f.file}${f.line ? `:${f.line}` : ''}  ${f.rule}  ${f.hit}`);
  console.error('\n處理方式：');
  console.error('  1. 真實資料請移到 trips/<旅行>/ 或 private/secrets.json（皆不進版控）。');
  console.error('  2. 若確定是虛構或公開資料，可把該字串的正規表達式加進 .privacy-allowlist。');
  return 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) process.exit(main());
