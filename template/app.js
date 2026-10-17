// 旅行手札前端互動：翻頁（書本模式／手機精簡模式）、章節跳轉、勾選清單、今天標示、
// 詳細資訊、複製、展示模式。全部在本機執行，不連網；localStorage 無法使用時頁面照常顯示。
(function () {
  'use strict';

  var root = document.documentElement;
  var book = document.getElementById('book');
  if (!book) return;
  var pages = Array.prototype.slice.call(document.querySelectorAll('.page'));
  var total = pages.length;
  var printEdition = root.classList.contains('print-edition');

  // ── localStorage（一律包 try/catch）────────────────────
  var store = {
    get: function (k) { try { return window.localStorage.getItem(k); } catch (e) { return null; } },
    set: function (k, v) { try { window.localStorage.setItem(k, v); return true; } catch (e) { return false; } }
  };

  // ── 提示訊息 ─────────────────────────────────────────
  var toastEl = document.querySelector('[data-toast]');
  var toastTimer = null;
  function toast(msg) {
    if (!toastEl) return;
    toastEl.textContent = msg;
    toastEl.classList.add('is-on');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-on'); }, 2200);
  }

  // ── 版面模式：寬敞螢幕用書本模式，手機等小螢幕用精簡模式 ──
  var PAGE_W = 1122.52; // 297mm
  var PAGE_H = 793.7;   // 210mm
  var mode = root.classList.contains('mode-book') ? 'book' : root.classList.contains('mode-compact') ? 'compact' : '';
  function layout() {
    if (printEdition) return;
    var w = window.innerWidth;
    var h = window.innerHeight;
    var scale = Math.min((w - 140) / PAGE_W, (h - 104) / PAGE_H);
    var next = window.__tripPickMode ? window.__tripPickMode() : 'book';
    if (next !== mode) {
      root.classList.remove('mode-book', 'mode-compact');
      root.classList.add('mode-' + next);
      mode = next;
    }
    if (mode === 'book') {
      var s = Math.min(scale, 1.4);
      var x = (w - PAGE_W * s) / 2;
      var y = Math.max(12, (h - 64 - 16 - PAGE_H * s) / 2);
      root.style.setProperty('--scale', s.toFixed(4));
      root.style.setProperty('--x', x.toFixed(1) + 'px');
      root.style.setProperty('--y', y.toFixed(1) + 'px');
    }
  }

  // ── 翻頁 ─────────────────────────────────────────────
  var current = 0;
  var pageNoEl = document.querySelector('[data-page-no]');
  var pageLabelEl = document.querySelector('[data-page-label]');
  var prevBtns = document.querySelectorAll('[data-prev]');
  var nextBtns = document.querySelectorAll('[data-next]');

  function labelOf(p) {
    var l = p.getAttribute('aria-label') || '';
    var i = l.indexOf('：');
    return i >= 0 ? l.slice(i + 1) : l;
  }

  function go(index, opts) {
    opts = opts || {};
    if (index < 0 || index >= total) return;
    var dir = index > current ? 'turn-next' : index < current ? 'turn-prev' : '';
    var prevPage = pages[current];
    current = index;
    pages.forEach(function (p, i) {
      var on = i === index;
      p.classList.toggle('is-current', on);
      p.classList.remove('turn-next', 'turn-prev');
      if (mode) p.setAttribute('aria-hidden', on ? 'false' : 'true');
    });
    var page = pages[index];
    if (dir && prevPage !== page && mode) {
      void page.offsetWidth;
      page.classList.add(dir);
    }
    if (pageNoEl) pageNoEl.textContent = String(index + 1);
    if (pageLabelEl) pageLabelEl.textContent = labelOf(page);
    Array.prototype.forEach.call(prevBtns, function (b) { b.disabled = index === 0; });
    Array.prototype.forEach.call(nextBtns, function (b) { b.disabled = index === total - 1; });
    var main = page.querySelector('.page-main');
    if (main) main.scrollTop = 0;
    if (opts.target && mode === 'compact' && opts.target !== page) {
      opts.target.scrollIntoView({ block: 'start' });
    }
    if (opts.focus) {
      page.setAttribute('tabindex', '-1');
      page.focus({ preventScroll: true });
    }
    if (!opts.silent) {
      try { history.replaceState(null, '', '#page-' + (index + 1)); } catch (e) { /* file:// 某些瀏覽器不允許，忽略 */ }
    }
  }

  function goToHash(hash, opts) {
    if (!hash || hash === '#') return false;
    var id = decodeURIComponent(hash.slice(1));
    var el = document.getElementById(id);
    if (!el) return false;
    var page = el.classList.contains('page') ? el : el.closest('.page');
    if (!page) return false;
    go(pages.indexOf(page), { target: el, focus: opts && opts.focus, silent: opts && opts.silent });
    return true;
  }

  if (!printEdition) {
    layout();
    window.addEventListener('resize', layout);
    if (!goToHash(location.hash, { silent: true })) go(0, { silent: true });

    Array.prototype.forEach.call(prevBtns, function (b) { b.addEventListener('click', function () { go(current - 1); }); });
    Array.prototype.forEach.call(nextBtns, function (b) { b.addEventListener('click', function () { go(current + 1); }); });

    document.addEventListener('keydown', function (ev) {
      if (document.querySelector('dialog[open]')) return;
      var t = ev.target;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
      var k = ev.key;
      if (k === 'ArrowRight' || k === 'PageDown') { go(current + 1); ev.preventDefault(); }
      else if (k === 'ArrowLeft' || k === 'PageUp') { go(current - 1); ev.preventDefault(); }
      else if (k === 'Home') { go(0); ev.preventDefault(); }
      else if (k === 'End') { go(total - 1); ev.preventDefault(); }
    });

    // 觸控滑動翻頁（水平位移明顯大於垂直位移才算）
    var sx = 0, sy = 0, st = 0, tracking = false;
    book.addEventListener('touchstart', function (ev) {
      if (ev.touches.length !== 1) { tracking = false; return; }
      sx = ev.touches[0].clientX; sy = ev.touches[0].clientY; st = Date.now(); tracking = true;
    }, { passive: true });
    book.addEventListener('touchend', function (ev) {
      if (!tracking) return;
      tracking = false;
      var t = ev.changedTouches[0];
      var dx = t.clientX - sx, dy = t.clientY - sy;
      if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 1.8 && Date.now() - st < 800) go(current + (dx < 0 ? 1 : -1));
    }, { passive: true });
  }

  // 供自動化檢查（scripts/check-layout.mjs）翻到指定頁
  window.tripBook = { go: function (i) { go(i, { silent: true }); }, total: total };

  // 頁內連結（目錄、索引標籤、每日索引卡）：翻到目標所在的頁
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest ? ev.target.closest('a[href^="#"]') : null;
    if (!a || printEdition) return;
    var href = a.getAttribute('href');
    if (href === '#') return;
    var dlg = a.closest('dialog');
    if (goToHash(href, { focus: true })) {
      ev.preventDefault();
      if (dlg) closeDialog(dlg);
    }
  });

  // ── 對話框 ───────────────────────────────────────────
  function openDialog(d) {
    if (!d) return;
    if (typeof d.showModal === 'function') d.showModal();
    else d.setAttribute('open', '');
  }
  function closeDialog(d) {
    if (!d) return;
    if (typeof d.close === 'function') d.close();
    else d.removeAttribute('open');
  }
  var toc = document.getElementById('toc');
  var openToc = document.querySelector('[data-open-toc]');
  if (openToc && toc) openToc.addEventListener('click', function () { openDialog(toc); });
  Array.prototype.forEach.call(document.querySelectorAll('dialog'), function (d) {
    d.addEventListener('click', function (ev) { if (ev.target === d) closeDialog(d); });
  });
  Array.prototype.forEach.call(document.querySelectorAll('[data-close]'), function (btn) {
    btn.addEventListener('click', function () { closeDialog(btn.closest('dialog')); });
  });

  // 行程卡片 → 詳細資訊（內容取自「地址與資訊」頁的同一筆資料）
  var detail = document.getElementById('detail');
  var detailBody = document.querySelector('[data-detail-body]');
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-detail]') : null;
    if (!btn || !detail || !detailBody) return;
    var src = document.getElementById(btn.getAttribute('data-detail'));
    if (!src) return;
    var clone = src.cloneNode(true);
    clone.removeAttribute('id');
    Array.prototype.forEach.call(clone.querySelectorAll('[id]'), function (n) { n.removeAttribute('id'); });
    detailBody.innerHTML = '';
    detailBody.appendChild(clone);
    openDialog(detail);
  });

  // ── 勾選清單 ─────────────────────────────────────────
  var storageWarned = false;
  Array.prototype.forEach.call(document.querySelectorAll('input[data-check]'), function (box) {
    var key = 'trip-check:' + box.getAttribute('data-check');
    var saved = store.get(key);
    if (saved === '1') box.checked = true;
    else if (saved === '0') box.checked = false;
    box.addEventListener('change', function () {
      var ok = store.set(key, box.checked ? '1' : '0');
      if (!ok && !storageWarned) {
        storageWarned = true;
        toast('這個瀏覽器無法儲存勾選狀態，重新開啟後會還原');
      }
    });
  });

  // ── 今天標示 ─────────────────────────────────────────
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  var now = new Date();
  var today = now.getFullYear() + '-' + pad(now.getMonth() + 1) + '-' + pad(now.getDate());
  var start = book.getAttribute('data-start');
  var end = book.getAttribute('data-end');
  var todayEl = document.getElementById('day-' + today);
  var dockToday = document.querySelector('[data-dock-today]');
  if (todayEl && today >= start && today <= end) {
    var n = Math.round((Date.parse(today) - Date.parse(start)) / 86400000) + 1;
    pages.forEach(function (p) {
      var layoutEl = p.querySelector('.day-layout');
      if (layoutEl && layoutEl.getAttribute('data-date') === today) p.classList.add('is-today');
    });
    Array.prototype.forEach.call(document.querySelectorAll('[data-day-link="' + today + '"]'), function (a) {
      a.classList.add('is-today');
      a.setAttribute('aria-current', 'date');
    });
    var banner = document.querySelector('[data-today-banner]');
    if (banner) {
      banner.hidden = false;
      var nEl = banner.querySelector('[data-today-n]');
      if (nEl) nEl.textContent = String(n);
      var link = banner.querySelector('[data-today-link]');
      if (link) link.setAttribute('href', '#day-' + today);
    }
    if (dockToday) {
      dockToday.setAttribute('href', '#day-' + today);
      dockToday.removeAttribute('aria-disabled');
      dockToday.classList.add('is-active');
    }
  } else if (dockToday) {
    dockToday.addEventListener('click', function (ev) {
      ev.preventDefault();
      ev.stopPropagation();
      if (today < start) toast('旅程還沒開始，出發日是 ' + start);
      else toast('旅程已經結束，期待下一趟');
    }, true);
  }

  // ── 一鍵複製 ─────────────────────────────────────────
  function fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    var ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    document.body.removeChild(ta);
    return ok;
  }
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-copy]') : null;
    if (!btn) return;
    var text = btn.getAttribute('data-copy');
    var done = function () { toast('已複製'); };
    var fail = function () { if (fallbackCopy(text)) done(); else toast('複製失敗，請長按文字自行選取'); };
    if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(done, fail);
    else fail();
  });

  // ── 展示模式 ─────────────────────────────────────────
  var showcase = document.getElementById('showcase');
  document.addEventListener('click', function (ev) {
    var btn = ev.target.closest ? ev.target.closest('[data-show-local]') : null;
    if (!btn || !showcase) return;
    var local = showcase.querySelector('[data-showcase-local]');
    local.textContent = btn.getAttribute('data-show-local');
    local.setAttribute('lang', btn.getAttribute('data-show-lang') || '');
    showcase.querySelector('[data-showcase-zh]').textContent = btn.getAttribute('data-show-zh') || '';
    showcase.querySelector('[data-showcase-hint]').textContent = btn.getAttribute('data-show-hint') || '';
    openDialog(showcase);
  });
})();
