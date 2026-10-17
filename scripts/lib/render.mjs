// 把 trip.json 渲染成「橫向手冊」：一頁一張 A4 橫向（297×210mm），螢幕上翻頁閱讀、列印一頁對一頁。
// 純函式：相同輸入一定產生相同輸出（不讀取現在時間）。
// 分頁在 build 時依各版型的容量估算完成；版面是否溢出由 scripts/check-layout.mjs 驗證。
import { tripDates } from './validate.mjs';
import { icon } from './icons.mjs';

export function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const WEEK = ['日', '一', '二', '三', '四', '五', '六'];
const TYPE_LABEL = { sight: '景點', food: '餐廳', shopping: '購物', lodging: '住宿', transport: '交通' };
const STATUS_LABEL = { confirmed: '已確認', tentative: '待確認', candidate: '候選' };
const KIND_LABEL = { pass: '交通卡', ticket: '車票', airport: '機場往返', other: '其他' };

// 章節：id、標題、索引標籤短名、英文小標
const CHAPTER_META = {
  overview: ['旅程總覽', '總覽', 'OVERVIEW'],
  todo: ['行前待辦', '待辦', 'BEFORE YOU GO'],
  packing: ['行李清單', '行李', 'PACKING LIST'],
  flights: ['機票與航班', '航班', 'FLIGHTS'],
  lodgings: ['住宿總表', '住宿', 'WHERE TO STAY'],
  transport: ['交通總覽', '交通', 'GETTING AROUND'],
  days: ['每日行程', '行程', 'ITINERARY'],
  food: ['美食口袋名單', '美食', 'EAT & DRINK'],
  shopping: ['購物清單', '購物', 'SHOPPING'],
  contacts: ['聯絡與緊急資訊', '聯絡', 'CONTACTS'],
  phrases: ['實用當地語句', '語句', 'PHRASES'],
  budget: ['預算與花費', '預算', 'BUDGET'],
  journal: ['旅後筆記與回憶', '筆記', 'NOTES'],
};

// 各版型的容量（每頁幾筆）。調整後請重跑 check-layout 確認沒有溢出。
const CAP = {
  stopsPerDayPage: 6,
  dayIndexPerPage: 8,
  infoLinesPerPage: 54,
  checkLinesPerPage: 39,
  flightsPerPage: 3,
  lodgingsPerPage: 2,
  transportPerPage: 3,
  // 同一頁放 1、2、3 張卡片時，單張卡片可容納的行數上限（欄越多越窄）
  transportLinesByCols: { 1: 90, 2: 44, 3: 30 },
  foodPerPage: 6,
  shoppingPerPage: 24,
  contactsPerPage: 6,
  phrasesPerPage: 6,
  journalPerPage: 2,
};

function md(dateStr, withWeek = true) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  const s = `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`;
  return withWeek ? `${s}（${WEEK[d.getUTCDay()]}）` : s;
}
function weekday(dateStr) {
  return `星期${WEEK[new Date(`${dateStr}T00:00:00Z`).getUTCDay()]}`;
}
function shortDate(dateStr) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}/${d.getUTCDate()}`;
}
function nightsBetween(a, b) {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000);
}
const has = (v) => (Array.isArray(v) ? v.length > 0 : v !== undefined && v !== null && v !== '' && !(typeof v === 'object' && Object.keys(v).length === 0));
const chunk = (arr, n) => {
  const out = [];
  for (let i = 0; i < arr.length; i += n) out.push(arr.slice(i, i + n));
  return out;
};
/** 依「行數」估算分頁：每筆 weight(item) 行，每頁 cap 行 */
function chunkByWeight(items, weight, cap) {
  const pages = [];
  let cur = [];
  let used = 0;
  for (const it of items) {
    const w = weight(it);
    if (cur.length && used + w > cap) {
      pages.push(cur);
      cur = [];
      used = 0;
    }
    cur.push(it);
    used += w;
  }
  if (cur.length) pages.push(cur);
  return pages;
}
const lines = (s, per = 34) => (s ? Math.ceil(String(s).length / per) : 0);

function plain(text) {
  if (text == null) return '';
  if (typeof text === 'string') return text;
  return text.zh && text.zh !== text.local ? `${text.local}（${text.zh}）` : text.local;
}
function zhOf(text) {
  if (text == null) return '';
  return typeof text === 'string' ? text : text.zh || text.local;
}
function localOf(text) {
  if (text == null) return '';
  return typeof text === 'string' ? text : text.local;
}

export function createRenderer(data, opts = {}) {
  const ctx = {
    titleText: new Set(),
    images: opts.images ?? (() => null),
    secrets: opts.secrets ?? null,
  };
  const countries = new Map((data.countries ?? []).map((c) => [c.id, c]));
  const cities = new Map((data.cities ?? []).map((c) => [c.id, c]));
  const lodgings = new Map((data.lodgings ?? []).map((l) => [l.id, l]));
  const defaultLang = data.countries?.find((c) => c.langCode)?.langCode ?? '';
  const langOfCity = (cityId) => countries.get(cities.get(cityId)?.countryId)?.langCode ?? defaultLang;
  const trip = data.trip;
  const dates = tripDates(trip);
  const nDays = dates.length;

  /** 標記使用標題字型的文字，供字型 subset */
  const tt = (s) => {
    ctx.titleText.add(String(s ?? ''));
    return esc(s);
  };

  // ───────── 共用小元件 ─────────

  /** 「當地語言原文＋中文備註」 */
  function bi(text, { lang = defaultLang, tag = 'span', cls = 'bi', title = false } = {}) {
    if (text == null) return '';
    if (typeof text === 'string') return `<${tag} class="${cls}">${title ? tt(text) : esc(text)}</${tag}>`;
    const local = `<span class="bi-local"${lang ? ` lang="${esc(lang)}"` : ''}>${title ? tt(text.local) : esc(text.local)}</span>`;
    const reading = text.reading ? `<span class="bi-reading">${esc(text.reading)}</span>` : '';
    const zh = text.zh && text.zh !== text.local ? `<span class="bi-zh">${esc(text.zh)}</span>` : '';
    return `<${tag} class="${cls}">${local}${reading}${zh}</${tag}>`;
  }

  function statusStamp(status) {
    if (!status || status === 'confirmed') return '';
    return `<span class="stamp stamp--${status}">${STATUS_LABEL[status]}</span>`;
  }
  const statusClass = (s) => (s && s !== 'confirmed' ? ` is-${s}` : '');

  function sourceLine(src) {
    if (!src) return '';
    const date = src.accessedAt ? `（${esc(src.accessedAt)} 查詢）` : '';
    const label = src.url ? `<a href="${esc(src.url)}" rel="noopener" target="_blank">${esc(src.label)}</a>` : esc(src.label);
    return `<p class="source">來源：${label}${date}</p>`;
  }

  const volatileNote = (flag) => (flag ? '<span class="chip chip--warn">出發前請再確認</span>' : '');

  function secretLine(id) {
    const s = ctx.secrets?.confirmations?.[id];
    if (!s) return '';
    return `<p class="secret"><span class="secret-label">${esc(s.label || '確認碼')}</span><code>${esc(s.code)}</code><button type="button" class="btn btn--icon no-print" data-copy="${esc(s.code)}" aria-label="複製${esc(s.label || '確認碼')}">${icon('copy')}</button></p>`;
  }

  function imageBlock(img, cls = 'photo', { placeholder = true } = {}) {
    if (!img && !placeholder) return '';
    const uri = img ? ctx.images(img.src) : null;
    const alt = img?.alt ?? img?.caption ?? '';
    const media = uri
      ? `<img src="${uri}" alt="${esc(alt)}" decoding="async">`
      : `<div class="ph" role="img" aria-label="${esc(alt || '裝飾插圖')}"><span class="ph-sun"></span><span class="ph-hill"></span><span class="ph-hill ph-hill--2"></span></div>`;
    const cap = img?.caption ? `<figcaption>${esc(img.caption)}</figcaption>` : '';
    return `<figure class="${cls}">${media}${cap}</figure>`;
  }

  function mapLinks(query) {
    if (!query) return '';
    const q = encodeURIComponent(query);
    return `<a class="btn btn--small" href="https://www.google.com/maps/search/?api=1&amp;query=${q}" target="_blank" rel="noopener">${icon('map')}<span>地圖</span></a><a class="btn btn--small" href="https://www.google.com/maps/dir/?api=1&amp;destination=${q}" target="_blank" rel="noopener">${icon('route')}<span>導航</span></a>`;
  }

  /** 地址：原文＋中文、一鍵複製、展示模式、地圖 */
  function addressBlock(address, { lang = defaultLang, mapQuery } = {}) {
    if (!address) return '';
    const local = localOf(address);
    const zh = typeof address === 'object' ? address.zh : '';
    return `<div class="address">${bi(address, { lang })}<div class="actions no-print">
<button type="button" class="btn btn--small" data-copy="${esc(local)}">${icon('copy')}<span>複製</span></button>
<button type="button" class="btn btn--small" data-show-local="${esc(local)}" data-show-zh="${esc(zh || '')}" data-show-lang="${esc(lang)}" data-show-hint="請帶我到這個地址">${icon('expand')}<span>展示</span></button>
${mapLinks(mapQuery || local)}</div></div>`;
  }

  function phoneLink(phone) {
    if (!phone) return '';
    const tel = phone.replace(/[^\d+]/g, '');
    return `<a class="tel" href="tel:${esc(tel)}">${icon('phone')}<span>${esc(phone)}</span></a>`;
  }

  const fact = (label, html) => (html ? `<div class="fact"><dt>${esc(label)}</dt><dd>${html}</dd></div>` : '');
  const shortUrl = (u) => u.replace(/^https?:\/\//, '').replace(/\/$/, '');
  const urlLink = (u) => (u ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(shortUrl(u))}</a>` : '');

  /** 手札的空白筆記格：填滿版面剩餘空間，列印後可手寫 */
  const memo = (span, title = '隨手記', tag = 'li') => `<${tag} class="memo" style="grid-column: span ${span}" aria-hidden="true"><span class="memo-title">${tt(title)}</span></${tag}>`;

  // ───────── 頁面與章節 ─────────

  /** 每一頁：{ kind, chapter, label, body, sub } */
  const pages = [];
  const chapterList = [];
  function chapterHead(id) {
    const [title, , en] = CHAPTER_META[id];
    const no = String(chapterList.findIndex((c) => c.id === id) + 1).padStart(2, '0');
    return `<header class="ch-head" id="ch-${id}"><span class="ch-no" aria-hidden="true">${tt(no)}</span><div><p class="ch-en">${tt(en)}</p><h2>${tt(title)}</h2></div></header>`;
  }
  /** 新增一個章節：bodies 為該章各頁內容；第一頁自動加章節標題 */
  function addChapter(id, bodies, { kinds, labels, subs, headFirst = true } = {}) {
    if (!bodies.length) return;
    chapterList.push({ id, title: CHAPTER_META[id][0], short: CHAPTER_META[id][1] });
    bodies.forEach((body, i) => {
      pages.push({
        kind: kinds?.[i] ?? id,
        chapter: id,
        label: labels?.[i] ?? CHAPTER_META[id][0],
        sub: subs?.[i] ?? (i > 0 ? '（續）' : ''),
        body: i === 0 && headFirst ? `${chapterHead(id)}${body}` : body,
      });
    });
  }

  // ───────── 封面 ─────────
  function coverPage() {
    const dest = (data.cities ?? []).map((c) => zhOf(c.name));
    const range = `${trip.startDate.replaceAll('-', '.')} — ${trip.endDate.replaceAll('-', '.')}`;
    return `<div class="cover">
<div class="cover-art">${imageBlock(trip.coverImage, 'cover-photo')}<span class="tape tape--tl" aria-hidden="true"></span><span class="tape tape--br" aria-hidden="true"></span></div>
<div class="cover-text">
<p class="cover-kicker">TRAVEL JOURNAL · 旅行手札</p>
<h1 class="cover-title">${trip.title.split(/\s+/).map((w) => `<span class="nowrap">${tt(w)}</span>`).join(' ')}</h1>
${trip.subtitle ? `<p class="cover-sub">${esc(trip.subtitle)}</p>` : ''}
<div class="cover-meta">
<p class="cover-dates">${tt(range)}</p>
${dest.length ? `<p class="cover-dest">${tt(dest.join(' · '))}</p>` : ''}
${nDays ? `<p class="cover-days">${tt(`${nDays} 天 ${Math.max(nDays - 1, 0)} 夜`)}</p>` : ''}
${has(trip.travelers) ? `<p class="cover-who">同行　${esc(trip.travelers.join('、'))}</p>` : ''}
</div>
<div class="today-banner no-print" data-today-banner hidden><span>今天是旅程第 <strong data-today-n></strong> 天</span><a class="btn btn--accent" href="#" data-today-link>${icon('today')}<span>翻到今天</span></a></div>
</div>
<span class="postmark" aria-hidden="true"><span>${tt(trip.startDate.slice(0, 4))}</span></span>
</div>`;
  }

  // ───────── 旅程總覽 ─────────
  function overviewChapter() {
    const o = data.overview ?? {};
    const tiles = [];
    if (nDays) tiles.push(['天數', `${nDays} 天 ${Math.max(nDays - 1, 0)} 夜`, `${md(trip.startDate)} 出發`]);
    const cityNames = (data.cities ?? []).map((c) => plain(c.name));
    if (cityNames.length) tiles.push(['目的地', esc(cityNames.join('、')), '']);
    const tz = [...new Set((data.cities ?? []).map((c) => c.utcOffset || c.timezone).filter(Boolean))];
    if (tz.length) tiles.push(['時區', esc(tz.join('；')), '']);
    for (const c of data.countries ?? []) {
      const prefix = data.countries.length > 1 ? `${zhOf(c.name)} · ` : '';
      if (c.currency) tiles.push([`${prefix}貨幣`, esc(`${c.currency.name ?? ''} ${c.currency.code}`.trim()), c.currency.rate ? esc(c.currency.rate) : '']);
      if (c.voltage || has(c.plugTypes)) tiles.push([`${prefix}電壓插座`, esc(c.voltage ?? ''), has(c.plugTypes) ? `插座 ${esc(c.plugTypes.join('、'))} 型` : '']);
      if (c.language) tiles.push([`${prefix}語言`, esc(c.language), '']);
    }
    if (o.weather) tiles.push(['天氣概況', esc(o.weather), '']);
    if (has(trip.travelers)) tiles.push(['同行者', esc(trip.travelers.join('、')), '']);
    const st = trip.style ?? {};
    const styleBits = [st.pace && `節奏　${st.pace}`, st.budget && `預算　${st.budget}`, st.diet && `飲食　${st.diet}`, st.notes].filter(Boolean);
    if (styleBits.length) tiles.push(['旅遊風格', styleBits.map(esc).join('<br>'), '']);
    if (!tiles.length && !o.summary && !has(o.notes)) return;

    const srcs = [o.weatherSource, ...(data.countries ?? []).map((c) => c.currency?.rateSource)].filter(Boolean);
    const left = `<div class="ov-left">
${o.summary ? `<blockquote class="ov-quote"><span class="tape tape--top" aria-hidden="true"></span><p>${esc(o.summary)}</p></blockquote>` : ''}
${has(o.notes) ? `<div class="note-card"><h3>${tt('出發前記得')}</h3><ul class="notes">${o.notes.map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>` : ''}
${srcs.map(sourceLine).join('')}
</div>`;
    const right = `<dl class="tiles">${tiles.map(([k, v, sub]) => `<div class="tile${String(v).replace(/<[^>]+>/g, '').length > 18 ? ' tile--wide' : ''}"><dt>${esc(k)}</dt><dd>${v}${sub ? `<small>${sub}</small>` : ''}</dd></div>`).join('')}</dl>`;
    addChapter('overview', [`<div class="split split--overview">${left}${right}</div>`]);
  }

  // ───────── 勾選清單（行前待辦、行李） ─────────
  function checklistChapter(id, listName, items, hint) {
    if (!has(items)) return;
    // 依分組攤平成「標題列＋項目列」，再依行數分頁
    const rows = [];
    const groups = new Map();
    for (const it of items) {
      const g = it.group ?? '';
      if (!groups.has(g)) groups.set(g, []);
      groups.get(g).push(it);
    }
    for (const [g, list] of groups) rows.push({ group: g, list });
    const weight = (r) => (r.group ? 1.6 : 0.4) + r.list.reduce((a, it) => a + 1 + (it.note ? 0.7 : 0), 0);
    // 單一分組太長時拆開
    const split = [];
    for (const r of rows) {
      if (weight(r) <= CAP.checkLinesPerPage) split.push(r);
      else chunk(r.list, CAP.checkLinesPerPage - 3).forEach((part, i) => split.push({ group: i ? `${r.group}（續）` : r.group, list: part }));
    }
    const pagesRows = chunkByWeight(split, weight, CAP.checkLinesPerPage);
    // 最後一頁補上空白列，列印後可以手寫追加
    const last = pagesRows[pagesRows.length - 1];
    const usedLast = last.reduce((a, r) => a + weight(r), 0);
    const blanks = Math.max(0, Math.min(14, Math.floor(CAP.checkLinesPerPage - usedLast - 2)));
    if (blanks >= 3) last.push({ group: '追加', list: Array.from({ length: blanks }, () => null) });
    const bodies = pagesRows.map((pr, pi) => `${pi === 0 && hint ? `<p class="hint no-print">${esc(hint)}</p>` : ''}<div class="check-cols">${pr.map((r) => `<section class="check-group">${r.group ? `<h3 class="check-group-title">${tt(r.group)}</h3>` : ''}<ul class="checklist">${r.list.map((it) => {
      if (!it) return '<li class="check-blank" aria-hidden="true"><span class="box"></span></li>';
      const key = `${trip.id}:${listName}:${it.id}`;
      return `<li><label class="check"><input type="checkbox" data-check="${esc(key)}"${it.done ? ' checked' : ''}><span class="box" aria-hidden="true"></span><span class="check-text">${esc(it.text)}${it.due ? ` <small class="due">期限 ${shortDate(it.due)}</small>` : ''}${it.tag === 'weather' ? ' <span class="chip chip--weather">依天氣加入</span>' : ''}${it.note ? `<small class="check-note">${esc(it.note)}</small>` : ''}</span></label></li>`;
    }).join('')}</ul></section>`).join('')}</div>`);
    addChapter(id, bodies, { kinds: bodies.map(() => 'checklist') });
  }

  // ───────── 航班 ─────────
  function flightsChapter() {
    if (!has(data.flights)) return;
    const card = (f) => `<article class="ticket${statusClass(f.status)}" id="item-${esc(f.id)}">
<div class="ticket-main">
<div class="ticket-top"><span class="ticket-airline">${esc(f.airline ?? '航班')}</span>${statusStamp(f.status)}</div>
<div class="ticket-route">
<div class="ticket-end"><span class="airport">${tt(f.from.airport)}</span><span class="city">${esc(f.from.city ?? '')}</span></div>
<div class="ticket-line" aria-hidden="true">${icon('plane')}</div>
<div class="ticket-end ticket-end--to"><span class="airport">${tt(f.to.airport)}</span><span class="city">${esc(f.to.city ?? '')}</span></div>
</div>
<dl class="ticket-facts">
${f.from.date ? `<div><dt>日期</dt><dd>${md(f.from.date)}</dd></div>` : ''}
${f.from.time ? `<div><dt>起飛</dt><dd class="big">${tt(f.from.time)}</dd></div>` : ''}
${f.to.time ? `<div><dt>抵達</dt><dd class="big">${tt(f.to.time)}${f.to.date && f.from.date && f.to.date !== f.from.date ? `<small>${shortDate(f.to.date)}</small>` : ''}</dd></div>` : ''}
${f.from.terminal ? `<div><dt>出發航廈</dt><dd>${esc(f.from.terminal)}</dd></div>` : ''}
${f.to.terminal ? `<div><dt>抵達航廈</dt><dd>${esc(f.to.terminal)}</dd></div>` : ''}
</dl>
${f.notes ? `<p class="card-note">${esc(f.notes)}</p>` : ''}${secretLine(f.id)}${sourceLine(f.source)}
</div>
<div class="ticket-stub" aria-hidden="true"><span class="stub-label">FLIGHT</span><span class="stub-no">${tt(f.flightNo)}</span><span class="barcode"></span></div>
</article>`;
    const bodies = chunk(data.flights, CAP.flightsPerPage).map((list) => `<div class="tickets">${list.map(card).join('')}</div>`);
    addChapter('flights', bodies);
  }

  // ───────── 住宿 ─────────
  function lodgingsChapter() {
    if (!has(data.lodgings)) return;
    const card = (l) => {
      const lang = langOfCity(l.cityId);
      const nights = l.checkIn?.date && l.checkOut?.date ? nightsBetween(l.checkIn.date, l.checkOut.date) : null;
      const facts = [
        fact('入住', l.checkIn ? esc(`${md(l.checkIn.date)}${l.checkIn.time ? ` ${l.checkIn.time} 起` : ''}`) : ''),
        fact('退房', l.checkOut ? esc(`${md(l.checkOut.date)}${l.checkOut.time ? ` ${l.checkOut.time} 前` : ''}`) : ''),
        fact('地址', addressBlock(l.address, { lang, mapQuery: l.mapQuery })),
        fact('電話', phoneLink(l.phone)),
        fact('官網', urlLink(l.url)),
        fact('備註', l.notes ? esc(l.notes) : ''),
      ].join('');
      return `<article class="card stay${statusClass(l.status)}" id="item-${esc(l.id)}">
<div class="stay-photo">${imageBlock(l.image, 'photo photo--framed')}${nights ? `<span class="nights">${tt(`${nights}`)}<small>晚</small></span>` : ''}</div>
<div class="stay-body">
<div class="card-tags">${l.cityId && cities.get(l.cityId) ? `<span class="tag">${esc(zhOf(cities.get(l.cityId).name))}</span>` : ''}${statusStamp(l.status)}</div>
${bi(l.name, { lang, tag: 'h3', cls: 'card-title bi', title: true })}
${l.summary ? `<p class="card-summary">${esc(l.summary)}</p>` : ''}
<dl class="facts">${facts}</dl>${secretLine(l.id)}${sourceLine(l.source)}
</div></article>`;
    };
    const bodies = chunk(data.lodgings, CAP.lodgingsPerPage).map((list) => `<div class="stays${list.length === 1 ? ' stays--single' : ' cols-2'}">${list.map(card).join('')}</div>`);
    addChapter('lodgings', bodies);
  }

  // ───────── 交通 ─────────
  function transportChapter() {
    if (!has(data.transport)) return;
    const card = (t) => `<article class="card transit${statusClass(t.status)}" id="item-${esc(t.id)}">
<div class="card-tags"><span class="tag">${esc(KIND_LABEL[t.kind ?? 'other'])}</span>${statusStamp(t.status)}</div>
${bi(t.title, { tag: 'h3', cls: 'card-title bi', title: true })}
${t.date ? `<p class="card-when">${md(t.date)}${t.time ? ` ${esc(t.time)}` : ''}</p>` : ''}
${t.summary ? `<p class="card-summary">${esc(t.summary)}</p>` : ''}
${has(t.details) ? `<ul class="bullets">${t.details.map((d) => `<li>${esc(d)}</li>`).join('')}</ul>` : ''}
${t.volatile ? `<p>${volatileNote(true)}</p>` : ''}
${t.url ? `<p class="link-line">${urlLink(t.url)}</p>` : ''}${secretLine(t.id)}${sourceLine(t.source)}
</article>`;
    // 說明很長的卡片（例如機場往返的多條路線）放不進三欄或兩欄，改成每頁較少張。
    const tWeight = (t) => 4 + lines(`${t.summary || ''}`, 18) + (t.details || []).reduce((n, d) => n + lines(d, 18), 0);
    const tPages = [];
    for (const t of data.transport) {
      const last = tPages[tPages.length - 1];
      const fits = last && last.length < CAP.transportPerPage && Math.max(tWeight(t), ...last.map(tWeight)) <= CAP.transportLinesByCols[last.length + 1];
      if (fits) last.push(t); else tPages.push([t]);
    }
    const bodies = tPages.map((list) => `<div class="cols-${list.length}">${list.map(card).join('')}</div>`);
    addChapter('transport', bodies);
  }

  // ───────── 每日行程 ─────────
  function stopInfoEntry(s, lang) {
    const d = s.details ?? {};
    const facts = [
      fact('地址', addressBlock(d.address, { lang, mapQuery: d.mapQuery })),
      !d.address && d.mapQuery ? fact('地圖', `<div class="actions no-print">${mapLinks(d.mapQuery)}</div>`) : '',
      fact('電話', phoneLink(d.phone)),
      fact('營業時間', d.hours ? `${esc(d.hours)} ${volatileNote(d.volatile)}` : ''),
      fact('訂位', d.reservation || d.booked !== undefined ? `${d.booked === true ? '<span class="chip chip--ok">已訂位</span> ' : d.booked === false ? '<span class="chip chip--warn">未訂位</span> ' : ''}${esc(d.reservation ?? '')}` : ''),
      fact('推薦菜色', has(d.dishes) ? esc(d.dishes.join('、')) : ''),
      fact('官網', urlLink(d.url)),
      fact('注意', d.notes ? esc(d.notes) : ''),
      fact('備案', d.backup ? esc(d.backup) : ''),
      !d.hours && d.volatile ? fact('提醒', volatileNote(true)) : '',
    ].join('');
    const img = d.image ? imageBlock(d.image, 'info-thumb', { placeholder: true }) : '';
    return `<article class="info-entry" id="info-${esc(s.id)}">
<header class="info-head"><span class="info-time">${s.time ? tt(s.time.replace(/\s/g, '')) : ''}</span>${bi(s.name, { lang, tag: 'h4', cls: 'info-name bi', title: true })}${statusStamp(s.status)}</header>
${img}${facts ? `<dl class="facts facts--tight">${facts}</dl>` : ''}${secretLine(s.id)}${sourceLine(s.source)}
</article>`;
  }
  function infoWeight(s) {
    const d = s.details ?? {};
    let w = 2.6 + (s.source ? 1 : 0);
    if (d.address) w += 1 + lines(localOf(d.address), 30) + (typeof d.address === 'object' && d.address.zh ? 1 : 0) + 1.6;
    else if (d.mapQuery) w += 1.6;
    for (const k of ['phone', 'url']) if (d[k]) w += 1.1;
    for (const k of ['hours', 'reservation', 'notes', 'backup']) if (d[k]) w += lines(d[k], 26) * 1.05;
    if (has(d.dishes)) w += lines(d.dishes.join('、'), 26);
    if (d.booked !== undefined && !d.reservation) w += 1;
    if (d.image) w += 4;
    if (ctx.secrets?.confirmations?.[s.id]) w += 1.6;
    return w;
  }
  const hasInfo = (s) => has(s.details) || !!ctx.secrets?.confirmations?.[s.id];

  function stopCard(s, idx, lang) {
    const status = s.status ?? 'confirmed';
    const leg = s.next ? `<p class="leg">${icon('arrow')}<span>${esc([s.next.mode, s.next.duration, s.next.cost].filter(Boolean).join(' · '))}</span></p>` : '';
    const open = hasInfo(s)
      ? `<button type="button" class="card-open no-print" data-detail="info-${esc(s.id)}" aria-label="查看「${esc(zhOf(s.name))}」的地址與詳細資訊"></button><span class="more-hint no-print" aria-hidden="true">${icon('expand')}詳情</span>`
      : '';
    return `<li class="stop stop--${s.type}${statusClass(status)}" id="stop-${esc(s.id)}">
<div class="stop-top"><span class="stop-no" aria-hidden="true">${idx}</span><span class="stop-time">${s.time ? tt(s.time.replace(/\s/g, '')) : ''}</span><span class="stop-icon" aria-hidden="true">${icon(s.type)}</span></div>
<div class="card-tags"><span class="tag tag--${s.type}">${TYPE_LABEL[s.type]}</span>${statusStamp(status)}</div>
${bi(s.name, { lang, tag: 'h4', cls: 'stop-name bi', title: true })}
${s.summary ? `<p class="stop-summary">${esc(s.summary)}</p>` : ''}
${stopPeek(s)}${leg}${open}
</li>`;
  }

  /** 卡片上的重點摘錄：推薦菜色、訂位、營業時間（完整內容在資訊頁） */
  function stopPeek(s) {
    const d = s.details ?? {};
    const rows = [];
    if (has(d.dishes)) rows.push(['推薦', esc(d.dishes.join('、'))]);
    if (d.booked === true) rows.push(['訂位', '<span class="chip chip--ok">已訂位</span>']);
    else if (d.booked === false) rows.push(['訂位', '<span class="chip chip--warn">未訂位</span>']);
    if (d.hours) rows.push(['營業', esc(d.hours)]);
    if (!rows.length) return '';
    return `<dl class="peek">${rows.slice(0, 3).map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  }

  function dayAside(d, n, { cont = false } = {}) {
    const city = cities.get(d.cityId);
    const lodging = lodgings.get(d.lodgingId);
    const meta = [
      city ? `<li>${icon('pin')}<span>${esc(zhOf(city.name))}</span></li>` : '',
      lodging ? `<li>${icon('lodging')}<span>${esc(zhOf(lodging.name))}</span></li>` : '',
      d.weather ? `<li>${icon('cloud')}<span>${esc(d.weather)}</span></li>` : '',
    ].join('');
    return `<aside class="day-aside">
<p class="day-word" aria-hidden="true">DAY</p>
<p class="day-big">${tt(String(n))}</p>
<p class="day-date">${tt(md(d.date, false))}<small>${tt(weekday(d.date))}</small></p>
<span class="today-stamp" aria-hidden="true">今天</span>
${cont ? `<p class="day-cont">${tt('（續）')}</p>` : ''}
<h3 class="day-theme"${cont ? '' : ` id="day-${esc(d.date)}"`}>${tt(d.theme || md(d.date, false))}</h3>
${d.summary && !cont ? `<p class="day-summary">${esc(d.summary)}</p>` : ''}
${meta ? `<ul class="day-meta">${meta}</ul>` : ''}
${d.rainPlan && !cont ? `<div class="rain-plan">${icon('umbrella')}<div><h4>${tt('雨天備案')}</h4><p>${esc(d.rainPlan)}</p></div></div>` : ''}
</aside>`;
  }

  function essayBody(d, n) {
    const e = d.essay;
    ctx.titleText.add(e.title);
    return `<article class="essay" id="essay-${esc(d.date)}">
<div class="essay-art"><p class="essay-kicker">${tt(`Day ${n} · 風土小記`)}</p>
<h3 class="essay-title">${tt(e.title)}</h3>
<div class="essay-photo-wrap">${imageBlock(e.image, 'photo photo--essay')}<span class="tape tape--top" aria-hidden="true"></span></div></div>
<div class="essay-text">
<div class="essay-body">${e.body.map((p) => `<p>${esc(p)}</p>`).join('')}</div>
<footer class="essay-sources"><h4>${tt('延伸閱讀')}</h4><ol>${e.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a>${s.accessedAt ? `<small>（${esc(s.accessedAt)} 查詢）</small>` : ''}<span class="print-url">${esc(s.url)}</span></li>`).join('')}</ol></footer>
</div></article>`;
  }

  function daysChapter() {
    if (!has(data.days)) return;
    const bodies = [];
    const kinds = [];
    const labels = [];
    const subs = [];
    // 章節首頁：每日索引卡（點擊跳到該天）
    chunk(data.days, CAP.dayIndexPerPage).forEach((list, pi) => {
      const maxStops = list.length <= 4 ? 6 : 2;
      bodies.push(`<ol class="day-index${list.length <= 4 ? ' day-index--tall' : ''}">${list.map((d) => {
        const n = dates.indexOf(d.date) + 1;
        const city = cities.get(d.cityId);
        const stops = d.stops ?? [];
        const pending = stops.filter((s) => s.status && s.status !== 'confirmed').length;
        return `<li><a class="day-card" href="#day-${esc(d.date)}" data-day-link="${esc(d.date)}">
<span class="dc-n">${tt(`Day ${n}`)}</span><span class="dc-date">${tt(md(d.date))}</span>
<span class="dc-theme">${tt(d.theme || '尚未命名')}</span>
${stops.length ? `<span class="dc-stops">${stops.slice(0, maxStops).map((s) => `<span>${s.time ? `<b>${tt(s.time.slice(0, 5))}</b>` : ''}${esc(zhOf(s.name))}</span>`).join('')}${stops.length > maxStops ? `<span>…還有 ${stops.length - maxStops} 站</span>` : ''}</span>` : ''}
<span class="dc-meta">${city ? esc(zhOf(city.name)) : ''}${stops.length ? ` · ${stops.length} 站` : ''}${pending ? ` · ${pending} 項未定` : ''}</span>
</a></li>`;
      }).join('')}</ol>`);
      kinds.push('day-index');
      labels.push('每日行程');
      subs.push(pi ? '（續）' : '');
    });

    for (const d of data.days) {
      const n = dates.indexOf(d.date) + 1;
      const lang = langOfCity(d.cityId);
      const stops = d.stops ?? [];
      const groups = stops.length ? chunk(stops, CAP.stopsPerDayPage) : [[]];
      groups.forEach((g, gi) => {
        const offset = gi * CAP.stopsPerDayPage;
        const fill = g.length >= 6 ? '' : memo(g.length <= 3 ? 3 : 6 - g.length, '今日隨手記');
        const list = g.length
          ? `<ol class="stops">${g.map((s, i) => stopCard(s, offset + i + 1, lang)).join('')}${fill}</ol>`
          : '<p class="empty-note">這一天還沒有安排行程，留白也很好。</p>';
        bodies.push(`<div class="day-layout" data-date="${esc(d.date)}">${dayAside(d, n, { cont: gi > 0 })}<div class="day-main">${list}</div></div>`);
        kinds.push('day');
        labels.push(`Day ${n}`);
        subs.push(`Day ${n}${gi ? '（續）' : ''}`);
      });
      // 資訊頁：地址、電話、營業時間等（螢幕上點卡片會以對話框顯示同一份內容）
      const infos = stops.filter(hasInfo);
      if (infos.length) {
        chunkByWeight(infos, infoWeight, CAP.infoLinesPerPage).forEach((part, pi) => {
          bodies.push(`<div class="info-page"><header class="info-page-head"><p class="mini-day">${tt(`Day ${n}`)}</p><h3>${tt(pi ? '地址與資訊（續）' : '地址與資訊')}</h3><p class="hint">${esc(md(d.date))}${d.cityId && cities.get(d.cityId) ? ` · ${esc(zhOf(cities.get(d.cityId).name))}` : ''}</p></header><div class="info-cols">${part.map((s) => stopInfoEntry(s, lang)).join('')}</div></div>`);
          kinds.push('info');
          labels.push(`Day ${n} 地址與資訊`);
          subs.push(`Day ${n} · 資訊`);
        });
      }
      if (d.essay) {
        bodies.push(essayBody(d, n));
        kinds.push('essay');
        labels.push(`Day ${n} 風土小記`);
        subs.push(`Day ${n} · 風土小記`);
      }
    }
    addChapter('days', bodies, { kinds, labels, subs });
  }

  // ───────── 美食 ─────────
  function foodChapter() {
    if (!has(data.foodPicks)) return;
    const card = (f) => {
      const lang = langOfCity(f.cityId);
      const facts = [
        fact('地址', addressBlock(f.address, { lang, mapQuery: f.mapQuery })),
        !f.address && f.mapQuery ? fact('地圖', `<div class="actions no-print">${mapLinks(f.mapQuery)}</div>`) : '',
        fact('營業', f.hours ? `${esc(f.hours)} ${volatileNote(f.volatile)}` : ''),
        fact('官網', urlLink(f.url)),
      ].join('');
      return `<article class="card food${statusClass(f.status === 'candidate' ? null : f.status)}" id="item-${esc(f.id)}">
<div class="card-tags">${f.cityId && cities.get(f.cityId) ? `<span class="tag tag--food">${esc(zhOf(cities.get(f.cityId).name))}</span>` : ''}${statusStamp(f.status === 'candidate' ? null : f.status)}</div>
${bi(f.name, { lang, tag: 'h3', cls: 'card-title bi', title: true })}
${f.summary ? `<p class="card-summary">${esc(f.summary)}</p>` : ''}
${has(f.dishes) ? `<p class="dishes">${icon('food')}<span>${esc(f.dishes.join('、'))}</span></p>` : ''}
${facts ? `<dl class="facts facts--tight">${facts}</dl>` : ''}${sourceLine(f.source)}
</article>`;
    };
    const bodies = chunk(data.foodPicks, CAP.foodPerPage).map((list, i) => `${i === 0 ? '<p class="hint">還沒排進行程的候選店家，路過時可以順道一試。</p>' : ''}<div class="cols-3 food-grid">${list.map(card).join('')}${list.length % 3 ? memo(3 - (list.length % 3), '路上發現的好店', 'div') : ''}${list.length <= 3 ? memo(3, '想吃清單', 'div') : ''}</div>`);
    addChapter('food', bodies);
  }

  // ───────── 購物 ─────────
  function shoppingChapter() {
    if (!has(data.shopping)) return;
    const bodies = chunk(data.shopping, CAP.shoppingPerPage).map((list) => `<ul class="checklist check-cols check-cols--flat">${[...list, ...Array.from({ length: Math.max(0, Math.min(16, CAP.shoppingPerPage - list.length)) }, () => null)].map((s) => {
      if (!s) return '<li class="check-blank" aria-hidden="true"><span class="box"></span></li>';
      const key = `${trip.id}:shopping:${s.id}`;
      const extra = [s.where && `地點：${s.where}`, s.forWhom && `給：${s.forWhom}`, s.note].filter(Boolean).map(esc).join(' · ');
      return `<li><label class="check"><input type="checkbox" data-check="${esc(key)}"><span class="box" aria-hidden="true"></span><span class="check-text">${bi(s.item)}${extra ? `<small class="check-note">${extra}</small>` : ''}</span></label></li>`;
    }).join('')}</ul>`);
    addChapter('shopping', bodies, { kinds: bodies.map(() => 'checklist') });
  }

  // ───────── 聯絡 ─────────
  function contactsChapter() {
    const emergency = (data.countries ?? []).filter((c) => has(c.emergency));
    if (!has(data.contacts) && !emergency.length) return;
    const em = emergency.length
      ? `<aside class="sos">${emergency.map((c) => `<h3>${tt(`${zhOf(c.name)}・急難電話`)}</h3><div class="sos-list">${c.emergency.map((e) => `<a class="sos-btn" href="tel:${esc(e.number.replace(/[^\d+]/g, ''))}"><span class="sos-num">${tt(e.number)}</span><span class="sos-label">${esc(e.label)}</span></a>`).join('')}</div>`).join('')}</aside>`
      : '';
    const card = (ct) => `<article class="card contact" id="item-${esc(ct.id)}">
${ct.group ? `<p class="contact-group">${esc(ct.group)}</p>` : ''}
${bi(ct.label, { tag: 'h4', cls: 'card-title bi', title: true })}
${ct.phone ? `<p>${phoneLink(ct.phone)}</p>` : ''}
${ct.address ? addressBlock(ct.address) : ''}
${ct.url ? `<p class="link-line">${urlLink(ct.url)}</p>` : ''}
${ct.note ? `<p class="card-note">${esc(ct.note)}</p>` : ''}${secretLine(ct.id)}
</article>`;
    const groups = has(data.contacts) ? chunk(data.contacts, CAP.contactsPerPage) : [[]];
    const bodies = groups.map((list, i) => `<div class="split split--contacts${i === 0 && em ? '' : ' split--full'}">${i === 0 ? em : ''}<div class="cols-2 contacts">${list.map(card).join('')}</div></div>`);
    addChapter('contacts', bodies);
  }

  // ───────── 語句 ─────────
  function phrasesChapter() {
    if (!has(data.phrases)) return;
    const bodies = chunk(data.phrases, CAP.phrasesPerPage).map((list, i) => `${i === 0 ? '<p class="hint no-print">點「放大」，整個螢幕只顯示這一句，方便給對方看。</p>' : ''}<ul class="phrases">${list.map((p) => `<li class="phrase">
${p.group ? `<span class="tag">${esc(p.group)}</span>` : ''}
<p class="phrase-local"${defaultLang ? ` lang="${esc(defaultLang)}"` : ''}>${esc(p.local)}</p>
${p.reading ? `<p class="phrase-reading">${esc(p.reading)}</p>` : ''}
<p class="phrase-zh">${esc(p.zh)}</p>
<button type="button" class="btn btn--small no-print" data-show-local="${esc(p.local)}" data-show-zh="${esc(p.zh)}" data-show-lang="${esc(defaultLang)}">${icon('expand')}<span>放大</span></button>
</li>`).join('')}</ul>`);
    addChapter('phrases', bodies);
  }

  // ───────── 預算 ─────────
  function budgetChapter() {
    const b = data.budget;
    if (!b || !has(b.items)) return;
    const cur = b.currency ? ` ${esc(b.currency)}` : '';
    const fmt = (n) => (typeof n === 'number' ? n.toLocaleString('en-US') : '');
    let est = 0;
    let act = 0;
    let anyActual = false;
    for (const it of b.items) {
      est += it.estimate ?? 0;
      if (typeof it.actual === 'number') {
        act += it.actual;
        anyActual = true;
      }
    }
    const max = Math.max(1, ...b.items.map((it) => Math.max(it.estimate ?? 0, it.actual ?? 0)));
    const rows = b.items.map((it) => `<tr><th scope="row">${esc(it.category)}${it.note ? `<small>${esc(it.note)}</small>` : ''}</th><td>${fmt(it.estimate)}</td><td>${typeof it.actual === 'number' ? fmt(it.actual) : '<span class="blank" aria-label="尚未填寫"></span>'}</td></tr>`).join('');
    const bars = b.items.map((it) => {
      const e = ((it.estimate ?? 0) / max) * 100;
      const a = ((it.actual ?? 0) / max) * 100;
      return `<div class="bar-row"><span class="bar-label">${esc(it.category)}</span><div class="bar-track"><span class="bar bar--est" style="width:${e.toFixed(1)}%" title="預估 ${fmt(it.estimate)}"></span>${typeof it.actual === 'number' ? `<span class="bar bar--act" style="width:${a.toFixed(1)}%" title="實際 ${fmt(it.actual)}"></span>` : ''}</div></div>`;
    }).join('');
    const body = `<div class="split split--budget">
<div class="table-wrap"><table class="budget"><caption class="sr-only">預估與實際花費${cur}</caption>
<thead><tr><th scope="col">類別</th><th scope="col">預估${cur}</th><th scope="col">實際${cur}</th></tr></thead>
<tbody>${rows}</tbody>
<tfoot><tr><th scope="row">合計</th><td>${fmt(est)}</td><td>${anyActual ? fmt(act) : ''}</td></tr></tfoot></table></div>
<figure class="bars" aria-hidden="true"><figcaption><span class="key key--est"></span>預估<span class="key key--act"></span>實際</figcaption>${bars}</figure>
</div>`;
    addChapter('budget', [body]);
  }

  // ───────── 旅後筆記 ─────────
  function journalChapter() {
    if (!has(data.journal)) return;
    const bodies = chunk(data.journal, CAP.journalPerPage).map((list) => `<div class="cols-2 journal">${list.map((j) => `<article class="journal-entry">${j.date || j.title ? `<h3>${j.date ? `<span class="j-date">${md(j.date)}</span>` : ''}${j.title ? tt(j.title) : ''}</h3>` : ''}${j.image ? imageBlock(j.image, 'photo photo--framed') : ''}<p>${esc(j.body).replace(/\n/g, '<br>')}</p></article>`).join('')}</div>`);
    addChapter('journal', bodies);
  }

  // ───────── 組裝 ─────────
  overviewChapter();
  checklistChapter('todo', 'todo', data.checklists?.todo, '勾選狀態只會存在這台裝置裡。');
  checklistChapter('packing', 'packing', data.checklists?.packing);
  flightsChapter();
  lodgingsChapter();
  transportChapter();
  daysChapter();
  foodChapter();
  shoppingChapter();
  contactsChapter();
  phrasesChapter();
  budgetChapter();
  journalChapter();

  const hasToc = chapterList.length > 0;
  const all = [
    { kind: 'cover', chapter: '', label: '封面', body: coverPage() },
    ...(hasToc ? [{ kind: 'toc', chapter: 'toc', label: '目錄', body: '' }] : []),
    ...pages,
    { kind: 'back', chapter: '', label: '封底', body: '' },
  ];
  all.forEach((p, i) => (p.n = i + 1));
  const firstPage = (chapter) => all.find((p) => p.chapter === chapter)?.n;
  chapterList.forEach((c, i) => {
    c.no = String(i + 1).padStart(2, '0');
    c.page = firstPage(c.id);
  });

  // 目錄頁
  if (hasToc) {
    const dayPage = (date) => all.find((p) => p.kind === 'day' && p.body.includes(`id="day-${date}"`))?.n;
    all[1].body = `<div class="toc">
<div class="toc-title"><p class="ch-en">${tt('CONTENTS')}</p><h2 id="ch-toc">${tt('目錄')}</h2><p class="toc-hint no-print">按左右鍵、滑動或點下方按鈕翻頁；點右側索引標籤可直接跳到章節。</p></div>
<ol class="toc-list">${chapterList.map((c) => `<li><a href="#ch-${c.id}"><span class="toc-no">${tt(c.no)}</span><span class="toc-name">${tt(c.title)}</span><span class="toc-dots" aria-hidden="true"></span><span class="toc-page">${tt(String(c.page))}</span></a>${c.id === 'days' ? `<ol class="toc-days${(data.days ?? []).length > 8 ? ' toc-days--multi' : ''}">${data.days.map((d) => `<li><a href="#day-${esc(d.date)}" data-day-link="${esc(d.date)}"><span>${tt(`Day ${dates.indexOf(d.date) + 1}`)}</span><span class="toc-day-theme">${esc(d.theme || md(d.date))}</span><span class="toc-page">${tt(String(dayPage(d.date) ?? ''))}</span></a></li>`).join('')}</ol>` : ''}</li>`).join('')}</ol>
</div>`;
  }
  // 封底
  all[all.length - 1].body = `<div class="backcover">
<p class="backcover-note">${tt(trip.backCoverNote || '旅程結束，故事才正要開始。')}</p>
<p class="backcover-title">${tt(trip.title)}</p>
<p class="backcover-meta">${tt(`${trip.startDate} — ${trip.endDate}`)}</p>
</div>`;

  // 每一頁的外框：書背、頁首、頁碼、右側索引標籤
  const tabs = (current) => `<nav class="tabs" aria-label="章節索引">${chapterList.map((c, i) => `<a class="tab tab--${(i % 4) + 1}${c.id === current ? ' is-current' : ''}" href="#ch-${c.id}"${c.id === current ? ' aria-current="true"' : ''}>${tt(c.short)}</a>`).join('')}</nav>`;
  const total = all.length;
  const html = all.map((p) => {
    const meta = CHAPTER_META[p.chapter];
    const chapter = chapterList.find((c) => c.id === p.chapter);
    const plainPage = p.kind === 'cover' || p.kind === 'back';
    const runHead = plainPage ? '' : `<header class="run-head" aria-hidden="true"><span class="run-chapter">${chapter ? tt(`${chapter.no}　${meta[0]}`) : tt('目錄')}${p.sub ? `<span class="run-sub">${tt(p.sub)}</span>` : ''}</span><span class="run-trip">${tt(trip.title)}</span></header>`;
    const folio = plainPage ? '' : `<p class="folio" aria-hidden="true">${tt(String(p.n))}</p>`;
    return `<section class="page page--${p.kind}" id="page-${p.n}" data-page="${p.n}" data-chapter="${esc(p.chapter)}" aria-label="第 ${p.n} 頁，共 ${total} 頁：${esc(p.label)}">
${plainPage ? '' : '<div class="binding" aria-hidden="true"></div>'}
<div class="page-main">${runHead}<div class="page-body">${p.body}</div>${folio}</div>
${plainPage || !chapterList.length ? '' : tabs(p.chapter)}
</section>`;
  }).join('\n');

  const tocDialog = `<ol class="sheet-list">${all.filter((p) => p.kind === 'cover' || p.kind === 'toc').map((p) => `<li><a href="#page-${p.n}"><span class="toc-no">·</span><span>${esc(p.label)}</span><span class="toc-page">${p.n}</span></a></li>`).join('')}${chapterList.map((c) => `<li><a href="#ch-${c.id}"><span class="toc-no">${c.no}</span><span>${esc(c.title)}</span><span class="toc-page">${c.page}</span></a>${c.id === 'days' ? `<ol>${(data.days ?? []).map((d) => `<li><a href="#day-${esc(d.date)}" data-day-link="${esc(d.date)}"><span>Day ${dates.indexOf(d.date) + 1} · ${md(d.date)}</span></a></li>`).join('')}</ol>` : ''}</li>`).join('')}</ol>`;
  for (const c of chapterList) ctx.titleText.add(c.title + c.short);

  return {
    body: html,
    toc: tocDialog,
    pageCount: total,
    chapters: chapterList.map((c) => ({ id: c.id, title: c.title, no: c.no, page: c.page })),
    titleText: [...ctx.titleText].join(''),
    dayDates: (data.days ?? []).map((d) => d.date),
  };
}
