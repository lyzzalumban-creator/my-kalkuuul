/* Kalkuuul — kalkulator + konverter mata uang (kurs: fawazahmed0/exchange-api) */
(() => {
  'use strict';

  /* ======================================================================
   *  Konstanta
   * ==================================================================== */
  const STORE_KEY = 'kalkuuul.v1';
  const RATE_URLS = [
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/usd.json',
    'https://latest.currency-api.pages.dev/v1/currencies/usd.json',
  ];
  const NAME_URLS = [
    'https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies.json',
    'https://latest.currency-api.pages.dev/v1/currencies.json',
  ];
  const STALE_MS = 30 * 60 * 1000;
  const MAX_ROWS = 4, MIN_ROWS = 2, MAX_HISTORY = 100;
  const OPS = '+−×÷';
  const ZERO_DEC = new Set(['idr', 'jpy', 'krw', 'vnd', 'clp', 'pyg', 'ugx', 'rwf', 'xaf', 'xof', 'xpf', 'kmf', 'gnf', 'bif', 'djf', 'isk', 'vuv']);
  const FIAT = ('aed afn all amd ang aoa ars aud awg azn bam bbd bdt bgn bhd bif bmd bnd bob brl bsd btn bwp byn bzd cad cdf chf clp cny cop crc cup cve czk djf dkk dop dzd egp ern etb eur fjd fkp gbp gel ghs gip gmd gnf gtq gyd hkd hnl htg huf idr ils inr iqd irr isk jmd jod jpy kes kgs khr kmf kpw krw kwd kyd kzt lak lbp lkr lrd lsl lyd mad mdl mga mkd mmk mnt mop mru mur mvr mwk mxn myr mzn nad ngn nio nok npr nzd omr pab pen pgk php pkr pln pyg qar ron rsd rub rwf sar sbd scr sdg sek sgd shp sle sos srd ssp stn syp szl thb tjs tmt tnd top try ttd twd tzs uah ugx usd uyu uzs ves vnd vuv wst xaf xcd xof xpf yer zar zmw').split(' ');
  const FLAG_OVERRIDE = { eur: 'eu', xaf: 'cm', xof: 'sn', xcd: 'ag', xpf: 'pf', ang: 'cw', anq: 'cw' };

  /* ======================================================================
   *  State + penyimpanan
   * ==================================================================== */
  const defaults = {
    mode: 'calc',
    currencies: ['sgd', 'myr', 'idr', 'usd'],
    active: 3,
    decimals: 2,
    haptics: true,
    calcHistory: [],
    convHistory: [],
    rates: null,          // { date, map, fetchedAt }
    names: null,          // { code: name }
    conv: { expr: '', done: false },
  };
  const S = load();
  const calc = { expr: '', done: false, lastExpr: '' };
  let convLast = 0; // nilai valid terakhir di konverter

  function load() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
      if (raw && typeof raw === 'object') return Object.assign(structuredClone(defaults), raw);
    } catch (e) { /* abaikan */ }
    return structuredClone(defaults);
  }
  let saveTimer = 0;
  function save() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try { localStorage.setItem(STORE_KEY, JSON.stringify(S)); } catch (e) { /* penuh / diblokir */ }
    }, 150);
  }

  /* ======================================================================
   *  Mesin hitung (parser aman, tanpa eval)
   * ==================================================================== */
  function tokenize(s) {
    const re = /\d+\.?\d*|\.\d+|[+−×÷()%]/g;
    const out = s.match(re) || [];
    if (out.join('') !== s) throw new Error('Format tidak valid');
    return out;
  }

  /** Hitung ekspresi. Melempar Error bila tidak valid. Mengembalikan null bila kosong. */
  function evaluate(expr) {
    let s = expr.replace(/[+−×÷(]+$/, '');
    if (!s || s === '−') return null;
    const open = (s.match(/\(/g) || []).length - (s.match(/\)/g) || []).length;
    if (open < 0) throw new Error('Format tidak valid');
    s += ')'.repeat(open);
    const t = tokenize(s);
    let i = 0;
    const peek = () => t[i];
    const isNum = (x) => x !== undefined && /^[\d.]/.test(x);

    function expr_() {
      let l = term();
      while (peek() === '+' || peek() === '−') {
        const op = t[i++];
        const r = term();
        const rv = r.pct ? l.v * r.v : r.v; // a + b%  =>  a + a×b/100
        l = { v: op === '+' ? l.v + rv : l.v - rv, pct: false };
      }
      return l;
    }
    function term() {
      let l = factor();
      for (;;) {
        const p = peek();
        if (p === '×' || p === '÷') {
          i++;
          const r = factor();
          if (p === '÷') {
            if (r.v === 0) throw new Error('Tidak bisa dibagi nol');
            l = { v: l.v / r.v, pct: false };
          } else l = { v: l.v * r.v, pct: false };
        } else if (p === '(' || isNum(p)) { // perkalian implisit: 2(3)
          const r = factor();
          l = { v: l.v * r.v, pct: false };
        } else break;
      }
      return l;
    }
    function factor() {
      const p = peek();
      let f;
      if (p === '−') { i++; const x = factor(); return { v: -x.v, pct: x.pct }; }
      if (p === '+') { i++; return factor(); }
      if (isNum(p)) { i++; f = { v: parseFloat(p), pct: false }; }
      else if (p === '(') {
        i++;
        const e = expr_();
        if (peek() !== ')') throw new Error('Format tidak valid');
        i++;
        f = { v: e.v, pct: false };
      } else throw new Error('Format tidak valid');
      while (peek() === '%') { i++; f = { v: f.v / 100, pct: true }; }
      return f;
    }

    const res = expr_();
    if (i !== t.length) throw new Error('Format tidak valid');
    const v = parseFloat(res.v.toPrecision(12));
    if (!isFinite(v) || Math.abs(v) >= 1e21) throw new Error('Angka terlalu besar');
    return v === 0 ? 0 : v;
  }
  const tryEval = (e) => { try { return evaluate(e); } catch (_) { return null; } };

  /** Angka -> string internal (titik desimal, tanda − untuk negatif) */
  function plain(n, maxDec = 12) {
    const neg = n < 0;
    let s = Math.abs(n).toFixed(maxDec);
    if (s.includes('.')) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return (neg && s !== '0' ? '−' : '') + s;
  }
  const group = (i) => i.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  /** Angka -> tampilan Indonesia (1.234,5) */
  function fmt(n, maxDec = 10) {
    const p = plain(n, maxDec);
    const neg = p.startsWith('−');
    const [i, f] = (neg ? p.slice(1) : p).split('.');
    return (neg ? '−' : '') + group(i) + (f ? ',' + f : '');
  }
  /** Ekspresi internal -> tampilan (kelompok ribuan, koma desimal) */
  function fmtExpr(e) {
    return e.replace(/\d+\.?\d*|\.\d+/g, (tok) => {
      const [i, f] = tok.split('.');
      return tok.includes('.') ? group(i) + ',' + (f || '') : group(i);
    });
  }

  /** Tekan tombol pada state {expr, done}. */
  function press(st, k) {
    const e = st.expr;
    const fresh = () => { if (st.done) { st.expr = ''; st.done = false; } return st.expr; };
    if (/^\d$/.test(k)) {
      let x = fresh();
      if (/[)%]$/.test(x)) x += '×';
      const tok = x.match(/[0-9.]*$/)[0];
      if (tok.replace('.', '').length >= 15) return;
      if (tok === '0') x = x.slice(0, -1);
      st.expr = x + k;
    } else if (k === '.') {
      let x = fresh();
      const tok = x.match(/[0-9.]*$/)[0];
      if (tok.includes('.')) return;
      if (!tok) { if (/[)%]$/.test(x)) x += '×'; x += '0'; }
      st.expr = x + '.';
    } else if (OPS.includes(k)) {
      st.done = false;
      if (!e) { if (k === '−') st.expr = '−'; return; }
      if (e === '−') return;
      const l = e.slice(-1);
      if (l === '(') { if (k === '−') st.expr = e + '−'; return; }
      st.expr = OPS.includes(l) ? e.slice(0, -1) + k : e + k;
    } else if (k === '%') {
      st.done = false;
      if (/[\d)%]$/.test(e)) st.expr = e + '%';
    } else if (k === 'paren') {
      st.done = false;
      const open = (e.match(/\(/g) || []).length, close = (e.match(/\)/g) || []).length;
      const afterVal = /[\d)%]$/.test(e);
      if (open > close && afterVal) st.expr = e + ')';
      else st.expr = e + (afterVal ? '×(' : '(');
    } else if (k === 'back') {
      st.expr = e.slice(0, -1); st.done = false;
    } else if (k === 'clear') {
      st.expr = ''; st.done = false; st.lastExpr = '';
    }
  }

  /* ======================================================================
   *  Util DOM
   * ==================================================================== */
  const $ = (id) => document.getElementById(id);
  const app = $('app');
  const h = (tag, attrs = {}, ...kids) => {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === 'class') el.className = v;
      else if (k === 'text') el.textContent = v;
      else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (v !== false && v != null) el.setAttribute(k, v);
    }
    for (const kid of kids.flat()) if (kid != null) el.append(kid.nodeType ? kid : document.createTextNode(kid));
    return el;
  };
  let toastTimer = 0;
  function toast(msg) {
    const t = $('toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { t.hidden = true; }, 1800);
  }
  const buzz = (ms = 8) => { if (S.haptics && navigator.vibrate) try { navigator.vibrate(ms); } catch (_) { /* */ } };

  /* ======================================================================
   *  Keypad
   * ==================================================================== */
  const ICON_BACK = '<svg viewBox="0 0 24 24"><path d="M22 3H7c-.69 0-1.23.35-1.59.88L0 12l5.41 8.11c.36.53.9.89 1.59.89h15a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2zm-3 12.59L17.59 17 14 13.41 10.41 17 9 15.59 12.59 12 9 8.41 10.41 7 14 10.59 17.59 7 19 8.41 15.41 12 19 15.59z"/></svg>';
  const ICON_ARROW = '<svg viewBox="0 0 24 24"><path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z"/></svg>';
  const ICON_PCT = '<svg viewBox="0 0 24 24"><path d="M7.5 11C9.43 11 11 9.43 11 7.5S9.43 4 7.5 4 4 5.57 4 7.5 5.57 11 7.5 11zm0-5C8.33 6 9 6.67 9 7.5S8.33 9 7.5 9 6 8.33 6 7.5 6.67 6 7.5 6zM4.0 20 20 4l-1.41-1.41-16 16L4 20zm12.5-9c-1.93 0-3.5 1.57-3.5 3.5s1.57 3.5 3.5 3.5 3.5-1.57 3.5-3.5-1.57-3.5-3.5-3.5zm0 5c-.83 0-1.5-.67-1.5-1.5s.67-1.5 1.5-1.5 1.5.67 1.5 1.5-.67 1.5-1.5 1.5z"/></svg>';

  const sym = (d) => `<svg class="sym" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const ICON_PLUS = sym('<path d="M12 5v14M5 12h14"/>');
  const ICON_MINUS = sym('<path d="M5 12h14"/>');
  const ICON_TIMES = sym('<path d="M6 6l12 12M18 6 6 18"/>');
  const ICON_DIV = sym('<path d="M5 12h14"/><circle class="dot" cx="12" cy="5.5" r="1.4"/><circle class="dot" cx="12" cy="18.5" r="1.4"/>');
  const ICON_EQ = sym('<path d="M5 9h14M5 15h14"/>');

  const CALC_LAYOUT = [
    ['AC', 'clear', 'ac'], ['( )', 'paren', 'fn'], ['%', '%', 'fn'], [ICON_DIV, '÷', 'op', true],
    ['7', '7'], ['8', '8'], ['9', '9'], [ICON_TIMES, '×', 'op', true],
    ['4', '4'], ['5', '5'], ['6', '6'], [ICON_MINUS, '−', 'op', true],
    ['1', '1'], ['2', '2'], ['3', '3'], [ICON_PLUS, '+', 'op', true],
    ['0', '0'], [',', '.'], [ICON_BACK, 'back', '', true], [ICON_EQ, 'eq', 'eq', true],
  ];
  const CONV_LAYOUT = [
    ['C', 'clear', 'ac'], [ICON_ARROW, 'back', 'fn', true], [ICON_PCT, '%', 'fn', true], [ICON_DIV, '÷', 'op', true],
    ['7', '7'], ['8', '8'], ['9', '9'], [ICON_TIMES, '×', 'op', true],
    ['4', '4'], ['5', '5'], ['6', '6'], [ICON_MINUS, '−', 'op', true],
    ['1', '1'], ['2', '2'], ['3', '3'], [ICON_PLUS, '+', 'op', true],
    ['0', '0', 'wide'], [',', '.'], [ICON_EQ, 'eq', 'eq', true],
  ];

  function buildKeys(container, layout, handler) {
    layout.forEach(([label, key, cls, html]) => {
      const b = h('button', { class: cls || '', 'data-k': key, type: 'button', 'aria-label': key === 'back' ? 'Hapus' : null });
      if (html) b.innerHTML = label; else b.textContent = label;
      let timer = 0;
      const release = () => { clearTimeout(timer); b.classList.remove('pressed'); };
      // pointerdown: tombol langsung bereaksi saat disentuh (tanpa menunggu jari diangkat),
      // dan tiap jari dihitung sendiri-sendiri sehingga ketukan cepat bergantian tidak hilang.
      b.addEventListener('pointerdown', (e) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.preventDefault();
        b.classList.add('pressed');
        buzz(); handler(key);
        if (key === 'back') { clearTimeout(timer); timer = setTimeout(() => { buzz(20); handler('clear'); }, 550); }
      });
      ['pointerup', 'pointerleave', 'pointercancel'].forEach((t) => b.addEventListener(t, release));
      // papan ketik / pembaca layar (click tanpa sentuhan, detail = 0)
      b.addEventListener('click', (e) => { if (e.detail === 0) handler(key); });
      container.append(b);
    });
  }

  /* ======================================================================
   *  Mode kalkulator
   * ==================================================================== */
  const calcExpr = $('calcExpr'), calcExprText = $('calcExprText'), calcPreview = $('calcPreview');

  /** Kecilkan huruf ekspresi agar tetap satu baris; baru turun baris kalau sudah paling kecil */
  function fitCalcExpr() {
    calcExpr.style.fontSize = '';
    calcExpr.style.whiteSpace = 'nowrap';
    const base = parseFloat(getComputedStyle(calcExpr).fontSize);
    const room = calcExpr.clientWidth;
    const w = calcExpr.scrollWidth;
    if (w > room) {
      const min = 16;
      const size = Math.max(min, Math.floor((base * room) / w) - 1);
      calcExpr.style.fontSize = size + 'px';
      if (calcExpr.scrollWidth > room && size > min) calcExpr.style.fontSize = size - 1 + 'px';
    }
    calcExpr.style.whiteSpace = calcExpr.scrollWidth > calcExpr.clientWidth ? '' : 'nowrap';
  }
  window.addEventListener('resize', () => renderCalc());

  function renderCalc(flashErr) {
    const shown = calc.expr ? fmtExpr(calc.expr) : '0';
    calcExprText.textContent = shown;
    calcExpr.className = 'expr' + (calc.done ? ' eval' : '');
    fitCalcExpr();
    calcPreview.classList.toggle('err', !!flashErr);
    if (flashErr) { calcPreview.textContent = flashErr; return; }
    if (calc.done) { calcPreview.textContent = fmtExpr(calc.lastExpr) + ' ='; return; }
    const isPlainNumber = /^−?[\d.]+$/.test(calc.expr);
    const v = isPlainNumber ? null : tryEval(calc.expr);
    calcPreview.textContent = v === null ? '' : fmt(v);
  }

  function calcKey(k) {
    if (k === 'eq') {
      if (!calc.expr || calc.done) return;
      try {
        const v = evaluate(calc.expr);
        if (v === null) return;
        const isPlainNumber = /^−?[\d.]+$/.test(calc.expr);
        if (!isPlainNumber) {
          addHistory(S.calcHistory, { t: Date.now(), expr: calc.expr, res: plain(v) });
          calc.lastExpr = calc.expr; calc.expr = plain(v); calc.done = true;
        }
        renderCalc();
      } catch (err) { renderCalc(err.message); buzz(30); }
      return;
    }
    press(calc, k);
    renderCalc();
  }

  /* ======================================================================
   *  Kurs mata uang
   * ==================================================================== */
  async function fetchJSON(urls) {
    let lastErr;
    for (const u of urls) {
      try {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 12000);
        const r = await fetch(u, { signal: ctl.signal, cache: 'no-cache' });
        clearTimeout(to);
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return await r.json();
      } catch (e) { lastErr = e; }
    }
    throw lastErr || new Error('gagal');
  }

  let fetching = null;
  async function refreshRates(manual) {
    if (fetching) return fetching;
    $('rateStatus').classList.add('spin');
    fetching = (async () => {
      try {
        const data = await fetchJSON(RATE_URLS);
        if (!data || !data.usd) throw new Error('format kurs tidak dikenal');
        S.rates = { date: data.date, map: data.usd, fetchedAt: Date.now() };
        save();
        if (manual) toast('Kurs diperbarui');
        fetchNames();
      } catch (e) {
        if (manual) toast(navigator.onLine ? 'Gagal memuat kurs' : 'Sedang offline');
      } finally {
        fetching = null;
        $('rateStatus').classList.remove('spin');
        updateStatus(); updateRows();
      }
    })();
    return fetching;
  }
  async function fetchNames() {
    if (S.names && Object.keys(S.names).length > 50) return;
    try { const n = await fetchJSON(NAME_URLS); if (n && typeof n === 'object') { S.names = n; save(); } } catch (_) { /* nama bersifat opsional */ }
  }

  function rate(from, to) {
    const m = S.rates && S.rates.map;
    if (!m || !m[from] || !m[to]) return null;
    return m[to] / m[from];
  }

  let dn = null;
  function curName(code) {
    try { dn = dn || new Intl.DisplayNames(['id'], { type: 'currency' }); const n = dn.of(code.toUpperCase()); if (n && n.toLowerCase() !== code) return n; } catch (_) { /* */ }
    return (S.names && S.names[code]) || code.toUpperCase();
  }

  function ago(ms) {
    const m = Math.floor((Date.now() - ms) / 60000);
    if (m < 2) return 'Baru saja';
    if (m < 60) return m + ' menit lalu';
    const hr = Math.floor(m / 60);
    if (hr < 24) return hr + ' jam lalu';
    return Math.floor(hr / 24) + ' hari lalu';
  }
  function updateStatus() {
    const el = $('rateStatus');
    el.className = 'status';
    if (!S.rates) { el.textContent = navigator.onLine ? 'Memuat kurs…' : 'Offline — kurs belum ada'; el.classList.add(navigator.onLine ? 'stale' : 'err'); return; }
    const old = Date.now() - S.rates.fetchedAt > STALE_MS;
    el.textContent = (navigator.onLine ? '' : 'Offline · ') + ago(S.rates.fetchedAt) + ' · kurs ' + S.rates.date;
    if (!navigator.onLine || old) el.classList.add('stale');
  }

  /* ======================================================================
   *  Mode konverter
   * ==================================================================== */
  const rowsEl = $('convRows');
  const decFor = () => 0; // hasil konversi selalu bilangan bulat
  const fmtMoney = (v) => fmt(Math.round(v), 0);
  function flagCode(code) { return FLAG_OVERRIDE[code] || code.slice(0, 2); }
  function flagEl(code) {
    const img = h('img', { class: 'flag', alt: '', loading: 'lazy', src: `https://flagcdn.com/w80/${flagCode(code)}.png` });
    img.addEventListener('error', () => img.replaceWith(h('span', { class: 'flag', text: code.slice(0, 2).toUpperCase() })));
    return img;
  }

  function buildRows() {
    rowsEl.textContent = '';
    S.currencies.forEach((code, i) => {
      const chip = h('button', { class: 'chip', type: 'button', 'aria-label': 'Pilih ' + code.toUpperCase() + ' (ketuk lagi untuk mengganti)', onclick: () => (i === S.active ? openPicker(i) : setActive(i)) }, flagEl(code), code.toUpperCase());
      const val = h('span');
      const field = h('div', { class: 'field', role: 'button', tabindex: '0', onclick: () => setActive(i) }, val);
      rowsEl.append(h('div', { class: 'row', 'data-i': i }, chip, field));
    });
    updateRows();
  }

  function convValue() {
    const v = tryEval(S.conv.expr);
    if (v !== null) convLast = v; else if (!S.conv.expr) convLast = 0;
    return convLast;
  }
  function convertTo(i, v) {
    const from = S.currencies[S.active], to = S.currencies[i];
    if (i === S.active) return v;
    const r = rate(from, to);
    return r === null ? null : v * r;
  }

  /** Kecilkan huruf sampai teks muat di kolom */
  function fitText(field, span) {
    field.style.fontSize = '';
    const cs = getComputedStyle(field);
    const room = field.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight) - 10; // sisakan ruang untuk kursor
    const w = span.scrollWidth;
    if (w <= room) return;
    const base = parseFloat(cs.fontSize);
    let size = Math.max(12, Math.floor((base * room) / w));
    field.style.fontSize = size + 'px';
    if (span.scrollWidth > room && size > 12) field.style.fontSize = size - 1 + 'px';
  }

  // Gabungkan banyak penekanan cepat jadi satu penggambaran per frame
  let rowsQueued = false;
  function updateRows() {
    if (rowsQueued) return;
    rowsQueued = true;
    requestAnimationFrame(() => { rowsQueued = false; drawRows(); });
  }

  function drawRows() {
    const v = convValue();
    [...rowsEl.children].forEach((row, i) => {
      const code = S.currencies[i];
      const field = row.querySelector('.field'), span = field.firstChild;
      const isActive = i === S.active;
      row.classList.toggle('active', isActive);
      row.querySelector('.chip').classList.toggle('can-change', isActive);
      field.classList.toggle('cursor', isActive);
      let text;
      if (isActive) text = S.conv.expr ? fmtExpr(S.conv.expr) : '0';
      else { const c = convertTo(i, v); text = c === null ? '—' : fmtMoney(c, code); }
      if (span.textContent !== text) { span.textContent = text; fitText(field, span); }
    });
    scheduleConvAutosave();
  }

  function setActive(i) {
    if (i === S.active) return;
    if (S.conv.expr) {
      const c = convertTo(i, convValue());
      if (c !== null) { S.conv.expr = plain(c, decFor(S.currencies[i])); S.conv.done = true; }
    }
    S.active = i; save(); updateRows();
  }

  function convKey(k) {
    if (k === 'eq') {
      try {
        const v = evaluate(S.conv.expr);
        if (v !== null) { S.conv.expr = plain(v); S.conv.done = true; convLast = v; commitConversion(); }
      } catch (err) { toast(err.message); buzz(30); }
      updateRows(); save();
      return;
    }
    press(S.conv, k);
    save(); updateRows();
  }

  /* ---- riwayat konversi (otomatis setelah berhenti mengetik) ---- */
  let autoTimer = 0;
  function scheduleConvAutosave() {
    clearTimeout(autoTimer);
    if (!S.conv.expr || !S.rates) return;
    autoTimer = setTimeout(commitConversion, 2200);
  }
  function commitConversion() {
    clearTimeout(autoTimer);
    const v = tryEval(S.conv.expr);
    if (v === null || v === 0 || !S.rates) return;
    const from = S.currencies[S.active];
    const rows = S.currencies.map((c, i) => ({ c, v: convertTo(i, v) })).filter((r) => r.v !== null);
    const amount = plain(v);
    const last = S.convHistory[0];
    if (last && last.from === from && last.amount === amount && last.rows.length === rows.length && Date.now() - last.t < 60000) { last.rows = rows; last.t = Date.now(); }
    else addHistory(S.convHistory, { t: Date.now(), from, amount, rows });
    save();
  }

  function addHistory(list, item) {
    list.unshift(item);
    if (list.length > MAX_HISTORY) list.length = MAX_HISTORY;
    save();
  }

  /* ======================================================================
   *  Sheet (riwayat, mata uang, pengaturan)
   * ==================================================================== */
  const sheet = $('sheet'), scrim = $('scrim'), sheetBody = $('sheetBody');
  let sheetKind = null;

  function openSheet(title, actions) {
    $('sheetTitle').textContent = title;
    const a = $('sheetActions'); a.textContent = '';
    (actions || []).forEach((x) => a.append(x));
    sheet.hidden = false; scrim.hidden = false; sheetBody.scrollTop = 0;
  }
  function closeSheet() { sheet.hidden = true; scrim.hidden = true; sheetKind = null; sheetBody.textContent = ''; }
  $('sheetClose').addEventListener('click', closeSheet);
  scrim.addEventListener('click', closeSheet);

  const dayLabel = (t) => {
    const d = new Date(t), today = new Date();
    const start = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((start(today) - start(d)) / 864e5);
    if (diff === 0) return 'Hari ini';
    if (diff === 1) return 'Kemarin';
    return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric' });
  };
  const timeLabel = (t) => new Date(t).toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' }).replace('.', ':');

  function openHistory(tab) {
    sheetKind = 'history';
    renderHistory(tab);
  }
  function renderHistory(tab) {
    const list = tab === 'calc' ? S.calcHistory : S.convHistory;
    const clear = h('button', { class: 'text-btn', type: 'button', text: 'Hapus semua', onclick: () => {
      if (!list.length) return;
      list.length = 0; save(); renderHistory(tab); toast('Riwayat dihapus');
    } });
    openSheet('Riwayat', [clear]);
    sheetBody.textContent = '';
    sheetBody.append(h('div', { class: 'tabs' },
      h('button', { class: 'tab' + (tab === 'calc' ? ' on' : ''), type: 'button', text: 'Kalkulator', onclick: () => renderHistory('calc') }),
      h('button', { class: 'tab' + (tab === 'conv' ? ' on' : ''), type: 'button', text: 'Konversi', onclick: () => renderHistory('conv') })));
    if (!list.length) {
      sheetBody.append(h('div', { class: 'empty', text: tab === 'calc' ? 'Belum ada riwayat perhitungan.\nTekan = untuk menyimpan hasil.' : 'Belum ada riwayat konversi.\nKonversi tersimpan otomatis setelah kamu berhenti mengetik.' }));
      sheetBody.lastChild.style.whiteSpace = 'pre-line';
      return;
    }
    let lastDay = '';
    list.forEach((it) => {
      const dl = dayLabel(it.t);
      if (dl !== lastDay) { sheetBody.append(h('div', { class: 'day', text: dl })); lastDay = dl; }
      if (tab === 'calc') {
        sheetBody.append(h('button', { class: 'hist-item', type: 'button', onclick: () => {
          calc.expr = it.res; calc.done = false; calc.lastExpr = ''; setMode('calc'); renderCalc(); closeSheet();
        } },
        h('div', { class: 'hist-time', text: timeLabel(it.t) }),
        h('div', { class: 'hist-expr', text: fmtExpr(it.expr) + ' =' }),
        h('div', { class: 'hist-res', text: fmtExpr(it.res) })));
      } else {
        const others = it.rows.filter((r) => r.c !== it.from).map((r) => `${fmtMoney(r.v, r.c)} ${r.c.toUpperCase()}`).join('  ·  ');
        sheetBody.append(h('button', { class: 'hist-item', type: 'button', onclick: () => {
          const codes = it.rows.map((r) => r.c);
          S.currencies = codes.length >= MIN_ROWS ? codes : S.currencies;
          S.active = Math.max(0, S.currencies.indexOf(it.from));
          S.conv = { expr: it.amount, done: true };
          setMode('conv'); buildRows(); save(); closeSheet();
        } },
        h('div', { class: 'hist-time', text: timeLabel(it.t) }),
        h('div', { class: 'hist-res', text: `${fmtMoney(Number(it.amount.replace('−', '-')), it.from)} ${it.from.toUpperCase()}` }),
        h('div', { class: 'hist-sub', text: others })));
      }
    });
  }

  /* ---- pilih mata uang ---- */
  function allCodes() { return S.rates ? Object.keys(S.rates.map).filter((c) => S.rates.map[c]) : FIAT; }

  function openPicker(index) {            // index: ganti baris ke-i; undefined: kelola banyak
    sheetKind = 'picker';
    const multi = index === undefined;
    openSheet(multi ? 'Pilih mata uang' : 'Ganti mata uang', []);
    const search = h('input', { class: 'search', type: 'search', placeholder: 'Cari kode atau nama…', autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false' });
    const list = h('div');
    sheetBody.textContent = '';
    sheetBody.append(search);
    if (multi) sheetBody.append(h('div', { class: 'hint', text: `Pilih ${MIN_ROWS}–${MAX_ROWS} mata uang. Terpilih: ${S.currencies.length}` }));
    if (!S.rates) sheetBody.append(h('div', { class: 'hint', text: 'Kurs belum termuat — daftar menampilkan mata uang umum.' }));
    sheetBody.append(list);

    const render = () => {
      const q = search.value.trim().toLowerCase();
      const pool = q ? allCodes() : allCodes().filter((c) => FIAT.includes(c));
      let codes = pool.filter((c) => !q || c.includes(q) || curName(c).toLowerCase().includes(q));
      const sel = new Set(S.currencies);
      codes.sort((a, b) => (sel.has(b) - sel.has(a)) || a.localeCompare(b));
      list.textContent = '';
      codes.slice(0, 200).forEach((c) => {
        const on = sel.has(c);
        list.append(h('button', { class: 'cur-item' + (on ? ' on' : ''), type: 'button', onclick: () => pick(c) },
          flagEl(c), h('span', { class: 'code', text: c.toUpperCase() }), h('span', { class: 'name', text: curName(c) }), multi ? h('span', { class: 'check' }) : null));
      });
      if (!codes.length) list.append(h('div', { class: 'empty', text: 'Tidak ditemukan' }));
    };
    const pick = (c) => {
      if (multi) {
        const at = S.currencies.indexOf(c);
        if (at >= 0) {
          if (S.currencies.length <= MIN_ROWS) return toast(`Minimal ${MIN_ROWS} mata uang`);
          const activeCode = S.currencies[S.active];
          S.currencies.splice(at, 1);
          S.active = Math.max(0, S.currencies.indexOf(activeCode));
          if (activeCode === c) { S.active = 0; S.conv = { expr: '', done: false }; }
        } else {
          if (S.currencies.length >= MAX_ROWS) return toast(`Maksimal ${MAX_ROWS} mata uang`);
          S.currencies.push(c);
        }
        save(); buildRows(); render();
        sheetBody.querySelector('.hint').textContent = `Pilih ${MIN_ROWS}–${MAX_ROWS} mata uang. Terpilih: ${S.currencies.length}`;
      } else {
        const at = S.currencies.indexOf(c);
        const old = S.currencies[index];
        if (at >= 0 && at !== index) S.currencies[at] = old;   // tukar posisi
        S.currencies[index] = c;
        save(); buildRows(); closeSheet();
      }
    };
    search.addEventListener('input', render);
    render();
  }

  /* ---- pengaturan ---- */
  function openSettings() {
    sheetKind = 'settings';
    openSheet('Pengaturan', []);
    const rateInfo = S.rates ? `Kurs tanggal ${S.rates.date} · diambil ${ago(S.rates.fetchedAt).toLowerCase()}` : 'Kurs belum termuat';
    sheetBody.textContent = '';
    sheetBody.append(
      h('div', { class: 'set-group' }, h('div', { class: 'set-label', text: 'Getar saat menekan tombol' }), h('div', { class: 'seg' },
        h('button', { type: 'button', class: S.haptics ? 'on' : '', text: 'Hidup', onclick: () => { S.haptics = true; save(); openSettings(); } }),
        h('button', { type: 'button', class: !S.haptics ? 'on' : '', text: 'Mati', onclick: () => { S.haptics = false; save(); openSettings(); } }))),
      h('div', { class: 'set-group' },
        h('div', { class: 'set-label', text: rateInfo }),
        h('button', { class: 'set-btn', type: 'button', text: 'Perbarui kurs sekarang', onclick: () => { closeSheet(); refreshRates(true); } }),
        h('button', { class: 'set-btn danger', type: 'button', text: 'Hapus riwayat kalkulator', onclick: () => { S.calcHistory = []; save(); toast('Riwayat kalkulator dihapus'); } }),
        h('button', { class: 'set-btn danger', type: 'button', text: 'Hapus riwayat konversi', onclick: () => { S.convHistory = []; save(); toast('Riwayat konversi dihapus'); } })),
      h('div', { class: 'about' }, 'Kurs: ', h('a', { href: 'https://github.com/fawazahmed0/exchange-api', target: '_blank', rel: 'noopener', text: 'fawazahmed0/exchange-api' }),
        ' — data gratis dan tanpa batas, diperbarui harian. Kurs bersifat indikatif, bukan kurs transaksi bank.'));
  }

  /* ======================================================================
   *  Mode & event
   * ==================================================================== */
  function setMode(m) {
    app.dataset.mode = m; S.mode = m; save();
    if (m === 'conv') {
      updateStatus(); updateRows();
      if (!S.rates || Date.now() - S.rates.fetchedAt > STALE_MS) refreshRates(false);
    }
  }

  $('toConverter').addEventListener('click', () => { buzz(); setMode('conv'); });
  $('toCalc').addEventListener('click', () => { buzz(); setMode('calc'); });
  $('calcHistoryBtn').addEventListener('click', () => openHistory('calc'));
  $('calcMenuBtn').addEventListener('click', openSettings);
  $('rateStatus').addEventListener('click', () => refreshRates(true));

  // geser vertikal untuk pindah mode
  let ty = null;
  const swipe = (el, dir, fn) => {
    el.addEventListener('touchstart', (e) => { ty = e.touches[0].clientY; }, { passive: true });
    el.addEventListener('touchend', (e) => {
      if (ty === null) return;
      const dy = e.changedTouches[0].clientY - ty; ty = null;
      if (dir * dy > 70) fn();
    }, { passive: true });
  };
  swipe($('calcDisplay'), -1, () => setMode('conv'));
  swipe($('convRows'), 1, () => setMode('calc'));

  // papan ketik fisik
  document.addEventListener('keydown', (e) => {
    if (!sheet.hidden) { if (e.key === 'Escape') closeSheet(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const map = { '*': '×', 'x': '×', 'X': '×', '/': '÷', '-': '−', ',': '.', 'Enter': 'eq', '=': 'eq', 'Backspace': 'back', 'Escape': 'clear', 'Delete': 'clear', '(': 'paren', ')': 'paren' };
    let k = map[e.key] || e.key;
    if (!/^(\d|\.|\+|−|×|÷|%|eq|back|clear|paren)$/.test(k)) return;
    e.preventDefault();
    (app.dataset.mode === 'conv' ? convKey : calcKey)(k);
  });

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) { updateStatus(); if (app.dataset.mode === 'conv' && S.rates && Date.now() - S.rates.fetchedAt > 60 * 60 * 1000) refreshRates(false); }
  });
  window.addEventListener('online', () => { refreshRates(false); updateStatus(); });
  window.addEventListener('offline', updateStatus);
  setInterval(updateStatus, 30000);

  /* ======================================================================
   *  Mulai
   * ==================================================================== */
  buildKeys($('calcKeys'), CALC_LAYOUT, calcKey);
  buildKeys($('convKeys'), CONV_LAYOUT, convKey);
  if (S.currencies.join() === 'aud,sgd,myr,idr,usd') { S.currencies = defaults.currencies.slice(); S.active = 3; S.conv = { expr: '', done: false }; }
  if (!Array.isArray(S.currencies) || S.currencies.length < MIN_ROWS) S.currencies = defaults.currencies.slice();
  if (!(S.active >= 0 && S.active < S.currencies.length)) S.active = S.currencies.length - 1;
  buildRows();
  renderCalc();
  const qMode = new URLSearchParams(location.search).get('mode'); // pintasan ikon aplikasi
  if (qMode === 'conv' || qMode === 'calc') S.mode = qMode;
  app.dataset.mode = S.mode === 'conv' ? 'conv' : 'calc';
  updateStatus();
  if (!S.rates || Date.now() - S.rates.fetchedAt > STALE_MS) refreshRates(false);

  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => { /* opsional */ });
  }

  // untuk pengujian
  window.__kk = { evaluate, press, fmt, plain, S };
})();
