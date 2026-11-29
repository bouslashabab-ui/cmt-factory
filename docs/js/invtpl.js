'use strict';
/* Invoice print templates: normalized model, Arabic tafqit, 7 built-in designs + custom override engine. */
(function () {
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const M = (n) => fmt(n);

  /* ---- Arabic amount in words (tafqit), up to billions ---- */
  const U1 = ['', 'واحد', 'اثنان', 'ثلاثة', 'أربعة', 'خمسة', 'ستة', 'سبعة', 'ثمانية', 'تسعة', 'عشرة', 'أحد عشر', 'اثنا عشر', 'ثلاثة عشر', 'أربعة عشر', 'خمسة عشر', 'ستة عشر', 'سبعة عشر', 'ثمانية عشر', 'تسعة عشر'];
  const U10 = ['', 'عشرة', 'عشرون', 'ثلاثون', 'أربعون', 'خمسون', 'ستون', 'سبعون', 'ثمانون', 'تسعون'];
  const U100 = ['', 'مائة', 'مائتان', 'ثلاثمائة', 'أربعمائة', 'خمسمائة', 'ستمائة', 'سبعمائة', 'ثمانمائة', 'تسعمائة'];
  function three(n) {
    const p = []; const h100 = Math.floor(n / 100), r = n % 100;
    if (h100) p.push(U100[h100]);
    if (r) { if (r < 20) p.push(U1[r]); else { const u = r % 10, t = Math.floor(r / 10); p.push(u ? U1[u] + ' ' + U10[t] : U10[t]); } }
    return p.join(' و');
  }
  function tafqit(n, curName) {
    n = Math.round((+n + Number.EPSILON) * 100) / 100;
    const int = Math.floor(n), frac = Math.round((n - int) * 100);
    const parts = [];
    const b = Math.floor(int / 1e9), m = Math.floor(int % 1e9 / 1e6), th = Math.floor(int % 1e6 / 1e3), r = int % 1000;
    if (b) parts.push(b === 1 ? 'مليار' : b === 2 ? 'ملياران' : three(b) + ' مليار');
    if (m) parts.push(m === 1 ? 'مليون' : m === 2 ? 'مليونان' : m <= 10 ? three(m) + ' ملايين' : three(m) + ' مليون');
    if (th) parts.push(th === 1 ? 'ألف' : th === 2 ? 'ألفان' : th <= 10 ? three(th) + ' آلاف' : three(th) + ' ألف');
    if (r) parts.push(three(r));
    let s = parts.length ? parts.join(' و') : 'صفر';
    s += ' ' + (curName || 'جنيهًا مصريًا');
    if (frac) s += ' و' + three(frac) + ' قرشًا';
    return 'فقط ' + s + ' لا غير';
  }

  /* ---- normalized invoice model ---- */
  function model(v, lines, entry) {
    const s = MZ.settings || {};
    const cur = v.currency || s.currency || 'ج.م';
    const items = (lines || []).map(l => ({ desc: (l.item_code ? l.item_code + ' - ' : '') + (l.description || l.item_name || ''), u: l.unit || '', q: +l.qty, p: +l.price, d: +l.disc || 0, t: +l.total }));
    const base = +v.base, vat = +v.vat, total = +v.total;
    return {
      co: { name: s.company_name || 'إدارة مصنع الملابس', addr: s.address || '', phone: s.phone || '', footer: s.invoice_footer || '', tax: s.tax_no || '', reg: s.comm_reg || '' },
      no: v.no, date: String(v.date).slice(0, 10),
      typeName: v.typeName || (v.type === 'purchase' ? 'فاتورة شراء' : v.type === 'quote' ? 'عرض سعر (بروفورما)' : v.type === 'return' ? 'إشعار مرتجع مبيعات' : (+v.vat > 0 ? 'فاتورة ضريبية' : 'فاتورة مبيعات')),
      typeEn: v.typeEn || (v.type === 'purchase' ? 'PURCHASE INVOICE' : v.type === 'quote' ? 'QUOTATION' : v.type === 'return' ? 'SALES RETURN' : 'SALES INVOICE'),
      partyLbl: v.type === 'purchase' ? 'بيانات المورد / Supplier' : 'بيانات العميل / Bill To',
      party: { name: v.client || v.supplier || '—', phone: v.party_phone || '', addr: v.party_addr || '', tax: v.party_tax || '' },
      settle: v.type === 'credit' ? 'آجل' : v.type === 'cash' ? 'نقدي' : v.settle === 'credit' ? 'آجل' : 'نقدي',
      wh: v.wh || '', branch: v.branch || '', entryNo: entry ? '#' + entry.no : '',
      items, base, disc: r2c(items.reduce((x, i) => x + i.q * i.p * i.d / 100, 0)), vat_rate: +v.vat_rate, vat, total, cur,
      words: tafqit(Math.abs(total), typeof cur === 'string' && cur.length <= 12 ? cur : ''),
      notes: v.notes || '',
      sigs: [
        String(s.sig_accountant != null ? s.sig_accountant : '1') !== '0' ? ['توقيع المحاسب', 'Accountant'] : null,
        String(s.sig_storekeeper || '1') !== '0' ? ['توقيع أمين المخزن', 'Storekeeper'] : null,
        String(s.sig_manager || '1') === '1' ? ['توقيع المدير المسؤول', 'Manager'] : null
      ].filter(Boolean)
    };
  }
  const r2c = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

  /* ---- shared block builders (each root carries data-ivb) ---- */
  const B = {
    head: (m, inner) => `<div class="iv-head" data-ivb="head">${inner}</div>`,
    title: (m, inner) => `<div class="iv-title" data-ivb="title">${inner}</div>`,
    meta: (m, cls) => `<div class="iv-meta ${cls || ''}" data-ivb="meta"><span data-ivl="no">رقم الفاتورة: <b>${esc(m.no)}</b></span><span data-ivl="date">التاريخ: <b>${esc(m.date)}</b></span><span data-ivl="settle">الدفع: <b>${esc(m.settle)}</b></span>${m.co.tax ? `<span>ب.ض: <b>${esc(m.co.tax)}</b></span>` : ''}</div>`,
    cust: (m) => `<div class="iv-cust" data-ivb="cust"><div class="iv-cust-t" data-ivl="custT">${esc(m.partyLbl)}</div><div class="iv-cust-g"><div><label data-ivl="cName">الاسم</label><b>${esc(m.party.name)}</b></div>${m.party.phone ? `<div><label data-ivl="cPhone">الهاتف</label><b>${esc(m.party.phone)}</b></div>` : ''}${m.party.addr ? `<div><label data-ivl="cAddr">العنوان</label><b>${esc(m.party.addr)}</b></div>` : ''}${m.party.tax ? `<div><label data-ivl="cTax">الرقم الضريبي</label><b>${esc(m.party.tax)}</b></div>` : ''}</div></div>`,
    items: (m) => `<table class="iv-items" data-ivb="items"><thead><tr><th>م</th><th data-ivl="colDesc">بيان الصنف</th><th data-ivl="colU">الوحدة</th><th data-ivl="colQ">الكمية</th><th data-ivl="colP">سعر الوحدة</th><th data-ivl="colD">خصم%</th><th data-ivl="colT">الإجمالي</th></tr></thead><tbody>${m.items.map((it, i) => `<tr><td>${i + 1}</td><td class="nm">${esc(it.desc)}</td><td>${esc(it.u || '—')}</td><td>${M(it.q)}</td><td>${M(it.p)}</td><td>${it.d ? M(it.d) + '%' : '—'}</td><td class="tt">${M(it.t)}</td></tr>`).join('')}</tbody></table>`,
    btm: (m) => `<div class="iv-btm" data-ivb="btm"><div class="iv-words"><b data-ivl="wordsT">فقط وقدره:</b> ${esc(m.words)}${m.notes ? `<br><b data-ivl="notesT">ملاحظات:</b> ${esc(m.notes)}` : ''}</div><table class="iv-tot"><tr><td>الإجمالي قبل الخصم</td><td>${M(r2c(m.base + m.disc))} ${esc(m.cur)}</td></tr>${m.disc > 0 ? `<tr><td>الخصم</td><td>- ${M(m.disc)} ${esc(m.cur)}</td></tr>` : ''}${m.vat > 0 ? `<tr><td>ض.ق.م ${M(m.vat_rate)}٪</td><td>${M(m.vat)} ${esc(m.cur)}</td></tr>` : ''}<tr class="grand"><td>الصافي المستحق</td><td>${M(m.total)} ${esc(m.cur)}</td></tr></table></div>`,
    sigs: (m) => `<div class="iv-sigs" data-ivb="sigs">${m.sigs.map(s => `<div class="iv-sig"><div class="ln"></div><b>${esc(s[0])}</b><span>${esc(s[1])}</span></div>`).join('')}</div>`,
    foot: (m, inner) => `<div class="iv-foot" data-ivb="foot">${inner}</div>`
  };
  const coSub = (m) => [m.co.addr, m.co.phone && ('هاتف: ' + m.co.phone), m.co.reg && ('س.ت: ' + m.co.reg), m.co.tax && ('ب.ض: ' + m.co.tax)].filter(Boolean).join(' · ');
  const first = (m) => esc((m.co.name || 'ن').trim().charAt(0));

  /* ---- the 7 templates ---- */
  const TPLS = {
    t1: { n: 'كلاسيكي رسمي', sw: '#14264d', r: (m) => `<div class="ivp-sheet ivp-t1"><div data-ivc>
      ${B.head(m, `<h1>${esc(m.co.name)}</h1><div class="en">${esc(m.typeEn === 'SALES INVOICE' ? 'READYMADE GARMENTS' : '')}</div><div class="sub">${esc(coSub(m))}</div>`)}
      ${B.title(m, `<b data-ivl="docT">${esc(m.typeName)}</b>`)}
      ${B.meta(m)}${B.cust(m)}${B.items(m)}${B.btm(m)}${B.sigs(m)}
      ${m.co.footer ? B.foot(m, esc(m.co.footer)) : ''}</div></div>` },
    t2: { n: 'مودرن نظيف', sw: '#e63956', r: (m) => `<div class="ivp-sheet ivp-t2"><div class="iv-bar"></div><div data-ivc>
      ${B.head(m, `<div class="r"><h1>${esc(m.co.name)}</h1><div class="en">${esc(m.typeEn)}</div></div><div class="lft">${esc(m.co.addr)}<br>${esc(m.co.phone)}${m.co.tax ? ' · ب.ض: ' + esc(m.co.tax) : ''}</div>`)}
      ${B.title(m, `<span class="big" data-ivl="docT">${esc(m.typeName)} <span style="color:var(--acc2,#e63956)">${esc(m.typeEn)}</span></span><span>رقم: <b>${esc(m.no)}</b><br>التاريخ: <b>${esc(m.date)}</b><br>الدفع: <b>${esc(m.settle)}</b></span>`)}
      ${B.cust(m)}${B.items(m)}${B.btm(m)}${B.sigs(m)}
      ${B.foot(m, esc(m.co.footer || ('شكرًا لتعاملكم معنا · ' + m.co.name)))}</div></div>` },
    t3: { n: 'كوربوريت أزرق', sw: '#1256a0', r: (m) => `<div class="ivp-sheet ivp-t3"><div class="iv-card" data-ivc>
      ${B.head(m, `<div class="iv-logo">${first(m)}</div><div><h1>${esc(m.co.name)}</h1><div class="en">${esc(m.typeEn)}</div></div><div class="doc"><b data-ivl="docT">${esc(m.typeName)}</b><div style="font-size:11px;opacity:.8">${esc(m.typeEn)}</div></div>`)}
      ${B.meta(m)}${B.cust(m)}${B.items(m)}${B.btm(m)}${B.sigs(m)}
      ${B.foot(m, esc(coSub(m)))}</div></div>` },
    t4: { n: 'أنيق ذهبي', sw: '#c8a951', r: (m) => `<div class="ivp-sheet ivp-t4"><div class="iv-frame" data-ivc>
      ${B.head(m, `<h1>${esc(m.co.name)}</h1><div class="en">${esc(m.typeEn)}</div><div class="sub">${esc([m.co.addr, m.co.phone && ('هاتف: ' + m.co.phone)].filter(Boolean).join(' · '))}</div>`)}
      <div class="iv-rule"></div>
      ${B.title(m, `<b data-ivl="docT">${esc(m.typeName)}</b>`)}
      ${B.meta(m)}${B.cust(m)}${B.items(m)}${B.btm(m)}${B.sigs(m)}
      ${B.foot(m, esc([m.co.reg && ('س.ت: ' + m.co.reg), m.co.tax && ('ب.ض: ' + m.co.tax), m.co.footer || m.co.name].filter(Boolean).join(' · ')))}</div></div>` },
    t5: { n: 'داكن جريء', sw: '#182236', r: (m) => `<div class="ivp-sheet ivp-t5"><div data-ivc>
      ${B.head(m, `<div><h1>${esc(m.co.name)}</h1><div class="en">${esc(m.typeEn)}</div></div><span class="iv-title" data-ivb="title"><span class="tag" data-ivl="docT">${esc(m.typeName)}</span></span>`)}
      ${B.meta(m)}${B.cust(m)}${B.items(m)}${B.btm(m)}${B.sigs(m)}
      ${B.foot(m, esc(coSub(m)))}</div></div>` },
    t6: { n: 'شبكي مدمج', sw: '#2c3a4a', r: (m) => `<div class="ivp-sheet ivp-t6"><div data-ivc>
      <table class="iv-lyt" data-ivb="head"><tr><td colspan="4" class="iv-head"><h1>${esc(m.co.name)}</h1><div class="en">${esc(m.typeEn)}</div></td></tr>
      <tr><td class="iv-lbl">العنوان</td><td>${esc(m.co.addr || '—')}</td><td class="iv-lbl">هاتف</td><td><b>${esc(m.co.phone || '—')}</b></td></tr>
      <tr><td class="iv-lbl">س.ت</td><td>${esc(m.co.reg || '—')}</td><td class="iv-lbl">ب.ض</td><td><b>${esc(m.co.tax || '—')}</b></td></tr>
      <tr class="iv-title-row"><td colspan="4" data-ivl="docT">${esc(m.typeName)} — ${esc(m.typeEn)}</td></tr>
      <tr><td class="iv-lbl">رقم</td><td><b>${esc(m.no)}</b></td><td class="iv-lbl">التاريخ</td><td><b>${esc(m.date)} · الدفع: ${esc(m.settle)}</b></td></tr></table>
      ${B.cust(m)}${B.items(m)}${B.btm(m)}${B.sigs(m)}
      ${B.foot(m, 'فاتورة صادرة آليًا من نظام إدارة المصنع · ' + esc(m.co.name))}</div></div>` },
    t7: { n: 'باستيل ناعم', sw: '#e63956', r: (m) => `<div class="ivp-sheet ivp-t7"><div class="iv-card" data-ivc>
      ${B.head(m, `<div class="iv-bub">${first(m)}</div><div><h1>${esc(m.co.name)}</h1><div class="en">${esc(m.typeEn)}</div></div><span class="iv-title" data-ivb="title"><span class="tag" data-ivl="docT">${esc(m.typeName)}</span></span>`)}
      <div class="iv-meta" data-ivb="meta"><span class="pill">رقم: <b>${esc(m.no)}</b></span><span class="pill">التاريخ: <b>${esc(m.date)}</b></span><span class="pill">الدفع: <b>${esc(m.settle)}</b></span>${m.co.tax ? `<span class="pill">ب.ض: <b>${esc(m.co.tax)}</b></span>` : ''}</div>
      ${B.cust(m)}${B.items(m)}${B.btm(m)}${B.sigs(m)}
      ${B.foot(m, esc(coSub(m)))}</div></div>` }
  };

  /* ---- custom template = base + overrides ---- */
  function renderSheet(tpl, m) {
    const baseId = tpl.custom && tpl.custom.base ? tpl.custom.base : tpl.base;
    const def = TPLS[baseId] || TPLS.t1;
    const wrap = h('div');
    wrap.innerHTML = def.r(m);
    const sheet = wrap.firstChild;
    const o = tpl.custom || {};
    if (o.accent) sheet.style.setProperty('--acc', o.accent);
    if (o.accent2) sheet.style.setProperty('--acc2', o.accent2);
    if (o.fs) sheet.style.fontSize = o.fs + 'px';
    const cont = sheet.querySelector('[data-ivc]') || sheet;
    const blocks = [...cont.querySelectorAll(':scope > [data-ivb], :scope > table[data-ivb]')];
    if (o.hidden) o.hidden.forEach(id => { const b = cont.querySelector(`[data-ivb="${id}"]`); if (b) b.style.display = 'none'; });
    if (o.order && o.order.length) {
      const map = {}; blocks.forEach(b => map[b.dataset.ivb] = b);
      o.order.forEach(id => { if (map[id]) cont.append(map[id]); });
    }
    if (o.fsB) Object.keys(o.fsB).forEach(id => { const b = cont.querySelector(`[data-ivb="${id}"]`); if (b) b.style.fontSize = o.fsB[id] + 'px'; });
    if (o.labels) Object.keys(o.labels).forEach(k => { cont.querySelectorAll(`[data-ivl="${k}"]`).forEach(el => { el.childNodes[0].nodeValue = o.labels[k]; }); });
    return sheet;
  }

  /* currencies + units helpers (lists live in server settings as JSON) */
  const CUR = {
    list() { try { const l = JSON.parse(MZ.settings.currencies || '[]'); if (Array.isArray(l) && l.length) return l; } catch (e) {} return [{ code: MZ.settings.currency || 'ج.م', name: 'العملة الأساسية', rate: 1 }]; },
    rate(code) { const c = CUR.list().find(x => x.code === code); return c ? (+c.rate || 1) : 1; },
    base() { return CUR.list()[0].code; }
  };
  const UNIT = {
    list() {
      const DEF = ['قطعة', 'دستة', 'طقم', 'علبة', 'كرتونة', 'لفة', 'متر', 'متر مربع', 'متر مكعب', 'كيلو', 'كجم', 'طن', 'طوبة', 'ألف طوبة', 'شكارة', 'نقلة', 'باليت'];
      let saved = []; try { const l = JSON.parse(MZ.settings.units_list || '[]'); if (Array.isArray(l)) saved = l; } catch (e) {}
      const out = []; saved.concat(DEF).forEach(u => { if (u && !out.includes(u)) out.push(u); });
      return out;
    }
  };
  window.MZCUR = CUR; window.MZUNIT = UNIT;

  window.INVT = { TPLS, model, renderSheet, tafqit, esc };
})();
