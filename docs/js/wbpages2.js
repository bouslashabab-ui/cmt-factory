'use strict';
/* Smart assistant, production stages, expenses & profit, debt aging, printing and Office exports */
const LV = { err: ['خطأ', 'bad'], warn: ['تنبيه', 'warn'], info: ['معلومة', '']};
const lvTag = (l) => h('span', { class: 'tag ' + LV[l][1] }, LV[l][0]);

/* ---------- print + export of the visible screen ---------- */
function activeWin() { return document.querySelector('.win-content.on'); }
function pageTitle() { const w = activeWin(); const t = w && w.querySelector('.page-head h2'); return t ? t.textContent.trim() : (TITLES[MZ.active] || 'تقرير'); }
function printPage() {
  const w = activeWin(); if (!w) return;
  const hd = h('div', { class: 'print-hd' }, h('div', null, h('b', null, MZ.settings.company_name || ''), h('div', null, pageTitle())), h('div', null, new Date().toLocaleDateString(window.MZ_LOC ? MZ_LOC() : 'ar-EG', { year: 'numeric', month: 'long', day: 'numeric' }), h('br'), MZ.user ? (MZ.user.name || MZ.user.username) : ''));
  w.prepend(hd); document.body.classList.add('printing');
  const done = () => { document.body.classList.remove('printing'); hd.remove(); window.removeEventListener('afterprint', done); };
  window.addEventListener('afterprint', done); setTimeout(() => window.print(), 150); setTimeout(done, 60000);
}
function exportSecs(secs, title, fmt) {
  const co = MZ.settings.company_name || ''; const base = (title || 'تقرير').replace(/[\\/:*?"<>|]/g, '-') + ' ' + today();
  if (!secs.length || !secs.some(s => s.rows.length || s.head.length)) { toast('لا توجد بيانات للتصدير في هذه الشاشة', 'err'); return; }
  if (fmt === 'xlsx') EXP.save(base + '.xlsx', EXP.xlsx(secs, co), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  else if (fmt === 'docx') EXP.save(base + '.docx', EXP.docx(secs, title, co), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  else if (fmt === 'pptx') EXP.save(base + '.pptx', EXP.pptx(secs, title, co), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  else if (fmt === 'csv') EXP.save(base + '.csv', EXP.csv(secs), 'text/csv;charset=utf-8');
  else if (fmt === 'pdf') { toast('في نافذة الطباعة اختر "حفظ كـ PDF"'); printPage(); }
  toast('تم التصدير');
}
function exportChooser(secs, title) {
  const w = activeWin(); secs = secs || EXP.scrape(w || document); title = title || pageTitle();
  const b = (t, f, note) => h('button', { class: 'btn', style: { padding: '14px', textAlign: 'center' }, onclick: () => { exportSecs(secs, title, f); } }, h('div', { style: { fontSize: '16px', fontWeight: 800 } }, t), h('small', { style: { color: 'var(--mut)' } }, note));
  modal('تصدير: ' + title, h('div', { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' } }, b('Excel', 'xlsx', 'ملف .xlsx حقيقي'), b('Word', 'docx', 'ملف .docx'), b('PowerPoint', 'pptx', 'عرض .pptx'), b('PDF', 'pdf', 'حفظ كـ PDF من الطباعة'), b('CSV', 'csv', 'نص مفصول بفواصل'), b('🖨 طباعة A4', 'pdf', 'ورقة جاهزة للطباعة')), []);
}
// every CSV download in the app now offers all formats
const parseCsv = (t) => { const rows = []; let r = [], c = '', q = false; t = t.replace(/^\ufeff/, ''); for (let i = 0; i < t.length; i++) { const ch = t[i]; if (q) { if (ch === '"') { if (t[i + 1] === '"') { c += '"'; i++; } else q = false; } else c += ch; } else if (ch === '"') q = true; else if (ch === ',') { r.push(c); c = ''; } else if (ch === '\n') { r.push(c); rows.push(r); r = []; c = ''; } else c += ch; } if (c || r.length) { r.push(c); rows.push(r); } return rows; };
download = function (name, text) { const m = parseCsv(text); if (!m.length) return; exportChooser([{ title: name.replace(/\.csv$/i, ''), head: m[0], rows: m.slice(1) }], name.replace(/\.csv$/i, '')); };

/* ---------- المساعد الذكي ---------- */
async function assistCount() { try { const a = await GET('/assistant'); MZ.assist = a; const n = a.counts.err + a.counts.warn; document.querySelectorAll('.nv[data-k=assistant] .bdg').forEach(e => e.remove()); const nv = document.querySelector('.nv[data-k=assistant]'); if (nv && n) nv.append(h('span', { class: 'bdg' }, n)); return a; } catch (e) { return null; } }
P.assistant = async () => {
  const a = await assistCount(); if (!a) return h('div', null, pageHead('🤖 المساعد الذكي'), h('div', { class: 'panel' }, h('div', { class: 'pb' }, 'تعذر تحميل المساعد')));
  const goto = { 'القص': 'orders', 'التسليم': 'orders', 'التكلفة': 'orders', 'المخزن': 'store', 'الخارج': 'outs', 'الحسابات': 'aging', 'الإنتاج': 'stages', 'الرواتب': 'payroll', 'الحضور': 'attendance', 'تكرار': null };
  const cols = [{ t: 'النوع', f: r => lvTag(r.level) }, { t: 'القسم', k: 'area' }, { t: 'التنبيه', k: 'msg' }, { t: '', f: r => goto[r.area] ? btn('فتح الشاشة', () => openPage(goto[r.area]), 'sm') : '' }];
  return h('div', null, pageHead('🤖 المساعد الذكي', btn('🔄 فحص الآن', async () => { await openPage('assistant'); }), btn('⬇ تصدير', () => exportChooser())),
    h('div', { class: 'kpis' }, kpi('أخطاء تحتاج تصحيح', a.counts.err), kpi('تنبيهات للمراجعة', a.counts.warn), kpi('معلومات', a.counts.info)),
    h('div', { class: 'panel' }, h('div', { class: 'pb' }, a.items.length ? 'المساعد يفحص بياناتك تلقائياً: الأوزان والهالك، التسليم، التكلفة، التكرار، الخارج المتأخر، أعمار الديون، المخزن الراكد، الحضور والمرتبات.' : '✅ لا توجد ملاحظات الآن. كل شيء يبدو سليماً.')),
    a.items.length ? table(cols, a.items) : '',
    h('div', { class: 'panel' }, h('div', { class: 'ph' }, 'حدود التنبيه الحالية'), h('div', { class: 'pb' }, 'الهالك فوق ' + a.limits.waste + '% | قماش راكد فوق ' + a.limits.idle + ' يوم | خارج متأخر فوق ' + a.limits.out + ' يوم | دين متأخر فوق ' + a.limits.aging + ' يوم | تغيير تكلفة فوق ' + a.limits.dev + '% | غياب فوق ' + a.limits.abs + ' أيام. تُعدّل من الإعدادات.')));
};

/* ---------- لوحة مراحل الإنتاج ---------- */
P.stages_board = async () => {
  let d = null, sbBase = '/stages-board'; try { d = await GET('/stages-board'); } catch (e) { sbBase = '/stages'; d = await GET('/stages'); }
  d = d || {}; if (!Array.isArray(d.rows)) d.rows = []; if (!Array.isArray(d.stages)) d.stages = []; const root = h('div');
  const col = (st) => { const items = d.rows.filter(r => r.stage === st); return h('div', { class: 'kcol' }, h('div', { class: 'kh' }, st, h('span', null, items.length)), items.map(r => {
    const i = d.stages.indexOf(st); return h('div', { class: 'kcard' + (r.days_in_stage > 10 && st !== 'تم التسليم' ? ' late' : '') }, h('b', null, r.code), h('div', null, r.client_name + ' | ' + (r.model_name || '')), h('small', null, r.pieces + ' قطعة | مسلّم ' + r.delivered + ' | ' + r.days_in_stage + ' يوم'),
      canW() ? h('div', { class: 'kmv' }, i > 0 ? btn('→ ' + d.stages[i - 1], async () => { await PUT(sbBase + '/' + r.id, { stage: d.stages[i - 1] }); openPage('stages_board'); }, 'sm') : '', i < d.stages.length - 1 ? btn(d.stages[i + 1] + ' ←', async () => { await PUT(sbBase + '/' + r.id, { stage: d.stages[i + 1] }); openPage('stages_board'); }, 'sm pri') : '') : ''); })); };
  root.append(pageHead('🏭 لوحة مراحل الإنتاج', btn('⬇ تصدير', () => exportChooser([{ title: 'المراحل', head: ['كود القصة', 'العميل', 'الموديل', 'القطع', 'المسلّم', 'المرحلة', 'أيام في المرحلة'], rows: d.rows.map(r => [r.code, r.client_name, r.model_name || '', r.pieces, r.delivered, r.stage, r.days_in_stage]) }], 'مراحل الإنتاج'))),
    h('div', { class: 'panel' }, h('div', { class: 'pb' }, 'كل قصة تظهر مرة واحدة. حرّكها بين المراحل بالأزرار. القصة التي يكتمل تسليمها تنتقل تلقائياً إلى "تم التسليم"، وتُلوَّن بالأحمر لو تأخرت أكثر من 10 أيام في مرحلة.')),
    h('div', { class: 'kanban' }, d.stages.map(col))); return root;
};
MZ.pages.stages_board = P.stages_board;

/* ---------- المصروفات والربحية ---------- */
const EXP_CATS = ['خيوط', 'أزرار وإكسسوار', 'طباعة / تطريز', 'نقل وشحن', 'صيانة', 'كهرباء ومياه', 'إيجار', 'أخرى'];
P.expenses = async () => {
  const root = h('div'); const orders = await GET('/orders'); const codes = [...new Set(orders.map(o => o.code))];
  const render = async () => {
    const rows = await GET('/expenses'); root.innerHTML = '';
    const tot = rows.reduce((a, r) => a + Number(r.amount), 0);
    root.append(pageHead('💸 المصروفات', canW() ? btn('➕ مصروف جديد', () => edit(null), 'pri') : null, btn('⬇ تصدير', () => exportChooser())), h('div', { class: 'kpis' }, kpi('إجمالي المصروفات', fmt(tot))),
      table([{ t: 'التاريخ', f: r => dt(r.date) }, { t: 'أمر القص', f: r => r.cut_code || 'مصروف عام' }, { t: 'البند', k: 'category' }, { t: 'المبلغ', f: r => fmt(r.amount), cls: 'num' }, { t: 'ملاحظات', k: 'notes' }, { t: '📎', f: r => ATT.btn('expense', r.id), csv: () => '' }, canW() ? { t: '', f: r => h('span', null, btn('تعديل', () => edit(r), 'sm'), ' ', delBtn('/expenses', render)(r)) } : null].filter(Boolean), rows, { empty: 'لا توجد مصروفات' }));
  };
  const edit = (r) => {
    const f = formGrid([{ k: 'date', t: 'التاريخ', type: 'date', def: today() }, { k: 'cut_code', t: 'أمر القص (اتركه فارغاً لمصروف عام)', type: 'select', options: [{ v: '', t: '— مصروف عام —' }, ...codes.map(c => ({ v: c, t: c }))] }, { k: 'category', t: 'البند', type: 'select', options: EXP_CATS.map(c => ({ v: c, t: c })), def: 'خيوط' }, { k: 'amount', t: 'المبلغ', type: 'number', req: 1 }, { k: 'notes', t: 'ملاحظات', full: 1 }], r || { date: today() });
    modal(r ? 'تعديل مصروف' : 'مصروف جديد', f.el, [{ t: 'حفظ', kind: 'pri', fn: async (c) => { const b = f.get(); if (r) await PUT('/expenses/' + r.id, b); else await POST('/expenses', b); c(); toast('تم الحفظ'); render(); } }]);
  };
  await render(); return root;
};
P.profit = async () => {
  const d = await GET('/profit') || {}; if (!d.totals) d.totals = {}; const net = (+d.totals.revenue || 0) - (+d.totals.expenses || 0);
  const rows = Array.isArray(d.rows) ? d.rows : [];
  const group = (key) => { const m = {}; rows.forEach(r => { const k = r[key] || '—'; const g = m[k] || (m[k] = { name: k, orders: 0, pieces: 0, revenue: 0, expenses: 0 }); g.orders++; g.pieces += +r.pieces || 0; g.revenue += +r.revenue || 0; g.expenses += +r.expenses || 0; }); return Object.values(m).map(g => Object.assign(g, { profit: g.revenue - g.expenses, margin: g.revenue ? (g.revenue - g.expenses) / g.revenue * 100 : null, per_piece: g.pieces ? (g.revenue - g.expenses) / g.pieces : null })).sort((a, b) => b.profit - a.profit); };
  const gcols = (title) => [{ t: title, k: 'name' }, { t: 'عدد الأوامر', f: r => r.orders, cls: 'num' }, { t: 'القطع', f: r => r.pieces, cls: 'num' }, { t: 'الإيراد', f: r => fmt(r.revenue), cls: 'num' }, { t: 'المصروفات', f: r => fmt(r.expenses), cls: 'num' }, { t: 'الربح', f: r => h('b', { class: r.profit < 0 ? 'neg' : 'pos' }, fmt(r.profit)), cls: 'num' }, { t: 'الهامش %', f: r => r.margin === null ? '' : fmt(r.margin, 1), cls: 'num' }, { t: 'ربح القطعة', f: r => r.per_piece === null ? '' : fmt(r.per_piece), cls: 'num' }];
  const orderT = () => table([{ t: 'كود القصة', k: 'code' }, { t: 'العميل', k: 'client_name' }, { t: 'الموديل', k: 'model_name' }, { t: 'القطع', f: r => r.pieces, cls: 'num' }, { t: 'الإيراد', f: r => fmt(r.revenue), cls: 'num' }, { t: 'المصروفات', f: r => fmt(r.expenses), cls: 'num' }, { t: 'الربح', f: r => h('b', { class: r.profit < 0 ? 'neg' : 'pos' }, fmt(r.profit)), cls: 'num' }, { t: 'الهامش %', f: r => r.margin === null ? '' : fmt(r.margin, 1), cls: 'num' }, { t: 'ربح القطعة', f: r => r.per_piece === null ? '' : fmt(r.per_piece), cls: 'num' }], rows, { empty: 'لا توجد أوامر قص' });
  const box = h('div'); const tabs = h('div', { style: { display: 'flex', gap: '8px', margin: '12px 0' } });
  const views = [['order', 'حسب أمر القص', orderT], ['client', 'حسب العميل', () => table(gcols('العميل'), group('client_name'), { empty: 'لا توجد بيانات' })], ['model', 'حسب الموديل', () => table(gcols('الموديل'), group('model_name'), { empty: 'لا توجد بيانات' })]];
  const show = (k) => { tabs.innerHTML = ''; views.forEach(v => tabs.append(btn(v[1], () => show(v[0]), v[0] === k ? 'pri' : ''))); box.innerHTML = ''; box.append(views.find(v => v[0] === k)[2]()); };
  show('order');
  return h('div', null, pageHead('📈 ربحية أوامر القص', btn('⬇ تصدير', () => exportChooser()), btn('🖨 طباعة', printPage)),
    h('div', { class: 'kpis' }, kpi('الإيراد (تكلفة التصنيع على العملاء)', fmt(d.totals.revenue)), kpi('إجمالي المصروفات', fmt(d.totals.expenses)), kpi('الربح الصافي', fmt(net)), kpi('مصروفات عامة غير موزعة', fmt(d.general_expenses))), tabs, box);
};
P.productivity = async () => {
  const root = h('div'), body = h('div'); const F = { from: '', to: '' }; let cur = { workers: [], stages: [], totals: {} };
  const draw = () => { body.innerHTML = ''; const t = cur.totals || {};
    const wc = [{ t: 'العامل / الخط', k: 'name' }, { t: 'المراحل', f: r => r.stages.join(' ، ') }, { t: 'أيام العمل', f: r => r.days, cls: 'num' }, { t: 'القطع السليمة', f: r => r.ok, cls: 'num' }, { t: 'العيوب', f: r => r.df, cls: 'num' }, { t: 'نسبة العيوب %', f: r => r.defect_pct === null ? '' : fmt(r.defect_pct, 1), cls: 'num' }, { t: 'قطعة / يوم', f: r => r.per_day === null ? '' : fmt(r.per_day, 1), cls: 'num' }, { t: 'الأجر المستحق (بسعر القطعة)', f: r => h('b', null, fmt(r.earn)), cls: 'num', csv: r => r.earn }];
    const sc = [{ t: 'المرحلة', k: 'name' }, { t: 'عدد العمال', f: r => r.workers, cls: 'num' }, { t: 'القطع السليمة', f: r => r.ok, cls: 'num' }, { t: 'العيوب', f: r => r.df, cls: 'num' }, { t: 'نسبة العيوب %', f: r => r.defect_pct === null ? '' : fmt(r.defect_pct, 1), cls: 'num' }, { t: 'الأجر المستحق (بسعر القطعة)', f: r => fmt(r.earn), cls: 'num' }];
    body.append(h('div', { class: 'kpis' }, kpi('إجمالي القطع السليمة', t.ok || 0), kpi('إجمالي العيوب', t.df || 0), kpi('إجمالي الأجر المستحق', fmt(t.earn || 0))),
      h('h3', null, 'حسب العامل'), table(wc, cur.workers, { empty: 'لا توجد حركات إنتاج في هذه الفترة' }), h('h3', null, 'حسب المرحلة'), table(sc, cur.stages, { empty: 'لا توجد بيانات' }),
      h('p', { style: { color: 'var(--mut)', fontSize: '12.5px' } }, 'اختر العامل عند تسجيل الإنتاج. الأجر = القطع السليمة × سعر القطعة المحدد في شاشة مراحل الإنتاج.')); };
  const load2 = async () => { const qs = Object.keys(F).filter(k => F[k]).map(k => k + '=' + F[k]).join('&'); cur = await GET('/productivity' + (qs ? '?' + qs : '')) || cur; draw(); };
  const fr = h('input', { class: 'in', type: 'date', onchange: () => { F.from = fr.value; load2(); } }), to = h('input', { class: 'in', type: 'date', onchange: () => { F.to = to.value; load2(); } });
  root.append(pageHead('👷 إنتاجية العمال', btn('⬇ تصدير', () => exportChooser()), btn('🖨 طباعة', printPage)), h('div', { style: { display: 'flex', gap: '8px', margin: '8px 0' } }, h('label', null, 'من ', fr), h('label', null, 'إلى ', to)), body);
  await load2(); return root;
};
P.bom = async () => {
  await load('models', true);
  const root = h('div'), body = h('div'); let mid = '', pcs = 100;
  const models = (MZ.L.models || []).filter(m => m.active);
  const sel = h('select', { class: 'in', onchange: () => { mid = sel.value; draw(); } }); sel.append(h('option', { value: '' }, '— اختر الموديل —')); models.forEach(m => sel.append(h('option', { value: m.id }, m.code + ' - ' + m.name)));
  const draw = async () => {
    body.innerHTML = ''; if (!mid) { body.append(h('p', { style: { color: 'var(--mut)' } }, 'اختر موديلاً لعرض مكوناته (خامات وإكسسوارات للقطعة الواحدة).')); return; }
    const m = models.find(x => String(x.id) === String(mid)); let rows = await GET('/model_bom?model_id=' + mid); if (!Array.isArray(rows)) rows = [];
    const cost = rows.reduce((a, r) => a + (+r.qty || 0) * (+r.unit_cost || 0), 0), price = +m.price || 0;
    const pIn = h('input', { class: 'in', type: 'number', min: '1', value: pcs, style: { width: '110px' }, onchange: () => { pcs = Math.max(1, +pIn.value || 1); draw(); } });
    const edit = (r) => { const f = formGrid([{ k: 'item', t: 'الخامة / الإكسسوار', req: 1 }, { k: 'qty', t: 'الكمية للقطعة', type: 'number', req: 1 }, { k: 'unit', t: 'الوحدة' }, { k: 'unit_cost', t: 'تكلفة الوحدة', type: 'number' }, { k: 'notes', t: 'ملاحظات', full: 1 }], r || { qty: 1, unit_cost: 0 });
      modal(r ? 'تعديل مكوّن' : 'مكوّن جديد', f.el, [{ t: 'حفظ', kind: 'pri', fn: async (c) => { const b = f.get(); b.model_id = +mid; if (r) await PUT('/model_bom/' + r.id, b); else await POST('/model_bom', b); c(); toast('تم الحفظ'); draw(); } }]); };
    body.append(h('div', { class: 'kpis' }, kpi('تكلفة الخامات للقطعة', fmt(cost)), kpi('سعر التصنيع للقطعة', fmt(price)), kpi('الفرق للقطعة', fmt(price - cost))),
      h('div', { style: { margin: '8px 0' } }, btn('➕ مكوّن جديد', () => edit(null), 'pri')),
      table([{ t: 'الخامة / الإكسسوار', k: 'item' }, { t: 'الكمية للقطعة', f: r => fmt(r.qty, 3), cls: 'num' }, { t: 'الوحدة', k: 'unit' }, { t: 'تكلفة الوحدة', f: r => fmt(r.unit_cost), cls: 'num' }, { t: 'التكلفة للقطعة', f: r => fmt((+r.qty || 0) * (+r.unit_cost || 0)), cls: 'num' }, { t: 'ملاحظات', k: 'notes' },
        { t: '', f: r => h('span', null, btn('تعديل', () => edit(r), 'sm'), ' ', btn('حذف', async () => { if (await confirmBox('حذف هذا المكوّن؟')) { await DEL('/model_bom/' + r.id); toast('تم الحذف'); draw(); } }, 'sm danger')) }], rows, { empty: 'لا توجد مكونات لهذا الموديل بعد' }),
      h('h3', null, 'حاسبة الاحتياج'), h('div', { style: { margin: '8px 0' } }, h('label', null, 'عدد القطع ', pIn)),
      table([{ t: 'الخامة / الإكسسوار', k: 'item' }, { t: 'الكمية المطلوبة', f: r => fmt((+r.qty || 0) * pcs, 2), cls: 'num' }, { t: 'الوحدة', k: 'unit' }, { t: 'التكلفة الإجمالية', f: r => fmt((+r.qty || 0) * (+r.unit_cost || 0) * pcs), cls: 'num' }], rows, { empty: 'لا توجد مكونات' }));
  };
  root.append(pageHead('🧵 مكونات الموديل (BOM)', btn('🖨 طباعة', printPage)), h('div', { style: { margin: '8px 0' } }, sel), body);
  await draw(); return root;
};
P.quality = async () => {
  const root = h('div'), body = h('div'); const F = { from: '', to: '' }; let cur = { stage: [], model: [], worker: [], reason: [], totals: {} };
  const cols = (t) => [{ t, k: 'name' }, { t: 'القطع السليمة', f: r => r.ok, cls: 'num' }, { t: 'العيوب', f: r => r.df, cls: 'num' }, { t: 'نسبة العيوب %', f: r => r.rate === null ? '' : h('b', { class: r.rate >= 5 ? 'neg' : '' }, fmt(r.rate, 1)), cls: 'num', csv: r => r.rate }];
  const draw = () => { body.innerHTML = ''; const t = cur.totals || {};
    body.append(h('div', { class: 'kpis' }, kpi('القطع السليمة', t.ok || 0), kpi('إجمالي العيوب', t.df || 0), kpi('نسبة العيوب %', t.rate === null || t.rate === undefined ? '0.0' : fmt(t.rate, 1))),
      h('h3', null, 'حسب المرحلة'), table(cols('المرحلة'), cur.stage, { empty: 'لا توجد بيانات' }), h('h3', null, 'حسب الموديل'), table(cols('الموديل'), cur.model, { empty: 'لا توجد بيانات' }),
      h('h3', null, 'حسب العامل / الخط'), table(cols('العامل / الخط'), cur.worker, { empty: 'لا توجد بيانات' }),
      h('h3', null, 'حسب سبب العيب'), table([{ t: 'السبب', k: 'name' }, { t: 'العيوب', f: r => r.df, cls: 'num' }], cur.reason, { empty: 'لا توجد عيوب مسجلة' })); };
  const load2 = async () => { const qs = Object.keys(F).filter(k => F[k]).map(k => k + '=' + F[k]).join('&'); cur = await GET('/quality' + (qs ? '?' + qs : '')) || cur; draw(); };
  const fr = h('input', { class: 'in', type: 'date', onchange: () => { F.from = fr.value; load2(); } }), to = h('input', { class: 'in', type: 'date', onchange: () => { F.to = to.value; load2(); } });
  root.append(pageHead('🔎 تقرير الجودة والعيوب', btn('⬇ تصدير', () => exportChooser()), btn('🖨 طباعة', printPage)), h('div', { style: { display: 'flex', gap: '8px', margin: '8px 0' } }, h('label', null, 'من ', fr), h('label', null, 'إلى ', to)), body);
  await load2(); return root;
};
P.sizecolor = async () => {
  const root = h('div'), body = h('div'); let cuts = await GET('/cuts'); if (!Array.isArray(cuts)) cuts = []; let cid = '';
  const sel = h('select', { class: 'in', onchange: () => { cid = sel.value; draw(); } }); sel.append(h('option', { value: '' }, '— كل أوامر القص —')); cuts.forEach(c => sel.append(h('option', { value: c.id }, c.number + ' | ' + (c.model_name || '') + ' | ' + (c.client_name || ''))));
  const draw = async () => {
    body.innerHTML = ''; const d = await GET('/sizecolor' + (cid ? '?cut_id=' + cid : '')) || { sizes: [], rows: [], coltot: [], total: 0 };
    if (!d.rows.length) { body.append(h('p', { style: { color: 'var(--mut)' } }, 'لا توجد بيانات قص لعرض المصفوفة')); return; }
    const cols = [{ t: 'اللون', k: 'color' }, ...d.sizes.map((z, i) => ({ t: z, f: r => r.cells[i] || '', cls: 'num', csv: r => r.cells[i] })), { t: 'الإجمالي', f: r => h('b', null, r.total), cls: 'num', csv: r => r.total }];
    const tot = { color: 'الإجمالي', cells: d.coltot, total: d.total };
    body.append(h('div', { class: 'kpis' }, kpi('إجمالي القطع', d.total), kpi('عدد الألوان', d.rows.length), kpi('عدد المقاسات', d.sizes.length)), table(cols, [...d.rows, tot], { empty: 'لا توجد بيانات' }), h('p', { style: { color: 'var(--mut)', fontSize: '12.5px' } }, 'القطع = عدد الطبقات لكل لون × نسبة كل مقاس في أمر القص.'));
  };
  root.append(pageHead('🎨 مصفوفة المقاس × اللون', btn('⬇ تصدير', () => exportChooser()), btn('🖨 طباعة', printPage)), h('div', { style: { margin: '8px 0' } }, sel), body);
  await draw(); return root;
};
P.inv_short = async () => {
  const d = await GET('/inv/stock') || {}; const rows = (Array.isArray(d.rows) ? d.rows : []).filter(r => r.low).map(r => Object.assign({}, r, { short: Math.max(0, (+r.min_qty || 0) - (+r.qty || 0)) }));
  const est = rows.reduce((a, r) => a + r.short * (+r.avg || 0), 0);
  return h('div', null, pageHead('🛒 النواقص وإعادة الطلب', btn('⬇ تصدير', () => exportChooser()), btn('🖨 طباعة', printPage)),
    h('div', { class: 'kpis' }, kpi('أصناف تحت الحد الأدنى', rows.length), kpi('تكلفة تقديرية لتغطية النقص', fmt(est))),
    table([{ t: 'الكود', k: 'code' }, { t: 'الصنف', k: 'name' }, { t: 'الوحدة', k: 'unit' }, { t: 'الرصيد', f: r => h('b', { class: 'neg' }, fmt(r.qty, 3).replace(/\.?0+$/, '')), csv: r => r.qty }, { t: 'حد إعادة الطلب', f: r => fmt(r.min_qty, 0), csv: r => r.min_qty }, { t: 'المطلوب شراؤه', f: r => h('b', null, fmt(r.short, 3).replace(/\.?0+$/, '')), csv: r => r.short }, { t: 'تكلفة تقديرية', f: r => fmt(r.short * (+r.avg || 0)), cls: 'num', csv: r => r.short * (+r.avg || 0) }], rows, { empty: 'لا توجد أصناف تحت الحد الأدنى' }));
};
P.aging = async () => {
  let rows = await GET('/aging'); if (!Array.isArray(rows)) rows = []; const s = (k) => rows.reduce((a, r) => a + r[k], 0);
  return h('div', null, pageHead('⏳ أعمار الديون', btn('⬇ تصدير', () => exportChooser()), btn('🖨 طباعة', printPage)),
    h('div', { class: 'kpis' }, kpi('إجمالي المتبقي على العملاء', fmt(s('total'))), kpi('أكثر من 60 يوماً', fmt(s('b60') + s('b90')))),
    h('div', { class: 'panel' }, h('div', { class: 'pb' }, 'تُحسب بتوزيع المقبوضات على أقدم الفواتير أولاً، ثم يُوزَّع المتبقي حسب عمر كل فاتورة من تاريخها.')),
    table([{ t: 'العميل', k: 'name' }, { t: '0-30 يوم', f: r => fmt(r.b0), cls: 'num' }, { t: '31-60 يوم', f: r => fmt(r.b30), cls: 'num' }, { t: '61-90 يوم', f: r => fmt(r.b60), cls: 'num' }, { t: 'أكثر من 90', f: r => fmt(r.b90), cls: 'num' }, { t: 'الإجمالي', f: r => h('b', null, fmt(r.total)), cls: 'num' }, { t: 'أقدم دين (يوم)', f: r => r.oldest_days === null ? '' : r.oldest_days, cls: 'num' }, { t: 'رصيد دائن', f: r => r.credit ? fmt(r.credit) : '', cls: 'num' }], rows, { empty: 'لا توجد مديونيات' }));
};
MZ.pages.assistant = P.assistant; MZ.pages.expenses = P.expenses; MZ.pages.profit = P.profit; MZ.pages.productivity = P.productivity; MZ.pages.bom = P.bom; MZ.pages.quality = P.quality; MZ.pages.sizecolor = P.sizecolor; MZ.pages.inv_short = P.inv_short; MZ.pages.aging = P.aging;

/* ---------- Purchase orders ---------- */
const PO_ST = { draft: 'مسودة', approved: 'معتمد', partial: 'استلام جزئي', received: 'تم الاستلام', canceled: 'ملغي' };
P.po = async () => {
  const root = h('div'), body = h('div'); root.append(body);
  const opt = (arr, f) => arr.map(x => h('option', { value: x.id }, f(x)));
  const printPO = (po) => {
    const tot = po.lines.reduce((a, l) => a + l.qty * l.price, 0);
    printEl('أمر شراء ' + po.no, h('div', null, coHead('أمر شراء ' + po.no),
      h('p', null, h('span', null, 'المورد:'), ' ' + (po.supplier_name || '—') + '   |   ', h('span', null, 'التاريخ:'), ' ' + String(po.date).slice(0, 10)),
      table([{ t: 'الكود', k: 'item_code' }, { t: 'الصنف', k: 'item_name' }, { t: 'الوحدة', k: 'unit' }, { t: 'الكمية', f: l => fmt(l.qty, 3), cls: 'num' }, { t: 'السعر', f: l => fmt(l.price), cls: 'num' }, { t: 'الإجمالي', f: l => fmt(l.qty * l.price), cls: 'num' }], po.lines),
      h('p', { style: { fontWeight: '700' } }, h('span', null, 'الإجمالي:'), ' ' + fmt(tot)), po.notes ? h('p', null, po.notes) : null));
  };
  const form = async (po) => {
    const [items, sups] = await Promise.all([GET('/inv/items'), GET('/gl/suppliers')]); const S = (Array.isArray(sups) ? sups : []).filter(x => x.active !== 0);
    const f = formGrid([{ k: 'date', t: 'التاريخ', type: 'date', req: 1 }, { k: 'expected', t: 'تاريخ التوريد المتوقع', type: 'date' }, { k: 'notes', t: 'ملاحظات', full: 1 }], po ? { date: String(po.date).slice(0, 10), expected: po.expected ? String(po.expected).slice(0, 10) : '', notes: po.notes } : { date: today() });
    const supSel = h('select', { class: 'in' }, h('option', { value: '' }, '— المورد —'), opt(S, x => x.name)); if (po && po.supplier_id) supSel.value = po.supplier_id;
    const lines = h('div'); const tot = h('b', null, '0');
    const calc = () => { let t = 0; lines.querySelectorAll('.po-row').forEach(r => { t += (+r.querySelector('.q').value || 0) * (+r.querySelector('.pr').value || 0); }); tot.textContent = fmt(t); };
    const addLine = (l) => {
      const it = h('select', { class: 'in', style: { minWidth: '220px' } }, h('option', { value: '' }, '— الصنف —'), opt(items, x => x.code + ' - ' + x.name));
      const q = h('input', { class: 'in q', type: 'number', min: '0', step: 'any', placeholder: 'الكمية', style: { width: '90px' }, oninput: calc });
      const pr = h('input', { class: 'in pr', type: 'number', min: '0', step: 'any', placeholder: 'السعر', style: { width: '90px' }, oninput: calc });
      if (l) { it.value = l.item_id; q.value = +l.qty; pr.value = +l.price; }
      const row = h('div', { class: 'po-row', style: { display: 'flex', gap: '8px', margin: '4px 0', alignItems: 'center' } }, it, q, pr, h('button', { class: 'btn', onclick: () => { row.remove(); calc(); } }, '✕')); row._it = it; lines.append(row); calc();
    };
    (po && po.lines.length ? po.lines : [null]).forEach(addLine);
    const el = h('div', null, h('label', { class: 'fld' }, h('span', null, 'المورد'), supSel), f.el, h('div', { style: { margin: '10px 0 4px', fontWeight: '700' } }, 'الأصناف'), lines, h('div', { style: { display: 'flex', gap: '12px', alignItems: 'center', marginTop: '6px' } }, btn('➕ سطر', () => addLine(null)), h('span', null, 'الإجمالي:'), tot));
    modal(po ? 'تعديل أمر شراء ' + po.no : 'أمر شراء جديد', el, [{ t: 'حفظ', kind: 'pri', fn: async (c) => {
      const b = f.get(); b.supplier_id = supSel.value; b.lines = [...lines.querySelectorAll('.po-row')].map(r => ({ item_id: r._it.value, qty: r.querySelector('.q').value, price: r.querySelector('.pr').value }));
      if (po) await PUT('/po/' + po.id, b); else await POST('/po', b); c(); toast('تم الحفظ'); draw();
    } }], { wide: true });
  };
  const receive = async (po) => {
    const whs = await GET('/inv/wh'); const wh = h('select', { class: 'in' }, opt(whs, x => x.name)); const dt = h('input', { class: 'in', type: 'date', value: today() });
    const rows = po.lines.filter(l => l.qty - l.received > 0.0005).map(l => ({ l, inp: h('input', { class: 'in', type: 'number', min: '0', step: 'any', value: +(l.qty - l.received).toFixed(3), style: { width: '100px' } }) }));
    const el = h('div', null, h('div', { style: { display: 'flex', gap: '10px', marginBottom: '8px' } }, h('label', null, 'المخزن ', wh), h('label', null, 'تاريخ الاستلام ', dt)),
      table([{ t: 'الصنف', f: r => r.l.item_code + ' - ' + r.l.item_name }, { t: 'المطلوب', f: r => fmt(r.l.qty, 3), cls: 'num' }, { t: 'المستلم سابقًا', f: r => fmt(r.l.received, 3), cls: 'num' }, { t: 'الاستلام الآن', f: r => r.inp }], rows));
    modal('📑 ' + po.no, el, [{ t: 'تأكيد الاستلام', kind: 'pri', fn: async (c) => { await POST('/po/receive', { id: po.id, wh_id: wh.value, date: dt.value, lines: rows.map(r => ({ line_id: r.l.id, qty: r.inp.value })) }); c(); toast('تم الاستلام وتحديث المخزون'); draw(); } }], { wide: true });
  };
  const view = async (r) => {
    const po = await GET('/po/' + r.id); const tot = po.lines.reduce((a, l) => a + l.qty * l.price, 0);
    const act = (a, msg) => async (c) => { if (msg && !(await confirmBox(msg))) return; await POST('/po/action', { id: po.id, action: a }); c(); toast('تم'); draw(); };
    const bt = [];
    if (po.status === 'draft') bt.push({ t: 'اعتماد', kind: 'pri', fn: act('approve') }, { t: 'تعديل', fn: async (c) => { c(); form(po); } }, { t: 'إلغاء الأمر', fn: act('cancel', 'إلغاء أمر الشراء؟') });
    if (po.status === 'approved' || po.status === 'partial') bt.push({ t: 'استلام البضاعة', kind: 'pri', fn: async (c) => { c(); receive(po); } });
    if (po.status === 'approved') bt.push({ t: 'إلغاء الأمر', fn: act('cancel', 'إلغاء أمر الشراء؟') });
    if (po.status === 'canceled') bt.push({ t: 'إعادة فتح كمسودة', fn: act('reopen') });
    bt.push({ t: '📎 المرفقات', fn: async () => ATT.open('po', po.id) }, { t: '🖨 طباعة', fn: async () => printPO(po) });
    if (po.status === 'draft' || po.status === 'canceled') bt.push({ t: 'حذف', fn: async (c) => { if (!(await confirmBox('حذف أمر الشراء؟'))) return; await DEL('/po/' + po.id); c(); toast('تم الحذف'); draw(); } });
    modal('📑 ' + po.no, h('div', null, h('p', null, h('span', null, 'المورد:'), ' ' + (po.supplier_name || '—') + '  |  ', h('span', null, 'الحالة:'), ' ', h('span', null, PO_ST[po.status])),
      table([{ t: 'الصنف', f: l => l.item_code + ' - ' + l.item_name }, { t: 'الكمية', f: l => fmt(l.qty, 3), cls: 'num' }, { t: 'السعر', f: l => fmt(l.price), cls: 'num' }, { t: 'الإجمالي', f: l => fmt(l.qty * l.price), cls: 'num' }, { t: 'الكمية المستلمة', f: l => fmt(l.received, 3), cls: 'num' }], po.lines), h('p', { style: { fontWeight: '700' } }, h('span', null, 'الإجمالي:'), ' ' + fmt(tot)), po.notes ? h('p', null, po.notes) : null), bt, { wide: true });
  };
  const draw = async () => {
    let rows = await GET('/po'); if (!Array.isArray(rows)) rows = [];
    const open = rows.filter(r => r.status === 'approved' || r.status === 'partial');
    body.innerHTML = ''; body.append(pageHead('📑 أوامر الشراء', btn('➕ أمر شراء جديد', () => form(null), 'pri'), btn('⬇ تصدير', () => exportChooser())),
      h('div', { class: 'kpis' }, kpi('أوامر مفتوحة', open.length), kpi('قيمة الأوامر المفتوحة', fmt(open.reduce((a, r) => a + (+r.total || 0), 0))), kpi('مسودات', rows.filter(r => r.status === 'draft').length)),
      table([{ t: 'الرقم', f: r => h('a', { href: '#', onclick: (e) => { e.preventDefault(); view(r); } }, r.no), csv: r => r.no }, { t: 'التاريخ', f: r => String(r.date).slice(0, 10), csv: r => String(r.date).slice(0, 10) }, { t: 'المورد', f: r => r.supplier_name || '—', csv: r => r.supplier_name || '' }, { t: 'الأسطر', k: 'line_count', cls: 'num' }, { t: 'الإجمالي', f: r => fmt(r.total), csv: r => r.total, cls: 'num' }, { t: 'نسبة الاستلام', f: r => (+r.ord_qty ? Math.round(100 * r.rec_qty / r.ord_qty) : 0) + '%', csv: r => r.rec_qty }, { t: 'الحالة', f: r => tag(PO_ST[r.status], r.status === 'received'), csv: r => PO_ST[r.status] }], rows, { empty: 'لا توجد أوامر شراء بعد' }));
  };
  await draw(); return root;
};
MZ.pages.po = P.po;

/* ---------- Scheduled backups (server snapshots kept in the database) ---------- */
P.backups = async () => {
  const root = h('div'), body = h('div'); root.append(body);
  const sz = (b) => b > 1048576 ? (b / 1048576).toFixed(2) + ' MB' : Math.max(1, Math.round(b / 1024)) + ' KB';
  const cairo = (t) => new Date(String(t).replace(' ', 'T') + (/Z|[+-]\d\d:?\d\d$/.test(String(t)) ? '' : 'Z')).toLocaleString('en-GB', { timeZone: 'Africa/Cairo', hour12: false });
  const dl = async (r) => { const d = await GET('/backups/' + r.id + '/download'); EXP.save(d.name, JSON.stringify(d.json), 'application/json'); toast('تم تنزيل النسخة'); };
  const draw = async () => {
    let rows = await GET('/backups'); if (!Array.isArray(rows)) rows = [];
    body.innerHTML = ''; body.append(pageHead('🗄 النسخ الاحتياطي', btn('➕ نسخة الآن', async () => { await POST('/backups', {}); toast('تم إنشاء النسخة'); draw(); }, 'pri'), btn('💾 تنزيل نسخة كاملة (Excel + JSON)', () => backupAll())),
      h('div', { class: 'panel' }, h('div', { class: 'pb' }, 'يأخذ النظام نسخة تلقائية كل يوم (بتوقيت القاهرة) عند أول دخول للمدير، ويحتفظ بآخر 7 نسخ تلقائية. كل نسخة تشمل جميع الجداول ما عدا كلمات المرور، ويمكن تنزيلها كملف JSON.')),
      h('div', { class: 'kpis' }, kpi('عدد النسخ المحفوظة', rows.length), kpi('آخر نسخة', rows[0] ? cairo(rows[0].created_at) : '—')),
      table([{ t: 'التاريخ والوقت', f: r => cairo(r.created_at), csv: r => r.created_at }, { t: 'النوع', f: r => r.kind === 'auto' ? 'تلقائي' : 'يدوي', csv: r => r.kind }, { t: 'الجداول', k: 'tables_n', cls: 'num' }, { t: 'السجلات', k: 'rows_n', cls: 'num' }, { t: 'الحجم', f: r => sz(r.size_bytes), csv: r => r.size_bytes }, { t: 'تنزيل', f: r => btn('⬇', () => dl(r)) }], rows, { empty: 'لا توجد نسخ بعد' }));
  };
  await draw(); return root;
};
MZ.pages.backups = P.backups;

/* ---------- Attachments (images / PDF) ---------- */
const ATT = window.ATT = {
  btn: (type, id) => h('button', { class: 'btn sm', title: 'المرفقات', onclick: (e) => { e.stopPropagation(); ATT.open(type, id); } }, '📎'),
  fileB64: (f) => new Promise((res, rej) => {
    const fr = new FileReader(); fr.onerror = () => rej(new Error('تعذر قراءة الملف'));
    fr.onload = () => {
      const url = fr.result;
      if (!/^image\//.test(f.type) || f.size < 350000) return res({ mime: f.type, b64: url.split(',')[1] });
      const im = new Image(); im.onerror = () => res({ mime: f.type, b64: url.split(',')[1] });
      im.onload = () => { const k = Math.min(1, 1600 / Math.max(im.width, im.height)); const c = document.createElement('canvas'); c.width = Math.round(im.width * k); c.height = Math.round(im.height * k); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0, c.width, c.height); res({ mime: 'image/jpeg', b64: c.toDataURL('image/jpeg', 0.82).split(',')[1] }); };
      im.src = url;
    };
    fr.readAsDataURL(f);
  }),
  open: async (type, id) => {
    const box = h('div'); let m;
    const view = async (r) => { const d = await GET('/attach/' + r.id); const bin = atob(d.b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i); const url = URL.createObjectURL(new Blob([u8], { type: d.mime })); if (/^image\//.test(d.mime)) modal(d.name, h('img', { src: url, style: { maxWidth: '100%', display: 'block', margin: '0 auto' } }), null, { wide: true }); else window.open(url, '_blank'); };
    const draw = async () => {
      let rows = await GET('/attach?type=' + type + '&ref_id=' + id); if (!Array.isArray(rows)) rows = [];
      const inp = h('input', { type: 'file', accept: 'image/*,application/pdf', style: { display: 'none' }, onchange: async () => { const f = inp.files[0]; if (!f) return; if (!/^image\//.test(f.type) && f.type !== 'application/pdf') { toast('الأنواع المسموحة: صور أو PDF', 'err'); return; } const o = await ATT.fileB64(f); await POST('/attach', { type, ref_id: id, name: f.name, mime: o.mime, b64: o.b64 }); toast('تم رفع المرفق'); draw(); } });
      box.innerHTML = ''; box.append(inp, canW() ? h('div', { style: { marginBottom: '10px' } }, btn('➕ إضافة مرفق (صورة / PDF)', () => inp.click(), 'pri')) : null,
        table([{ t: 'الملف', f: r => h('a', { href: '#', onclick: (e) => { e.preventDefault(); view(r); } }, (/pdf/.test(r.mime) ? '📄 ' : '🖼 ') + r.name) }, { t: 'الحجم', f: r => Math.max(1, Math.round(r.size_bytes / 1024)) + ' KB' }, canW() ? { t: '', f: r => btn('حذف', async () => { if (await confirmBox('حذف هذا المرفق؟')) { await DEL('/attach/' + r.id); toast('تم الحذف'); draw(); } }, 'sm danger') } : null].filter(Boolean), rows, { empty: 'لا توجد مرفقات' }));
    };
    await draw(); modal('📎 المرفقات', box, null, { wide: true });
  }
};

/* ---------- Code 128 barcode (SVG, no libraries) + print templates ---------- */
const C128 = ['212222','222122','222221','121223','121322','131222','122213','122312','132212','221213','221312','231212','112232','122132','122231','113222','123122','123221','223211','221132','221231','213212','223112','312131','311222','321122','321221','312212','322112','322211','212123','212321','232121','111323','131123','131321','112313','132113','132311','211313','231113','231311','112133','112331','132131','113123','113321','133121','313121','211331','231131','213113','213311','213131','311123','311321','331121','312113','312311','332111','314111','221411','431111','111224','111422','121124','121421','141122','141221','112214','112412','122114','122411','142112','142211','241211','221114','413111','241112','134111','111242','121142','121241','114212','124112','124211','411212','421112','421211','212141','214121','412121','111143','111341','131141','114113','114311','411113','411311','113141','114131','311141','411131','211412','211214','211232','2331112'];
function barcodeSvg(text, h2) {
  text = String(text || '').replace(/[^\x20-\x7e]/g, ''); if (!text) text = '0';
  const codes = [104]; for (const ch of text) codes.push(ch.charCodeAt(0) - 32);
  let sum = codes[0]; for (let i = 1; i < codes.length; i++) sum += codes[i] * i; codes.push(sum % 103, 106);
  let x = 10, bars = '';
  for (const c of codes) { const p = C128[c]; for (let i = 0; i < p.length; i++) { const w = +p[i]; if (i % 2 === 0) bars += '<rect x="' + x + '" y="0" width="' + w + '" height="' + (h2 || 50) + '"/>'; x += w; } }
  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + (x + 10) + ' ' + (h2 || 50) + '" width="' + Math.min(260, (x + 10) * 1.6) + '" height="' + (h2 || 50) + '" preserveAspectRatio="none" style="direction:ltr;background:#fff"><rect width="100%" height="100%" fill="#fff"/><g fill="#000">' + bars + '</g></svg>';
}
function sheetHd(title, sub) {
  return h('div', { class: 'print-doc' }, h('div', { class: 'print-hd', style: 'display:flex;justify-content:space-between;border-bottom:2px solid #000;padding-bottom:6px;margin-bottom:10px' }, h('div', null, h('b', null, MZ.settings.company_name || ''), h('div', null, title)), h('div', null, sub || new Date().toLocaleDateString(window.MZ_LOC ? MZ_LOC() : 'ar-EG'))));
}
function kv(pairs) { return h('table', { class: 'grid' }, h('tbody', null, ...pairs.map(([a, b]) => h('tr', null, h('th', { style: 'width:30%;text-align:right' }, a), h('td', null, b == null ? '' : String(b)))))); }
window.printCutSheet = function (r) {
  const doc = sheetHd('ورقة أمر القص ' + r.code);
  doc.append(h('div', { style: 'display:flex;align-items:center;justify-content:space-between;gap:16px;margin:6px 0' }, h('div', { html: barcodeSvg(r.code, 50) }), h('div', { html: (window.QRS ? QRS.svg(String(r.code), 96) : ''), title: r.code })));
  doc.append(kv([['كود القصة', r.code], ['العميل', r.client_name], ['الموديل', r.model_name], ['الخامة', r.fabric], ['اللون', r.color], ['وزن القماش المحول (كجم)', n3(r.weight_in)], ['الوزن المستخدم (كجم)', n3(r.weight_used)], ['الهالك (كجم)', n3(r.waste)], ['طول الراق (م) / عرض (سم)', (r.marker_len || 0) + ' / ' + (r.marker_width || 0)], ['عدد الراقات', r.layers], ['إجمالي القطع', fmt(r.total, 0)], ['تكلفة القطعة', fmt(r.unit_cost)], ['إجمالي التكلفة', fmt(r.cost_total)], ['المسلم / المتبقي', fmt(r.delivered, 0) + ' / ' + fmt(r.left, 0)]]));
  doc.append(h('h3', null, 'المقاسات'), table(sizeKeys.map(([k, t]) => ({ t, k })), [r]));
  doc.append(h('div', { style: 'display:flex;justify-content:space-between;margin-top:40px' }, h('div', null, 'توقيع القصّاص: ..............'), h('div', null, 'توقيع المراجع: ..............')));
  printEl('أمر القص ' + r.code, doc);
};
window.printPayslips = function (rows, ym) {
  const wrap = h('div');
  rows.forEach((r) => {
    const d = sheetHd('قسيمة مرتب شهر ' + ym, r.name);
    d.style.cssText = 'page-break-inside:avoid;margin-bottom:24px;border:1px solid #888;padding:10px';
    d.append(kv([['الموظف', r.name + (r.code ? ' (' + r.code + ')' : '')], ['الوظيفة', r.job], ['الراتب الأساسي', fmt(r.salary)], ['أيام الحضور', r.present], ['الأجر اليومي', fmt(r.daily)], ['قيمة الجمع', fmt(r.friday_value)], ['قيمة الإضافي', fmt(r.ot_value)], ['إجمالي المستحق', fmt(r.gross)], ['الحافز', fmt(r.bonus)], ['السلف', fmt(r.advances)], ['الخصم', fmt(r.deduction)], ['أيام الغياب', r.absent], ['إجمالي الاستقطاعات', fmt(r.total_deductions)], ['صافي المرتب', fmt(r.net)]]));
    d.append(h('div', { style: 'margin-top:14px' }, 'توقيع المستلم: ..............'));
    wrap.append(d);
  });
  printEl('قسائم المرتبات ' + ym, wrap);
};

/* Enter moves to the next field inside forms (fast numeric entry); select text on focus */
document.addEventListener('focusin', (e) => { const t = e.target; if (t.tagName === 'INPUT' && (t.type === 'number' || t.type === 'text')) setTimeout(() => { try { t.select(); } catch (x) {} }, 0); });
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Enter' || e.shiftKey) return; const t = e.target; if (t.tagName !== 'INPUT' || t.type === 'submit' || t.type === 'button') return;
  const scope = t.closest('.modal, form, .grid-form') || document; const els = [...scope.querySelectorAll('input:not([type=hidden]):not([disabled]), select, textarea')].filter(x => x.offsetParent !== null);
  const i = els.indexOf(t); if (i >= 0 && i < els.length - 1) { e.preventDefault(); els[i + 1].focus(); }
});

/* ---------- one-click backup (JSON + Excel of all data) and global search ---------- */
window.backupAll = async function () {
  const ym = new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' }).slice(0, 7);
  const eps = [['clients', '/clients'], ['store', '/store'], ['orders', '/orders'], ['outs', '/outs'], ['payments', '/payments'], ['employees', '/employees'], ['expenses', '/expenses'], ['accounts', '/accounts'], ['aging', '/aging'], ['profit', '/profit'], ['receipts', '/receipts'], ['cuts', '/cuts'], ['prod_logs', '/prod'], ['deliveries', '/deliveries'], ['invoices', '/invoices'], ['attendance', '/attendance?ym=' + ym], ['payroll', '/payroll?ym=' + ym]];
  const data = {}; for (const [k, p] of eps) { try { data[k] = await GET(p); } catch (e) { data[k] = { error: String(e.message || e) }; } }
  const day = new Date().toISOString().slice(0, 10);
  const secs = []; const flat = (v) => (v && typeof v === 'object') ? JSON.stringify(v) : (v == null ? '' : v);
  for (const [k, v] of Object.entries(data)) { const rows = Array.isArray(v) ? v : (v && Array.isArray(v.rows) ? v.rows : null); if (!rows || !rows.length || typeof rows[0] !== 'object') continue; const head = [...new Set(rows.flatMap(r => Object.keys(r)))]; secs.push({ title: k, head, rows: rows.map(r => head.map(c => flat(r[c]))) }); }
  EXP.save('backup-' + day + '.json', JSON.stringify({ exported: new Date().toISOString(), data }, null, 1), 'application/json');
  if (secs.length) EXP.save('backup-' + day + '.xlsx', EXP.xlsx(secs, 'نسخة احتياطية'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  toast('تم تنزيل النسخة الاحتياطية (JSON + Excel)');
};
window.globalSearch = async function (q) {
  q = String(q || '').trim().toLowerCase(); if (!q) return;
  const [ord, st, cl, pay] = await Promise.all(['/orders', '/store', '/clients', '/payments'].map(p => GET(p).catch(() => [])));
  const has = (o) => JSON.stringify(Object.values(o || {})).toLowerCase().includes(q);
  const res = [];
  (ord || []).filter(has).slice(0, 15).forEach(r => res.push(['أمر قص', r.code + ' - ' + (r.client_name || '') + ' - ' + (r.model_name || ''), 'orders']));
  (st || []).filter(has).slice(0, 15).forEach(r => res.push(['مخزن', (r.item_code || r.code || '') + ' - ' + (r.client_name || '') + ' - ' + (r.fabric || ''), 'store']));
  (cl || []).filter(has).slice(0, 10).forEach(r => res.push(['عميل', (r.code || '') + ' - ' + (r.name || ''), 'clients']));
  (pay || []).filter(has).slice(0, 10).forEach(r => res.push(['مقبوضات', (r.receipt_no || r.number || '') + ' - ' + (r.client_name || '') + ' - ' + (r.amount || ''), 'payments']));
  const body = res.length ? h('div', null, ...res.map(([t, s, k]) => h('div', { class: 'srow', style: 'padding:8px;border-bottom:1px solid #ddd;cursor:pointer', onclick: () => { document.querySelectorAll('.modal-back').forEach(m => m.remove()); openPage(k); } }, h('b', null, t + ': '), s))) : h('div', null, 'لا توجد نتائج');
  modal('نتائج البحث عن: ' + q, body, [{ t: 'إغلاق', fn: (c) => c() }]);
};
(function () { const add = () => { const tb = document.querySelector('.topbar'); if (!tb || tb.querySelector('.gsearch')) return; const inp = h('input', { class: 'gsearch', placeholder: '🔎 بحث شامل (كود/عميل/باركود)', style: 'padding:6px 10px;border-radius:8px;border:1px solid #ccc;min-width:180px', onkeydown: (e) => { if (e.key === 'Enter') { e.stopPropagation(); globalSearch(inp.value); } } }); const b = h('button', { class: 'tbn', onclick: () => backupAll() }, '💾 نسخة احتياطية'); const t = tb.querySelector(':scope > .tbn'); tb.insertBefore(b, t); tb.insertBefore(inp, b); }; new MutationObserver(add).observe(document.body, { childList: true, subtree: true }); })();

/* ---------- AI chat assistant (Gemini free tier): answers, drafts text, opens screens, prepares draft creates with explicit confirm ---------- */
(function () {
  const base = P.assistant;
  const F_AR = { code: 'الكود', name: 'الاسم', phone: 'الهاتف', address: 'العنوان', notes: 'ملاحظات', client_id: 'العميل', description: 'الوصف', price: 'السعر', date: 'التاريخ', amount: 'المبلغ', method: 'طريقة الدفع', category: 'البند', cut_code: 'أمر القص' };
  const copyText = (t, b) => {
    const done = () => { if (b) { b.textContent = '✓ تم النسخ'; setTimeout(() => { b.textContent = '📋 نسخ'; }, 1500); } };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, () => {});
    else { const ta = h('textarea', { style: { position: 'fixed', opacity: '0' } }, t); document.body.append(ta); ta.select(); try { document.execCommand('copy'); done(); } catch (e) {} ta.remove(); }
  };
  P.assistant = async () => {
    const root = await base();
    const hist = [];
    const msgs = h('div', { class: 'ai-msgs' });
    const quotaEl = h('span', { class: 'ai-quota' }, '');
    const inp = h('input', { class: 'inp ai-inp', placeholder: 'اكتب طلبك هنا: اسأل عن رقم، اطلب صياغة رسالة، أو قل: أضف عميلًا جديدًا...' });
    const sendBtn = h('button', { class: 'btn pri', type: 'button', onclick: () => send() }, 'إرسال');
    const bubble = (cls, ...kids) => { const b = h('div', { class: 'ai-m ' + cls }, ...kids); msgs.append(b); msgs.scrollTop = msgs.scrollHeight; return b; };

    const openBtn = (pg) => h('button', { class: 'btn sm pri ai-open', type: 'button', onclick: () => openPage(pg) }, '↗ فتح الشاشة: ' + (TITLES[pg] || pg));
    const draftCard = (d) => {
      const cp = h('button', { class: 'btn sm', type: 'button', onclick: () => copyText(d.text, cp) }, '📋 نسخ');
      return h('div', { class: 'ai-card ai-draft' }, h('b', null, '✍ ' + (d.title || 'مسودة نص')), h('div', { class: 'ai-draft-text' }, d.text), h('div', { class: 'ai-act' }, cp));
    };
    const createCard = (cr) => {
      const rows = Object.entries(cr.fields).map(([k, v]) => h('tr', null, h('td', null, F_AR[k] || k), h('td', null, k === 'client_id' ? (nameOf('clients', v) || ('#' + v)) : String(v))));
      const foot = h('div', { class: 'ai-act' });
      const card = h('div', { class: 'ai-card' }, h('b', null, '📝 مسودة: ' + cr.label), h('table', { class: 'ai-fields' }, h('tbody', null, rows)), foot, h('small', { class: 'ai-hint' }, 'لن يُحفظ أي شيء قبل ضغط "تأكيد الإنشاء". الحفظ يتم بصلاحياتك ويُسجَّل باسمك في سجل المراجعة.'));
      const ok = h('button', { class: 'btn sm pri', type: 'button', onclick: guard(async () => {
        ok.disabled = true; no.disabled = true;
        try {
          const res = await POST(cr.endpoint, cr.fields);
          foot.remove();
          card.classList.add('done');
          card.append(h('div', { class: 'ai-done' }, '✅ تم إنشاء «' + cr.label + '»' + (res && res.id ? ' برقم ' + res.id : '') + '. سُجّلت العملية باسمك.'));
          if (cr.entity === 'client') { try { await load('clients', true); } catch (e) {} }
          if (cr.entity === 'model') { try { await load('models', true); } catch (e) {} }
        } catch (e) { ok.disabled = false; no.disabled = false; throw e; }
      }) }, '✔ تأكيد الإنشاء');
      const no = h('button', { class: 'btn sm', type: 'button', onclick: () => { foot.remove(); card.classList.add('off'); card.append(h('div', { class: 'ai-cancelled' }, 'أُلغيت المسودة، لم يُحفظ أي شيء.')); } }, '✖ إلغاء');
      foot.append(ok, no);
      return card;
    };
    const renderReply = (r) => {
      const kids = [];
      if (r.say) kids.push(h('div', { class: 'ai-say' }, r.say));
      if (r.draft) kids.push(draftCard(r.draft));
      if (r.open) kids.push(openBtn(r.open));
      if (r.create) kids.push(createCard(r.create));
      if (!kids.length) kids.push(h('div', { class: 'ai-say' }, 'لم يصل رد مفيد، حاول مرة أخرى.'));
      bubble('bot', ...kids);
      if (r.quota) quotaEl.textContent = 'طلبات اليوم: ' + r.quota.used + ' / ' + r.quota.limit + ' (حد آمن أقل من سقف النسخة المجانية)';
    };
    const send = async (preset) => {
      const q = String(preset || inp.value || '').trim(); if (!q || sendBtn.disabled) return;
      inp.value = ''; bubble('user', q);
      const wait = bubble('bot wait', '… جاري التفكير');
      sendBtn.disabled = true;
      try {
        const r = await POST('/ai-chat', { message: q, lang: (window.I18N && I18N.lang) || 'ar', history: hist.slice(-6) });
        wait.remove();
        if (r.error) { bubble('bot err', r.error); }
        else { hist.push({ role: 'user', text: q }, { role: 'model', text: r.say || '' }); renderReply(r); }
      } catch (e) { wait.remove(); bubble('bot err', String(e.message || e)); }
      sendBtn.disabled = false; inp.focus();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.stopPropagation(); send(); } });
    const chips = h('div', { class: 'ai-chips' }, ['📊 ملخص أرقام المصنع الآن', '✉ اكتب رسالة واتساب مهذبة لعميل بخصوص تسليم متأخر', '🔎 ما أوامر القص المفتوحة حاليًا؟'].map(c => h('button', { class: 'ai-chip', type: 'button', onclick: () => send(c.replace(/^[^\s]+\s/, '')) }, c)));

    bubble('bot',
      h('div', { class: 'ai-say' }, 'أهلًا! أنا مساعد المصنع الذكي. أستطيع:'),
      h('ul', { class: 'ai-cap' },
        h('li', null, 'الإجابة عن أسئلتك من أرقام النظام وسجلاته (حسب صلاحياتك)'),
        h('li', null, 'صياغة رسائل للعملاء وملاحظات للفواتير جاهزة للنسخ'),
        h('li', null, 'فتح الشاشات التي تحتاجها'),
        h('li', null, 'تجهيز مسودات إدخال (عميل، موديل، دفعة، مصروف) لا تُحفظ إلا بعد تأكيدك')),
      h('small', { class: 'ai-hint' }, 'أعمل على النسخة المجانية من Gemini: يُرسَل سؤالك والسجلات التي يستدعيها فقط إلى جوجل، وقد تتأثر الطلبات بالحدود اليومية للنسخة المجانية. لا أستطيع التعديل أو الحذف أو إنشاء فواتير، لكنني أفتح لك الشاشة المناسبة.'));

    root.prepend(h('div', { class: 'panel ai-panel' },
      h('div', { class: 'ph' }, '💬 مساعد المصنع الذكي'),
      h('div', { class: 'pb' }, msgs, chips, h('div', { class: 'ai-form' }, inp, sendBtn), h('div', { class: 'ai-foot' }, quotaEl))));
    return root;
  };
  MZ.pages.assistant = P.assistant;
})();

/* ---------- الإقفال اليومي ---------- */
P.daily_close = async () => {
  const dt = (MZ.dcDate || today()); const d = await GET('/daily-close?date=' + dt) || {}; ['attendance', 'production'].forEach(k => { if (!Array.isArray(d[k])) d[k] = []; }); ['deliveries', 'payments', 'expenses'].forEach(k => { if (!d[k]) d[k] = {}; ['n', 'qty', 'total'].forEach(f2 => { if (d[k][f2] === undefined) d[k][f2] = 0; }); }); if (!d.date) d.date = dt; const f = (n) => Number(n || 0).toLocaleString(window.MZ_LOC ? MZ_LOC() : 'ar-EG');
  const inp = h('input', { type: 'date', value: d.date, onchange: () => { MZ.dcDate = inp.value; openPage('daily_close'); } });
  const att = {}; d.attendance.forEach(a => { att[a.status] = a.n; });
  return h('div', null, pageHead('🧾 الإقفال اليومي', inp, btn('🖨 طباعة', () => printPage()), btn('⬇ تصدير', () => exportChooser())),
    h('div', { class: 'kpis' }, kpi('قصات جديدة', d.orders), kpi('إيصالات استلام', d.receipts), kpi('تسليمات (قطع)', d.deliveries.n + ' (' + f(d.deliveries.qty) + ')'), kpi('تحصيلات', f(d.payments.total)), kpi('مصروفات', f(d.expenses.total))),
    h('div', { class: 'panel' }, h('div', { class: 'ph' }, 'إنتاج اليوم حسب المرحلة'), d.production.length ? table([{ t: 'المرحلة', k: 'stage' }, { t: 'سليم', f: r => f(r.ok) }, { t: 'تالف', f: r => f(r.defect) }], d.production) : h('div', { class: 'pb' }, 'لا إنتاج مسجل في هذا اليوم')),
    h('div', { class: 'panel' }, h('div', { class: 'ph' }, 'الحضور'), h('div', { class: 'pb' }, d.attendance.length ? d.attendance.map(a => a.status + ': ' + a.n).join(' | ') : 'لم يُسجَّل حضور في هذا اليوم')),
    h('div', { class: 'panel' }, h('div', { class: 'pb' }, 'لإقفال الفترة ومنع التعديل على ما قبل تاريخ معيّن: الإعدادات، ثم "قفل ما قبل تاريخ".')));
};
MZ.pages.daily_close = P.daily_close;
