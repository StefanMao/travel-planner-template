// 輕量 JSON Schema 驗證器（只實作本專案用到的關鍵字）＋語意檢查。
// 錯誤訊息一律為繁體中文，並指出是哪一天、哪個項目、哪個欄位。
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const SCHEMAS = {
  trip: JSON.parse(readFileSync(path.join(ROOT, 'schema/trip.schema.json'), 'utf8')),
  secrets: JSON.parse(readFileSync(path.join(ROOT, 'schema/secrets.schema.json'), 'utf8')),
  theme: JSON.parse(readFileSync(path.join(ROOT, 'schema/theme.schema.json'), 'utf8')),
};

const FIELD_LABELS = {
  trip: '旅程基本資料', id: 'id', title: '標題', subtitle: '副標題', startDate: '出發日期', endDate: '回程日期',
  travelers: '同行者', style: '旅遊風格', coverImage: '封面圖', theme: '配色主題', backCoverNote: '封底文字',
  countries: '國家', cities: '城市', name: '名稱', countryId: '所屬國家 id', cityId: '所在城市 id',
  timezone: '時區', utcOffset: '時差', lat: '緯度', lon: '經度', currency: '貨幣', code: '代碼', rate: '匯率',
  rateSource: '匯率來源', voltage: '電壓', plugTypes: '插座類型', language: '語言', emergency: '緊急電話', number: '號碼',
  overview: '旅程總覽', summary: '簡述', weather: '天氣', weatherSource: '天氣來源', notes: '備註',
  flights: '航班', airline: '航空公司', flightNo: '班次', from: '出發地', to: '目的地', airport: '機場',
  terminal: '航廈', date: '日期', time: '時間', lodgings: '住宿', address: '地址', phone: '電話',
  checkIn: '入住', checkOut: '退房', url: '網址', mapQuery: '地圖搜尋字串', image: '圖片', src: '圖檔',
  alt: '替代文字', caption: '圖說', status: '狀態', source: '來源', label: '名稱', accessedAt: '查詢日期',
  kind: '類型', transport: '交通', details: '詳細資訊', volatile: '易變動標記', days: '每日行程', theme_day: '主題',
  lodgingId: '住宿 id', stops: '停靠點', type: '類型', next: '到下一站的交通', mode: '方式', duration: '所需時間',
  cost: '費用', note: '備註', hours: '營業時間', reservation: '訂位資訊', booked: '是否已訂位', dishes: '推薦菜色',
  backup: '備案', rainPlan: '雨天備案', essay: '文化短文', body: '內文', sources: '延伸閱讀來源',
  checklists: '清單', todo: '行前待辦', packing: '行李清單', text: '內容', group: '分組', due: '期限',
  done: '已完成', tag: '標籤', foodPicks: '美食口袋名單', dishes_: '菜色', shopping: '購物清單', item: '品項',
  where: '地點', forWhom: '送給誰', contacts: '聯絡資訊', phrases: '實用語句', zh: '中文', local: '當地原文',
  reading: '讀音', budget: '預算', items: '項目', category: '類別', estimate: '預估', actual: '實際',
  journal: '旅後筆記', openItems: '未決事項', section: '關聯章節', createdAt: '建立日期', resolvedAt: '關閉日期',
  resolution: '處理結果', meta: '中繼資料', updatedAt: '更新日期', schemaVersion: '資料格式版本',
  confirmations: '確認碼',
};

function itemName(node) {
  if (!node || typeof node !== 'object') return '';
  const n = node.name ?? node.title ?? node.text ?? node.label ?? node.item ?? node.flightNo ?? node.zh ?? node.category;
  if (typeof n === 'string') return n;
  if (n && typeof n === 'object') return n.zh || n.local || '';
  return '';
}

/** 把資料路徑轉成人看得懂的中文位置描述 */
export function describePath(data, segs) {
  const parts = [];
  let node = data;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const parentKey = segs[i - 1];
    if (typeof s === 'number') {
      const child = node?.[s];
      if (parentKey === 'days') {
        parts.push(`第 ${s + 1} 天${child?.date ? `（${child.date}）` : ''}`);
      } else if (parentKey === 'stops') {
        const nm = itemName(child);
        parts.push(`第 ${s + 1} 個停靠點${nm ? `「${nm}」` : ''}`);
      } else {
        const nm = itemName(child);
        parts.push(`第 ${s + 1} 筆${nm ? `「${nm}」` : ''}`);
      }
    } else {
      const label = s === 'theme' && segs[i - 2] === 'days' ? '主題' : (FIELD_LABELS[s] ?? s);
      parts.push(label);
    }
    node = node?.[s];
  }
  return parts.length ? parts.join(' › ') : '（整份檔案）';
}

function typeOf(v) {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'array';
  if (Number.isInteger(v)) return 'integer';
  return typeof v;
}
const TYPE_ZH = { object: '物件 {…}', array: '陣列 […]', string: '文字', number: '數字', integer: '整數', boolean: 'true / false', null: 'null' };

function isValidDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function resolveRef(root, ref) {
  if (!ref.startsWith('#/')) throw new Error(`不支援的 $ref：${ref}`);
  return ref.slice(2).split('/').reduce((n, k) => n[k], root);
}

function check(root, schema, value, segs, errors) {
  if (schema.$ref) {
    const target = resolveRef(root, schema.$ref);
    check(root, target, value, segs, errors);
  }
  if ('const' in schema && value !== schema.const) {
    errors.push({ segs, msg: `必須是 ${JSON.stringify(schema.const)}` });
    return;
  }
  if (schema.enum && !schema.enum.includes(value)) {
    errors.push({ segs, msg: `值「${value}」不在允許的選項內，可用：${schema.enum.join('、')}` });
    return;
  }
  if (schema.oneOf) {
    const results = schema.oneOf.map((s) => {
      const errs = [];
      check(root, s, value, segs, errs);
      return errs;
    });
    const ok = results.filter((r) => r.length === 0).length;
    if (ok !== 1) {
      // 回報最接近的分支（錯誤最少者）
      const best = results.reduce((a, b) => (b.length < a.length ? b : a));
      if (best.length) errors.push(...best);
      else errors.push({ segs, msg: '格式不符' });
    }
    return;
  }
  if (schema.type) {
    const t = typeOf(value);
    const want = schema.type;
    const ok = want === t || (want === 'number' && t === 'integer');
    if (!ok) {
      errors.push({ segs, msg: `應為${TYPE_ZH[want] ?? want}，目前是${TYPE_ZH[t] ?? t}` });
      return;
    }
  }
  if (typeof value === 'string') {
    if (schema.minLength && value.length < schema.minLength) errors.push({ segs, msg: '不可為空白' });
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) {
      errors.push({ segs, msg: `格式不符：「${value}」${schema.description ? `，應為 ${schema.description}` : ''}` });
    }
    if (schema.format === 'date' && !isValidDate(value)) errors.push({ segs, msg: `日期格式錯誤：「${value}」，應為 YYYY-MM-DD 且為真實存在的日期` });
    if (schema.format === 'uri' && !/^(https?:|mailto:|tel:)/.test(value)) errors.push({ segs, msg: `網址應以 http:// 或 https:// 開頭：「${value}」` });
  }
  if (typeof value === 'number') {
    if ('minimum' in schema && value < schema.minimum) errors.push({ segs, msg: `不可小於 ${schema.minimum}` });
    if ('maximum' in schema && value > schema.maximum) errors.push({ segs, msg: `不可大於 ${schema.maximum}` });
  }
  if (Array.isArray(value)) {
    if (schema.minItems && value.length < schema.minItems) errors.push({ segs, msg: `至少需要 ${schema.minItems} 筆` });
    if (schema.items) value.forEach((v, i) => check(root, schema.items, v, [...segs, i], errors));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) {
      if (!(key in value)) errors.push({ segs: [...segs, key], msg: '缺少必填欄位' });
    }
    for (const [key, v] of Object.entries(value)) {
      if (schema.properties?.[key]) check(root, schema.properties[key], v, [...segs, key], errors);
      else if (schema.additionalProperties === false) errors.push({ segs: [...segs, key], msg: `不認得的欄位「${key}」（可能是拼字錯誤）` });
      else if (typeof schema.additionalProperties === 'object') check(root, schema.additionalProperties, v, [...segs, key], errors);
    }
  }
}

function addDays(dateStr, n) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function tripDates(trip) {
  const out = [];
  if (!isValidDate(trip?.startDate ?? '') || !isValidDate(trip?.endDate ?? '')) return out;
  for (let d = trip.startDate; d <= trip.endDate && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out;
}

function semanticChecks(data, errors, warnings) {
  const t = data.trip ?? {};
  if (t.startDate && t.endDate && t.startDate > t.endDate) {
    errors.push({ segs: ['trip', 'endDate'], msg: `回程日期（${t.endDate}）早於出發日期（${t.startDate}）` });
  }
  // 全域 id 不可重複（私密檔以 id 關聯，必須唯一）
  const seen = new Map();
  const walk = (node, segs) => {
    if (Array.isArray(node)) node.forEach((v, i) => walk(v, [...segs, i]));
    else if (node && typeof node === 'object') {
      if (typeof node.id === 'string' && segs.length > 1) {
        if (seen.has(node.id)) {
          errors.push({ segs: [...segs, 'id'], msg: `id「${node.id}」重複，已用於 ${describePath(data, seen.get(node.id))}` });
        } else seen.set(node.id, segs);
      }
      for (const [k, v] of Object.entries(node)) walk(v, [...segs, k]);
    }
  };
  walk(data, []);

  const ids = (arr) => new Set((arr ?? []).map((x) => x.id));
  const countryIds = ids(data.countries);
  const cityIds = ids(data.cities);
  const lodgingIds = ids(data.lodgings);
  (data.cities ?? []).forEach((c, i) => {
    if (c.countryId && !countryIds.has(c.countryId)) errors.push({ segs: ['cities', i, 'countryId'], msg: `找不到國家 id「${c.countryId}」，請先在 countries 中新增` });
  });
  const cityRef = (val, segs) => {
    if (val && !cityIds.has(val)) errors.push({ segs, msg: `找不到城市 id「${val}」，請先在 cities 中新增` });
  };
  (data.lodgings ?? []).forEach((l, i) => {
    cityRef(l.cityId, ['lodgings', i, 'cityId']);
    if (l.checkIn?.date && l.checkOut?.date && l.checkIn.date >= l.checkOut.date) {
      errors.push({ segs: ['lodgings', i, 'checkOut'], msg: `退房日期（${l.checkOut.date}）必須晚於入住日期（${l.checkIn.date}）` });
    }
  });
  (data.foodPicks ?? []).forEach((f, i) => cityRef(f.cityId, ['foodPicks', i, 'cityId']));

  const range = new Set(tripDates(t));
  const dayDates = new Set();
  let prev = '';
  (data.days ?? []).forEach((d, i) => {
    cityRef(d.cityId, ['days', i, 'cityId']);
    if (d.lodgingId && !lodgingIds.has(d.lodgingId)) errors.push({ segs: ['days', i, 'lodgingId'], msg: `找不到住宿 id「${d.lodgingId}」，請先在 lodgings 中新增` });
    if (d.date && range.size && !range.has(d.date)) errors.push({ segs: ['days', i, 'date'], msg: `日期 ${d.date} 不在旅程期間（${t.startDate} ～ ${t.endDate}）內` });
    if (dayDates.has(d.date)) errors.push({ segs: ['days', i, 'date'], msg: `日期 ${d.date} 重複出現` });
    if (prev && d.date < prev) errors.push({ segs: ['days', i, 'date'], msg: `每日行程需依日期排序（${d.date} 排在 ${prev} 之後）` });
    dayDates.add(d.date);
    prev = d.date || prev;
    const times = (d.stops ?? []).map((s) => s.time?.slice(0, 5)).filter(Boolean);
    for (let k = 1; k < times.length; k++) {
      if (times[k] < times[k - 1]) {
        warnings.push(`${describePath(data, ['days', i])}：停靠點時間沒有依序排列（${times[k - 1]} → ${times[k]}），HTML 會照資料順序顯示`);
        break;
      }
    }
  });
  if ((data.days ?? []).length) {
    const missing = [...range].filter((x) => !dayDates.has(x));
    if (missing.length) warnings.push(`以下日期尚無每日行程：${missing.join('、')}`);
  }
}

/**
 * 驗證 trip.json。回傳 { ok, errors: string[], warnings: string[] }
 */
export function validateTrip(data) {
  const raw = [];
  const warnings = [];
  check(SCHEMAS.trip, SCHEMAS.trip, data, [], raw);
  if (raw.length === 0) semanticChecks(data, raw, warnings);
  const errors = raw.map((e) => `${describePath(data, e.segs)}：${e.msg}`);
  return { ok: errors.length === 0, errors: [...new Set(errors)], warnings };
}

/** 驗證色系檔（themes/<代號>.json） */
export function validateThemeFile(data, name = '') {
  const raw = [];
  check(SCHEMAS.theme, SCHEMAS.theme, data, [], raw);
  const prefix = name ? `themes/${name}.json › ` : '';
  return raw.map((e) => `${prefix}${e.segs.join(' › ') || '（整份檔案）'}：${e.msg}`);
}

export function validateSecrets(data, trip) {
  const raw = [];
  check(SCHEMAS.secrets, SCHEMAS.secrets, data, [], raw);
  const errors = raw.map((e) => `private/secrets.json › ${e.segs.join(' › ') || '（整份檔案）'}：${e.msg}`);
  const warnings = [];
  if (trip && data?.confirmations) {
    const all = new Set();
    JSON.stringify(trip, (k, v) => {
      if (k === 'id' && typeof v === 'string') all.add(v);
      return v;
    });
    for (const id of Object.keys(data.confirmations)) {
      if (!all.has(id)) warnings.push(`private/secrets.json 中的「${id}」在 trip.json 找不到對應項目`);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

/** 讀取 JSON，語法錯誤時給出中文行列位置 */
export function readJson(file) {
  const src = readFileSync(file, 'utf8');
  try {
    return JSON.parse(src);
  } catch (err) {
    const m = /position (\d+)/.exec(err.message);
    let where = '';
    if (m) {
      const pos = Number(m[1]);
      const before = src.slice(0, pos);
      const line = before.split('\n').length;
      const col = pos - before.lastIndexOf('\n');
      where = `（第 ${line} 行第 ${col} 字附近）`;
    }
    const e = new Error(`${path.basename(file)} 不是合法的 JSON${where}。常見原因：多了或少了逗號、引號沒有成對。`);
    e.code = 'BAD_JSON';
    throw e;
  }
}
