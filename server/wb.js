'use strict';
/* Workbook-style modules: fabric store (مخزن استلام القماش), cut orders (أمر القص التفصيلي),
   outgoing/returning tracking, client accounts. Mirrors the factory's Excel workbook. */
const C = require('./core');
const { bad, isDate, HttpError } = C;
const Q = async (sql, p) => (await C.db().query(sql, p))[0];
const r2 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 100) / 100;
const r3 = (n) => Math.round((Number(n || 0) + Number.EPSILON) * 1000) / 1000;
const nn = (x) => { const n = Number(x); return isFinite(n) ? n : 0; };
const str = (x, max, name, req) => { const s = x === undefined || x === null ? '' : String(x).trim(); if (req && !s) throw bad('الحقل مطلوب: ' + name); return s.slice(0, max) || null; };
const num0 = (x, name) => { if (x === '' || x === null || x === undefined) return 0; const n = Number(x); if (!isFinite(n) || n < 0) throw bad('قيمة غير صحيحة: ' + name); return n; };
const needWrite = (u) => { if (u.role === 'viewer') throw new HttpError(403, 'صلاحيتك للعرض فقط'); };
const SIZES = ['s_2xl', 's_xl', 's_l', 's_m', 's_s', 's_xs'];
const SIZE_LBL = { s_2xl: '2XL', s_xl: 'XL', s_l: 'L', s_m: 'M', s_s: 'S', s_xs: 'XS' };

const SCHEMA = [
`CREATE TABLE IF NOT EXISTS store_items(id INT AUTO_INCREMENT PRIMARY KEY, date DATE NOT NULL, client_id INT NOT NULL, item_code VARCHAR(60), fabric VARCHAR(120), qty DECIMAL(12,2) NOT NULL DEFAULT 0, unit VARCHAR(20), weight DECIMAL(12,3) NOT NULL DEFAULT 0, color VARCHAR(80), notes VARCHAR(255), created_by INT, INDEX(client_id), INDEX(date))`,
`CREATE TABLE IF NOT EXISTS store_transfers(id INT AUTO_INCREMENT PRIMARY KEY, store_id INT NOT NULL, date DATE NOT NULL, cut_code VARCHAR(60) NOT NULL, qty DECIMAL(12,2) NOT NULL DEFAULT 0, weight DECIMAL(12,3) NOT NULL DEFAULT 0, model_name VARCHAR(160), created_by INT, INDEX(store_id), INDEX(cut_code))`,
`CREATE TABLE IF NOT EXISTS cut_orders(id INT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(60) NOT NULL, client_id INT NOT NULL, fabric VARCHAR(120), model_name VARCHAR(160), color VARCHAR(120), weight_used DECIMAL(12,3), marker_len DECIMAL(10,2), marker_width DECIMAL(10,1), marker_weight DECIMAL(10,3), layers INT, sizes_in_marker INT, pcs_in_marker INT, s_2xl INT, s_xl INT, s_l INT, s_m INT, s_s INT, s_xs INT, total_pcs INT, unit_cost DECIMAL(14,2), cut_status VARCHAR(40), delivered INT NOT NULL DEFAULT 0, date DATE, notes VARCHAR(255), created_by INT, INDEX(code), INDEX(client_id))`,
`CREATE TABLE IF NOT EXISTS outs(id INT AUTO_INCREMENT PRIMARY KEY, date DATE, cut_code VARCHAR(60), part VARCHAR(160), party VARCHAR(120), sent INT NOT NULL DEFAULT 0, received INT NOT NULL DEFAULT 0, notes VARCHAR(255), INDEX(cut_code))`,
`CREATE TABLE IF NOT EXISTS employees(id INT AUTO_INCREMENT PRIMARY KEY, code VARCHAR(30) NOT NULL UNIQUE, name VARCHAR(120) NOT NULL, job VARCHAR(80), salary DECIMAL(12,2) NOT NULL DEFAULT 0, active TINYINT NOT NULL DEFAULT 1)`,
`CREATE TABLE IF NOT EXISTS attendance(emp_id INT NOT NULL, date DATE NOT NULL, status VARCHAR(12) NOT NULL, PRIMARY KEY(emp_id,date))`,
`CREATE TABLE IF NOT EXISTS payroll_inputs(emp_id INT NOT NULL, ym CHAR(7) NOT NULL, ot_hours DECIMAL(8,2) NOT NULL DEFAULT 0, fridays INT NOT NULL DEFAULT 0, advances DECIMAL(12,2) NOT NULL DEFAULT 0, deduction DECIMAL(12,2) NOT NULL DEFAULT 0, PRIMARY KEY(emp_id,ym))`,
`ALTER TABLE payroll_inputs ADD COLUMN bonus DECIMAL(12,2) NOT NULL DEFAULT 0`,
`ALTER TABLE payroll_inputs ADD COLUMN inc_pct DECIMAL(5,2) NULL`,
`ALTER TABLE payroll_inputs ADD COLUMN extra DECIMAL(12,2) NOT NULL DEFAULT 0`,
'ALTER TABLE payments ADD COLUMN doc_no VARCHAR(40)',
'ALTER TABLE cut_orders ADD COLUMN stage VARCHAR(30)',
'ALTER TABLE cut_orders ADD COLUMN stage_at DATETIME',
'ALTER TABLE cut_orders ADD COLUMN weight_after DECIMAL(12,3)',
`CREATE TABLE IF NOT EXISTS store_rolls(id INT AUTO_INCREMENT PRIMARY KEY, store_id INT NOT NULL, roll_no VARCHAR(40), length_m DECIMAL(10,2) NOT NULL DEFAULT 0, color VARCHAR(80), weight_kg DECIMAL(12,3) NOT NULL DEFAULT 0, cut_code VARCHAR(60), transfer_id INT, transfer_date DATE, notes VARCHAR(255), created_by INT, INDEX(store_id), INDEX(cut_code))`,
`ALTER TABLE store_transfers ADD COLUMN length_m DECIMAL(12,2) NOT NULL DEFAULT 0`,
`ALTER TABLE store_transfers ADD COLUMN rolls INT NOT NULL DEFAULT 0`,
`CREATE TABLE IF NOT EXISTS expenses(id INT AUTO_INCREMENT PRIMARY KEY, date DATE NOT NULL, cut_code VARCHAR(60), category VARCHAR(60), amount DECIMAL(14,2) NOT NULL DEFAULT 0, notes VARCHAR(255), created_by INT, INDEX(cut_code))`
];
async function migrate(pool) {
  for (const s of SCHEMA) { try { await pool.query(s); } catch (e) { if (!/Duplicate column/i.test(e.message)) throw e; } }
}

// ---- store ----
function storeStatus(qty, tq) { return tq <= 0 ? 'متاح بالمخزن' : (tq >= qty ? 'محول للقص' : 'محول جزئياً'); }
async function storeList(q) {
  const p = []; let w = '';
  if (q.client_id) { w = ' WHERE s.client_id=?'; p.push(+q.client_id); }
  const rows = await Q('SELECT s.*, c.name client_name FROM store_items s JOIN clients c ON c.id=s.client_id' + w + ' ORDER BY s.date DESC, s.id DESC', p);
  const tr = await Q('SELECT id, store_id, cut_code, qty, weight, date, model_name FROM store_transfers ORDER BY date, id');
  const by = {}; tr.forEach(t => (by[t.store_id] = by[t.store_id] || []).push(t));
  rows.forEach(r => {
    const ts = by[r.id] || [];
    r.t_qty = r3(ts.reduce((a, t) => a + nn(t.qty), 0)); r.t_weight = r3(ts.reduce((a, t) => a + nn(t.weight), 0));
    r.t_date = ts.length ? ts[ts.length - 1].date : null;
    r.cut_codes = [...new Set(ts.map(t => t.cut_code))].join(' + ');
    r.model_names = [...new Set(ts.map(t => t.model_name).filter(Boolean))].join(' + ');
    r.left_qty = r3(Math.max(0, nn(r.qty) - r.t_qty)); r.left_weight = r3(nn(r.weight) - r.t_weight);
    r.status = storeStatus(nn(r.qty), r.t_qty);
    r.transfers = ts;
  });
  const rl = await Q('SELECT id, store_id, roll_no, length_m, color, weight_kg, cut_code, transfer_date FROM store_rolls ORDER BY id');
  const rby = {}; rl.forEach(x => (rby[x.store_id] = rby[x.store_id] || []).push(x));
  rows.forEach(r => {
    r.rolls = rby[r.id] || [];
    r.rolls_n = r.rolls.length;
    r.len_total = r2(r.rolls.reduce((a, x) => a + nn(x.length_m), 0));
    r.rolls_left = r.rolls.filter(x => !x.cut_code).length;
    r.rolls_done = r.rolls.length - r.rolls_left;
  });
  return rows;
}
function storeBody(b, partial) {
  if (!isDate(b.date)) throw bad('تاريخ الاستلام غير صحيح');
  if (!b.client_id) throw bad('اختر العميل');
  return { date: b.date, client_id: +b.client_id, item_code: str(b.item_code, 60), fabric: str(b.fabric, 120), qty: num0(b.qty, 'الكمية'), unit: str(b.unit, 20) || 'توب', weight: num0(b.weight, 'الوزن'), color: str(b.color, 80), notes: str(b.notes, 255) };
}
async function storeApi(req, u, id, body, q, sub) {
  const m = req.method;
  if (m === 'GET') return storeList(q);
  needWrite(u);
  if (sub === 'transfer' && m === 'POST') {
    // withdraw fabric for a cut order: decrements the store
    return C.tx(async (conn) => {
      const [[it]] = await conn.query('SELECT * FROM store_items WHERE id=? FOR UPDATE', [id]); if (!it) throw new HttpError(404, 'الصنف غير موجود');
      const [[t]] = await conn.query('SELECT COALESCE(SUM(qty),0) q, COALESCE(SUM(weight),0) w FROM store_transfers WHERE store_id=?', [id]);
      const rollIds = Array.isArray(body.roll_ids) ? body.roll_ids.map(Number).filter(x => x > 0) : [];
      if (rollIds.length) {
        const code0 = str(body.cut_code, 60, 'كود أمر القص', true);
        if (!isDate(body.date)) throw bad('تاريخ التحويل غير صحيح');
        const [rls] = await conn.query('SELECT * FROM store_rolls WHERE store_id=? AND id IN (' + rollIds.map(() => '?').join(',') + ') FOR UPDATE', [id, ...rollIds]);
        if (rls.length !== rollIds.length) throw bad('في أتواب غير موجودة في مخزن العميل ده');
        if (rls.some(x => x.cut_code)) throw bad('في أتواب متحوّلة للقص بالفعل — ألغِ تحويلها الأول');
        const qty0 = rls.length;
        const len0 = r2(rls.reduce((a, x) => a + nn(x.length_m), 0));
        let w0 = r3(rls.reduce((a, x) => a + nn(x.weight_kg), 0));
        if (!(w0 > 0)) w0 = nn(it.qty) > 0 ? r3(nn(it.weight) * qty0 / nn(it.qty)) : 0;
        if (nn(t.w) + w0 > nn(it.weight) + 0.0005) w0 = r3(Math.max(0, nn(it.weight) - nn(t.w)));
        const [r0] = await conn.query('INSERT INTO store_transfers(store_id,date,cut_code,qty,weight,length_m,rolls,model_name,created_by) VALUES(?,?,?,?,?,?,?,?,?)', [id, body.date, code0, qty0, w0, len0, qty0, str(body.model_name, 160), u.id]);
        await conn.query('UPDATE store_rolls SET cut_code=?, transfer_id=?, transfer_date=? WHERE id IN (' + rollIds.map(() => '?').join(',') + ')', [code0, r0.insertId, body.date, ...rollIds]);
        await C.audit(u, 'transfer', 'store', id, code0 + ' rolls=' + qty0 + ' w=' + w0 + ' len=' + len0, conn);
        return { id: r0.insertId, weight: w0, length: len0, rolls: qty0 };
      }
      const code = str(body.cut_code, 60, 'كود أمر القص', true);
      if (!isDate(body.date)) throw bad('تاريخ التحويل غير صحيح');
      const qty = num0(body.qty, 'الكمية'); if (qty <= 0) throw bad('الكمية المحولة يجب أن تكون أكبر من صفر');
      if (nn(t.q) + qty > nn(it.qty) + 1e-9) throw bad('الكمية المحولة أكبر من المتبقي بالمخزن (' + r3(nn(it.qty) - nn(t.q)) + ')');
      let w = body.weight === '' || body.weight === null || body.weight === undefined ? null : num0(body.weight, 'الوزن');
      if (w === null) w = nn(it.qty) > 0 ? r3(nn(it.weight) * qty / nn(it.qty)) : 0;   // proportional, like the workbook
      if (nn(t.w) + w > nn(it.weight) + 0.0005) w = r3(Math.max(0, nn(it.weight) - nn(t.w)));
      const [r] = await conn.query('INSERT INTO store_transfers(store_id,date,cut_code,qty,weight,model_name,created_by) VALUES(?,?,?,?,?,?,?)', [id, body.date, code, qty, w, str(body.model_name, 160), u.id]);
      await C.audit(u, 'transfer', 'store', id, code + ' qty=' + qty + ' w=' + w, conn);
      return { id: r.insertId, weight: w };
    });
  }
  if (sub === 'transfer' && m === 'DELETE') {
    await C.db().query('UPDATE store_rolls SET cut_code=NULL, transfer_id=NULL, transfer_date=NULL WHERE transfer_id=?', [id]);
    await C.db().query('DELETE FROM store_transfers WHERE id=?', [id]); await C.audit(u, 'delete', 'store_transfer', id); return { ok: true };
  }
  if (m === 'POST') {
    const o = storeBody(body); const k = Object.keys(o);
    const [r] = await C.db().query('INSERT INTO store_items(' + k.join(',') + ',created_by) VALUES(' + k.map(() => '?').join(',') + ',?)', [...k.map(x => o[x]), u.id]);
    await C.audit(u, 'create', 'store', r.insertId, o.fabric); return { id: r.insertId };
  }
  if (m === 'PUT' && id) {
    const o = storeBody(body);
    const [[t]] = await C.db().query('SELECT COALESCE(SUM(qty),0) q FROM store_transfers WHERE store_id=?', [id]);
    if (o.qty < nn(t.q)) throw bad('لا يمكن جعل الكمية المستلمة أقل من الكمية المحولة للقص (' + nn(t.q) + ')');
    const k = Object.keys(o); await C.db().query('UPDATE store_items SET ' + k.map(x => x + '=?').join(',') + ' WHERE id=?', [...k.map(x => o[x]), id]);
    await C.audit(u, 'update', 'store', id); return { ok: true };
  }
  if (m === 'DELETE' && id) {
    const [[t]] = await C.db().query('SELECT COUNT(*) c FROM store_transfers WHERE store_id=?', [id]);
    if (t.c) throw bad('لا يمكن حذف صنف محوّل للقص، احذف التحويلات أولاً');
    await C.db().query('DELETE FROM store_items WHERE id=?', [id]); await C.audit(u, 'delete', 'store', id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---- rolls of the receiving store (each roll: length, colour, weight) ----
async function storeRollsApi(req, u, storeId, body) {
  needWrite(u);
  if (req.method !== 'POST') throw new HttpError(405, 'طريقة غير مدعومة');
  const list = Array.isArray(body.rolls) ? body.rolls : [];
  return C.tx(async (conn) => {
    const [[it]] = await conn.query('SELECT id FROM store_items WHERE id=?', [storeId]); if (!it) throw new HttpError(404, 'الصنف غير موجود');
    await conn.query('DELETE FROM store_rolls WHERE store_id=? AND cut_code IS NULL', [storeId]);
    let i = 0, n = 0;
    for (const x of list) {
      i++;
      const len = x.length_m === '' || x.length_m === null || x.length_m === undefined ? 0 : num0(x.length_m, 'طول التوب');
      const wt = x.weight_kg === '' || x.weight_kg === null || x.weight_kg === undefined ? 0 : num0(x.weight_kg, 'وزن التوب');
      const col = str(x.color, 80), no = str(x.roll_no, 40);
      if (!len && !wt && !col && !no) continue;
      await conn.query('INSERT INTO store_rolls(store_id,roll_no,length_m,color,weight_kg,notes,created_by) VALUES(?,?,?,?,?,?,?)', [storeId, no || String(i), r2(len), col, r3(wt), str(x.notes, 255), u.id]);
      n++;
    }
    await C.audit(u, 'update', 'store_rolls', storeId, 'rolls=' + n, conn);
    return { ok: true, count: n };
  });
}
async function storeRollApi(req, u, id, body) {
  needWrite(u);
  const [[x]] = await C.db().query('SELECT * FROM store_rolls WHERE id=?', [id]);
  if (!x) throw new HttpError(404, 'التوب غير موجود');
  if (x.cut_code) throw bad('التوب محوّل للقص، ألغِ التحويل الأول');
  if (req.method === 'DELETE') { await C.db().query('DELETE FROM store_rolls WHERE id=?', [id]); await C.audit(u, 'delete', 'store_roll', id); return { ok: true }; }
  if (req.method === 'PUT') {
    await C.db().query('UPDATE store_rolls SET roll_no=?, length_m=?, color=?, weight_kg=?, notes=? WHERE id=?',
      [str(body.roll_no, 40), r2(num0(body.length_m, 'الطول')), str(body.color, 80), r3(num0(body.weight_kg, 'الوزن')), str(body.notes, 255), id]);
    await C.audit(u, 'update', 'store_roll', id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}
// rolls transferred to each cut code, with totals (count / weight / length)
async function cutRolls(q) {
  const p = [], w = [];
  if (q.code) { w.push('t.cut_code=?'); p.push(String(q.code)); }
  if (q.client_id) { w.push('s.client_id=?'); p.push(+q.client_id); }
  const tr = await Q('SELECT t.id, t.cut_code, t.date, t.qty, t.weight, t.length_m, t.rolls, t.model_name, t.store_id, s.item_code, s.fabric, s.color AS s_color, s.client_id, c.name client_name FROM store_transfers t JOIN store_items s ON s.id=t.store_id JOIN clients c ON c.id=s.client_id' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY t.date, t.id', p);
  const by = {};
  tr.forEach(t => {
    const g = by[t.cut_code] = by[t.cut_code] || { cut_code: t.cut_code, client_name: t.client_name, client_id: t.client_id, fabric: t.fabric, model_name: t.model_name, rolls: 0, weight: 0, length: 0, first_date: t.date, last_date: t.date, transfers: 0, list: [] };
    g.rolls += nn(t.rolls) || nn(t.qty);
    g.weight = r3(g.weight + nn(t.weight));
    g.length = r2(g.length + nn(t.length_m));
    g.transfers++;
    if (t.date && (!g.first_date || t.date < g.first_date)) g.first_date = t.date;
    if (t.date && (!g.last_date || t.date > g.last_date)) g.last_date = t.date;
    if (!g.fabric && t.fabric) g.fabric = t.fabric;
    if (!g.model_name && t.model_name) g.model_name = t.model_name;
  });
  const codes = Object.keys(by);
  if (codes.length) {
    const [rl] = await C.db().query('SELECT r.id, r.cut_code, r.roll_no, r.length_m, r.color, r.weight_kg, r.transfer_date, s.fabric, s.item_code FROM store_rolls r JOIN store_items s ON s.id=r.store_id WHERE r.cut_code IN (' + codes.map(() => '?').join(',') + ') ORDER BY r.id', codes);
    rl.forEach(x => { const g = by[x.cut_code]; if (g) g.list.push({ id: x.id, roll_no: x.roll_no, length_m: nn(x.length_m), color: x.color, weight_kg: nn(x.weight_kg), fabric: x.fabric, item_code: x.item_code, transfer_date: x.transfer_date }); });
  }
  const out = codes.map(c => by[c]).sort((a, b) => String(b.last_date || '').localeCompare(String(a.last_date || '')));
  if (q.code) return out[0] || { cut_code: String(q.code), rolls: 0, weight: 0, length: 0, transfers: 0, list: [] };
  return out;
}

// ---- cut orders ----
function ordStatus(total, deliv) { if (!total) return ''; if (deliv <= 0) return 'لم يسلم'; return deliv >= total ? 'تم التسليم' : 'تسليم جزئي'; }
async function ordList(q) {
  const p = [], w = [];
  if (q.client_id) { w.push('o.client_id=?'); p.push(+q.client_id); }
  if (q.code) { w.push('o.code=?'); p.push(String(q.code)); }
  const rows = await Q('SELECT o.*, c.name client_name FROM cut_orders o JOIN clients c ON c.id=o.client_id' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY o.id', p);
  const tr = await Q('SELECT t.cut_code, t.weight, s.color FROM store_transfers t JOIN store_items s ON s.id=t.store_id');
  const meta = await Q('SELECT t.cut_code, MIN(s.fabric) fabric, MIN(t.model_name) model_name FROM store_transfers t JOIN store_items s ON s.id=t.store_id GROUP BY t.cut_code');
  const mm = {}; meta.forEach(x => mm[x.cut_code] = x);
  const lookup = (code, color) => {
    // like the workbook: a single/blank/"a - b" colour takes all transfers of the code; otherwise those of that colour
    const all = !color || /-/.test(color);
    return r3(tr.filter(t => t.cut_code === code && (all || String(t.color || '').trim() === String(color).trim())).reduce((a, t) => a + nn(t.weight), 0));
  };
  const codeCount = {}; rows.forEach(r => { codeCount[r.code] = (codeCount[r.code] || 0) + 1; });
  rows.forEach(r => {
    const sz = SIZES.reduce((a, k) => a + nn(r[k]), 0), hasSz = SIZES.some(k => r[k] !== null && r[k] !== undefined);
    r.total = hasSz ? sz : nn(r.total_pcs);
    r.cost_total = r.unit_cost === null || r.unit_cost === undefined ? 0 : r2(r.total * nn(r.unit_cost));
    const w = lookup(r.code, r.color);
    r.weight_in = w || (codeCount[r.code] === 1 ? r3(tr.filter(t => t.cut_code === r.code).reduce((a, t) => a + nn(t.weight), 0)) : 0) || null;
    const after = (r.weight_after === null || r.weight_after === undefined) ? ((r.weight_used === null || r.weight_used === undefined) ? null : nn(r.weight_used)) : nn(r.weight_after);
    r.waste = r.weight_in !== null && after !== null ? r3(r.weight_in - after) : null;
    r.waste_pct = r.waste !== null && nn(r.weight_in) > 0 ? r2(r.waste / nn(r.weight_in) * 100) : null;
    r.left = r.total - nn(r.delivered);
    r.deliv_status = ordStatus(r.total, nn(r.delivered));
    if (!r.fabric && mm[r.code]) r.fabric = mm[r.code].fabric;
    if (!r.model_name && mm[r.code]) r.model_name = mm[r.code].model_name;
  });
  return rows;
}
function ordBody(b) {
  if (!b.client_id) throw bad('اختر العميل');
  const code = str(b.code, 60, 'كود القصة / أمر القص', true);
  const o = { code, client_id: +b.client_id, fabric: str(b.fabric, 120), model_name: str(b.model_name, 160), color: str(b.color, 120),
    weight_used: b.weight_used === '' || b.weight_used == null ? null : num0(b.weight_used, 'الوزن الفعلي'),
    weight_after: b.weight_after === '' || b.weight_after == null ? null : num0(b.weight_after, 'الوزن بعد القص'),
    marker_len: b.marker_len === '' || b.marker_len == null ? null : num0(b.marker_len, 'طول الراق'),
    marker_width: b.marker_width === '' || b.marker_width == null ? null : num0(b.marker_width, 'عرض الراق'),
    marker_weight: b.marker_weight === '' || b.marker_weight == null ? null : num0(b.marker_weight, 'وزن الراق'),
    layers: b.layers === '' || b.layers == null ? null : Math.round(num0(b.layers, 'عدد الراقات')),
    sizes_in_marker: b.sizes_in_marker === '' || b.sizes_in_marker == null ? null : Math.round(num0(b.sizes_in_marker, 'عدد المقاسات')),
    pcs_in_marker: b.pcs_in_marker === '' || b.pcs_in_marker == null ? null : Math.round(num0(b.pcs_in_marker, 'عدد القطع في الراق')),
    total_pcs: b.total_pcs === '' || b.total_pcs == null ? null : Math.round(num0(b.total_pcs, 'إجمالي القطع')),
    unit_cost: b.unit_cost === '' || b.unit_cost == null ? null : r2(num0(b.unit_cost, 'تكلفة القطعة')),
    cut_status: str(b.cut_status, 40), delivered: Math.round(num0(b.delivered, 'القطع المسلمة')), date: isDate(b.date) ? b.date : null, notes: str(b.notes, 255) };
  SIZES.forEach(k => { o[k] = b[k] === '' || b[k] == null ? null : Math.round(num0(b[k], SIZE_LBL[k])); });
  return o;
}
async function ordApi(req, u, id, body, q) {
  const m = req.method;
  if (m === 'GET') return ordList(q);
  needWrite(u);
  if (m === 'POST' || (m === 'PUT' && id)) {
    const o = ordBody(body); const k = Object.keys(o);
    if (m === 'POST') { const [r] = await C.db().query('INSERT INTO cut_orders(' + k.join(',') + ',created_by) VALUES(' + k.map(() => '?').join(',') + ',?)', [...k.map(x => o[x]), u.id]); await C.audit(u, 'create', 'cut_order', r.insertId, o.code); return { id: r.insertId }; }
    await C.db().query('UPDATE cut_orders SET ' + k.map(x => x + '=?').join(',') + ' WHERE id=?', [...k.map(x => o[x]), id]); await C.audit(u, 'update', 'cut_order', id, o.code); return { ok: true };
  }
  if (m === 'DELETE' && id) { await C.db().query('DELETE FROM cut_orders WHERE id=?', [id]); await C.audit(u, 'delete', 'cut_order', id); return { ok: true }; }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---- outgoing / returning ----
async function outsApi(req, u, id, body) {
  const m = req.method;
  if (m === 'GET') {
    const rows = await Q('SELECT o.*, (SELECT MIN(x.client_id) FROM cut_orders x WHERE x.code=o.cut_code) cid FROM outs o ORDER BY o.id DESC');
    const cl = await Q('SELECT id,name FROM clients'); const cm = {}; cl.forEach(c => cm[c.id] = c.name);
    rows.forEach(r => { r.client_name = cm[r.cid] || ''; r.left = nn(r.sent) - nn(r.received); r.status = !r.sent ? '' : (r.left <= 0 ? 'مكتمل الاستلام' : 'متبقي بالمطبعة'); });
    return rows;
  }
  needWrite(u);
  if (m === 'DELETE' && id) { await C.db().query('DELETE FROM outs WHERE id=?', [id]); await C.audit(u, 'delete', 'out', id); return { ok: true }; }
  const o = { date: isDate(body.date) ? body.date : null, cut_code: str(body.cut_code, 60, 'رقم أمر القص', true), part: str(body.part, 160), party: str(body.party, 120), sent: Math.round(num0(body.sent, 'الكمية المرسلة')), received: Math.round(num0(body.received, 'الكمية المستلمة')), notes: str(body.notes, 255) };
  if (o.received > o.sent) throw bad('الكمية المستلمة أكبر من المرسلة');
  const k = Object.keys(o);
  if (m === 'POST') { const [r] = await C.db().query('INSERT INTO outs(' + k.join(',') + ') VALUES(' + k.map(() => '?').join(',') + ')', k.map(x => o[x])); return { id: r.insertId }; }
  if (m === 'PUT' && id) { await C.db().query('UPDATE outs SET ' + k.map(x => x + '=?').join(',') + ' WHERE id=?', [...k.map(x => o[x]), id]); return { ok: true }; }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---- client accounts ----
async function accounts(q) {
  const cl = await Q('SELECT id,code,name FROM clients ORDER BY name');
  const o = await Q('SELECT client_id, SUM(CASE WHEN COALESCE(s_2xl,s_xl,s_l,s_m,s_s,s_xs) IS NULL THEN COALESCE(total_pcs,0) ELSE COALESCE(s_2xl,0)+COALESCE(s_xl,0)+COALESCE(s_l,0)+COALESCE(s_m,0)+COALESCE(s_s,0)+COALESCE(s_xs,0) END) pcs, SUM((CASE WHEN COALESCE(s_2xl,s_xl,s_l,s_m,s_s,s_xs) IS NULL THEN COALESCE(total_pcs,0) ELSE COALESCE(s_2xl,0)+COALESCE(s_xl,0)+COALESCE(s_l,0)+COALESCE(s_m,0)+COALESCE(s_s,0)+COALESCE(s_xs,0) END)*COALESCE(unit_cost,0)) due, SUM(delivered) deliv, COUNT(DISTINCT code) orders FROM cut_orders GROUP BY client_id');
  const p = await Q('SELECT client_id, SUM(amount) paid, COUNT(*) n FROM payments GROUP BY client_id');
  const om = {}, pm = {}; o.forEach(x => om[x.client_id] = x); p.forEach(x => pm[x.client_id] = x);
  return cl.map(c => { const a = om[c.id] || {}, b = pm[c.id] || {}; const due = r2(a.due), paid = r2(b.paid); return { client_id: c.id, name: c.name, orders: +a.orders || 0, pieces: +a.pcs || 0, delivered: +a.deliv || 0, due, paid, balance: r2(due - paid) }; })
    .filter(x => x.orders || x.paid || q.all);
}
async function statement(q) {
  const id = +q.client_id; if (!id) throw bad('اختر العميل');
  const [cl] = await Q('SELECT id,code,name,phone FROM clients WHERE id=?', [id]); if (!cl) throw new HttpError(404, 'عميل غير موجود');
  const pays = await Q('SELECT id,doc_no,date,amount,method,notes FROM payments WHERE client_id=? ORDER BY date,id', [id]);
  const ords = await ordList({ client_id: id });
  const due = r2(ords.reduce((a, r) => a + r.cost_total, 0)); let cum = 0;
  const rows = pays.map(p => { cum = r2(cum + nn(p.amount)); return { ...p, cum, after: r2(due - cum) }; });
  return { client: cl, due, paid: cum, balance: r2(due - cum), pieces: ords.reduce((a, r) => a + r.total, 0), payments: rows, orders: ords.map(r => ({ code: r.code, model_name: r.model_name, color: r.color, total: r.total, unit_cost: r.unit_cost, cost_total: r.cost_total, delivered: r.delivered })) };
}

// ---- employees / attendance / payroll (from the attendance & payroll workbook) ----
const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return ym + '-' + String(new Date(y, m, 0).getDate()).padStart(2, '0'); };
const ymOk = (ym) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(ym || ''));
async function empApi(req, u, id, body) {
  const m = req.method;
  if (m === 'GET') return Q('SELECT * FROM employees ORDER BY id');
  needWrite(u);
  if (m === 'DELETE' && id) { const [em] = await Q('SELECT name FROM employees WHERE id=?', [id]); await C.db().query('DELETE FROM attendance WHERE emp_id=?', [id]); await C.db().query('DELETE FROM payroll_inputs WHERE emp_id=?', [id]); await C.db().query('DELETE FROM employees WHERE id=?', [id]); await C.audit(u, 'delete', 'employee', id, em && em.name); return { ok: true }; }
  const o = { code: str(body.code, 30, 'كود الموظف', true), name: str(body.name, 120, 'اسم الموظف', true), job: str(body.job, 80), salary: r2(num0(body.salary, 'الراتب')), active: body.active === 0 || body.active === '0' ? 0 : 1 };
  const k = Object.keys(o);
  if (m === 'POST') { const [r] = await C.db().query('INSERT INTO employees(' + k.join(',') + ') VALUES(' + k.map(() => '?').join(',') + ')', k.map(x => o[x])); await C.audit(u, 'create', 'employee', r.insertId, o.name); return { id: r.insertId }; }
  if (m === 'PUT' && id) { await C.db().query('UPDATE employees SET ' + k.map(x => x + '=?').join(',') + ' WHERE id=?', [...k.map(x => o[x]), id]); return { ok: true }; }
  throw new HttpError(405, 'طريقة غير مدعومة');
}
async function attApi(req, u, body, q) {
  const m = req.method;
  if (m === 'GET') {
    if (!ymOk(q.ym)) throw bad('الشهر غير صحيح');
    const emps = await Q('SELECT id,code,name,job,salary FROM employees WHERE active=1 ORDER BY id');
    const rows = await Q('SELECT emp_id, date, status FROM attendance WHERE date>=? AND date<=?', [q.ym + '-01', q.ym + '-31'].map((d, i) => i ? lastDay(q.ym) : d));
    const map = {}; rows.forEach(r => (map[r.emp_id] = map[r.emp_id] || {})[String(r.date).slice(8, 10)] = r.status);
    return emps.map(e => ({ ...e, days: map[e.id] || {} }));
  }
  needWrite(u);
  // body: {emp_id, date, status} status: حضور | غياب | '' (clear)
  if (!body.emp_id || !isDate(body.date)) throw bad('بيانات غير صحيحة');
  if (!body.status) await C.db().query('DELETE FROM attendance WHERE emp_id=? AND date=?', [+body.emp_id, body.date]);
  else { if (!['حضور', 'غياب'].includes(body.status)) throw bad('الحالة غير صحيحة'); await C.db().query('INSERT INTO attendance(emp_id,date,status) VALUES(?,?,?) ON DUPLICATE KEY UPDATE status=VALUES(status)', [+body.emp_id, body.date, body.status]); }
  return { ok: true };
}
async function payrollApi(req, u, body, q) {
  const m = req.method;
  if (!ymOk(q.ym || body.ym)) throw bad('الشهر غير صحيح');
  const ym = q.ym || body.ym;
  if (m === 'POST' && body.inc) {
    needWrite(u);
    const kv = {
      inc_amount: r2(num0(body.inc_amount, 'الحافز')),
      inc_absent_days: Math.round(num0(body.inc_absent_days, 'أيام الغياب')),
      inc_mode: ['full', 'pct'].includes(String(body.inc_mode)) ? String(body.inc_mode) : 'off',
      inc_pct: Math.min(100, Math.max(0, num0(body.inc_pct, 'نسبة الخصم')))
    };
    for (const k of Object.keys(kv)) await C.db().query('INSERT INTO settings(k,v) VALUES(?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [k, String(kv[k])]);
    const amtRaw = body.inc_amount;
    const applyAmt = !(amtRaw === '' || amtRaw === null || amtRaw === undefined);
    if (applyAmt) await C.db().query('INSERT INTO payroll_inputs(emp_id,ym,bonus) SELECT id,?,? FROM employees WHERE active=1 ON DUPLICATE KEY UPDATE bonus=VALUES(bonus)', [ym, kv.inc_amount]);
    await C.audit(u, 'update', 'payroll_incentive', 0, ym + ' ' + JSON.stringify(kv));
    return { ok: true, ...kv };
  }
  if (m === 'POST' && body.bonus_all !== undefined && body.bonus_all !== null && body.bonus_all !== '') {
    needWrite(u);
    const amt = r2(num0(body.bonus_all, 'البونص'));
    await C.db().query('INSERT INTO payroll_inputs(emp_id,ym,extra) SELECT id,?,? FROM employees WHERE active=1 ON DUPLICATE KEY UPDATE extra=VALUES(extra)', [ym, amt]);
    await C.audit(u, 'update', 'payroll_bonus_all', 0, ym + ' extra=' + amt);
    return { ok: true, extra: amt };
  }
  if (m === 'POST') {
    needWrite(u); if (!body.emp_id) throw bad('اختر الموظف');
    const pctRaw = body.inc_pct;
    const pctOwn = (pctRaw === '' || pctRaw === null || pctRaw === undefined) ? null : Math.min(100, Math.max(0, Number(pctRaw)));
    const v = [+body.emp_id, ym, num0(body.ot_hours, 'الساعات الإضافية'), Math.round(num0(body.fridays, 'عدد الجمع')), r2(num0(body.advances, 'السلف')), r2(num0(body.deduction, 'الخصم')), r2(num0(body.bonus, 'الحافز')), pctOwn, r2(num0(body.extra, 'البونص'))];
    await C.db().query('INSERT INTO payroll_inputs(emp_id,ym,ot_hours,fridays,advances,deduction,bonus,inc_pct,extra) VALUES(?,?,?,?,?,?,?,?,?) ON DUPLICATE KEY UPDATE ot_hours=VALUES(ot_hours),fridays=VALUES(fridays),advances=VALUES(advances),deduction=VALUES(deduction),bonus=VALUES(bonus),inc_pct=VALUES(inc_pct),extra=VALUES(extra)', v);
    return { ok: true };
  }
  const st = await C.getSettings();
  const dim = nn(st.pay_days_in_month) || 30, hpd = nn(st.pay_hours_per_day) || 9, otx = nn(st.pay_ot_mult) || 2, frx = nn(st.pay_friday_mult) || 1.5;
  const incDays = Math.round(nn(st.inc_absent_days)) || 2, incMode = ['full', 'pct'].includes(String(st.inc_mode)) ? String(st.inc_mode) : 'off', incPct = Math.min(100, Math.max(0, nn(st.inc_pct) || 0));
  const emps = await Q('SELECT id,code,name,job,salary FROM employees WHERE active=1 ORDER BY id');
  const att = await Q("SELECT emp_id, SUM(status='حضور') p, SUM(status='غياب') a FROM attendance WHERE date>=? AND date<=? GROUP BY emp_id", [ym + '-01', lastDay(ym)]);
  const inp = await Q('SELECT * FROM payroll_inputs WHERE ym=?', [ym]);
  const am = {}, im = {}; att.forEach(x => am[x.emp_id] = x); inp.forEach(x => im[x.emp_id] = x);
  return { ym, params: { days_in_month: dim, hours_per_day: hpd, ot_mult: otx, friday_mult: frx }, rows: emps.map(e => {
    const a = am[e.id] || {}, i = im[e.id] || {}; const present = +a.p || 0, absent = +a.a || 0;
    const daily = nn(e.salary) / dim, hour = daily / hpd;
    const fri = r2(daily * (i.fridays || 0) * frx), ot = r2(nn(i.ot_hours) * hour * otx);
    const earned = r2(present * daily), gross = r2(earned + ot + fri);
    const dbl = String(st.pay_absence_double == null ? '1' : st.pay_absence_double) !== '0';
    const incBase = r2(nn(i.bonus)), incOwn = i.inc_pct == null ? null : Math.min(100, Math.max(0, nn(i.inc_pct))), incPctUse = incOwn == null ? incPct : incOwn;
    const incHit = incMode !== 'off' && absent >= incDays && incBase > 0;
    const incCut = incHit ? (incMode === 'pct' ? r2(incBase * incPctUse / 100) : incBase) : 0;
    const bonus = r2(incBase - incCut);
    const incReason = incHit ? (incMode === 'pct' ? ('خصم ' + incPctUse + '% من الحافز — غياب ' + absent + ' يوم') : ('قطع الحافز بالكامل — غياب ' + absent + ' يوم')) : '';
    const extra = r2(nn(i.extra)), ded = r2(nn(i.advances) + nn(i.deduction) + (dbl ? daily * absent : 0)), net = r2(gross + bonus + extra - ded);
    return { emp_id: e.id, code: e.code, name: e.name, job: e.job, salary: nn(e.salary), present, absent, daily: r2(daily), hour: r2(hour), ot_hours: nn(i.ot_hours), fridays: +i.fridays || 0, ot_value: ot, friday_value: fri, earned, gross, bonus, extra, bonus_total: r2(bonus + extra), incentive_base: incBase, incentive_cut: incCut, incentive_hit: incHit, incentive_reason: incReason, inc_pct_used: incPctUse, inc_pct_own: incOwn, advances: nn(i.advances), deduction: nn(i.deduction), absence_value: r2(daily * absent), total_deductions: ded, net, absence_double: dbl };
  }) };
}

async function wbApi(head, req, u, id, body, q, parts) {
  { const r2x = await require('./wb2').api(head, req, u, id, body, q, parts); if (r2x !== undefined) return r2x; }
  { const rg = await require('./acct').api(head, req, u, id, body, q, parts); if (rg !== undefined) return rg; }
  { const r3 = await require('./acct2').api(head, req, u, id, body, q, parts); if (r3 !== undefined) return r3; }
  { const ri = await require('./inv').api(head, req, u, id, body, q, parts); if (ri !== undefined) return ri; }
  { const rs = await require('./sinv').api(head, req, u, id, body, q, parts); if (rs !== undefined) return rs; }
  if (head === 'store') { if (parts[2] === 'rolls') return storeRollsApi(req, u, id, body); return storeApi(req, u, id, body, q, parts[2] === 'transfer' ? 'transfer' : (parts[1] === 'transfer' ? 'transfer' : null)); }
  if (head === 'store-roll') return storeRollApi(req, u, id, body);
  if (head === 'cut-rolls') return cutRolls(q);
  if (head === 'store-transfer') return storeApi(req, u, id, body, q, 'transfer');
  if (head === 'orders') return ordApi(req, u, id, body, q);
  if (head === 'outs') return outsApi(req, u, id, body);
  if (head === 'employees') return empApi(req, u, id, body);
  if (head === 'attendance') return attApi(req, u, body, q);
  if (head === 'payroll') return payrollApi(req, u, body, q);
  if (head === 'accounts') return accounts(q);
  if (head === 'acct-statement') return statement(q);
  return undefined;
}
module.exports = { migrate, wbApi, ordList, storeList, accounts, lastDay, ymOk, cutRolls };
