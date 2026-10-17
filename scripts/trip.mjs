#!/usr/bin/env node
// 旅行管理工具：plan-trip Skill 透過這支腳本完成新建、查看進度、安全更新（備份＋changelog＋rebuild）與寫入私密資料。
//
//   node scripts/trip.mjs list
//   node scripts/trip.mjs new <slug> --title 標題 --start YYYY-MM-DD --end YYYY-MM-DD [其他選項]
//   node scripts/trip.mjs status <旅行> [--json] [--today YYYY-MM-DD]
//   node scripts/trip.mjs update <旅行> --from 新的trip.json --summary "這次改了什麼" [--no-build]
//   node scripts/trip.mjs backup <旅行>
//   node scripts/trip.mjs secret <旅行> <項目id> --code 確認碼 [--label 訂位代號] [--source 來源]
import { parseArgs } from 'node:util';
import { existsSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, appendFileSync } from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ROOT, TRIPS_DIR, resolveTripDir, listTrips, rel } from './lib/paths.mjs';
import { readJson, validateTrip, validateSecrets, tripDates } from './lib/validate.mjs';
import { build, printReport, BuildError } from './lib/build.mjs';
import { loadTheme, DEFAULT_THEME } from './lib/themes.mjs';

const pad = (n) => String(n).padStart(2, '0');
function localDate(d = new Date()) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function stamp(d = new Date()) {
  return `${localDate(d)}T${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}
const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const writeJson = (file, data) => writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`);
const nameOf = (t) => (t == null ? '' : typeof t === 'string' ? t : t.zh || t.local);

// ── 隱私：確認路徑被 .gitignore 涵蓋 ─────────────────────
export function isGitIgnored(p) {
  try {
    execFileSync('git', ['check-ignore', '-q', '--no-index', p], { cwd: ROOT, stdio: 'ignore' });
    return true;
  } catch (err) {
    if (err.status === 1) return false;
    return null; // 不是 git repo 或 git 不可用
  }
}
function ensureIgnored(p) {
  const r = isGitIgnored(p);
  if (r === false) {
    throw new Error(`安全檢查失敗：${rel(p)} 沒有被 .gitignore 排除。請先在 .gitignore 補上規則（例如 /trips/、**/private/）再寫入。`);
  }
  if (r === null) console.warn(`⚠ 無法用 git 確認 ${rel(p)} 是否被忽略（可能不是 git repo），請自行確認 .gitignore。`);
}

// ── 備份與 changelog ───────────────────────────────────
export function backup(dir, now = new Date()) {
  const hist = path.join(dir, 'history');
  mkdirSync(hist, { recursive: true });
  let file = path.join(hist, `trip-${stamp(now)}.json`);
  for (let i = 2; existsSync(file); i++) file = path.join(hist, `trip-${stamp(now)}-${i}.json`);
  copyFileSync(path.join(dir, 'trip.json'), file);
  return file;
}

function appendChangelog(dir, summary, changes, now = new Date()) {
  const file = path.join(dir, 'CHANGELOG.md');
  if (!existsSync(file)) writeFileSync(file, '# 變更紀錄\n\n此檔記錄每次更新手冊的內容，最新的在最下方。\n');
  const time = `${localDate(now)} ${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const lines = [`\n## ${time} · ${summary}\n`];
  if (changes.length) for (const c of changes) lines.push(`- ${c}`);
  else lines.push('- （資料內容沒有差異）');
  appendFileSync(file, `${lines.join('\n')}\n`);
  return file;
}

const SECTION_LABEL = {
  trip: '旅程基本資料', countries: '國家', cities: '城市', overview: '旅程總覽', flights: '航班', lodgings: '住宿', transport: '交通',
  days: '每日行程', checklists: '清單', foodPicks: '美食口袋名單', shopping: '購物清單', contacts: '聯絡資訊', phrases: '實用語句',
  budget: '預算', journal: '旅後筆記', openItems: '未決事項', meta: '中繼資料',
};

/** 比較新舊資料，產生人看得懂的變更清單 */
export function diffTrips(a, b) {
  const out = [];
  const same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const byId = (arr) => new Map((arr ?? []).filter((x) => x && x.id).map((x) => [x.id, x]));
  const listDiff = (label, oldArr, newArr, nm = (x) => nameOf(x.name ?? x.title ?? x.text ?? x.label ?? x.item ?? x.flightNo ?? x.zh) || x.id) => {
    const o = byId(oldArr);
    const n = byId(newArr);
    for (const [id, v] of n) if (!o.has(id)) out.push(`${label}：新增「${nm(v)}」`);
    for (const [id, v] of o) if (!n.has(id)) out.push(`${label}：移除「${nm(v)}」`);
    for (const [id, v] of n) if (o.has(id) && !same(o.get(id), v)) out.push(`${label}：修改「${nm(v)}」`);
  };
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === '$schema' || same(a[key], b[key])) continue;
    const label = SECTION_LABEL[key] ?? key;
    if (key === 'days') {
      const od = new Map((a.days ?? []).map((d) => [d.date, d]));
      const nd = new Map((b.days ?? []).map((d) => [d.date, d]));
      for (const [date, d] of nd) {
        const prev = od.get(date);
        if (!prev) {
          out.push(`每日行程：新增 ${date}`);
          continue;
        }
        if (same(prev, d)) continue;
        const before = out.length;
        listDiff(`每日行程 ${date} 停靠點`, prev.stops, d.stops);
        for (const f of ['theme', 'summary', 'cityId', 'lodgingId', 'weather', 'rainPlan', 'essay']) {
          if (!same(prev[f], d[f])) out.push(`每日行程 ${date}：${{ theme: '主題', summary: '簡述', cityId: '城市', lodgingId: '住宿', weather: '天氣', rainPlan: '雨天備案', essay: '文化短文' }[f]}${prev[f] === undefined ? '新增' : d[f] === undefined ? '移除' : '修改'}`);
        }
        if (out.length === before) out.push(`每日行程 ${date}：修改`);
      }
      for (const date of od.keys()) if (!nd.has(date)) out.push(`每日行程：移除 ${date}`);
    } else if (key === 'openItems') {
      const o = byId(a.openItems);
      for (const it of b.openItems ?? []) {
        const prev = o.get(it.id);
        if (!prev) out.push(`未決事項：新增「${it.text}」`);
        else if (prev.status !== it.status) out.push(`未決事項：「${it.text}」${{ open: '重新開啟', resolved: '已解決', dropped: '不處理' }[it.status]}${it.resolution ? `（${it.resolution}）` : ''}`);
        else if (!same(prev, it)) out.push(`未決事項：修改「${it.text}」`);
      }
      for (const [id, v] of o) if (!(b.openItems ?? []).some((x) => x.id === id)) out.push(`未決事項：移除「${v.text}」`);
    } else if (key === 'checklists') {
      listDiff('行前待辦', a.checklists?.todo, b.checklists?.todo);
      listDiff('行李清單', a.checklists?.packing, b.checklists?.packing);
    } else if (Array.isArray(a[key]) || Array.isArray(b[key])) {
      const before = out.length;
      listDiff(label, a[key], b[key]);
      if (out.length === before) out.push(`${label}：調整順序或內容`);
    } else if (key !== 'meta') {
      out.push(`${label}：修改`);
    }
  }
  return out;
}

// ── 完成度與未決事項 ───────────────────────────────────
export function tripStatus(data, today = localDate()) {
  const t = data.trip;
  const dates = tripDates(t);
  const days = new Map((data.days ?? []).map((d) => [d.date, d]));
  const gaps = [];
  const sections = [
    ['旅程總覽', !!(data.overview && (data.overview.summary || data.overview.weather)) || (data.countries ?? []).length > 0],
    ['國家與城市', (data.cities ?? []).length > 0],
    ['行前待辦', (data.checklists?.todo ?? []).length > 0],
    ['行李清單', (data.checklists?.packing ?? []).length > 0],
    ['機票與航班', (data.flights ?? []).length > 0],
    ['住宿', (data.lodgings ?? []).length > 0],
    ['交通', (data.transport ?? []).length > 0],
    ['美食口袋名單', (data.foodPicks ?? []).length > 0],
    ['購物清單', (data.shopping ?? []).length > 0],
    ['聯絡與緊急資訊', (data.contacts ?? []).length > 0 || (data.countries ?? []).some((c) => (c.emergency ?? []).length)],
    ['實用語句', (data.phrases ?? []).length > 0],
    ['預算', (data.budget?.items ?? []).length > 0],
  ];
  for (const [name, ok] of sections) if (!ok) gaps.push(`${name}：尚無資料`);

  const dayRows = dates.map((date, i) => {
    const d = days.get(date);
    const stops = d?.stops ?? [];
    const row = {
      n: i + 1,
      date,
      theme: d?.theme ?? '',
      stops: stops.length,
      tentative: stops.filter((s) => s.status === 'tentative').length,
      candidate: stops.filter((s) => s.status === 'candidate').length,
      essay: !!d?.essay,
      lodging: !!d?.lodgingId,
    };
    if (!d) gaps.push(`Day ${i + 1}（${date}）：還沒有這一天的資料`);
    else {
      if (!stops.length) gaps.push(`Day ${i + 1}（${date}）：尚未安排行程`);
      if (!d.essay && stops.length) gaps.push(`Day ${i + 1}（${date}）：尚無文化短文`);
    }
    return row;
  });

  // 每一晚是否都有住宿（最後一天不需要）
  const nights = dates.slice(0, -1);
  const covered = new Set();
  for (const l of data.lodgings ?? []) {
    if (!l.checkIn?.date || !l.checkOut?.date) continue;
    for (const d of nights) if (d >= l.checkIn.date && d < l.checkOut.date) covered.add(d);
  }
  const noLodging = nights.filter((d) => !covered.has(d));
  if ((data.lodgings ?? []).length && noLodging.length) gaps.push(`以下夜晚沒有對應的住宿：${noLodging.join('、')}`);
  else if (!(data.lodgings ?? []).length && nights.length) gaps.push(`共 ${nights.length} 晚尚未安排住宿`);

  const notConfirmed = [];
  const scan = (label, arr) => (arr ?? []).forEach((x) => x.status && x.status !== 'confirmed' && notConfirmed.push(`${label}「${nameOf(x.name ?? x.title ?? x.flightNo)}」${x.status === 'tentative' ? '待確認' : '候選'}`));
  scan('航班', data.flights);
  scan('住宿', data.lodgings);
  scan('交通', data.transport);
  (data.days ?? []).forEach((d) => scan(`${d.date}`, d.stops));

  const open = (data.openItems ?? []).filter((o) => o.status === 'open');
  const daysToGo = daysBetween(today, t.startDate);
  const phase = daysToGo > 0 ? 'before' : today <= t.endDate ? 'during' : 'after';
  const weatherDue = phase !== 'after' && daysToGo <= 14;
  const total = sections.length + dates.length;
  const done = sections.filter(([, ok]) => ok).length + dayRows.filter((r) => r.stops > 0).length;
  return { title: t.title, id: t.id, startDate: t.startDate, endDate: t.endDate, today, daysToGo, phase, weatherDue, percent: total ? Math.round((done / total) * 100) : 0, dayRows, gaps, notConfirmed, open, updatedAt: data.meta?.updatedAt };
}

function printStatus(s, dir) {
  console.log(`\n📒 ${s.title}（${s.startDate} ～ ${s.endDate}）  ${rel(dir)}`);
  if (s.phase === 'before') console.log(`   距離出發還有 ${s.daysToGo} 天`);
  else if (s.phase === 'during') console.log('   旅程進行中');
  else console.log('   旅程已結束，可以補上旅後筆記與實際花費');
  console.log(`   完成度約 ${s.percent}%${s.updatedAt ? `，資料更新於 ${s.updatedAt}` : ''}`);
  if (s.weatherDue) console.log('   ☂ 出發在 14 天內：建議執行天氣檢查（trip-weather-check）');

  console.log('\n【未決事項】');
  if (!s.open.length) console.log('   （目前沒有）');
  for (const o of s.open) console.log(`   · [${o.id}] ${o.text}${o.date ? `（${o.date}）` : ''}  建立於 ${o.createdAt}`);

  console.log('\n【每日行程】');
  for (const r of s.dayRows) {
    const flags = [r.tentative && `${r.tentative} 待確認`, r.candidate && `${r.candidate} 候選`, r.essay ? '有短文' : '無短文'].filter(Boolean).join('、');
    console.log(`   Day ${r.n} ${r.date} ${r.theme || '（未命名）'}：${r.stops} 個停靠點（${flags}）`);
  }
  if (s.notConfirmed.length) {
    console.log('\n【尚未定案】');
    for (const x of s.notConfirmed) console.log(`   · ${x}`);
  }
  if (s.gaps.length) {
    console.log('\n【資料缺口】');
    for (const g of s.gaps) console.log(`   · ${g}`);
  }
  console.log('');
}

// ── 新建骨架 ──────────────────────────────────────────
function slugOk(s) {
  return /^[a-z0-9][a-z0-9-]*$/.test(s);
}
function parsePairs(s) {
  return (s ?? '').split(/[,，]/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const [id, ...rest] = x.split('=');
    return { id: id.trim(), name: rest.join('=').trim() || id.trim() };
  });
}

export function createSkeleton(slug, o, now = new Date()) {
  if (!slugOk(slug)) throw new Error(`旅行代號「${slug}」只能使用小寫英文、數字與連字號，例如 2027-tokyo`);
  if (!o.title || !o.start || !o.end) throw new Error('新建旅行至少需要 --title、--start、--end');
  const dir = path.join(TRIPS_DIR, slug);
  if (existsSync(path.join(dir, 'trip.json'))) throw new Error(`旅行「${slug}」已存在：${rel(dir)}`);
  const themeId = o.theme ?? DEFAULT_THEME;
  loadTheme(themeId); // 色系不存在時直接報錯並列出可用色系
  ensureIgnored(path.join(dir, 'trip.json'));
  ensureIgnored(path.join(dir, 'private', 'secrets.json'));

  const today = localDate(now);
  const countries = parsePairs(o.country).map((c) => ({ id: c.id, name: c.name }));
  const cities = parsePairs(o.cities).map((c) => ({ id: c.id, name: c.name, countryId: countries[0]?.id ?? 'unknown' }));
  const data = {
    $schema: '../../schema/trip.schema.json',
    schemaVersion: 1,
    trip: {
      id: slug,
      title: o.title,
      ...(o.subtitle ? { subtitle: o.subtitle } : {}),
      startDate: o.start,
      endDate: o.end,
      ...(o.travelers ? { travelers: o.travelers.split(/[,，、]/).map((x) => x.trim()).filter(Boolean) } : {}),
      style: Object.fromEntries(Object.entries({ pace: o.pace, budget: o.budget, diet: o.diet, notes: o.notes }).filter(([, v]) => v)),
      theme: themeId,
    },
    countries,
    cities: countries.length ? cities : [],
    days: [],
    checklists: { todo: [], packing: [] },
    openItems: [],
    meta: { updatedAt: today },
  };
  if (!Object.keys(data.trip.style).length) delete data.trip.style;
  const dates = tripDates(data.trip);
  data.days = dates.map((date) => ({ date, ...(cities.length === 1 ? { cityId: cities[0].id } : {}), stops: [] }));
  const openItems = [];
  if (!countries.length) openItems.push('補上目的地國家與城市（時區、貨幣、電壓、緊急電話）');
  openItems.push('補上去回程航班或交通方式', '補上住宿資訊');
  data.openItems = openItems.map((text, i) => ({ id: `oi-setup-${i + 1}`, text, section: i === 0 && !countries.length ? 'overview' : i === openItems.length - 1 ? 'lodgings' : 'flights', createdAt: today, status: 'open' }));

  const result = validateTrip(data);
  if (!result.ok) throw new BuildError('建立的骨架資料不合法：', result.errors);

  for (const sub of ['images', 'private', 'history', 'dist']) mkdirSync(path.join(dir, sub), { recursive: true });
  writeJson(path.join(dir, 'trip.json'), data);
  writeFileSync(path.join(dir, 'CHANGELOG.md'), '# 變更紀錄\n\n此檔記錄每次更新手冊的內容，最新的在最下方。\n');
  appendChangelog(dir, '建立旅行骨架', [`旅程：${o.title}（${o.start} ～ ${o.end}）`, `共 ${dates.length} 天`], now);
  return dir;
}

// ── 指令 ──────────────────────────────────────────────
async function rebuild(dir) {
  const r = await build(dir, {});
  printReport(r);
  return r;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const { values: v, positionals: p } = parseArgs({
    args: rest,
    allowPositionals: true,
    options: {
      title: { type: 'string' }, subtitle: { type: 'string' }, start: { type: 'string' }, end: { type: 'string' },
      travelers: { type: 'string' }, pace: { type: 'string' }, budget: { type: 'string' }, diet: { type: 'string' }, notes: { type: 'string' },
      country: { type: 'string' }, cities: { type: 'string' }, theme: { type: 'string' },
      from: { type: 'string' }, summary: { type: 'string' }, 'no-build': { type: 'boolean', default: false },
      json: { type: 'boolean', default: false }, today: { type: 'string' },
      code: { type: 'string' }, label: { type: 'string' }, source: { type: 'string' },
    },
  });

  switch (cmd) {
    case 'list': {
      const trips = listTrips();
      if (!trips.length) {
        console.log('trips/ 裡還沒有任何旅行。可用 node scripts/trip.mjs new <代號> 建立。');
        return;
      }
      for (const name of trips) {
        try {
          const d = readJson(path.join(TRIPS_DIR, name, 'trip.json'));
          const open = (d.openItems ?? []).filter((o) => o.status === 'open').length;
          console.log(`· ${name}　${d.trip?.title ?? ''}（${d.trip?.startDate} ～ ${d.trip?.endDate}）　未決事項 ${open} 項`);
        } catch (err) {
          console.log(`· ${name}　⚠ ${err.message}`);
        }
      }
      return;
    }
    case 'new': {
      const dir = createSkeleton(p[0], v);
      console.log(`✔ 已建立 ${rel(dir)}`);
      await rebuild(dir);
      printStatus(tripStatus(readJson(path.join(dir, 'trip.json'))), dir);
      return;
    }
    case 'status': {
      const dir = resolveTripDir(p[0]);
      const data = readJson(path.join(dir, 'trip.json'));
      const s = tripStatus(data, v.today ?? localDate());
      if (v.json) console.log(JSON.stringify(s, null, 2));
      else printStatus(s, dir);
      const r = validateTrip(data);
      if (!r.ok) {
        console.log('⚠ 目前的 trip.json 有格式問題：');
        for (const e of r.errors) console.log(`   · ${e}`);
      }
      return;
    }
    case 'update': {
      const dir = resolveTripDir(p[0]);
      if (!v.from) throw new Error('請用 --from 指定修改後的 trip.json 檔案');
      if (!v.summary) throw new Error('請用 --summary 簡短說明這次改了什麼（會寫進 CHANGELOG.md）');
      const next = readJson(path.resolve(v.from));
      const r = validateTrip(next);
      if (!r.ok) throw new BuildError('新的資料驗證失敗，沒有寫入任何東西：', r.errors);
      const current = readJson(path.join(dir, 'trip.json'));
      if (next.trip.id !== current.trip.id) throw new Error(`trip.id 不一致（${current.trip.id} → ${next.trip.id}），為避免寫錯旅行，已中止`);
      next.meta = { ...(next.meta ?? {}), updatedAt: localDate() };
      const changes = diffTrips(current, next);
      const bak = backup(dir);
      writeJson(path.join(dir, 'trip.json'), next);
      appendChangelog(dir, v.summary, changes);
      console.log(`✔ 已備份舊版到 ${rel(bak)}`);
      console.log(`✔ 已更新 trip.json，並寫入 CHANGELOG.md（${changes.length} 項變更）`);
      for (const c of changes) console.log(`   · ${c}`);
      for (const w of r.warnings) console.log(`   ⚠ ${w}`);
      if (!v['no-build']) await rebuild(dir);
      printStatus(tripStatus(next), dir);
      return;
    }
    case 'backup': {
      const dir = resolveTripDir(p[0]);
      console.log(`✔ 已備份到 ${rel(backup(dir))}`);
      return;
    }
    case 'secret': {
      const dir = resolveTripDir(p[0]);
      const id = p[1];
      if (!id || !v.code) throw new Error('用法：node scripts/trip.mjs secret <旅行> <項目id> --code 確認碼 [--label 訂位代號] [--source 來源]');
      const file = path.join(dir, 'private', 'secrets.json');
      ensureIgnored(file);
      mkdirSync(path.dirname(file), { recursive: true });
      const data = existsSync(file) ? readJson(file) : { confirmations: {} };
      data.confirmations ??= {};
      data.confirmations[id] = { ...(v.label ? { label: v.label } : {}), code: v.code, ...(v.source ? { source: v.source } : {}) };
      const trip = readJson(path.join(dir, 'trip.json'));
      const r = validateSecrets(data, trip);
      if (!r.ok) throw new BuildError('私密資料格式錯誤：', r.errors);
      writeJson(file, data);
      console.log(`✔ 已寫入 ${rel(file)}（此檔不進版控；HTML 預設不顯示，需加 --show-secrets 才會顯示）`);
      for (const w of r.warnings) console.log(`   ⚠ ${w}`);
      return;
    }
    default:
      console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(1, 9).map((l) => l.replace(/^\/\/ ?/, '')).join('\n'));
      process.exitCode = cmd ? 2 : 0;
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((err) => {
    console.error(`✘ ${err.message}`);
    if (err instanceof BuildError) for (const d of err.details) console.error(`  · ${d}`);
    process.exit(1);
  });
}

