'use strict';
/* Quick search: one box for the whole system.
   - screens/tabs match instantly from memory (no network)
   - system records (clients, models, invoices, cut orders, items, workers, suppliers,
     payments, expenses) come from the server in one fast request
   Keyboard: Ctrl+K or / opens it, Esc closes, arrows + Enter to open. */
const QS = (() => {
  let back = null, inp = null, res = null, items = [], sel = 0, seq = 0, tmr = null, lastQ = '';
  const norm = (s) => String(s == null ? '' : s).toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه').trim();

  function screens(q) {
    const out = [];
    const n = norm(q);
    const cat = (typeof UIP !== 'undefined' && UIP.pageCatalog) ? UIP.pageCatalog() : [];
    cat.forEach(g => {
      g.items.forEach(i => {
        const t = norm(i[1]), s = norm(g.s);
        if (!n || t.indexOf(n) >= 0 || s.indexOf(n) >= 0) {
          let rank = !n ? 3 : (t.indexOf(n) === 0 ? 0 : t.indexOf(n) >= 0 ? 1 : 2);
          out.push({ t: i[1], sub: 'شاشة · ' + g.s, icon: i[0], page: i[2], rank });
        }
      });
    });
    out.sort((a, b) => a.rank - b.rank);
    return out.slice(0, n ? 8 : 6);
  }

  function render(q, serverGroups, loading) {
    const sc = screens(q);
    const groups = [];
    if (sc.length) groups.push({ label: 'الشاشات والتابات', items: sc });
    (serverGroups || []).forEach(g => groups.push(g));
    if (!serverGroups && q.trim().length >= 2) { /* keep screen results visible while loading */ }
    items = [];
    res.innerHTML = '';
    if (!groups.length && !loading) { res.append(h('div', { class: 'qs-empty' }, q.trim().length < 2 ? 'اكتب حرفين على الأقل للبحث في بيانات النظام' : 'لا نتائج')); return; }
    const flat = [];
    groups.forEach(g => {
      flat.push({ head: g.label });
      g.items.forEach(it => flat.push(it));
    });
    let i = 0;
    flat.forEach(row => {
      if (row.head) { res.append(h('div', { class: 'qs-h' }, row.head)); return; }
      const idx = items.length; items.push(row);
      res.append(h('div', { class: 'qs-row' + (idx === sel ? ' on' : ''), 'data-i': idx, onclick: () => go(idx) },
        h('i', null, row.icon || '•'),
        h('div', { class: 'qs-tx' }, h('b', null, row.t || ''), row.sub ? h('small', null, row.sub) : null)));
    });
    if (loading) res.append(h('div', { class: 'qs-load' }, '… جاري البحث في البيانات'));
  }

  function go(i) {
    const it = items[i];
    if (!it || !it.page) return;
    close();
    try { openPage(it.page); } catch (e) { /* ignore */ }
  }

  function ask(q) {
    const my = ++seq;
    lastQ = q;
    if (q.trim().length < 2) { render(q, null, false); return; }
    render(q, null, true);
    GET('/search?q=' + encodeURIComponent(q)).then(r => {
      if (my !== seq) return;
      render(q, (r && r.groups) || [], false);
    }).catch(() => { if (my === seq) render(q, [], false); });
  }

  function onInput() {
    sel = 0;
    const q = inp.value;
    render(q, null, q.trim().length >= 2);
    if (tmr) clearTimeout(tmr);
    tmr = setTimeout(() => ask(q), 180);
  }

  function move(d) {
    if (!items.length) return;
    sel = (sel + d + items.length) % items.length;
    $$('.qs-row', res).forEach(r => r.classList.toggle('on', +r.getAttribute('data-i') === sel));
    const cur = $('.qs-row.on', res);
    if (cur && cur.scrollIntoView) cur.scrollIntoView({ block: 'nearest' });
  }

  function open() {
    if (back) { inp.focus(); inp.select(); return; }
    back = h('div', { class: 'qs-back' });
    inp = h('input', { class: 'qs-in', type: 'search', placeholder: 'ابحث عن تاب أو عميل أو فاتورة أو أي حاجة في النظام...', autocomplete: 'off' });
    res = h('div', { class: 'qs-res' });
    const box = h('div', { class: 'qs-box' },
      h('div', { class: 'qs-top' }, h('span', { class: 'qs-ic' }, '🔍'), inp, h('button', { class: 'qs-x', type: 'button', onclick: close, title: 'إغلاق' }, '×')),
      res,
      h('div', { class: 'qs-foot' }, h('span', null, '↑ ↓ للتنقل · Enter للفتح · Esc للإغلاق')));
    back.append(box);
    document.body.append(back);
    back.addEventListener('click', (e) => { if (e.target === back) close(); });
    inp.addEventListener('input', onInput);
    inp.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); move(1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1); }
      else if (e.key === 'Enter') { e.preventDefault(); go(sel); }
      else if (e.key === 'Escape') { e.preventDefault(); close(); }
    });
    inp.focus();
    render('', null, false);
  }
  function close() { if (back) { back.remove(); back = null; inp = null; res = null; items = []; } }
  function toggle() { if (back) close(); else open(); }

  document.addEventListener('keydown', (e) => {
    const typing = /^(INPUT|TEXTAREA|SELECT)$/.test((e.target && e.target.tagName) || '') || (e.target && e.target.isContentEditable);
    if ((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')) { e.preventDefault(); toggle(); return; }
    if (e.key === '/' && !typing && !back) { e.preventDefault(); open(); }
    if (e.key === 'Escape' && back) close();
  });
  function setQuery(q) {
    if (!inp) open();
    inp.value = String(q == null ? '' : q);
    onInput();
    inp.focus();
  }
  return { open, close, toggle, setQuery };
})();
window.QS = QS;
