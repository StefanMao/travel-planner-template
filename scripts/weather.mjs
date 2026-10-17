#!/usr/bin/env node
// 出發前天氣檢查（Open-Meteo，免 API Key）。只讀取、列出建議，不會修改任何檔案。
// 用法：node scripts/weather.mjs <旅行> [--today YYYY-MM-DD] [--json]
//   · 出發日在 16 天內：抓每日預報（7 天內較可靠，8–16 天僅供參考）
//   · 更久以後：以過去 5 年同期的實測資料估算「氣候概況」，並明確標示「非預報」
import { parseArgs } from 'node:util';
import path from 'node:path';
import { resolveTripDir } from './lib/paths.mjs';
import { readJson, tripDates } from './lib/validate.mjs';

const pad = (n) => String(n).padStart(2, '0');
const localDate = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const addDays = (s, n) => {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const diff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
const nameOf = (t) => (typeof t === 'string' ? t : t.zh || t.local);

async function getJson(url) {
  const res = await fetch(url, { headers: { 'user-agent': 'travel-planner-template' } });
  if (!res.ok) throw new Error(`Open-Meteo 回應 HTTP ${res.status}`);
  return res.json();
}

async function locate(city) {
  if (typeof city.lat === 'number' && typeof city.lon === 'number') return { lat: city.lat, lon: city.lon };
  // Open-Meteo 地名搜尋不支援中日文，依序嘗試：讀音（羅馬拼音）、城市 id、原文
  const n = city.name;
  const names = [typeof n === 'object' ? n.reading : null, city.id, typeof n === 'string' ? n : n.local].filter(Boolean);
  for (const name of names) {
    const r = await getJson(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=1`);
    if (r.results?.length) return { lat: r.results[0].latitude, lon: r.results[0].longitude, guessed: name };
  }
  return null;
}

async function forecast(loc, dates, tz) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${loc.lat}&longitude=${loc.lon}&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max,precipitation_sum,uv_index_max&timezone=${encodeURIComponent(tz || 'auto')}&forecast_days=16`;
  const r = await getJson(url);
  const out = [];
  r.daily.time.forEach((t, i) => {
    if (!dates.includes(t)) return;
    out.push({ date: t, max: r.daily.temperature_2m_max[i], min: r.daily.temperature_2m_min[i], rainProb: r.daily.precipitation_probability_max[i], rain: r.daily.precipitation_sum[i], uv: r.daily.uv_index_max[i] });
  });
  return out;
}

async function climate(loc, start, end, today, tz) {
  const years = [1, 2, 3, 4, 5];
  const rows = [];
  for (const y of years) {
    const shift = (s) => `${Number(s.slice(0, 4)) - y - (Number(start.slice(0, 4)) - Number(today.slice(0, 4)))}${s.slice(4)}`;
    let s = shift(start);
    let e = shift(end);
    if (s.endsWith('02-29')) s = s.replace('02-29', '02-28');
    if (e.endsWith('02-29')) e = e.replace('02-29', '02-28');
    if (e >= today) continue;
    const r = await getJson(`https://archive-api.open-meteo.com/v1/archive?latitude=${loc.lat}&longitude=${loc.lon}&start_date=${s}&end_date=${e}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=${encodeURIComponent(tz || 'auto')}`);
    r.daily.time.forEach((t, i) => rows.push({ max: r.daily.temperature_2m_max[i], min: r.daily.temperature_2m_min[i], rain: r.daily.precipitation_sum[i] }));
  }
  const valid = rows.filter((x) => x.max != null && x.min != null);
  if (!valid.length) return null;
  const avg = (k) => Math.round((valid.reduce((a, b) => a + b[k], 0) / valid.length) * 10) / 10;
  return { years: years.length, avgMax: avg('max'), avgMin: avg('min'), rainyRatio: Math.round((valid.filter((x) => (x.rain ?? 0) >= 1).length / valid.length) * 100) };
}

function suggest(stats) {
  const s = [];
  const { maxHigh, minLow, rainy, uv } = stats;
  if (rainy) s.push({ text: '準備輕便折疊傘或雨衣', note: rainy });
  if (minLow != null && minLow <= 5) s.push({ text: '帶保暖外套、手套與圍巾', note: `最低溫約 ${minLow}°C` });
  else if (minLow != null && minLow <= 12) s.push({ text: '帶一件保暖外套，早晚溫差大', note: `最低溫約 ${minLow}°C` });
  if (maxHigh != null && maxHigh >= 28) s.push({ text: '防曬用品、帽子與隨身水壺', note: `最高溫約 ${maxHigh}°C` });
  if (uv != null && uv >= 6 && !(maxHigh >= 28)) s.push({ text: '防曬乳與太陽眼鏡', note: `紫外線指數最高約 ${uv}` });
  return s;
}

async function main() {
  const { values: v, positionals: p } = parseArgs({ allowPositionals: true, options: { today: { type: 'string' }, json: { type: 'boolean', default: false } } });
  const dir = resolveTripDir(p[0]);
  const data = readJson(path.join(dir, 'trip.json'));
  const today = v.today ?? localDate();
  const t = data.trip;
  const dates = tripDates(t);
  const daysToGo = diff(today, t.startDate);
  if (today > t.endDate) {
    console.log('旅程已結束，不需要天氣檢查。');
    return;
  }
  const cities = new Map((data.cities ?? []).map((c) => [c.id, c]));
  const cityDates = new Map();
  for (const d of data.days ?? []) if (d.cityId && cities.has(d.cityId)) {
    if (!cityDates.has(d.cityId)) cityDates.set(d.cityId, []);
    cityDates.get(d.cityId).push(d.date);
  }
  if (!cityDates.size && cities.size) cityDates.set([...cities.keys()][0], dates);
  if (!cityDates.size) throw new Error('trip.json 還沒有城市資料（cities），無法查詢天氣');

  const report = { mode: daysToGo <= 15 ? 'forecast' : 'climate', today, daysToGo, source: 'Open-Meteo（https://open-meteo.com/）', checkedAt: today, cities: [], suggestions: [] };
  let maxHigh = null;
  let minLow = null;
  let uvMax = null;
  const rainyNotes = [];
  for (const [cityId, ds] of cityDates) {
    const city = cities.get(cityId);
    const loc = await locate(city);
    if (!loc) {
      report.cities.push({ city: nameOf(city.name), error: '找不到座標，請在 cities 補上 lat / lon' });
      continue;
    }
    if (report.mode === 'forecast') {
      const rows = await forecast(loc, ds, city.timezone);
      for (const r of rows) {
        r.reliability = diff(today, r.date) <= 7 ? '預報' : '預報（8 天以上，僅供參考）';
        maxHigh = Math.max(maxHigh ?? -99, r.max);
        minLow = Math.min(minLow ?? 99, r.min);
        uvMax = Math.max(uvMax ?? 0, r.uv ?? 0);
        if ((r.rainProb ?? 0) >= 50 || (r.rain ?? 0) >= 1) rainyNotes.push(`${r.date} 降雨機率 ${r.rainProb ?? '?'}%`);
      }
      const missing = ds.filter((d) => !rows.some((r) => r.date === d));
      report.cities.push({ city: nameOf(city.name), days: rows, beyondRange: missing });
    } else {
      const c = await climate(loc, ds[0], ds[ds.length - 1], today, city.timezone);
      if (c) {
        maxHigh = Math.max(maxHigh ?? -99, c.avgMax);
        minLow = Math.min(minLow ?? 99, c.avgMin);
        if (c.rainyRatio >= 30) rainyNotes.push(`過去同期約 ${c.rainyRatio}% 的日子有雨`);
      }
      report.cities.push({ city: nameOf(city.name), climate: c, label: '氣候概況（非預報）' });
    }
  }
  report.suggestions = suggest({ maxHigh, minLow, uv: report.mode === 'forecast' ? uvMax : null, rainy: rainyNotes.join('；') }).map((s, i) => ({ id: `todo-weather-${i + 1}`, text: s.text, group: '天氣', tag: 'weather', note: s.note }));

  if (v.json) {
    console.log(JSON.stringify(report, null, 2));
    return;
  }
  console.log(`\n☂ ${t.title} 天氣檢查（${today}，距出發 ${daysToGo} 天）`);
  console.log(report.mode === 'forecast' ? '模式：每日預報（7 天內較可靠）' : '模式：氣候概況（非預報）——出發日超過預報可信範圍，以下為過去 5 年同期平均');
  for (const c of report.cities) {
    console.log(`\n【${c.city}】`);
    if (c.error) console.log(`  ⚠ ${c.error}`);
    for (const d of c.days ?? []) console.log(`  ${d.date}  ${d.min}–${d.max}°C  降雨機率 ${d.rainProb ?? '?'}%  ${d.reliability}`);
    if (c.beyondRange?.length) console.log(`  （${c.beyondRange.join('、')} 超出預報範圍）`);
    if (c.climate) console.log(`  平均 ${c.climate.avgMin}–${c.climate.avgMax}°C，約 ${c.climate.rainyRatio}% 的日子有雨（非預報）`);
  }
  console.log('\n建議加入的待辦（尚未寫入，請先跟使用者確認）：');
  if (!report.suggestions.length) console.log('  （沒有特別需要準備的）');
  for (const s of report.suggestions) console.log(`  · ${s.text}（${s.note}）`);
  console.log(`\n資料來源：${report.source}，查詢日期 ${today}`);
}

main().catch((err) => {
  console.error(`✘ 天氣檢查失敗：${err.message}。可改用網路搜尋取得天氣資訊，並標示來源與查詢日期。`);
  process.exit(1);
});
