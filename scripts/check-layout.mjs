#!/usr/bin/env node
// 以本機 Google Chrome（無頭模式）檢查成品：手機寬度無橫向捲動、觸控目標至少 44px、
// 執行期沒有外部資源請求，並可輸出截圖與列印 PDF。只用 Node 內建模組（WebSocket 需 Node 22+）。
// 用法：node scripts/check-layout.mjs <html 檔> [--width 375] [--shot 截圖.png] [--pdf 輸出.pdf]
import { spawn } from 'node:child_process';
import { existsSync, writeFileSync, mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';

const CHROME_PATHS = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
].filter(Boolean);

export async function checkLayout(htmlFile, { width = 375, height = 812, shot, shotsDir, pdf } = {}) {
  const chrome = CHROME_PATHS.find((p) => existsSync(p));
  if (!chrome) throw new Error('找不到 Google Chrome，可設定環境變數 CHROME_PATH 指向瀏覽器執行檔');
  const profile = mkdtempSync(path.join(tmpdir(), 'trip-chrome-'));
  const proc = spawn(chrome, ['--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check', `--user-data-dir=${profile}`, '--remote-debugging-port=0', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  try {
    const wsUrl = await new Promise((resolve, reject) => {
      let buf = '';
      const t = setTimeout(() => reject(new Error('Chrome 啟動逾時')), 15000);
      proc.stderr.on('data', (d) => {
        buf += d;
        const m = /DevTools listening on (ws:\/\/\S+)/.exec(buf);
        if (m) { clearTimeout(t); resolve(m[1]); }
      });
    });
    const port = new URL(wsUrl).port;
    const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
    const page = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((r) => ws.addEventListener('open', r, { once: true }));
    let id = 0;
    const pending = new Map();
    const events = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const { resolve, reject } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result);
      } else if (msg.method) events.push(msg);
    });
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const mid = ++id;
      pending.set(mid, { resolve, reject });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    const evaluate = async (expr) => (await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true })).result.value;

    await send('Network.enable');
    await send('Page.enable');
    await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 700 });
    await send('Emulation.setTouchEmulationEnabled', { enabled: width < 700 });
    await send('Page.navigate', { url: pathToFileURL(path.resolve(htmlFile)).href });
    for (let i = 0; i < 100; i++) {
      if (await evaluate('document.readyState === "complete" && document.fonts.status === "loaded"')) break;
      await new Promise((r) => setTimeout(r, 100));
    }
    const metrics = await evaluate(`(() => {
      const doc = document.documentElement;
      const mode = doc.classList.contains('mode-book') ? 'book' : doc.classList.contains('mode-compact') ? 'compact' : 'flow';
      const pages = [...document.querySelectorAll('.page')];
      const vw = doc.clientWidth;
      const overflowX = [];
      const small = [];
      let targetCount = 0;
      pages.forEach((p, i) => {
        if (window.tripBook) window.tripBook.go(i);
        p.classList.remove('turn-next', 'turn-prev');
        if (mode === 'compact') {
          const wide = [...p.querySelectorAll('*')].filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > vw + 1 || r.left < -1) && !el.closest('.table-wrap, .ph'); });
          if (wide.length) overflowX.push({ page: i + 1, el: wide.slice(0, 3).map(el => el.tagName.toLowerCase() + '.' + [...el.classList].join('.')) });
        }
        const scale = mode === 'book' ? parseFloat(getComputedStyle(doc).getPropertyValue('--scale')) || 1 : 1;
        const sel = 'a, button, .check, summary';
        [...p.querySelectorAll(sel), ...document.querySelectorAll('.dock a, .dock button')].forEach(el => {
          if (el.offsetParent === null || el.closest('.no-print-check')) return;
          const r = el.getBoundingClientRect();
          if (!r.width) return;
          targetCount++;
          const w = r.width, h = r.height;
          if (mode === 'compact' && (w < 43.5 || h < 43.5) && !el.matches('.source a, .essay-sources a, .link-line a, .print-url, .toc-page')) small.push({ page: i + 1, el: (el.className || el.tagName) + ' ' + (el.textContent || '').trim().slice(0, 12), w: Math.round(w), h: Math.round(h) });
        });
      });
      if (window.tripBook) window.tripBook.go(0);
      const fonts = [...document.fonts].filter(f => f.status === 'loaded').map(f => f.family);
      return { mode, width: vw, pageCount: pages.length, overflow: doc.scrollWidth - doc.clientWidth, overflowX, targetCount, small, fonts };
    })()`);
    // 互動冒煙測試：目錄連結、索引標籤、方向鍵、行程卡片詳情
    metrics.interact = await evaluate(`(() => {
      const cur = () => document.querySelector('.page.is-current');
      const res = {};
      window.tripBook.go(1);
      const tocLink = cur().querySelector('.toc-list a[href="#ch-days"]');
      if (tocLink) { tocLink.click(); res.toc = cur().dataset.chapter === 'days'; }
      const tab = cur().querySelector('.tab[href="#ch-overview"]');
      if (tab) { tab.click(); res.tab = cur().dataset.chapter === 'overview'; }
      const before = Number(cur().dataset.page);
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }));
      res.arrow = Number(cur().dataset.page) === before + 1;
      const dayLink = document.querySelector('.day-card');
      if (dayLink) { window.tripBook.go(Number(dayLink.closest('.page').dataset.page) - 1); dayLink.click(); res.dayCard = !!cur().querySelector('.day-layout'); }
      const open = cur().querySelector('[data-detail]');
      if (open) { open.click(); const d = document.getElementById('detail'); res.detail = d.open && d.querySelector('.info-entry') !== null; d.close(); }
      window.tripBook.go(0);
      return res;
    })()`);

    // 以列印版面（= 書本模式的固定頁面）檢查每一頁內容是否超出版心
    await send('Emulation.setEmulatedMedia', { media: 'print' });
    await new Promise((r) => setTimeout(r, 150));
    metrics.pageOverflow = await evaluate(`(() => {
      const out = [];
      document.querySelectorAll('.page').forEach((p, i) => {
        const body = p.querySelector('.page-body');
        if (!body) return;
        const b = body.getBoundingClientRect();
        const bad = [...body.querySelectorAll('*')].filter(el => {
          const r = el.getBoundingClientRect();
          if (!r.width || !r.height) return false;
          const cs = getComputedStyle(el);
          if (cs.position === 'absolute' && el.closest('.tape, .postmark')) return false;
          return r.bottom > b.bottom + 2 || r.right > b.right + 2;
        });
        if (bad.length) out.push({ page: i + 1, label: (p.getAttribute('aria-label') || '').split('：')[1], over: Math.round(Math.max(...bad.map(el => Math.max(el.getBoundingClientRect().bottom - b.bottom, el.getBoundingClientRect().right - b.right)))), el: bad.slice(0, 3).map(el => el.tagName.toLowerCase() + '.' + [...el.classList].join('.')) });
      });
      return out;
    })()`);
    await send('Emulation.setEmulatedMedia', { media: '' });
    const external = events
      .filter((e) => e.method === 'Network.requestWillBeSent')
      .map((e) => e.params.request.url)
      .filter((u) => !u.startsWith('file:') && !u.startsWith('data:') && !u.startsWith('about:'));

    if (shot) {
      await evaluate('window.tripBook && window.tripBook.go(0)');
      const r = await send('Page.captureScreenshot', { format: 'png' });
      writeFileSync(shot, Buffer.from(r.data, 'base64'));
    }
    if (shotsDir) {
      mkdirSync(shotsDir, { recursive: true });
      for (let i = 0; i < metrics.pageCount; i++) {
        await evaluate(`window.tripBook && window.tripBook.go(${i}); document.querySelectorAll('.page').forEach(p => p.classList.remove('turn-next','turn-prev'))`);
        await new Promise((res) => setTimeout(res, 60));
        const r = await send('Page.captureScreenshot', { format: 'png' });
        writeFileSync(path.join(shotsDir, `page-${String(i + 1).padStart(2, '0')}.png`), Buffer.from(r.data, 'base64'));
      }
    }
    let pdfInfo = null;
    if (pdf) {
      await send('Emulation.clearDeviceMetricsOverride');
      const r = await send('Page.printToPDF', { preferCSSPageSize: true, printBackground: true, displayHeaderFooter: false });
      const buf = Buffer.from(r.data, 'base64');
      writeFileSync(pdf, buf);
      const box = /\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(buf.toString('latin1'));
      const pages = (buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g) || []).length;
      pdfInfo = { pages, widthPt: box ? Number(box[1]) : null, heightPt: box ? Number(box[2]) : null };
    }
    ws.close();
    return { ...metrics, external, pdf: pdfInfo };
  } finally {
    proc.kill('SIGKILL');
    try { rmSync(profile, { recursive: true, force: true }); } catch { /* 忽略 */ }
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { values, positionals } = parseArgs({ allowPositionals: true, options: { width: { type: 'string', default: '375' }, height: { type: 'string', default: '812' }, shot: { type: 'string' }, shots: { type: 'string' }, pdf: { type: 'string' } } });
  if (!positionals[0]) {
    console.log('用法：node scripts/check-layout.mjs <html 檔> [--width 375 --height 812] [--shot a.png] [--shots 資料夾] [--pdf a.pdf]');
    process.exit(2);
  }
  const r = await checkLayout(positionals[0], { width: Number(values.width), height: Number(values.height), shot: values.shot, shotsDir: values.shots, pdf: values.pdf });
  let fail = false;
  console.log(`視窗 ${values.width}×${values.height}，模式：${{ book: '書本（翻頁）', compact: '精簡（手機）', flow: '一般捲動' }[r.mode]}，共 ${r.pageCount} 頁，字型：${[...new Set(r.fonts)].join('、') || '（無）'}`);
  if (r.overflow > 0 || r.overflowX.length) { fail = true; console.log('✘ 有橫向超出：', JSON.stringify(r.overflowX.slice(0, 5))); } else console.log('✔ 無橫向捲動');
  if (r.mode === 'compact') {
    if (r.small.length) { fail = true; console.log(`✘ ${r.small.length} 個觸控目標小於 44px：`, r.small.slice(0, 10)); } else console.log(`✔ ${r.targetCount} 個觸控目標皆至少 44×44px`);
  }
  if (r.pageOverflow.length) { fail = true; console.log(`✘ ${r.pageOverflow.length} 頁內容超出版面（A4 橫向）：`); for (const p of r.pageOverflow) console.log(`   第 ${p.page} 頁 ${p.label}：超出 ${p.over}px  ${p.el.join('、')}`); } else console.log('✔ 每一頁內容都在 A4 版面內');
  const it = r.interact || {};
  const itBad = Object.entries(it).filter(([, v]) => !v).map(([k]) => k);
  if (itBad.length) { fail = true; console.log('✘ 互動測試失敗：', itBad.join('、')); } else console.log(`✔ 互動正常（目錄連結、索引標籤、方向鍵翻頁、每日索引卡、行程詳情：${Object.keys(it).length} 項）`);
  if (r.external.length) { fail = true; console.log('✘ 執行期請求了外部資源：', r.external); } else console.log('✔ 沒有載入任何外部資源');
  if (r.pdf) console.log(`列印 PDF：${r.pdf.pages} 頁，頁面 ${r.pdf.widthPt}×${r.pdf.heightPt} pt（A4 橫向為 841.9×595.3）`);
  process.exit(fail ? 1 : 0);
}
