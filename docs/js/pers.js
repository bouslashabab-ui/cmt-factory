'use strict';
/* Personalization (per user, per account):
   1) the tabs inside every menu section can be dragged to any place the user wants
      (order inside the section, or move the tab to another section);
   2) the shortcuts shown on the home screen are chosen by the user.
   Saved on the server (users.ui) so the same user gets the same layout on every device,
   mirrored to localStorage so it still works if the server is not reachable. */
const UIP = (() => {
  const LKEY = 'cmt_uipref';
  let data = { nav: null, shortcuts: null };
  let saveT = null, dragK = null, dragS = null;
  const ukey = () => LKEY + ':' + ((MZ.user && (MZ.user.username || MZ.user.id)) || 'anon');
  const DEF_SHORTCUTS = ['store', 'orders', 'payments', 'gl_journal', 'inv_stock', 'daily_close'];

  function norm(o) {
    const out = { nav: null, shortcuts: null };
    if (o && typeof o === 'object') {
      if (Array.isArray(o.nav)) out.nav = o.nav.filter(g => g && typeof g.s === 'string' && Array.isArray(g.k))
        .map(g => ({ s: String(g.s).slice(0, 80), k: g.k.filter(k => typeof k === 'string').slice(0, 200) })).slice(0, 30);
      if (Array.isArray(o.shortcuts)) out.shortcuts = o.shortcuts.filter(k => typeof k === 'string').slice(0, 30);
    }
    return out;
  }
  function load() {
    let local = null;
    try { local = JSON.parse(localStorage.getItem(ukey()) || 'null'); } catch (e) { local = null; }
    const remote = MZ.user && MZ.user.ui;
    const r = norm(remote);
    data = (r.nav || r.shortcuts) ? r : norm(local);
    return data;
  }
  function save() {
    try { localStorage.setItem(ukey(), JSON.stringify(data)); } catch (e) { /* ignore */ }
    if (saveT) clearTimeout(saveT);
    saveT = setTimeout(push, 800);
  }
  function push() {
    if (!MZ.token || !MZ.user) return;
    try { PUT('/ui', { ui: { nav: data.nav, shortcuts: data.shortcuts } }).catch(() => {}); } catch (e) { /* offline: local copy keeps working */ }
  }

  /* ---------- sections and their tabs, in the user's saved order ---------- */
  function navLayout() {
    const def = () => MENUS.map(([t, items]) => ({ s: t, items: items.slice() }));
    const saved = data.nav;
    if (!saved || !saved.length) return def();
    const byKey = {};
    MENUS.forEach(([t, items]) => items.forEach(i => { if (!byKey[i[2]]) byKey[i[2]] = i; }));
    const used = {}, out = [];
    saved.forEach(g => {
      const items = [];
      (g.k || []).forEach(k => { const it = byKey[k]; if (it && !used[k]) { used[k] = 1; items.push(it); } });
      if (items.length) out.push({ s: g.s, items });
    });
    /* pages added by an update keep appearing in their own section */
    MENUS.forEach(([t, items]) => items.forEach(i => {
      if (used[i[2]]) return;
      used[i[2]] = 1;
      let g = out.filter(x => x.s === t)[0];
      if (!g) { g = { s: t, items: [] }; out.push(g); }
      g.items.push(i);
    }));
    return out;
  }
  function flatLayout() { return navLayout().map(g => ({ s: g.s, k: g.items.map(i => i[2]) })); }

  function move(key, toSec, targetKey, after) {
    if (!key || !toSec) return;
    const lay = flatLayout();
    lay.forEach(g => { g.k = g.k.filter(k => k !== key); });
    let g = lay.filter(x => x.s === toSec)[0];
    if (!g) { g = { s: toSec, k: [] }; lay.push(g); }
    let idx = g.k.length;
    if (targetKey && targetKey !== key) { const i = g.k.indexOf(targetKey); if (i >= 0) idx = after ? i + 1 : i; }
    g.k.splice(idx, 0, key);
    data.nav = lay.filter(x => x.k.length);
    save();
  }
  function dropOnSection(sec, done) {
    if (!dragK) return;
    const k = dragK, from = dragS;
    dragK = null; dragS = null;
    if (from === sec) { if (done) done(); return; }
    move(k, sec, null, true);
    if (typeof toast === 'function') toast('تم نقل التاب إلى «' + sec + '»');
    if (done) done();
  }
  function resetNav() { data.nav = null; save(); }

  /* ---------- drag & drop inside an open menu panel ---------- */
  function clearMarks(scope) { $$('.drop-l,.drop-r,.drop-on', scope || document).forEach(e => e.classList.remove('drop-l', 'drop-r', 'drop-on')); }
  function wireDrag(panel, sec, onChange) {
    $$('.tn-item', panel).forEach(el => {
      el.setAttribute('draggable', 'true');
      el.addEventListener('dragstart', (e) => {
        dragK = el.getAttribute('data-k'); dragS = el.getAttribute('data-sec') || sec;
        try { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', dragK || ''); } catch (x) { /* old browsers */ }
        el.classList.add('dragging');
      });
      el.addEventListener('dragend', () => { el.classList.remove('dragging'); dragK = null; dragS = null; clearMarks(); });
      el.addEventListener('dragover', (e) => {
        if (!dragK) return;
        e.preventDefault(); e.stopPropagation();
        const r = el.getBoundingClientRect();
        const ltr = document.documentElement.getAttribute('dir') === 'ltr';
        const right = (e.clientX - r.left) > r.width / 2;
        const after = ltr ? right : !right;
        el.classList.toggle('drop-r', after);
        el.classList.toggle('drop-l', !after);
      });
      el.addEventListener('dragleave', () => el.classList.remove('drop-l', 'drop-r'));
      el.addEventListener('drop', (e) => {
        if (!dragK) return;
        e.preventDefault(); e.stopPropagation();
        const after = el.classList.contains('drop-r');
        const target = el.getAttribute('data-k'), tsec = el.getAttribute('data-sec') || sec;
        const key = dragK; dragK = null; dragS = null;
        clearMarks(); el.classList.remove('dragging');
        if (key && target && key !== target) { move(key, tsec, target, after); onChange && onChange(); }
      });
    });
    panel.addEventListener('dragover', (e) => { if (dragK) e.preventDefault(); });
    panel.addEventListener('drop', (e) => {
      if (!dragK) return;
      e.preventDefault();
      const key = dragK; dragK = null; dragS = null; clearMarks();
      move(key, sec, null, true);
      onChange && onChange();
    });
  }

  /* ---------- home shortcuts ---------- */
  function shortcuts() {
    const s = data.shortcuts;
    if (Array.isArray(s)) return s.filter(k => k && k !== 'home');
    return DEF_SHORTCUTS.slice();
  }
  function setShortcuts(a) { data.shortcuts = (Array.isArray(a) ? a : []).filter(k => k && k !== 'home').slice(0, 30); save(); }
  function resetShortcuts() { data.shortcuts = null; save(); }
  function moveShortcut(key, target, after) {
    const a = shortcuts().filter(k => k !== key);
    let i = a.indexOf(target);
    if (i < 0) i = a.length - 1;
    a.splice(after ? i + 1 : i, 0, key);
    setShortcuts(a);
  }

  /* ---------- catalog of screens the user may put on the home screen ---------- */
  function pageMeta(key) {
    if (key === 'home') return { icon: '🏠', title: 'الرئيسية' };
    let m = null;
    MENUS.forEach(([t, items]) => items.forEach(i => { if (i[2] === key) m = { icon: i[0], title: i[1] }; }));
    return m || { icon: '▫', title: (typeof TITLES !== 'undefined' && TITLES[key]) || key };
  }
  function pageCatalog() {
    const out = [];
    navLayout().forEach(g => {
      const items = g.items.filter(i => (i[3] !== 'admin' || (MZ.user && MZ.user.role === 'admin')) && (typeof canSee !== 'function' || canSee(i[2])));
      if (items.length) out.push({ s: g.s, items: items.map(i => [i[0], i[1], i[2]]) });
    });
    return out;
  }

  return { load, save, navLayout, flatLayout, move, dropOnSection, resetNav, wireDrag, dragKey: () => dragK, shortcuts, setShortcuts, resetShortcuts, moveShortcut, pageMeta, pageCatalog, DEF_SHORTCUTS };
})();
window.UIP = UIP;
