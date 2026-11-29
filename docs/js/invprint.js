'use strict';
/* Invoice print center: template gallery, paper/orientation/margins/scale/copies, live preview, iframe printing. */
(function () {
  const PAPERS = { A4: [210, 297], A5: [148, 210], Letter: [216, 279], Legal: [216, 356], R80: [80, 297] };
  const MARGS = { none: 0, narrow: 5, normal: 10, wide: 20 };
  function customTpls() { try { return JSON.parse(MZ.settings.inv_tpls || '[]'); } catch (e) { return []; } }
  async function saveCustom(list) { await PUT('/settings', { inv_tpls: JSON.stringify(list) }); MZ.settings.inv_tpls = JSON.stringify(list); }

  function opts(defaults) {
    return Object.assign({ tpl: MZ.settings.inv_tpl_default || 't1', paper: 'A4', orient: 'port', margin: 'normal', scale: 100, copies: 1, repeatHead: true }, defaults || {});
  }

  /* build a printable HTML doc for the iframe */
  function sheetHTML(m, o) {
    const sheets = [];
    for (let i = 0; i < (o.copies || 1); i++) sheets.push(INVT.renderSheet(tplById(o.tpl), m).outerHTML);
    return sheets.join('<div style="page-break-after:always"></div>');
  }
  function tplById(id) {
    const c = customTpls().find(x => x.id === id);
    return c ? { base: c.base, custom: c } : { base: TPLS()[id] ? id : 't1' };
  }
  function TPLS() { return INVT.TPLS; }

  function pageCSS(o) {
    const pw = PAPERS[o.paper] || PAPERS.A4;
    const w = o.orient === 'land' ? pw[1] : pw[0], hgt = o.orient === 'land' ? pw[0] : pw[1];
    const mm = o.margin === 'custom' ? (+o.marginMm || 10) : (MARGS[o.margin] != null ? MARGS[o.margin] : 10);
    const scale = (o.scale || 100) / 100;
    return `@page{size:${w}mm ${hgt}mm;margin:${mm}mm}
html,body{margin:0;padding:0;background:#fff}
.ivp-sheet{width:auto;min-height:0;transform:scale(${scale});transform-origin:top right;margin:0 auto}
body{direction:rtl}`;
  }

  async function cssText() {
    if (cssText.c) return cssText.c;
    const r = await fetch('css/invprint.css?v=' + (window.MZ_V || '1')); cssText.c = await r.text(); return cssText.c;
  }

  async function doPrint(m, o) {
    const css = await cssText();
    const f = h('iframe', { style: { position: 'fixed', right: '-10000px', top: 0, width: '900px', height: '1200px' } });
    document.body.append(f);
    const d = f.contentDocument;
    d.open(); d.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>${css}\n${pageCSS(o)}</style></head><body>${sheetHTML(m, o)}</body></html>`); d.close();
    setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 30000); }, 400);
  }

  /* live preview scaled to fit the pane */
  function drawPreview(pane, m, o) {
    pane.innerHTML = '';
    const sheet = INVT.renderSheet(tplById(o.tpl), m);
    const availW = (pane.clientWidth > 40 ? pane.clientWidth - 40 : 0) || 500;
    const s = Math.min(availW / 794, 1);
    sheet.style.transform = 'scale(' + s + ')';
    sheet.style.marginBottom = (-(1123 * (1 - s))) + 'px';
    pane.append(sheet);
  }

  /* the print dialog for one invoice */
  function dialog(v, lines, entry) {
    const m = INVT.model(v, lines, entry);
    const o = opts();
    const custom = customTpls();
    const pane = h('div', { class: 'ivp-prev' });
    const inSel = (lbl, el) => h('label', null, lbl, el);
    const mkSel = (pairs, cur, fn) => { const s = h('select', { class: 'in', onchange: () => { fn(s.value); drawPreview(pane, m, o); } }); s.append(...pairs.map(p => h('option', { value: p[0], selected: String(p[0]) === String(cur) ? 'selected' : null }, p[1]))); return s; };
    const tplGrid = h('div', { class: 'ivp-tpls' });
    function drawTpls() {
      tplGrid.innerHTML = '';
      const all = Object.keys(INVT.TPLS).map(k => ({ id: k, n: INVT.TPLS[k].n, sw: INVT.TPLS[k].sw })).concat(customTpls().map(c => ({ id: c.id, n: c.name, sw: c.accent || '#666', custom: 1 })));
      all.forEach(t => tplGrid.append(h('div', { class: 'ivp-tpl' + (o.tpl === t.id ? ' on' : ''), onclick: (ev) => { o.tpl = t.id; tplGrid.querySelectorAll('.ivp-tpl').forEach(x => x.classList.remove('on')); ev.currentTarget.classList.add('on'); drawPreview(pane, m, o); } }, h('div', { class: 'sw', style: { background: t.sw } }), t.n + (t.custom ? ' ⭐' : ''))));
    }
    drawTpls();
    const optsBox = h('div', { class: 'ivp-opts', style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' } },
      inSel('مقاس الورق', mkSel([['A4', 'A4 (21×29.7)'], ['A5', 'A5 (14.8×21)'], ['Letter', 'Letter'], ['Legal', 'Legal'], ['R80', 'إيصال حراري 80مم']], o.paper, v => o.paper = v)),
      inSel('الاتجاه', mkSel([['port', 'طولي'], ['land', 'عرضي']], o.orient, v => o.orient = v)),
      inSel('الهوامش', mkSel([['none', 'بدون'], ['narrow', 'ضيقة 5مم'], ['normal', 'عادية 10مم'], ['wide', 'واسعة 20مم'], ['custom', 'مخصص']], o.margin, v => o.margin = v)),
      inSel('هامش مخصص (مم)', h('input', { class: 'in', type: 'number', value: '10', min: '0', max: '40', oninput: function () { o.margin = 'custom'; o.marginMm = +this.value || 10; } })),
      inSel('التكبير %', h('input', { class: 'in', type: 'number', value: String(o.scale), min: '50', max: '150', oninput: function () { o.scale = Math.max(50, Math.min(150, +this.value || 100)); } })),
      inSel('عدد النسخ', h('input', { class: 'in', type: 'number', value: '1', min: '1', max: '10', oninput: function () { o.copies = Math.max(1, Math.min(10, +this.value || 1)); } })));
    const side = h('div', { class: 'ivp-side' },
      h('b', null, 'القالب'),
      tplGrid,
      h('button', { class: 'btn sm', onclick: () => { md.close(); INVD.open(null, () => dialog(v, lines, entry)); } }, '🎨 تصميم قالب جديد'),
      h('b', { style: { marginTop: '6px' } }, 'خيارات الطباعة'),
      optsBox);
    const root = h('div', { class: 'ivp-dlg' }, side, pane);
    drawPreview(pane, m, o);
    const md = modal('🖨 طباعة ' + v.no, root, [
      { t: '🖨 طباعة الآن', kind: 'pri', fn: () => doPrint(m, o) },
      { t: 'حفظ كافتراضي', fn: async () => { try { await PUT('/settings', { inv_tpl_default: o.tpl }); MZ.settings.inv_tpl_default = o.tpl; toast('صار هذا القالب هو الافتراضي', 'ok'); } catch (e) { toast('تحتاج صلاحية مدير', 'err'); } } },
      { t: 'إغلاق', fn: (c) => c() }], { wide: true });
  }

  /* ---- currencies manager ---- */
  function curManager(onSaved) {
    const box = h('div');
    function list() { try { const l = JSON.parse(MZ.settings.currencies || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    async function save(l) { await PUT('/settings', { currencies: JSON.stringify(l) }); MZ.settings.currencies = JSON.stringify(l); if (onSaved) onSaved(); }
    function load() {
      const l = list(); box.innerHTML = '';
      box.append(table([
        { t: 'الكود', f: x => x.code + (x === l[0] ? ' ⭐' : '') }, { t: 'الاسم', k: 'name' }, { t: 'سعر الصرف مقابل الأساسية', cls: 'num', f: x => x.rate },
        { t: '', f: (x, i) => h('span', null, btn('تعديل', () => edit(i), 'sm'), ' ', i > 0 ? btn('حذف', async () => { if (await confirmBox('حذف العملة ' + x.code + '؟')) { l.splice(i, 1); await save(l); load(); } }, 'sm danger') : '') }],
        l, { empty: 'لا توجد عملات' }));
    }
    function edit(i) {
      const l = list(); const cur = i != null ? l[i] : { code: '', name: '', rate: 1 };
      const g = formGrid([{ k: 'code', t: 'الكود (مثال: $ أو ر.س أو ج.م)', req: 1 }, { k: 'name', t: 'الاسم', req: 1 }, { k: 'rate', t: 'سعر الصرف مقابل الأساسية (1 ' + (l[0] ? l[0].code : '') + ' = كم؟)', type: 'number', req: 1 }], cur);
      modal(i != null ? 'تعديل عملة' : 'عملة جديدة', g.el, [{ t: 'حفظ', kind: 'pri', fn: async (c) => { const b = g.get(); if (!(+b.rate > 0)) return toast('سعر الصرف غير صحيح', 'err'); if (i == null) { if (l.some(x => x.code === b.code)) return toast('الكود موجود', 'err'); l.push(b); } else l[i] = b; await save(l); c(); load(); toast('تم الحفظ'); } }, { t: 'إلغاء', fn: (c) => c() }]);
    }
    load();
    modal('💱 العملات — الأولى هي العملة الأساسية', h('div', null, h('p', { style: { color: 'var(--mut)', fontSize: '12.5px' } }, 'الفواتير تُحرَّر بأي عملة، والقيود المحاسبية تُسجَّل بالعملة الأساسية بسعر الصرف.'), box), [{ t: '➕ عملة جديدة', kind: 'pri', fn: () => edit(null) }, { t: 'إغلاق', fn: (c) => c() }]);
  }

  /* ---- units manager ---- */
  function unitManager() {
    const box = h('div');
    function list() { try { const l = JSON.parse(MZ.settings.units_list || '[]'); return Array.isArray(l) ? l : []; } catch (e) { return []; } }
    async function save(l) { await PUT('/settings', { units_list: JSON.stringify(l) }); MZ.settings.units_list = JSON.stringify(l); }
    const inp = h('input', { class: 'in', placeholder: 'وحدة جديدة (مثال: كرتونة)' });
    function load() {
      const l = list(); box.innerHTML = '';
      box.append(h('div', { style: { display: 'flex', flexWrap: 'wrap', gap: '8px' } }, l.map((u, i) => h('span', { class: 'pill', style: { background: 'var(--card,#f4f6fb)', padding: '7px 14px', borderRadius: '99px' } }, u, ' ', h('a', { href: '#', style: { color: '#b3261e' }, onclick: async (ev) => { ev.preventDefault(); l.splice(i, 1); await save(l); load(); } }, '×')))));
    }
    load();
    modal('📏 وحدات القياس', h('div', null, h('p', { style: { color: 'var(--mut)', fontSize: '12.5px' } }, 'تظهر هنا كل الوحدات المتاحة في الفواتير والأصناف.'), box, h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px' } }, inp, btn('➕ إضافة', async () => { const u = inp.value.trim(); if (!u) return; const l = list(); if (l.includes(u)) return toast('موجودة', 'err'); l.push(u); await save(l); inp.value = ''; load(); }))), [{ t: 'إغلاق', fn: (c) => c() }]);
  }

  /* ---- batch print: several invoices in one print job ---- */
  async function batch(ids) {
    if (!ids.length) { toast('اختر فاتورة واحدة على الأقل', 'err'); return; }
    const ms = []; for (const id of ids) { const r = await GET('/sinv/one?id=' + id); if (r && r.invoice) ms.push(INVT.model(r.invoice, r.lines, r.entry)); }
    const o = opts(); const mk = (pairs, cur, fn) => { const s = h('select', { class: 'in', onchange: () => fn(s.value) }); s.append(...pairs.map(p => h('option', { value: p[0], selected: String(p[0]) === String(cur) ? 'selected' : null }, p[1]))); return s; };
    const tpls = Object.keys(INVT.TPLS).map(k => [k, INVT.TPLS[k].n]).concat(customTpls().map(c => [c.id, c.name]));
    const root = h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } },
      h('label', null, 'القالب', mk(tpls, o.tpl, v => o.tpl = v)),
      h('label', null, 'مقاس الورق', mk([['A4', 'A4 (21×29.7)'], ['A5', 'A5 (14.8×21)'], ['Letter', 'Letter'], ['Legal', 'Legal'], ['R80', 'إيصال حراري 80مم']], o.paper, v => o.paper = v)),
      h('label', null, 'الاتجاه', mk([['port', 'طولي'], ['land', 'عرضي']], o.orient, v => o.orient = v)),
      h('label', null, 'الهوامش', mk([['none', 'بدون'], ['narrow', 'ضيقة 5مم'], ['normal', 'عادية 10مم'], ['wide', 'واسعة 20مم']], o.margin, v => o.margin = v)),
      h('p', { style: { gridColumn: '1 / -1', color: 'var(--mut)' } }, h('span', null, 'عدد الفواتير المحددة'), ' : ' + ms.length + ' ', h('span', null, '(كل فاتورة في صفحة مستقلة)')));
    modal('🖨 طباعة مجمّعة', root, [{ t: '🖨 طباعة الآن', kind: 'pri', fn: async (c) => {
      const css = await cssText();
      const html = ms.map(m => INVT.renderSheet(tplById(o.tpl), m).outerHTML).join('<div style="page-break-after:always"></div>');
      const f = h('iframe', { style: { position: 'fixed', right: '-10000px', top: 0, width: '900px', height: '1200px' } }); document.body.append(f);
      const d = f.contentDocument; d.open(); d.write(`<!doctype html><html dir="rtl"><head><meta charset="utf-8"><style>${css}\n${pageCSS(o)}</style></head><body>${html}</body></html>`); d.close();
      setTimeout(() => { f.contentWindow.focus(); f.contentWindow.print(); setTimeout(() => f.remove(), 30000); }, 400); c();
    } }, { t: 'إغلاق', fn: (c) => c() }]);
  }

  /* ---- WhatsApp via free wa.me link (no API, the user presses send in WhatsApp) ---- */
  function waOpen(phone, text) {
    let n = String(phone || '').replace(/[^0-9+]/g, '').replace(/^\+/, '');
    if (n.startsWith('00')) n = n.slice(2); else if (n.startsWith('0')) n = '20' + n.slice(1);
    if (n && n.length < 8) n = '';
    window.open('https://wa.me/' + n + '?text=' + encodeURIComponent(text), '_blank', 'noopener');
    if (!n) toast('لا يوجد رقم هاتف محفوظ للعميل، اختر جهة الاتصال من واتساب', 'ok');
  }

  window.INVP = { wa: waOpen, batch, dialog, customTpls, saveCustom, curManager, unitManager };
})();
