'use strict';
/* Visual invoice template designer: pick a base design, drag blocks to reorder, hide blocks,
   restyle (accent colors, font sizes), rename labels, save as a named custom template. */
(function () {
  const BLOCKS = [['head', 'الترويسة (الشركة)'], ['title', 'عنوان المستند'], ['meta', 'سطر البيانات'], ['cust', 'بيانات العميل'], ['items', 'جدول الأصناف'], ['btm', 'الإجماليات والتفقيط'], ['sigs', 'التوقيعات'], ['foot', 'الذيل']];
  const LABELS = [['docT', 'عنوان المستند'], ['custT', 'عنوان بيانات العميل'], ['cName', 'حقل الاسم'], ['cPhone', 'حقل الهاتف'], ['cAddr', 'حقل العنوان'], ['cTax', 'حقل الرقم الضريبي'], ['colDesc', 'عمود البيان'], ['colU', 'عمود الوحدة'], ['colQ', 'عمود الكمية'], ['colP', 'عمود السعر'], ['colD', 'عمود الخصم'], ['colT', 'عمود الإجمالي'], ['wordsT', 'كلمة التفقيط'], ['notesT', 'كلمة الملاحظات'], ['no', 'كلمة رقم الفاتورة'], ['date', 'كلمة التاريخ'], ['settle', 'كلمة الدفع']];

  const DEMO = () => INVT.model({
    no: 'INV-2026-0142', type: 'cash', date: new Date().toLocaleDateString('en-CA'), vat_rate: 14, vat: 20063, base: 143308, total: 163371, settle: 'cash',
    client: 'مؤسسة الأمل للتجارة', party_phone: '01001234567', party_addr: '٢٢ شارع سعيد - طنطا', party_tax: '556-123-987', notes: 'التسليم خلال ٤٨ ساعة', wh: 'المخزن الرئيسي', branch: ''
  }, [
    { description: 'تيشيرت قطن كم قصير', item_code: 'IT-01', unit: 'قطعة', qty: 200, price: 95, disc: 0, total: 19000 },
    { description: 'بنطلون جينز رجالي', item_code: 'IT-02', unit: 'قطعة', qty: 120, price: 240, disc: 0, total: 28800 },
    { description: 'جاكيت شتوي مبطن', item_code: 'IT-03', unit: 'قطعة', qty: 60, price: 620, disc: 5, total: 35340 },
    { description: 'قميص أوكسفورد كم طويل', item_code: 'IT-04', unit: 'قطعة', qty: 150, price: 185, disc: 0, total: 27750 },
    { description: 'طرحة شيفون', item_code: 'IT-05', unit: 'دستة', qty: 40, price: 480, disc: 0, total: 19200 }
  ], { no: 88 });

  /* open(existingTpl|null, onDone) */
  function open(tpl, onDone) {
    const st = tpl ? JSON.parse(JSON.stringify(tpl)) : { id: '', name: '', base: 't1', accent: '', accent2: '', fs: '', hidden: [], order: [], fsB: {}, labels: {} };
    const canvas = h('div', { class: 'ivd-canvas' });
    const panel = h('div', { class: 'ivd-panel' });
    let selId = null;

    function curTpl() { return { base: st.base, custom: st }; }
    function draw() {
      canvas.innerHTML = '';
      const sheet = INVT.renderSheet(curTpl(), DEMO());
      const s = Math.min(((canvas.clientWidth || 700) - 40) / 794, 0.9);
      sheet.style.transform = 'scale(' + s + ')';
      sheet.style.marginBottom = (-(1123 * (1 - s))) + 'px';
      canvas.append(sheet);
      const cont = sheet.querySelector('[data-ivc]') || sheet;
      cont.querySelectorAll('[data-ivb]').forEach(b => {
        b.draggable = true;
        if (b.dataset.ivb === selId) b.classList.add('sel');
        b.addEventListener('click', (ev) => { ev.stopPropagation(); selId = b.dataset.ivb; canvas.querySelectorAll('[data-ivb]').forEach(x => x.classList.toggle('sel', x === b)); drawPanel(); });
        b.addEventListener('dragstart', (ev) => { ev.dataTransfer.setData('text/plain', b.dataset.ivb); b.classList.add('drag'); });
        b.addEventListener('dragend', () => b.classList.remove('drag'));
        b.addEventListener('dragover', (ev) => ev.preventDefault());
        b.addEventListener('drop', (ev) => {
          ev.preventDefault();
          const from = ev.dataTransfer.getData('text/plain'), to = b.dataset.ivb;
          if (!from || from === to) return;
          const ord = currentOrder(cont);
          const fi = ord.indexOf(from), ti = ord.indexOf(to);
          if (fi < 0 || ti < 0) return;
          ord.splice(ti, 0, ord.splice(fi, 1)[0]);
          st.order = ord; draw();
        });
      });
    }
    function currentOrder(cont) {
      const ord = st.order && st.order.length ? st.order.slice() : BLOCKS.map(b => b[0]).filter(id => cont.querySelector(`[data-ivb="${id}"]`));
      return ord.filter(id => cont.querySelector(`[data-ivb="${id}"]`));
    }
    function row(lbl, el) { return h('label', null, lbl, el); }
    function drawPanel() {
      panel.innerHTML = '';
      const baseSel = h('select', { class: 'in', onchange: () => { st.base = baseSel.value; draw(); } });
      baseSel.append(...Object.keys(INVT.TPLS).map(k => h('option', { value: k, selected: k === st.base ? 'selected' : null }, INVT.TPLS[k].n)));
      const col = (lbl, key, def) => row(lbl, h('input', { class: 'in', type: 'color', value: st[key] || def, oninput: function () { st[key] = this.value; draw(); } }));
      panel.append(
        h('b', null, 'القالب الأساسي'), baseSel,
        h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' } }, col('اللون الرئيسي', 'accent', '#14264d'), col('اللون الثانوي', 'accent2', '#e63956')),
        row('حجم الخط الأساسي (فارغ = افتراضي)', h('input', { class: 'in', type: 'number', min: '10', max: '20', value: st.fs || '', placeholder: '13', oninput: function () { st.fs = +this.value || ''; draw(); } })),
        h('hr'));
      const bName = (BLOCKS.find(b => b[0] === selId) || [null, null])[1];
      panel.append(h('b', null, selId ? 'الكتلة: ' + bName : 'اضغط أي كتلة في التصميم لتعديلها · اسحبها لنقلها'));
      if (selId) {
        const vis = h('input', { type: 'checkbox', onchange: () => { const i = st.hidden.indexOf(selId); if (vis.checked) { if (i >= 0) st.hidden.splice(i, 1); } else if (i < 0) st.hidden.push(selId); draw(); } });
        vis.checked = !st.hidden.includes(selId);
        panel.append(
          h('label', { style: { flexDirection: 'row', alignItems: 'center', gap: '8px' } }, vis, h('span', null, 'إظهار هذه الكتلة')),
          row('حجم خط الكتلة (فارغ = تلقائي)', h('input', { class: 'in', type: 'number', min: '9', max: '26', value: st.fsB[selId] || '', oninput: function () { st.fsB[selId] = +this.value || ''; draw(); } })));
      }
      panel.append(h('hr'), h('b', null, 'إعادة تسمية النصوص'));
      const lsel = h('select', { class: 'in' }); lsel.append(...LABELS.map(l => h('option', { value: l[0] }, l[1])));
      const lin = h('input', { class: 'in', placeholder: 'النص الجديد', value: st.labels[lsel.value] || '' });
      lsel.onchange = () => { lin.value = st.labels[lsel.value] || ''; };
      lin.oninput = () => { if (lin.value.trim()) st.labels[lsel.value] = lin.value; else delete st.labels[lsel.value]; draw(); };
      panel.append(lsel, lin);
    }
    const nameIn = h('input', { class: 'in', placeholder: 'اسم القالب (مثال: فاتورتي الخضراء)', value: st.name || '' });
    const root = h('div', null,
      h('div', { style: { display: 'flex', gap: '10px', marginBottom: '10px', alignItems: 'center' } }, h('b', null, 'اسم القالب:'), nameIn),
      h('div', { class: 'ivd-wrap' }, canvas, panel));
    draw(); drawPanel();
    modal('🎨 مصمم الفواتير', root, [
      { t: '💾 حفظ القالب', kind: 'pri', fn: async (c) => {
          st.name = nameIn.value.trim();
          if (!st.name) { toast('اكتب اسم القالب', 'err'); return; }
          if (!st.id) st.id = 'c' + Date.now().toString(36);
          const list = INVP.customTpls().filter(x => x.id !== st.id); list.push(st);
          try { await INVP.saveCustom(list); SND && SND.play('save'); toast('تم حفظ القالب "' + st.name + '"', 'ok'); c(); onDone && onDone(); }
          catch (e) { toast(e.message && e.message.includes('401') ? 'تحتاج صلاحية مدير' : 'تعذر الحفظ', 'err'); }
        } },
      tpl ? { t: '🗑 حذف', kind: 'dan', fn: async (c) => { if (!(await confirmBox('حذف هذا القالب؟'))) return; await INVP.saveCustom(INVP.customTpls().filter(x => x.id !== tpl.id)); c(); onDone && onDone(); } } : null,
      { t: 'إغلاق', fn: (c) => c() }].filter(Boolean), { wide: true });
  }

  /* manager page: grid of custom templates + new button */
  function manager() {
    const box = h('div', { class: 'ivp-tpls', style: { gridTemplateColumns: 'repeat(auto-fill,minmax(170px,1fr))', marginTop: '10px' } });
    function load() {
      box.innerHTML = '';
      const list = INVP.customTpls();
      if (!list.length) box.append(h('p', { style: { color: 'var(--mut)' } }, 'لا توجد قوالب مخصصة بعد — صمم أول قالب لك'));
      list.forEach(t => box.append(h('div', { class: 'ivp-tpl', onclick: () => open(t, load) },
        h('div', { class: 'sw', style: { background: t.accent || (INVT.TPLS[t.base] || {}).sw || '#666' } }), t.name, h('br'),
        h('small', { style: { color: 'var(--mut)' } }, 'أساس: ' + ((INVT.TPLS[t.base] || {}).n || t.base)))));
    }
    load();
    return h('div', null,
      pageHead('🎨 قوالب الفواتير', btn('➕ تصميم قالب جديد', () => open(null, load))),
      h('div', { class: 'panel' }, h('div', { class: 'ph' }, 'قوالبك المخصصة — تُبنى على أحد التصميمات السبعة وتُحفظ على السيرفر لكل الأجهزة'), box));
  }

  window.INVD = { open, manager };
})();
