'use strict';
/* Smart import: drop any Excel/CSV file, the system works out what it is and which screen
   it belongs to (Gemini when available + built-in column rules), maps the columns, shows a
   preview, and files the rows through the normal API - so permissions, period locks and the
   audit log apply exactly as if the user typed every row himself. Nothing is saved before
   the user presses «استيراد». */
(function () {
  /* ---------- the screens a sheet can be filed into ---------- */
  const MODS = {
    clients: {
      label: 'العملاء (أصحاب القماش)', page: 'clients', perm: 'masters', list: '/clients', prefix: 'C',
      fields: [
        { k: 'code', t: 'كود العميل', req: 1, al: ['كود', 'الكود', 'كود العميل', 'رقم العميل', 'رقم', 'code', 'id', 'no', 'client code'] },
        { k: 'name', t: 'اسم العميل', req: 1, al: ['اسم', 'الاسم', 'اسم العميل', 'العميل', 'client', 'name', 'customer', 'client name'] },
        { k: 'phone', t: 'التليفون', al: ['تليفون', 'الهاتف', 'هاتف', 'موبايل', 'محمول', 'رقم التليفون', 'رقم الهاتف', 'phone', 'mobile', 'tel', 'telephone'] },
        { k: 'address', t: 'العنوان', al: ['عنوان', 'العنوان', 'address', 'city', 'المدينة'] },
        { k: 'notes', t: 'ملاحظات', al: ['ملاحظات', 'ملحوظات', 'ملاحظه', 'notes', 'note', 'remarks'] }
      ]
    },
    models: {
      label: 'الموديلات وسعر التصنيع', page: 'models', perm: 'masters', list: '/models', prefix: 'M',
      fields: [
        { k: 'code', t: 'كود الموديل', req: 1, al: ['كود', 'الكود', 'كود الموديل', 'رقم الموديل', 'code', 'id', 'model code'] },
        { k: 'name', t: 'اسم الموديل', req: 1, al: ['اسم', 'الاسم', 'اسم الموديل', 'الموديل', 'موديل', 'model', 'name'] },
        { k: 'client_name', t: 'اسم العميل', al: ['العميل', 'اسم العميل', 'عميل', 'client', 'customer'] },
        { k: 'price', t: 'سعر التصنيع', al: ['سعر', 'السعر', 'سعر التصنيع', 'سعر القطعة', 'price', 'cost', 'rate'] },
        { k: 'description', t: 'الوصف', al: ['وصف', 'الوصف', 'بيان', 'description', 'details'] }
      ]
    },
    employees: {
      label: 'الموظفون', page: 'employees', perm: 'hr', list: '/employees', prefix: 'E',
      fields: [
        { k: 'code', t: 'كود الموظف', req: 1, al: ['كود', 'الكود', 'كود الموظف', 'رقم الموظف', 'code', 'id', 'no'] },
        { k: 'name', t: 'اسم الموظف', req: 1, al: ['اسم', 'الاسم', 'اسم الموظف', 'الموظف', 'العامل', 'name', 'employee', 'worker'] },
        { k: 'job', t: 'الوظيفة', al: ['وظيفة', 'الوظيفة', 'المهمة', 'job', 'position', 'title'] },
        { k: 'salary', t: 'الراتب', al: ['راتب', 'الراتب', 'المرتب', 'الأجر', 'salary', 'wage', 'pay'] }
      ]
    },
    suppliers: {
      label: 'الموردون', page: 'gl_suppliers', perm: 'accounting', list: '/gl/suppliers', prefix: 'S',
      fields: [
        { k: 'name', t: 'اسم المورد', req: 1, al: ['اسم', 'الاسم', 'اسم المورد', 'المورد', 'supplier', 'name', 'vendor'] },
        { k: 'code', t: 'كود المورد', al: ['كود', 'الكود', 'كود المورد', 'code', 'id'] },
        { k: 'phone', t: 'التليفون', al: ['تليفون', 'الهاتف', 'هاتف', 'موبايل', 'phone', 'mobile', 'tel'] },
        { k: 'notes', t: 'ملاحظات', al: ['ملاحظات', 'ملحوظات', 'notes', 'note'] }
      ]
    },
    inv_items: {
      label: 'أصناف المخزون', page: 'inv_items', perm: 'inventory', list: '/inv/items', prefix: 'I',
      fields: [
        { k: 'code', t: 'كود الصنف', req: 1, al: ['كود', 'الكود', 'كود الصنف', 'رقم الصنف', 'code', 'id', 'sku'] },
        { k: 'name', t: 'اسم الصنف', req: 1, al: ['اسم', 'الاسم', 'اسم الصنف', 'الصنف', 'البيان', 'item', 'name', 'description'] },
        { k: 'unit', t: 'الوحدة', al: ['وحدة', 'الوحدة', 'unit', 'uom'] },
        { k: 'min_qty', t: 'حد إعادة الطلب', al: ['حد الطلب', 'الحد الأدنى', 'حد الأدنى', 'min', 'min qty', 'reorder'] },
        { k: 'sell_price', t: 'سعر البيع', al: ['سعر البيع', 'السعر', 'سعر', 'price', 'sell price'] }
      ]
    }
  };

  /* ---------- small helpers ---------- */
  const AR_D = '٠١٢٣٤٥٦٧٨٩';
  const fixDigits = (s) => String(s == null ? '' : s).replace(/[٠-٩]/g, c => String(AR_D.indexOf(c)));
  const norm = (s) => fixDigits(String(s == null ? '' : s)).toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '').replace(/[أإآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\w\u0621-\u064A]+/g, ' ').trim();
  const numv = (s) => { const n = parseFloat(fixDigits(s).replace(/[,\s]/g, '').replace(/[^\d.\-]/g, '')); return isFinite(n) ? n : null; };
  const txt = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
  function fixPhone(s) {
    let p = fixDigits(s).replace(/[^\d+]/g, '');
    if (!p) return '';
    if (/^1\d{9}$/.test(p)) p = '0' + p;           /* 1012345678 -> 01012345678 */
    if (/^20\d{10}$/.test(p)) p = '0' + p.slice(2);
    return p;
  }
  const digits = (s) => String(s == null ? '' : s).replace(/\D/g, '');

  /* ---------- file readers (no libraries) ---------- */
  function parseCSV(text) {
    text = String(text || '').replace(/^\uFEFF/, '');
    const firstLine = text.split(/\r?\n/)[0] || '';
    const counts = { ',': (firstLine.match(/,/g) || []).length, ';': (firstLine.match(/;/g) || []).length, '\t': (firstLine.match(/\t/g) || []).length, '|': (firstLine.match(/\|/g) || []).length };
    let dl = ',', best = -1;
    Object.keys(counts).forEach(k => { if (counts[k] > best) { best = counts[k]; dl = k; } });
    const rows = []; let row = [], cell = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
        else cell += c;
      } else if (c === '"') q = true;
      else if (c === dl) { row.push(cell); cell = ''; }
      else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
      else if (c !== '\r') cell += c;
    }
    if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  async function inflateRaw(u8) {
    if (typeof DecompressionStream === 'undefined') throw new Error('المتصفح قديم ولا يقرأ ملفات xlsx — افتح الملف في Excel واحفظه بصيغة CSV ثم ارفعه');
    const ds = new DecompressionStream('deflate-raw');
    const buf = await new Response(new Blob([u8]).stream().pipeThrough(ds)).arrayBuffer();
    return new TextDecoder('utf-8').decode(buf);
  }
  async function unzip(buf) {
    const dv = new DataView(buf), u8 = new Uint8Array(buf);
    let eocd = -1;
    for (let i = u8.length - 22; i >= Math.max(0, u8.length - 66000); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) throw new Error('الملف ليس ملف Excel صالح (xlsx)');
    const n = dv.getUint16(eocd + 10, true);
    let off = dv.getUint32(eocd + 16, true);
    const files = {};
    for (let i = 0; i < n; i++) {
      if (off + 46 > u8.length || dv.getUint32(off, true) !== 0x02014b50) break;
      const method = dv.getUint16(off + 10, true), csize = dv.getUint32(off + 20, true);
      const nameLen = dv.getUint16(off + 28, true), extraLen = dv.getUint16(off + 30, true), cmtLen = dv.getUint16(off + 32, true);
      const lho = dv.getUint32(off + 42, true);
      let name = '';
      try { name = new TextDecoder('utf-8').decode(u8.subarray(off + 46, off + 46 + nameLen)); } catch (e) { name = ''; }
      if (name) files[name] = { method, csize, lho };
      off += 46 + nameLen + extraLen + cmtLen;
    }
    async function read(name) {
      const f = files[name]; if (!f) return null;
      const lnameLen = dv.getUint16(f.lho + 26, true), lextra = dv.getUint16(f.lho + 28, true);
      const start = f.lho + 30 + lnameLen + lextra;
      const data = u8.subarray(start, start + f.csize);
      if (f.method === 0) return new TextDecoder('utf-8').decode(data);
      if (f.method !== 8) return null;
      return inflateRaw(data);
    }
    return { files, read };
  }
  const unxml = (s) => String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (m, d) => String.fromCharCode(+d))
    .replace(/&amp;/g, '&');
  const colIdx = (ref) => { let n = 0; for (let i = 0; i < ref.length; i++) n = n * 26 + (ref.charCodeAt(i) - 64); return n - 1; };
  function sheetRows(xml, shared) {
    const rows = [];
    const rowRe = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let m;
    while ((m = rowRe.exec(xml))) {
      const cells = [];
      const cellRe = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      while ((cm = cellRe.exec(m[1]))) {
        const at = cm[1] || '', inner = cm[2] || '';
        const rr = /r="([A-Z]+)\d+"/.exec(at);
        const col = rr ? colIdx(rr[1]) : cells.length;
        const tt = /t="([^"]+)"/.exec(at);
        const type = tt ? tt[1] : '';
        let val = '';
        if (type === 'inlineStr') { const v = /<t\b[^>]*>([\s\S]*?)<\/t>/.exec(inner); val = v ? unxml(v[1]) : ''; }
        else {
          const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(inner);
          val = v ? v[1] : '';
          if (type === 's') val = shared[+val] || '';
          else val = unxml(val);
        }
        cells[col] = val;
      }
      rows.push(cells);
    }
    return rows;
  }
  async function parseXLSX(buf) {
    const z = await unzip(buf);
    let shared = [];
    const ss = await z.read('xl/sharedStrings.xml');
    if (ss) {
      const items = ss.split(/<si\b/).slice(1);
      shared = items.map(it => {
        let s = '';
        const re = /<t\b[^>]*>([\s\S]*?)<\/t>/g; let m;
        while ((m = re.exec(it))) s += unxml(m[1]);
        return s;
      });
    }
    let sheetName = 'xl/worksheets/sheet1.xml';
    if (!z.files[sheetName]) {
      const cands = Object.keys(z.files).filter(f => /^xl\/worksheets\/sheet\d+\.xml$/.test(f)).sort();
      if (!cands.length) throw new Error('لم أجد أي شيت داخل الملف');
      sheetName = cands[0];
    }
    const xml = await z.read(sheetName);
    if (!xml) throw new Error('تعذر قراءة الشيت');
    return sheetRows(xml, shared);
  }
  async function readFile(file) {
    const nm = String(file.name || '').toLowerCase();
    if (/\.xlsx$/.test(nm)) return parseXLSX(await file.arrayBuffer());
    if (/\.xls$/.test(nm) && !/\.xlsx$/.test(nm)) throw new Error('ملف xls القديم غير مدعوم — افتحه في Excel واختار «حفظ باسم» بصيغة xlsx أو CSV ثم ارفعه');
    const buf = await file.arrayBuffer();
    let text = '';
    try { text = new TextDecoder('utf-8', { fatal: false }).decode(buf); } catch (e) { text = ''; }
    if (/\uFFFD/.test(text.slice(0, 4000))) {
      try { text = new TextDecoder('windows-1256').decode(buf); } catch (e) { /* keep utf-8 */ }
    }
    return parseCSV(text);
  }

  /* ---------- detection: column rules, then Gemini ---------- */
  function detectLocal(headers) {
    const hs = headers.map(x => norm(x));
    let best = { mod: '', score: 0, map: {} };
    Object.keys(MODS).forEach(mk => {
      const M = MODS[mk];
      let got = 0, need = 0, map = {};
      M.fields.forEach(f => {
        if (f.req) need += 2;
        const aliases = f.al.map(a => norm(a));
        let hit = -1;
        for (let i = 0; i < hs.length && hit < 0; i++) if (hs[i] && aliases.indexOf(hs[i]) >= 0) hit = i;
        if (hit < 0) for (let i = 0; i < hs.length && hit < 0; i++) if (hs[i] && aliases.some(a => a.length > 2 && (hs[i].indexOf(a) >= 0 || a.indexOf(hs[i]) >= 0))) hit = i;
        if (hit >= 0) { map[f.k] = hit; got += f.req ? 2 : 1; }
      });
      const score = got / Math.max(1, need + (M.fields.length - M.fields.filter(f => f.req).length));
      const reqOk = M.fields.filter(f => f.req).every(f => map[f.k] !== undefined);
      if (reqOk && score > best.score) best = { mod: mk, score, map };
    });
    return best;
  }

  /* ---------- the screen ---------- */
  const PAGE = {};

  MZ.pages.import = async () => {
    const state = { file: '', headers: [], rows: [], mod: '', map: {}, how: '', conf: 0, why: '', busy: false, prog: '', done: null, err: '' };
    const root = h('div', { class: 'imp' });
    const body = h('div', { class: 'imp-body' });
    root.append(h('div', { class: 'page-head' }, h('h2', null, '📥 استيراد ذكي (Excel / CSV)')), body);

    function columnsFor(mod) { return (MODS[mod] ? MODS[mod].fields : []).map(f => f.k); }

    function setMod(mk, keepMap) {
      state.mod = mk;
      if (!keepMap || !Object.keys(state.map || {}).length) {
        const d = detectLocal(state.headers);
        state.map = d.mod === mk ? d.map : autoMap(mk);
      }
    }
    function autoMap(mk) { const d = detectLocal(state.headers); return d.mod === mk ? d.map : {}; }

    async function askAI() {
      if (!state.headers.length) return;
      try {
        const r = await POST('/import-ai', { name: state.file, headers: state.headers, sample: state.rows.slice(0, 6) });
        if (!r || r.error || !r.module || !MODS[r.module]) { if (r && r.reason) state.why = r.reason; render(); return; }
        state.mod = r.module; state.how = 'ai'; state.conf = typeof r.confidence === 'number' ? r.confidence : 0; state.why = r.reason || '';
        const map = {};
        Object.keys(r.mapping || {}).forEach(k => { const i = +r.mapping[k]; if (MODS[state.mod].fields.some(f => f.k === k) && i >= 0 && i < state.headers.length) map[k] = i; });
        state.map = map;
        const d = detectLocal(state.headers);
        if (d.mod === state.mod) Object.keys(d.map).forEach(k => { if (map[k] === undefined) map[k] = d.map[k]; });
        render();
      } catch (e) { /* AI unavailable: the built-in rules already chose the screen */ }
    }

    async function pick(file) {
      state.file = file.name || ''; state.err = ''; state.done = null; state.rows = []; state.headers = []; state.mod = ''; state.map = {};
      state.how = ''; state.why = ''; state.conf = 0; state.busy = true; state.prog = 'جاري قراءة الملف...'; render();
      try {
        const raw = await readFile(file);
        const rows = (raw || []).filter(r => Array.isArray(r) && r.some(c => txt(c) !== ''));
        if (!rows.length) throw new Error('الملف فاضي أو مفيش صفوف مقروءة');
        /* header row = first row that has 2+ non-empty cells */
        let hi = 0;
        for (let i = 0; i < Math.min(rows.length, 8); i++) { if (rows[i].filter(c => txt(c) !== '').length >= 2) { hi = i; break; } }
        const headers = rows[hi].map(x => txt(x));
        while (headers.length && headers[headers.length - 1] === '') headers.pop();
        const data = rows.slice(hi + 1).map(r => { const o = r.slice(0, headers.length); while (o.length < headers.length) o.push(''); return o; })
          .filter(r => r.some(c => txt(c) !== ''));
        if (!headers.length || !data.length) throw new Error('لم أجد صف عناوين وصفوف بيانات في الملف');
        state.headers = headers; state.rows = data;
        const d = detectLocal(headers);
        if (d.mod) { state.mod = d.mod; state.map = d.map; state.how = 'rules'; state.conf = d.score; }
        state.busy = false; state.prog = '';
        render();
        askAI();
      } catch (e) {
        state.busy = false; state.prog = ''; state.err = e.message || 'تعذر قراءة الملف'; render();
      }
    }

    function mappedRow(r) {
      const o = {};
      Object.keys(state.map).forEach(k => { const i = state.map[k]; o[k] = i === undefined || i === null ? '' : r[i]; });
      return o;
    }
    function rowObj(r) {
      const M = MODS[state.mod], raw = mappedRow(r), o = {};
      M.fields.forEach(f => {
        let v = raw[f.k];
        if (v === undefined) return;
        if (['price', 'salary', 'min_qty', 'sell_price'].indexOf(f.k) >= 0) { const n = numv(v); o[f.k] = n === null ? 0 : n; }
        else if (f.k === 'phone') { const p = fixPhone(v); if (p) o.phone = p; }
        else { const s = txt(v); if (s) o[f.k] = s; }
      });
      return o;
    }
    function missingReq() {
      if (!MODS[state.mod]) return ['اختر نوع البيانات'];
      return MODS[state.mod].fields.filter(f => f.req && state.map[f.k] === undefined).map(f => f.t);
    }

    function render() {
      body.innerHTML = '';
      /* 1) file picker */
      const inp = h('input', { type: 'file', accept: '.xlsx,.csv,.txt,.xls', style: { display: 'none' }, onchange: (e) => { const f = e.target.files && e.target.files[0]; if (f) pick(f); } });
      const drop = h('div', { class: 'imp-drop' + (state.file ? ' has' : '') },
        h('div', { class: 'imp-drop-i' }, state.file ? '📄' : '⬆'),
        h('b', null, state.file || 'اسحب الملف هنا أو اضغط لاختياره'),
        h('small', null, state.file ? 'اضغط لتغيير الملف' : 'Excel (xlsx) أو CSV — ولو الملف xls قديم احفظه من Excel بصيغة xlsx'),
        inp);
      drop.addEventListener('click', (e) => { if (e.target !== inp) inp.click(); });
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('on'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('on'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('on'); const f = e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files[0]; if (f) pick(f); });
      body.append(drop);
      if (state.busy) body.append(h('div', { class: 'imp-prog' }, state.prog || 'جاري العمل...'));
      if (state.err) body.append(h('div', { class: 'err-box' }, state.err));

      /* 2) what the system thinks the file is */
      if (state.rows.length) {
        const conf = Math.round((state.conf || 0) * 100);
        const how = state.how === 'ai' ? '🤖 قرأه المساعد الذكي' : state.how === 'rules' ? '⚡ تعرّف عليه من عناوين الأعمدة' : '✋ اختر النوع بنفسك';
        const card = h('div', { class: 'panel imp-card' },
          h('div', { class: 'ph' }, 'النظام تعرّف على الملف'),
          h('div', { class: 'pb' },
            h('div', { class: 'imp-detect' },
              h('div', { class: 'imp-detect-ic' }, '📄'),
              h('div', { class: 'imp-detect-tx' },
                h('b', null, state.mod ? ('الشيت ده يتحفظ في: ' + MODS[state.mod].label) : 'مش عارف نوع الملف — اختاره بنفسك'),
                h('small', null, how + (state.mod && conf ? ' · ثقة ' + conf + '%' : '') + (state.why ? ' · ' + state.why : '')),
                h('small', null, 'الأعمدة: ' + state.headers.slice(0, 8).join(' · ') + (state.headers.length > 8 ? ' …' : ''))),
              h('div', { class: 'imp-detect-pick' },
                h('span', null, 'يتحفظ في:'),
                h('select', { class: 'inp', onchange: (e) => { setMod(e.target.value, false); render(); } },
                  h('option', { value: '' }, '— اختر —'),
                  Object.keys(MODS).filter(mk => typeof canSee !== 'function' || canSee(MODS[mk].page)).map(mk => h('option', { value: mk, selected: mk === state.mod ? 'selected' : null }, MODS[mk].label)))))));
        body.append(card);

        if (state.mod) {
          /* 3) column mapping */
          const M = MODS[state.mod];
          const rows = M.fields.map(f => h('tr', null,
            h('td', null, h('b', null, f.t), f.req ? h('span', { class: 'imp-req' }, ' *') : null),
            h('td', null, h('select', { class: 'inp', onchange: (e) => { const v = e.target.value; if (v === '') delete state.map[f.k]; else state.map[f.k] = +v; render(); } },
              h('option', { value: '' }, '— لا يوجد —'),
              state.headers.map((hd, i) => h('option', { value: i, selected: state.map[f.k] === i ? 'selected' : null }, (hd || ('عمود ' + (i + 1))))))),
            h('td', { class: 'imp-sample' }, (() => { const i = state.map[f.k]; if (i === undefined) return ''; const s = state.rows.slice(0, 3).map(r => txt(r[i])).filter(Boolean); return s.join(' · '); })())));
          body.append(h('div', { class: 'panel imp-card' },
            h('div', { class: 'ph' }, 'مطابقة الأعمدة'),
            h('div', { class: 'pb' }, h('div', { class: 'tbl-wrap' }, h('table', { class: 'grid imp-map' },
              h('thead', null, h('tr', null, h('th', null, 'الحقل في النظام'), h('th', null, 'العمود في ملفك'), h('th', null, 'أمثلة'))), h('tbody', null, rows))))));

          /* 4) preview + run */
          const miss = missingReq();
          const prev = state.rows.slice(0, 8).map(r => rowObj(r));
          const cols = M.fields.filter(f => state.map[f.k] !== undefined);
          body.append(h('div', { class: 'panel imp-card' },
            h('div', { class: 'ph' }, 'معاينة (' + state.rows.length + ' صف)'),
            h('div', { class: 'pb' },
              miss.length ? h('div', { class: 'imp-warn' }, '⚠ لازم تحدد عمود: ' + miss.join(' · ')) : null,
              h('div', { class: 'tbl-wrap' }, h('table', { class: 'grid' },
                h('thead', null, h('tr', null, cols.map(f => h('th', null, f.t)))),
                h('tbody', null, prev.map(o => h('tr', null, cols.map(f => h('td', null, txt(o[f.k]))))))))),
            h('div', { class: 'imp-run' },
              h('div', { class: 'imp-run-note' }, 'لن يُحفظ أي صف قبل ضغط الزر. الصفوف المكررة (نفس الكود) يتم تخطيها تلقائيًا.'),
              h('button', { class: 'btn pri', type: 'button', disabled: miss.length ? 'disabled' : null, onclick: () => runImport() }, '⬇ استيراد ' + state.rows.length + ' صف إلى «' + M.label + '»'))));
        }
      }

      /* 5) result */
      if (state.done) {
        const d = state.done;
        const donePanel = h('div', { class: 'panel imp-card imp-done' },
          h('div', { class: 'ph' }, 'تم'),
          h('div', { class: 'pb' },
            h('div', { class: 'imp-stats' },
              h('div', { class: 'imp-st ok' }, h('b', null, d.ok), h('small', null, 'تم استيرادها')),
              h('div', { class: 'imp-st' }, h('b', null, d.skip), h('small', null, 'موجودة بالفعل (تخطي)')),
              h('div', { class: 'imp-st bad' }, h('b', null, d.errs.length), h('small', null, 'أخطاء'))),
            d.errs.length ? h('div', { class: 'imp-errs' }, h('b', null, 'أول الأخطاء:'), d.errs.slice(0, 12).map(x => h('div', null, 'صف ' + x.row + ': ' + x.msg))) : null,
            h('div', { class: 'imp-actions' },
              h('button', { class: 'btn pri', type: 'button', onclick: () => openPage(d.page) }, 'افتح شاشة «' + MODS[d.mod].label + '»'),
              h('button', { class: 'btn', type: 'button', onclick: () => { state.done = null; state.rows = []; state.headers = []; state.file = ''; state.mod = ''; state.map = {}; render(); } }, 'استيراد ملف آخر'))));
        body.append(donePanel);
        setTimeout(() => { try { donePanel.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch (e) { } }, 60);
      }
    }

    async function runImport() {
      const M = MODS[state.mod];
      state.busy = true; state.prog = 'جاري الاستيراد...'; render();
      const bar = h('div', { class: 'imp-bar' }, h('i', { style: { width: '0%' } }));
      const lbl = h('small', null, '0 / ' + state.rows.length);
      document.querySelectorAll('.imp-prog').forEach(e => e.remove());
      body.insertBefore(h('div', { class: 'imp-prog' }, bar, lbl), body.children[1] || null);
      let existing = {}, existingNames = {};
      try {
        const l = await GET(M.list);
        (Array.isArray(l) ? l : []).forEach(x => { if (x.code) existing[String(x.code).trim().toLowerCase()] = 1; if (x.name) existingNames[txt(x.name)] = 1; });
      } catch (e) { /* continue, server will reject duplicates */ }
      let clientsByName = null;
      if (state.mod === 'models') { try { const cl = await GET('/clients'); clientsByName = {}; (Array.isArray(cl) ? cl : []).forEach(c => { clientsByName[txt(c.name)] = c.id; }); } catch (e) { clientsByName = {}; } }
      let codeN = 0;
      const nextCode = () => { let c; do { codeN++; c = M.prefix + String(codeN).padStart(4, '0'); } while (existing[c.toLowerCase()]); existing[c.toLowerCase()] = 1; return c; };
      let ok = 0, skip = 0, i = 0;
      const errs = [];
      const total = state.rows.length;
      const draw = () => { const p = Math.round((ok + skip + errs.length) / Math.max(1, total) * 100); bar.firstChild.style.width = p + '%'; lbl.textContent = (ok + skip + errs.length) + ' / ' + total + ' — تم ' + ok; };
      const one = async (idx) => {
        const o = rowObj(state.rows[idx]);
        if (!o.code && M.fields.some(f => f.k === 'code' && f.req)) o.code = nextCode();
        if (o.code && existing[String(o.code).trim().toLowerCase()]) { skip++; return; }
        if (M.fields.some(f => f.k === 'name') && o.name && existingNames[txt(o.name)]) { skip++; return; }
        if (state.mod === 'models') {
          o.client_id = (o.client_name && clientsByName && clientsByName[txt(o.client_name)]) || null;
          delete o.client_name;
        }
        try { await POST(M.list, o); ok++; if (o.code) existing[String(o.code).trim().toLowerCase()] = 1; if (o.name) existingNames[txt(o.name)] = 1; }
        catch (e) { errs.push({ row: idx + 2, msg: e.message || 'خطأ' }); }
      };
      const worker = async () => { while (i < total) { const idx = i++; try { await one(idx); } catch (e) { errs.push({ row: idx + 2, msg: e.message || 'خطأ' }); } draw(); } };
      await Promise.all([worker(), worker(), worker()]);
      try { if (state.mod === 'clients' || state.mod === 'models') await load('clients', true); if (state.mod === 'models') await load('models', true); } catch (e) { /* ignore */ }
      state.busy = false; state.prog = '';
      state.done = { ok, skip, errs, mod: state.mod, page: M.page };
      render();
      if (ok) toast('تم استيراد ' + ok + ' صف بنجاح');
    }

    render();
    return root;
  };
})();
