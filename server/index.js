'use strict';
const http = require('http');
const C = require('./core');
const WB = require('./wb');
const { bad, money, isDate, HttpError } = C;
const Q = async (sql, p) => (await C.db().query(sql, p))[0];
const int = (x, name) => { const n = Number(x); if (!Number.isInteger(n) || n < 0) throw bad('القيمة غير صحيحة: ' + name); return n; };
const pos = (x, name) => { const n = Number(x); if (!isFinite(n) || n <= 0) throw bad('القيمة يجب أن تكون أكبر من صفر: ' + name); return n; };
const r2 = (n) => Math.round((Number(n) + Number.EPSILON) * 100) / 100;
const str = (x, max, name, req) => { const s = x === undefined || x === null ? '' : String(x).trim(); if (req && !s) throw bad('الحقل مطلوب: ' + name); if (s.length > max) throw bad('النص أطول من المسموح: ' + name); return s || null; };

const SIMPLE = {
  clients: { cols: ['code', 'name', 'phone', 'address', 'notes', 'active'], used: ['receipts', 'cuts', 'deliveries', 'invoices', 'payments', 'models'], order: 'name' },
  models: { cols: ['code', 'name', 'client_id', 'description', 'price', 'active'], used: ['cuts'], order: 'code' },
  stages: { cols: ['name', 'seq', 'active', 'piece_rate'], used: ['prod_logs'], order: 'seq,id' },
  payments: { cols: ['client_id', 'date', 'amount', 'method', 'notes', 'doc_no'], used: [], order: 'date DESC,id DESC' },
  model_bom: { cols: ['model_id', 'item', 'qty', 'unit', 'unit_cost', 'notes'], used: [], order: 'id' }
};
const USEDCOL = { receipts: 'client_id', cuts: 'client_id', deliveries: 'client_id', invoices: 'client_id', payments: 'client_id', models: 'client_id', prod_logs: 'stage_id' };
const SIMPLE_USEDCOL = { models: { cuts: 'model_id' } };

const DEFAULT_STAGES = [['خياطة', 1], ['كي', 2], ['فحص وتشطيب', 3], ['تعبئة', 4]];

const THEMES = ['atelier', 'classic', 'oasis', 'midnight', 'royal', 'glass', 'sunset', 'journal', 'lagoon'];
const ALL_SCREENS = ['masters', 'hr', 'invoices', 'fabric', 'accounts', 'inventory', 'accounting', 'tools'];
const permTok = (k) => ALL_SCREENS.includes(k) || (typeof k === 'string' && /^(ro|nodel):/.test(k) && ALL_SCREENS.includes(k.split(':')[1]));
const screenPerms = (u) => {
  if (u.role === 'admin') return ['*'];
  if (u.perms) { try { const a = JSON.parse(u.perms); if (Array.isArray(a)) return a.filter(permTok); } catch (e) { /* fall through */ } }
  return ALL_SCREENS.slice();
};
const parseUi = (s) => { try { const o = JSON.parse(s || 'null'); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } };
const pub = (u) => ({ id: u.id, username: u.username, name: u.name, role: u.role, theme: u.theme || null, ui: parseUi(u.ui), perms: screenPerms(u).concat(u.role === 'viewer' ? [] : ['write']) });
async function auth(req) {
  const h = req.headers.authorization || '';
  const p = C.verify(h.startsWith('Bearer ') ? h.slice(7) : '');
  if (!p) throw new HttpError(401, 'انتهت الجلسة، سجل الدخول من جديد');
  const [r] = await C.db().query('SELECT * FROM users WHERE id=?', [p.uid]);
  if (!r[0] || !r[0].active) throw new HttpError(401, 'الحساب غير نشط');
  return { ...pub(r[0]), raw: r[0] };
}
const canWrite = (u) => u.role === 'admin' || u.role === 'staff';
const needWrite = (u) => { if (!canWrite(u)) throw new HttpError(403, 'صلاحيتك للعرض فقط'); };
const needAdmin = (u) => { if (u.role !== 'admin') throw new HttpError(403, 'هذه العملية لمدير النظام فقط'); };

const attempts = new Map();
function throttle(key) {
  const now = Date.now(); const a = (attempts.get(key) || []).filter(t => now - t < 600000);
  if (a.length >= 8) throw new HttpError(429, 'محاولات كثيرة، حاول بعد 10 دقائق');
  a.push(now); attempts.set(key, a);
}

async function setup(b) {
  const [u] = await C.db().query('SELECT COUNT(*) c FROM users');
  if (u[0].c > 0) throw new HttpError(403, 'تم إعداد النظام من قبل');
  const username = String(b.username || '').trim().toLowerCase(), pw = String(b.password || '');
  if (!/^[a-z0-9_.-]{3,40}$/.test(username)) throw bad('اسم المستخدم: حروف إنجليزية وأرقام (3 على الأقل)');
  if (pw.length < 8) throw bad('كلمة المرور 8 أحرف على الأقل');
  await C.tx(async (conn) => {
    const set = { company_name: String(b.company || 'مصنع الملابس').slice(0, 120), currency: 'ج.م', invoice_footer: 'شكراً لتعاملكم معنا', address: '', phone: '' };
    for (const k of Object.keys(set)) await conn.query('INSERT INTO settings(k,v) VALUES(?,?)', [k, set[k]]);
    for (const s of DEFAULT_STAGES) await conn.query('INSERT INTO stages(name,seq) VALUES(?,?)', s);
    await conn.query('INSERT INTO users(username,name,pass_hash,role) VALUES(?,?,?,?)', [username, 'مدير النظام', C.hashPw(pw), 'admin']);
  });
  await C.audit({ username }, 'setup', 'system', 0, 'first-run setup');
}
async function login(b, ip) {
  const username = String(b.username || '').trim().toLowerCase();
  throttle(ip + '|' + username);
  const [r] = await C.db().query('SELECT * FROM users WHERE username=?', [username]);
  const u = r[0];
  if (!u || !u.active || !C.checkPw(String(b.password || ''), u.pass_hash)) throw new HttpError(401, 'اسم المستخدم أو كلمة المرور غير صحيحة');
  attempts.delete(ip + '|' + username);
  await C.audit({ id: u.id, username }, 'login', 'user', u.id);
  const out = { token: C.sign({ uid: u.id, exp: Date.now() + 12 * 3600 * 1000 }), user: pub(u) };
  if (b.remember === true || b.remember === 1 || b.remember === 'true') {
    const crypto = require('crypto');
    const raw = crypto.randomBytes(32).toString('base64url');
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    try { await C.db().query('DELETE FROM device_tokens WHERE expires_at < ?', [Date.now()]); } catch (e) { /* table may lag a deploy */ }
    await C.db().query('INSERT INTO device_tokens(user_id,token_hash,expires_at) VALUES(?,?,?)', [u.id, hash, Date.now() + 180 * 24 * 3600 * 1000]);
    out.device_token = raw;
  }
  return out;
}

// ---------- remember-me device tokens ----------
async function deviceLogin(b, ip) {
  throttle(ip + '|dev');
  const raw = String(b.device_token || '');
  if (raw.length < 20 || raw.length > 200) throw new HttpError(401, 'الجهاز المحفوظ لم يعد صالحًا، سجل الدخول بكلمة المرور');
  const crypto = require('crypto');
  const hash = crypto.createHash('sha256').update(raw).digest('hex');
  const [r] = await C.db().query('SELECT u.*, d.id AS did, d.expires_at AS dexp FROM device_tokens d JOIN users u ON u.id=d.user_id WHERE d.token_hash=?', [hash]);
  const row = r[0];
  if (!row || !row.active || +row.dexp < Date.now()) {
    if (row) { try { await C.db().query('DELETE FROM device_tokens WHERE id=?', [row.did]); } catch (e) {} }
    throw new HttpError(401, 'الجهاز المحفوظ لم يعد صالحًا، سجل الدخول بكلمة المرور');
  }
  try { await C.db().query('UPDATE device_tokens SET last_used=NOW() WHERE id=?', [row.did]); } catch (e) {}
  await C.audit({ id: row.id, username: row.username }, 'device-login', 'user', row.id);
  return { token: C.sign({ uid: row.id, exp: Date.now() + 12 * 3600 * 1000 }), user: pub(row) };
}
async function deviceForget(b) {
  const raw = String(b.device_token || '');
  if (raw.length >= 20 && raw.length <= 200) {
    const crypto = require('crypto');
    const hash = crypto.createHash('sha256').update(raw).digest('hex');
    try { await C.db().query('DELETE FROM device_tokens WHERE token_hash=?', [hash]); } catch (e) {}
  }
  return { ok: true };
}


// ---------- forgot password: emails a NEW temporary password (admins only) via Brevo ----------
const forgotHits = new Map(); let forgotGlobal = [];
function cleanEmail(v) { const e = String(v || '').trim().toLowerCase().slice(0, 160); if (!e) return null; if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw bad('البريد الإلكتروني غير صحيح'); return e; }
async function forgot(b, ip) {
  const R = (ok, message) => ({ ok, message });
  const now = Date.now(); const HOUR = 3600000;
  forgotGlobal = forgotGlobal.filter(t => now - t < HOUR);
  const ipHits = (forgotHits.get(ip) || []).filter(t => now - t < HOUR);
  if (ipHits.length >= 5 || forgotGlobal.length >= 6) return R(false, 'محاولات كثيرة، حاول بعد ساعة.');
  ipHits.push(now); forgotHits.set(ip, ipHits); forgotGlobal.push(now);
  const username = String(b.username || '').trim().toLowerCase();
  const key = process.env.BREVO_API_KEY, from = process.env.MAIL_FROM;
  if (!username) return R(false, 'اكتب اسم المستخدم.');
  if (!key || !from) return R(false, 'خدمة البريد غير مُعدّة على الخادم.');
  const [r] = await C.db().query("SELECT * FROM users WHERE username=? AND active=1", [username]);
  const u = r[0]; if (!u) return R(false, 'اسم المستخدم غير موجود أو غير نشط.');
  const to = String(u.email || '').trim(); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return R(false, 'لا يوجد بريد إلكتروني مسجل لهذا المستخدم. اطلب من مدير النظام إضافته من شاشة المستخدمين.');
  const last = forgotHits.get('u|' + username) || 0; if (now - last < 900000) return R(false, 'تم الإرسال قبل قليل، انتظر 15 دقيقة.'); forgotHits.set('u|' + username, now);
  const crypto = require('crypto');
  const alphabet = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789';
  let tmp = ''; const bytes = crypto.randomBytes(12); for (let i = 0; i < 12; i++) tmp += alphabet[bytes[i] % alphabet.length];
  try {
    const resp = await fetch('https://api.brevo.com/v3/smtp/email', { method: 'POST', headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ sender: { email: from, name: 'CMT Factory' }, to: [{ email: to }], subject: 'كلمة مرور مؤقتة - نظام المصنع', htmlContent: '<div dir="rtl" style="font-family:Tahoma,Arial"><p>طلب استعادة كلمة المرور للمستخدم <b>' + username + '</b>.</p><p>كلمة المرور المؤقتة: <b style="font-size:18px;letter-spacing:1px">' + tmp + '</b></p><p>سجّل الدخول بها ثم غيّرها فورًا من الإعدادات. إذا لم تطلب ذلك فتجاهل الرسالة وغيّر كلمة مرورك.</p></div>' }) });
    if (!resp.ok) { console.error('brevo send failed', resp.status); forgotHits.delete('u|' + username); return R(false, 'فشل إرسال البريد (' + resp.status + '). لم تتغير كلمة المرور.'); }
  } catch (e) { console.error('brevo error', e.message); forgotHits.delete('u|' + username); return R(false, 'تعذر الاتصال بخدمة البريد. لم تتغير كلمة المرور.'); }
  await C.db().query('UPDATE users SET pass_hash=? WHERE id=?', [C.hashPw(tmp), u.id]);
  await C.audit({ id: u.id, username }, 'forgot', 'user', u.id, 'temp password emailed');
  const at = to.indexOf('@'); return R(true, 'تم إرسال كلمة مرور مؤقتة إلى ' + to[0] + '***' + to.slice(at) + ' (راجع Spam أيضًا).');
}

// ---------- core calculations ----------
async function activeStages(conn) { return (await conn.query('SELECT * FROM stages WHERE active=1 ORDER BY seq,id'))[0]; }
// returns per cut progress
async function progressOf(conn, cutIds) {
  if (!cutIds.length) return {};
  const stages = await activeStages(conn);
  const [cuts] = await conn.query('SELECT id,pieces_cut,damaged_pcs FROM cuts WHERE id IN (?)', [cutIds]);
  const [logs] = await conn.query('SELECT cut_id,stage_id,SUM(qty_ok) ok,SUM(qty_defect) df FROM prod_logs WHERE cut_id IN (?) GROUP BY cut_id,stage_id', [cutIds]);
  const [dl] = await conn.query('SELECT cut_id,SUM(qty) q FROM delivery_lines WHERE cut_id IN (?) GROUP BY cut_id', [cutIds]);
  const out = {};
  for (const c of cuts) {
    const net = c.pieces_cut - c.damaged_pcs;
    let input = net; const st = [];
    for (const s of stages) {
      const l = logs.find(x => x.cut_id === c.id && x.stage_id === s.id);
      const ok = l ? +l.ok : 0, df = l ? +l.df : 0;
      st.push({ stage_id: s.id, name: s.name, input, ok, defect: df, wip: input - ok - df });
      input = ok;
    }
    const finished = stages.length ? st[st.length - 1].ok : net;
    const delivered = +((dl.find(x => x.cut_id === c.id) || {}).q || 0);
    const defects = st.reduce((a, x) => a + x.defect, 0);
    out[c.id] = { net, stages: st, finished, delivered, at_factory: finished - delivered, defects, wip: st.reduce((a, x) => a + Math.max(x.wip, 0), 0) };
  }
  return out;
}
async function validateCut(conn, cutId) {
  const p = (await progressOf(conn, [cutId]))[cutId];
  if (!p) return;
  for (const s of p.stages) if (s.wip < 0) throw bad('العملية تخلّ بكميات مرحلة "' + s.name + '" اللاحقة، عدّل المراحل اللاحقة أولاً');
  if (p.at_factory < 0) throw bad('العملية تخلّ بكميات التسليم، احذف التسليم أولاً');
}

// ---------- simple tables ----------
async function simple(req, u, head, id, body, q) {
  const cfg = SIMPLE[head], m = req.method;
  if (m === 'GET') {
    if (id) { const r = await Q('SELECT * FROM `' + head + '` WHERE id=?', [id]); if (!r[0]) throw new HttpError(404, 'غير موجود'); return r[0]; }
    let sql = 'SELECT * FROM `' + head + '`', p = [];
    if (q.client_id && ['models', 'payments'].includes(head)) { sql += ' WHERE client_id=?'; p.push(+q.client_id); }
    if (q.model_id && head === 'model_bom') { sql += ' WHERE model_id=?'; p.push(+q.model_id); }
    return Q(sql + ' ORDER BY ' + cfg.order, p);
  }
  needWrite(u);
  if (m === 'DELETE' && id) {
    for (const t of cfg.used) { const col = (SIMPLE_USEDCOL[head] || {})[t] || (head === 'stages' ? 'stage_id' : 'client_id'); const c = await Q('SELECT COUNT(*) c FROM `' + t + '` WHERE `' + col + '`=?', [id]); if (c[0].c) throw bad('لا يمكن الحذف: السجل مستخدم في مستندات أخرى، يمكنك إيقافه بدل الحذف'); }
    await C.db().query('DELETE FROM `' + head + '` WHERE id=?', [id]); await C.audit(u, 'delete', head, id); return { ok: true };
  }
  const o = {};
  for (const c of cfg.cols) if (body[c] !== undefined) o[c] = body[c] === '' ? null : body[c];
  if (head === 'clients') { if (m === 'POST' || 'name' in o) { o.name = str(o.name, 160, 'الاسم', true); } if (m === 'POST' || 'code' in o) o.code = str(o.code, 30, 'الكود', true); }
  if (head === 'models') { if (m === 'POST' || 'name' in o) o.name = str(o.name, 160, 'الاسم', true); if (m === 'POST' || 'code' in o) o.code = str(o.code, 40, 'الكود', true); if ('price' in o) o.price = Math.max(0, r2(o.price || 0)); }
  if (head === 'stages') { o.name = str(o.name, 80, 'الاسم', true); o.seq = int(o.seq ?? 1, 'الترتيب'); }
  if (head === 'model_bom') { if (m === 'POST' || 'item' in o) o.item = str(o.item, 160, 'الخامة', true); if (m === 'POST' && !o.model_id) throw bad('اختر الموديل'); if ('qty' in o) o.qty = Math.max(0, +o.qty || 0); if ('unit_cost' in o) o.unit_cost = Math.max(0, +o.unit_cost || 0); if ('unit' in o) o.unit = str(o.unit, 30); if ('notes' in o) o.notes = str(o.notes, 255); }
  if (head === 'payments') { if (!isDate(o.date)) throw bad('التاريخ غير صحيح'); o.amount = r2(pos(o.amount, 'المبلغ')); if (!o.client_id) throw bad('اختر العميل'); }
  if (m === 'POST') {
    const keys = Object.keys(o); if (!keys.length) throw bad('لا توجد بيانات');
    const [r] = await C.db().query('INSERT INTO `' + head + '`(' + keys.map(k => '`' + k + '`').join(',') + ') VALUES(' + keys.map(() => '?').join(',') + ')', keys.map(k => o[k]));
    await C.audit(u, 'create', head, r.insertId); return { id: r.insertId };
  }
  if (m === 'PUT' && id) {
    const keys = Object.keys(o); if (!keys.length) return { ok: true };
    await C.db().query('UPDATE `' + head + '` SET ' + keys.map(k => '`' + k + '`=?').join(',') + ' WHERE id=?', [...keys.map(k => o[k]), id]);
    await C.audit(u, 'update', head, id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---------- receipts (client fabric, not company stock) ----------
async function receiptsApi(req, u, id, body) {
  const m = req.method;
  if (m === 'GET') {
    if (id) {
      const h = (await Q('SELECT r.*, c.name client_name FROM receipts r JOIN clients c ON c.id=r.client_id WHERE r.id=?', [id]))[0];
      if (!h) throw new HttpError(404, 'غير موجود');
      h.rolls = await Q('SELECT * FROM rolls WHERE receipt_id=? ORDER BY id', [id]); return h;
    }
    return Q('SELECT r.*, c.name client_name, COUNT(l.id) roll_count, COALESCE(SUM(l.length_m),0) length_m, COALESCE(SUM(l.weight_kg),0) weight_kg, COALESCE(SUM(l.used_m),0) used_m FROM receipts r JOIN clients c ON c.id=r.client_id LEFT JOIN rolls l ON l.receipt_id=r.id GROUP BY r.id, c.name ORDER BY r.date DESC, r.id DESC LIMIT 500');
  }
  needWrite(u);
  if (m === 'POST') {
    if (!isDate(body.date)) throw bad('تاريخ الاستلام غير صحيح');
    const cl = (await Q('SELECT id FROM clients WHERE id=?', [+body.client_id]))[0]; if (!cl) throw bad('اختر العميل');
    const rolls = Array.isArray(body.rolls) ? body.rolls : [];
    if (!rolls.length) throw bad('أضف توب واحد على الأقل');
    return C.tx(async (conn) => {
      const n = await C.nextSeq(conn, 'RC'); const number = 'RC-' + C.pad(n);
      const [r] = await conn.query('INSERT INTO receipts(number,client_id,date,ref_no,notes,created_by) VALUES(?,?,?,?,?,?)', [number, cl.id, body.date, str(body.ref_no, 60), str(body.notes, 255), u.id]);
      let i = 0;
      for (const x of rolls) {
        i++;
        const len = pos(x.length_m, 'طول التوب (متر) في السطر ' + i); const wt = x.weight_kg === '' || x.weight_kg == null ? 0 : Number(x.weight_kg);
        if (!isFinite(wt) || wt < 0) throw bad('وزن غير صحيح في السطر ' + i);
        await conn.query('INSERT INTO rolls(receipt_id,client_id,roll_no,fabric_type,color,length_m,weight_kg,notes) VALUES(?,?,?,?,?,?,?,?)', [r.insertId, cl.id, str(x.roll_no, 60) || (number + '/' + i), str(x.fabric_type, 100), str(x.color, 60), r2(len), r2(wt), str(x.notes, 255)]);
      }
      await C.audit(u, 'create', 'receipt', r.insertId, number, conn);
      return { id: r.insertId, number };
    });
  }
  if (m === 'PUT' && id) {
    await C.db().query('UPDATE receipts SET ref_no=?, notes=? WHERE id=?', [str(body.ref_no, 60), str(body.notes, 255), id]); return { ok: true };
  }
  if (m === 'DELETE' && id) {
    const used = await Q('SELECT COUNT(*) c FROM rolls WHERE receipt_id=? AND used_m>0', [id]);
    if (used[0].c) throw bad('لا يمكن حذف الاستلام: توجد أتواب تم استخدامها في أوامر قص');
    await C.tx(async (conn) => { await conn.query('DELETE FROM rolls WHERE receipt_id=?', [id]); await conn.query('DELETE FROM receipts WHERE id=?', [id]); });
    await C.audit(u, 'delete', 'receipt', id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}
async function rollsApi(q) {
  let sql = 'SELECT l.*, (l.length_m-l.used_m) remaining_m, ROUND(l.weight_kg*(l.length_m-l.used_m)/l.length_m,2) remaining_kg, r.number receipt_number, r.date receipt_date, c.name client_name FROM rolls l JOIN receipts r ON r.id=l.receipt_id JOIN clients c ON c.id=l.client_id WHERE 1=1', p = [];
  if (q.client_id) { sql += ' AND l.client_id=?'; p.push(+q.client_id); }
  if (q.available) sql += ' AND l.length_m-l.used_m>0.004';
  return Q(sql + ' ORDER BY l.id DESC LIMIT 2000', p);
}

// ---------- cutting orders ----------
async function cutsApi(req, u, id, body) {
  const m = req.method;
  if (m === 'GET') {
    if (id) {
      const h = (await Q('SELECT t.*, c.name client_name, md.code model_code, md.name model_name, md.price model_price FROM cuts t JOIN clients c ON c.id=t.client_id JOIN models md ON md.id=t.model_id WHERE t.id=?', [id]))[0];
      if (!h) throw new HttpError(404, 'غير موجود');
      h.layers = await Q('SELECT y.*, l.roll_no, l.color, l.fabric_type FROM cut_layers y JOIN rolls l ON l.id=y.roll_id WHERE y.cut_id=? ORDER BY y.id', [id]);
      h.sizes = await Q('SELECT * FROM cut_sizes WHERE cut_id=? ORDER BY id', [id]);
      h.logs = await Q('SELECT p.*, s.name stage_name FROM prod_logs p JOIN stages s ON s.id=p.stage_id WHERE p.cut_id=? ORDER BY p.date,p.id', [id]);
      h.progress = (await progressOf(C.db(), [id]))[id]; return h;
    }
    const rows = await Q('SELECT t.*, c.name client_name, md.code model_code, md.name model_name FROM cuts t JOIN clients c ON c.id=t.client_id JOIN models md ON md.id=t.model_id ORDER BY t.date DESC, t.id DESC LIMIT 500');
    const pr = await progressOf(C.db(), rows.map(r => r.id));
    return rows.map(r => ({ ...r, ...pr[r.id], stages: undefined, progress: pr[r.id] }));
  }
  needWrite(u);
  if (m === 'POST') {
    if (!isDate(body.date)) throw bad('تاريخ القص غير صحيح');
    const model = (await Q('SELECT * FROM models WHERE id=?', [+body.model_id]))[0]; if (!model) throw bad('اختر الموديل');
    const client_id = +body.client_id; const cl = (await Q('SELECT id FROM clients WHERE id=?', [client_id]))[0]; if (!cl) throw bad('اختر العميل');
    if (model.client_id && model.client_id !== client_id) throw bad('هذا الموديل يخص عميلاً آخر');
    const marker = pos(body.marker_len, 'طول الماركر (متر)');
    const sizes = (Array.isArray(body.sizes) ? body.sizes : []).filter(s => s && String(s.size || '').trim());
    if (!sizes.length) throw bad('أدخل المقاسات ونسبتها في الماركر');
    const layers = (Array.isArray(body.layers) ? body.layers : []).filter(l => l && l.roll_id);
    if (!layers.length) throw bad('أضف توب واحد على الأقل مع عدد الطبقات');
    return C.tx(async (conn) => {
      const n = await C.nextSeq(conn, 'CT'); const number = 'CT-' + C.pad(n);
      const ratioSum = sizes.reduce((a, s) => a + int(s.ratio, 'نسبة المقاس'), 0); if (ratioSum <= 0) throw bad('نسب المقاسات يجب أن تكون أكبر من صفر');
      let totalLayers = 0, used = 0, waste = 0; const need = {}; const rowsL = [];
      for (const l of layers) {
        const ly = int(l.layers, 'عدد الطبقات'); if (ly <= 0) throw bad('عدد الطبقات يجب أن يكون أكبر من صفر');
        const ew = l.end_waste_m === '' || l.end_waste_m == null ? 0 : Number(l.end_waste_m); if (!isFinite(ew) || ew < 0) throw bad('هدر نهاية التوب غير صحيح');
        const um = r2(ly * marker + ew);
        need[l.roll_id] = r2((need[l.roll_id] || 0) + um);
        rowsL.push({ roll_id: +l.roll_id, ly, ew: r2(ew), um });
        totalLayers += ly; used += um; waste += ew;
      }
      for (const rid of Object.keys(need)) {
        const [rr] = await conn.query('SELECT * FROM rolls WHERE id=? FOR UPDATE', [rid]);
        if (!rr[0]) throw bad('توب غير موجود'); if (rr[0].client_id !== client_id) throw bad('التوب ' + rr[0].roll_no + ' ليس ملك هذا العميل');
        const rem = r2(rr[0].length_m - rr[0].used_m);
        if (need[rid] > rem + 0.004) throw bad('التوب ' + rr[0].roll_no + ': المطلوب ' + need[rid] + ' م والمتاح ' + rem + ' م فقط');
        await conn.query('UPDATE rolls SET used_m=used_m+? WHERE id=?', [need[rid], rid]);
      }
      const pieces = totalLayers * ratioSum; const dmg = int(body.damaged_pcs || 0, 'القطع التالفة');
      if (dmg > pieces) throw bad('القطع التالفة أكبر من إجمالي القطع المقصوصة');
      const [r] = await conn.query('INSERT INTO cuts(number,client_id,model_id,date,marker_len,total_layers,pieces_cut,damaged_pcs,fabric_used_m,waste_m,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)', [number, client_id, model.id, body.date, marker, totalLayers, pieces, dmg, r2(used), r2(waste), str(body.notes, 255), u.id]);
      for (const l of rowsL) await conn.query('INSERT INTO cut_layers(cut_id,roll_id,layers,end_waste_m,used_m) VALUES(?,?,?,?,?)', [r.insertId, l.roll_id, l.ly, l.ew, l.um]);
      for (const s of sizes) await conn.query('INSERT INTO cut_sizes(cut_id,size,ratio,pieces) VALUES(?,?,?,?)', [r.insertId, str(s.size, 20), int(s.ratio, 'نسبة'), totalLayers * int(s.ratio, 'نسبة')]);
      await C.audit(u, 'create', 'cut', r.insertId, number, conn);
      return { id: r.insertId, number, pieces_cut: pieces };
    });
  }
  if (m === 'PUT' && id) { await C.db().query('UPDATE cuts SET notes=? WHERE id=?', [str(body.notes, 255), id]); return { ok: true }; }
  if (m === 'DELETE' && id) {
    await C.tx(async (conn) => {
      const [a] = await conn.query('SELECT COUNT(*) c FROM prod_logs WHERE cut_id=?', [id]); const [b] = await conn.query('SELECT COUNT(*) c FROM delivery_lines WHERE cut_id=?', [id]);
      if (a[0].c || b[0].c) throw bad('لا يمكن حذف أمر القص: عليه حركات إنتاج أو تسليم');
      const [ly] = await conn.query('SELECT roll_id,used_m FROM cut_layers WHERE cut_id=?', [id]);
      for (const l of ly) await conn.query('UPDATE rolls SET used_m=GREATEST(used_m-?,0) WHERE id=?', [l.used_m, l.roll_id]);
      await conn.query('DELETE FROM cut_layers WHERE cut_id=?', [id]); await conn.query('DELETE FROM cut_sizes WHERE cut_id=?', [id]); await conn.query('DELETE FROM cuts WHERE id=?', [id]);
    });
    await C.audit(u, 'delete', 'cut', id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---------- production stages ----------
async function quality(q) {
  const d1 = isDate(q.from) ? q.from : '1900-01-01', d2 = isDate(q.to) ? q.to : '2999-12-31', pr = [d1, d2];
  const base = ' FROM prod_logs p JOIN stages s ON s.id=p.stage_id JOIN cuts t ON t.id=p.cut_id JOIN models md ON md.id=t.model_id LEFT JOIN employees e ON e.id=p.emp_id WHERE p.date>=? AND p.date<=?';
  const agg = (sel, grp, ord) => Q('SELECT ' + sel + ' name, SUM(p.qty_ok) ok, SUM(p.qty_defect) df' + base + ' GROUP BY ' + grp + (ord ? ' ORDER BY ' + ord : ''), pr);
  const [stage, model, worker, reason] = await Promise.all([agg('s.name', 's.id, s.name, s.seq', 's.seq'), agg('md.name', 'md.id, md.name', 'df DESC'), agg("COALESCE(e.name, NULLIF(p.line_name,''), '-')", "COALESCE(e.name, NULLIF(p.line_name,''), '-')", 'df DESC'), Q("SELECT COALESCE(NULLIF(p.defect_reason,''), '-') name, SUM(p.qty_defect) df" + base + " AND p.qty_defect>0 GROUP BY COALESCE(NULLIF(p.defect_reason,''), '-') ORDER BY df DESC", pr)]);
  const fin = (r) => r.map(x => { const ok = +x.ok || 0, df = +x.df || 0; return Object.assign({}, x, { ok, df, rate: ok + df ? Math.round(1000 * df / (ok + df)) / 10 : null }); });
  const st = fin(stage), tot = st.reduce((a, x) => ({ ok: a.ok + x.ok, df: a.df + x.df }), { ok: 0, df: 0 });
  return { stage: st, model: fin(model), worker: fin(worker), reason: reason.map(x => ({ name: x.name, df: +x.df })), totals: { ok: tot.ok, df: tot.df, rate: tot.ok + tot.df ? Math.round(1000 * tot.df / (tot.ok + tot.df)) / 10 : null } };
}
async function sizecolor(q) {
  let where = '1=1', pr = [];
  if (q.cut_id) { where += ' AND y.cut_id=?'; pr.push(+q.cut_id); }
  if (q.model_id) { where += ' AND t.model_id=?'; pr.push(+q.model_id); }
  const lay = await Q("SELECT y.cut_id, COALESCE(NULLIF(l.color,''),'-') color, SUM(y.layers) layers FROM cut_layers y JOIN rolls l ON l.id=y.roll_id JOIN cuts t ON t.id=y.cut_id WHERE " + where + " GROUP BY y.cut_id, color", pr);
  const sz = await Q('SELECT z.cut_id, z.size, z.ratio FROM cut_sizes z JOIN cuts t ON t.id=z.cut_id WHERE ' + where.replace(/y\.cut_id/g, 'z.cut_id'), pr);
  const colors = [], sizes = [], cell = {};
  const bySz = {}; sz.forEach(z => { (bySz[z.cut_id] = bySz[z.cut_id] || []).push(z); });
  lay.forEach(l => { (bySz[l.cut_id] || []).forEach(z => {
    if (!colors.includes(l.color)) colors.push(l.color); if (!sizes.includes(z.size)) sizes.push(z.size);
    const k = l.color + '|' + z.size; cell[k] = (cell[k] || 0) + (+l.layers) * (+z.ratio); }); });
  const rows = colors.map(c => { const v = sizes.map(z => cell[c + '|' + z] || 0); return { color: c, cells: v, total: v.reduce((a, b) => a + b, 0) }; });
  const coltot = sizes.map((z, i) => rows.reduce((a, r) => a + r.cells[i], 0));
  return { sizes, rows, coltot, total: coltot.reduce((a, b) => a + b, 0) };
}
// ---------- purchase orders: draft -> approved -> (partial) -> received, receiving posts inventory "in" moves ----------
async function poApi(req, u, id, body, q, parts) {
  const m = req.method, sub = parts[1];
  const lineRows = (po) => Q('SELECT l.*, i.code item_code, i.name item_name, i.unit FROM po_lines l JOIN inv_items i ON i.id=l.item_id WHERE l.po_id=? ORDER BY l.id', [po]);
  if (m === 'GET') {
    if (id) { const [h] = await Q('SELECT p.*, s.name supplier_name, s.phone supplier_phone FROM purchase_orders p LEFT JOIN suppliers s ON s.id=p.supplier_id WHERE p.id=?', [id]); if (!h) throw new HttpError(404, 'غير موجود'); h.lines = await lineRows(id); return h; }
    return Q('SELECT p.*, s.name supplier_name, (SELECT COUNT(*) FROM po_lines l WHERE l.po_id=p.id) line_count, (SELECT COALESCE(SUM(l.qty*l.price),0) FROM po_lines l WHERE l.po_id=p.id) total, (SELECT COALESCE(SUM(l.received),0) FROM po_lines l WHERE l.po_id=p.id) rec_qty, (SELECT COALESCE(SUM(l.qty),0) FROM po_lines l WHERE l.po_id=p.id) ord_qty FROM purchase_orders p LEFT JOIN suppliers s ON s.id=p.supplier_id ORDER BY p.date DESC, p.id DESC LIMIT 500');
  }
  needWrite(u);
  const readLines = async (conn, b) => {
    const L = (Array.isArray(b.lines) ? b.lines : []).filter(l => l && l.item_id); if (!L.length) throw bad('أضف صنفًا واحدًا على الأقل');
    const out = []; for (const l of L) { const [it] = await conn.query('SELECT id FROM inv_items WHERE id=?', [+l.item_id]); if (!it[0]) throw bad('صنف غير موجود'); const pr = Number(l.price || 0); if (!(pr >= 0)) throw bad('السعر غير صحيح'); out.push({ item_id: it[0].id, qty: pos(l.qty, 'الكمية'), price: pr }); }
    return out;
  };
  const hdr = (b) => { if (!isDate(b.date)) throw bad('التاريخ غير صحيح'); if (b.expected && !isDate(b.expected)) throw bad('تاريخ التوريد غير صحيح'); return { supplier_id: +b.supplier_id || null, date: b.date, expected: b.expected || null, notes: str(b.notes, 255) }; };
  if (m === 'POST' && sub === 'action') {
    const [p] = await Q('SELECT * FROM purchase_orders WHERE id=?', [+body.id]); if (!p) throw new HttpError(404, 'غير موجود');
    const a = body.action, st = p.status;
    const ok = (a === 'approve' && st === 'draft') || (a === 'cancel' && ['draft', 'approved'].includes(st)) || (a === 'reopen' && st === 'canceled');
    if (!ok) throw bad('لا يمكن تنفيذ هذه العملية على أمر الشراء وهو بحالة: ' + st);
    const ns = a === 'approve' ? 'approved' : a === 'cancel' ? 'canceled' : 'draft';
    await C.db().query('UPDATE purchase_orders SET status=? WHERE id=?', [ns, p.id]); await C.audit(u, 'update', 'po', p.id, p.no + ' ' + a); return { ok: true, status: ns };
  }
  if (m === 'POST' && sub === 'receive') {
    return C.tx(async (conn) => {
      const [pp] = await conn.query('SELECT * FROM purchase_orders WHERE id=? FOR UPDATE', [+body.id]); const p = pp[0]; if (!p) throw new HttpError(404, 'غير موجود');
      if (!['approved', 'partial'].includes(p.status)) throw bad('أمر الشراء يجب أن يكون معتمدًا للاستلام');
      if (!isDate(body.date)) throw bad('التاريخ غير صحيح');
      const gl = await C.getSettings(); const lb = String(gl.lock_before || ''); if (/^\d{4}-\d{2}-\d{2}$/.test(lb) && body.date < lb) throw new HttpError(423, 'الفترة مقفلة قبل ' + lb);
      const [wh] = await conn.query('SELECT id FROM inv_wh WHERE id=?', [+body.wh_id]); if (!wh[0]) throw bad('اختر المخزن');
      let n = 0;
      for (const r of (Array.isArray(body.lines) ? body.lines : [])) {
        const q2 = Number(r.qty); if (!(q2 > 0)) continue;
        const [ll] = await conn.query('SELECT * FROM po_lines WHERE id=? AND po_id=? FOR UPDATE', [+r.line_id, p.id]); const l = ll[0]; if (!l) throw bad('سطر غير موجود');
        if (q2 > Number(l.qty) - Number(l.received) + 0.0005) throw bad('الكمية المستلمة أكبر من المتبقي في أحد الأسطر');
        const [ir] = await conn.query('INSERT INTO inv_moves(date,item_id,wh_id,kind,qty,unit_cost,ref,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?)', [body.date, l.item_id, wh[0].id, 'in', q2, l.price, p.no, 'استلام أمر شراء', u.id]);
        if (p.supplier_id) { try { await conn.query('UPDATE inv_moves SET supplier_id=? WHERE id=?', [p.supplier_id, ir.insertId]); } catch (e) { /* column added by accounting module */ } }
        await conn.query('UPDATE po_lines SET received=received+? WHERE id=?', [q2, l.id]); n++;
      }
      if (!n) throw bad('أدخل كمية مستلمة لسطر واحد على الأقل');
      const [rest] = await conn.query('SELECT COUNT(*) c FROM po_lines WHERE po_id=? AND received < qty - 0.0005', [p.id]);
      const ns = rest[0].c ? 'partial' : 'received'; await conn.query('UPDATE purchase_orders SET status=? WHERE id=?', [ns, p.id]);
      await C.audit(u, 'update', 'po', p.id, p.no + ' receive ' + n + ' lines', conn); return { ok: true, status: ns };
    });
  }
  if (m === 'POST') return C.tx(async (conn) => {
    const hh = hdr(body), L = await readLines(conn, body); const n = await C.nextSeq(conn, 'PO'); const no = 'PO-' + C.pad(n);
    const [r] = await conn.query('INSERT INTO purchase_orders(no,supplier_id,date,expected,notes,created_by) VALUES(?,?,?,?,?,?)', [no, hh.supplier_id, hh.date, hh.expected, hh.notes, u.id]);
    for (const l of L) await conn.query('INSERT INTO po_lines(po_id,item_id,qty,price) VALUES(?,?,?,?)', [r.insertId, l.item_id, l.qty, l.price]);
    await C.audit(u, 'create', 'po', r.insertId, no, conn); return { id: r.insertId, no };
  });
  if (m === 'PUT' && id) return C.tx(async (conn) => {
    const [pp] = await conn.query('SELECT * FROM purchase_orders WHERE id=? FOR UPDATE', [id]); const p = pp[0]; if (!p) throw new HttpError(404, 'غير موجود'); if (p.status !== 'draft') throw bad('التعديل متاح لأمر الشراء المسودة فقط');
    const hh = hdr(body), L = await readLines(conn, body);
    await conn.query('UPDATE purchase_orders SET supplier_id=?, date=?, expected=?, notes=? WHERE id=?', [hh.supplier_id, hh.date, hh.expected, hh.notes, id]);
    await conn.query('DELETE FROM po_lines WHERE po_id=?', [id]); for (const l of L) await conn.query('INSERT INTO po_lines(po_id,item_id,qty,price) VALUES(?,?,?,?)', [id, l.item_id, l.qty, l.price]);
    await C.audit(u, 'update', 'po', id, p.no, conn); return { ok: true };
  });
  if (m === 'DELETE' && id) {
    const [p] = await Q('SELECT * FROM purchase_orders WHERE id=?', [id]); if (!p) throw new HttpError(404, 'غير موجود'); if (p.status !== 'draft' && p.status !== 'canceled') throw bad('الحذف متاح للمسودة أو الملغي فقط');
    await C.db().query('DELETE FROM po_lines WHERE po_id=?', [id]); await C.db().query('DELETE FROM purchase_orders WHERE id=?', [id]); await C.audit(u, 'delete', 'po', id, p.no); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}
// ---------- scheduled backups: one gzip JSON snapshot per Cairo day, kept in the DB (last 7 auto + manual) ----------
const zlib = require('zlib');
let lastBackupDay = '';
const cairoDay = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
async function takeBackup(kind, user) {
  const db = C.db(); const [tb] = await db.query('SHOW TABLES'); const names = tb.map(r => Object.values(r)[0]).filter(n => !['backups', 'sessions', 'devices'].includes(n));
  const data = {}; let rows = 0;
  for (const n of names) { const [r] = await db.query('SELECT * FROM `' + n + '`'); if (n === 'users') r.forEach(x => { delete x.pass; delete x.password; delete x.pass_hash; delete x.hash; delete x.salt; }); data[n] = r; rows += r.length; }
  const gz = zlib.gzipSync(Buffer.from(JSON.stringify({ created: new Date().toISOString(), tables: data })));
  await db.query('INSERT INTO backups(day,kind,tables_n,rows_n,size_bytes,data) VALUES(?,?,?,?,?,?)', [cairoDay(), kind, names.length, rows, gz.length, gz]);
  await db.query("DELETE FROM backups WHERE kind='auto' AND id NOT IN (SELECT id FROM (SELECT id FROM backups WHERE kind='auto' ORDER BY id DESC LIMIT 7) t)");
  await db.query("DELETE FROM backups WHERE kind='manual' AND id NOT IN (SELECT id FROM (SELECT id FROM backups WHERE kind='manual' ORDER BY id DESC LIMIT 10) t)");
  if (user) await C.audit(user, 'create', 'backup', 0, kind + ' ' + names.length + ' tables / ' + rows + ' rows');
  return { tables: names.length, rows, size: gz.length };
}
async function autoBackupIfDue(u) {
  const day = cairoDay(); if (lastBackupDay === day || u.role !== 'admin') return; lastBackupDay = day;
  try { const [r] = await C.db().query("SELECT COUNT(*) c FROM backups WHERE kind='auto' AND day=?", [day]); if (!r[0].c) await takeBackup('auto', null); } catch (e) { lastBackupDay = ''; console.error('auto backup failed', e.message); }
}
async function backupsApi(req, u, id, body, parts) {
  needAdmin(u); const m = req.method;
  if (m === 'GET' && parts[2] === 'download' && id) { const [r] = await C.db().query('SELECT day,data FROM backups WHERE id=?', [id]); if (!r[0]) throw new HttpError(404, 'غير موجود'); return { name: 'cmt-backup-' + String(r[0].day).slice(0, 10) + '.json', json: JSON.parse(zlib.gunzipSync(r[0].data).toString()) }; }
  if (m === 'GET') return Q('SELECT id,day,kind,tables_n,rows_n,size_bytes,created_at FROM backups ORDER BY id DESC');
  if (m === 'POST') return takeBackup('manual', u);
  throw new HttpError(405, 'طريقة غير مدعومة');
}
// ---------- attachments (images / PDF) on payments, expenses, purchase orders ----------
const ATT_TYPES = ['payment', 'expense', 'po', 'sinv', 'pinv'];
const ATT_MIME = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
/* an attachment inherits the screen permission of the record it hangs on */
const ATT_PERM = { payment: 'accounts', expense: 'tools', po: 'inventory', sinv: 'invoices', pinv: 'invoices' };
function attGuard(u, type, method) {
  const perm = ATT_PERM[type] || 'tools';
  if (!u.perms.includes('*') && !u.perms.includes(perm)) throw new HttpError(403, 'لا تملك صلاحية الوصول لمرفقات هذه الشاشة');
  if (method && method !== 'GET') {
    if (!u.perms.includes('*') && u.perms.includes('ro:' + perm)) throw new HttpError(403, 'صلاحيتك على هذه الشاشة للعرض فقط');
    if (method === 'DELETE' && !u.perms.includes('*') && u.perms.includes('nodel:' + perm)) throw new HttpError(403, 'لا تملك صلاحية الحذف في هذه الشاشة');
  }
}
async function attachApi(req, u, id, body, q) {
  const m = req.method;
  if (m === 'GET' && id) { const [r] = await Q('SELECT ref_type,name,mime,data FROM attachments WHERE id=?', [id]); if (!r) throw new HttpError(404, 'غير موجود'); attGuard(u, r.ref_type, m); return { name: r.name, mime: r.mime, b64: Buffer.from(r.data).toString('base64') }; }
  if (m === 'GET') { if (!ATT_TYPES.includes(q.type)) throw bad('نوع غير صحيح'); attGuard(u, q.type, m); return Q('SELECT id,name,mime,size_bytes,created_at FROM attachments WHERE ref_type=? AND ref_id=? ORDER BY id', [q.type, +q.ref_id]); }
  needWrite(u);
  if (m === 'POST') {
    if (!ATT_TYPES.includes(body.type) || !(+body.ref_id > 0)) throw bad('بيانات غير صحيحة');
    attGuard(u, body.type, m);
    const mime = String(body.mime || ''); if (!ATT_MIME.includes(mime)) throw bad('الأنواع المسموحة: صور JPG/PNG/WEBP أو PDF');
    const buf = Buffer.from(String(body.b64 || ''), 'base64'); if (!buf.length) throw bad('الملف فارغ'); if (buf.length > 1300000) throw bad('حجم الملف أكبر من 1.3 ميجابايت');
    const [c] = await Q('SELECT COUNT(*) c FROM attachments WHERE ref_type=? AND ref_id=?', [body.type, +body.ref_id]); if (c.c >= 5) throw bad('الحد الأقصى 5 مرفقات للسجل الواحد');
    const name = str(body.name, 160, 'الاسم', 1);
    const [r] = await C.db().query('INSERT INTO attachments(ref_type,ref_id,name,mime,size_bytes,data,created_by) VALUES(?,?,?,?,?,?,?)', [body.type, +body.ref_id, name, mime, buf.length, buf, u.id]);
    await C.audit(u, 'create', 'attachment', r.insertId, body.type + '#' + body.ref_id + ' ' + name); return { id: r.insertId };
  }
  if (m === 'DELETE' && id) { const [a] = await Q('SELECT * FROM attachments WHERE id=?', [id]); if (!a) throw new HttpError(404, 'غير موجود'); attGuard(u, a.ref_type, m); await C.db().query('DELETE FROM attachments WHERE id=?', [id]); await C.audit(u, 'delete', 'attachment', id, a.ref_type + '#' + a.ref_id + ' ' + a.name); return { ok: true }; }
  throw new HttpError(405, 'طريقة غير مدعومة');
}
async function productivity(q) {
  const d1 = isDate(q.from) ? q.from : '1900-01-01', d2 = isDate(q.to) ? q.to : '2999-12-31';
  const W = "COALESCE(CONCAT('e', p.emp_id), CONCAT('l', COALESCE(NULLIF(p.line_name,''),'-')))";
  const rows = await Q("SELECT " + W + " wk, MAX(e.name) emp_name, MAX(NULLIF(p.line_name,'')) line_name, p.stage_id, s.name stage_name, s.piece_rate, SUM(p.qty_ok) ok, SUM(p.qty_defect) df, COUNT(DISTINCT p.date) days FROM prod_logs p JOIN stages s ON s.id=p.stage_id LEFT JOIN employees e ON e.id=p.emp_id WHERE p.date>=? AND p.date<=? GROUP BY wk, p.stage_id, s.name, s.piece_rate, s.seq ORDER BY s.seq", [d1, d2]);
  const days = await Q("SELECT " + W + " wk, COUNT(DISTINCT p.date) days FROM prod_logs p WHERE p.date>=? AND p.date<=? GROUP BY wk", [d1, d2]);
  const dm = {}; days.forEach(r => { dm[r.wk] = +r.days; });
  const wm = {}, sm = {};
  rows.forEach(r => {
    const ok = +r.ok, df = +r.df, rate = +r.piece_rate || 0;
    const w = wm[r.wk] || (wm[r.wk] = { name: r.emp_name || r.line_name || 'غير محدد', linked: r.wk[0] === 'e', ok: 0, df: 0, days: dm[r.wk] || 0, earn: 0, stages: [] });
    w.ok += ok; w.df += df; w.earn += ok * rate; w.stages.push(r.stage_name + ' ' + ok);
    const s = sm[r.stage_id] || (sm[r.stage_id] = { name: r.stage_name, ok: 0, df: 0, workers: 0, earn: 0 });
    s.ok += ok; s.df += df; s.workers++; s.earn += ok * rate;
  });
  const fin = (x) => Object.assign(x, { earn: Math.round(x.earn * 100) / 100, defect_pct: (x.ok + x.df) ? Math.round(1000 * x.df / (x.ok + x.df)) / 10 : null, per_day: x.days ? Math.round(10 * x.ok / x.days) / 10 : null });
  const workers = Object.values(wm).map(fin).sort((a, b) => b.ok - a.ok);
  const stages = Object.values(sm).map(fin);
  return { workers, stages, totals: { ok: workers.reduce((a, w) => a + w.ok, 0), df: workers.reduce((a, w) => a + w.df, 0), earn: Math.round(workers.reduce((a, w) => a + w.earn, 0) * 100) / 100 } };
}
async function prodApi(req, u, id, body, q) {
  const m = req.method;
  if (m === 'GET') {
    let sql = 'SELECT p.*, s.name stage_name, e.name emp_name, t.number cut_number, md.name model_name, c.name client_name FROM prod_logs p JOIN stages s ON s.id=p.stage_id LEFT JOIN employees e ON e.id=p.emp_id JOIN cuts t ON t.id=p.cut_id JOIN models md ON md.id=t.model_id JOIN clients c ON c.id=t.client_id WHERE 1=1', pr = [];
    if (q.cut_id) { sql += ' AND p.cut_id=?'; pr.push(+q.cut_id); }
    return Q(sql + ' ORDER BY p.date DESC, p.id DESC LIMIT 500', pr);
  }
  needWrite(u);
  if (m === 'POST') {
    if (!isDate(body.date)) throw bad('التاريخ غير صحيح');
    const ok = int(body.qty_ok || 0, 'الكمية السليمة'), df = int(body.qty_defect || 0, 'كمية العيوب');
    if (ok + df <= 0) throw bad('أدخل كمية');
    return C.tx(async (conn) => {
      const [c] = await conn.query('SELECT id FROM cuts WHERE id=? FOR UPDATE', [+body.cut_id]); if (!c[0]) throw bad('اختر أمر القص');
      const [s] = await conn.query('SELECT * FROM stages WHERE id=? AND active=1', [+body.stage_id]); if (!s[0]) throw bad('اختر المرحلة');
      let empId = null; if (body.emp_id) { const [em] = await conn.query('SELECT id FROM employees WHERE id=?', [+body.emp_id]); if (!em[0]) throw bad('العامل غير موجود'); empId = em[0].id; }
      const p = (await progressOf(conn, [c[0].id]))[c[0].id];
      const st = p.stages.find(x => x.stage_id === s[0].id);
      if (ok + df > st.wip) throw bad('الكمية أكبر من المتاح في مرحلة "' + s[0].name + '": المتاح ' + st.wip + ' قطعة');
      const [r] = await conn.query('INSERT INTO prod_logs(cut_id,stage_id,date,qty_ok,qty_defect,line_name,notes,created_by,emp_id,defect_reason) VALUES(?,?,?,?,?,?,?,?,?,?)', [c[0].id, s[0].id, body.date, ok, df, str(body.line_name, 80), str(body.notes, 255), u.id, empId, df > 0 ? str(body.defect_reason, 80) : null]);
      await C.audit(u, 'create', 'prod', r.insertId, 'cut ' + c[0].id + ' stage ' + s[0].name + ' ok ' + ok + ' df ' + df, conn);
      return { id: r.insertId };
    });
  }
  if (m === 'DELETE' && id) {
    await C.tx(async (conn) => {
      const [l] = await conn.query('SELECT cut_id FROM prod_logs WHERE id=?', [id]); if (!l[0]) throw new HttpError(404, 'غير موجود');
      await conn.query('DELETE FROM prod_logs WHERE id=?', [id]); await validateCut(conn, l[0].cut_id);
    });
    await C.audit(u, 'delete', 'prod', id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---------- deliveries back to client ----------
async function deliveriesApi(req, u, id, body) {
  const m = req.method;
  if (m === 'GET') {
    if (id) {
      const h = (await Q('SELECT d.*, c.name client_name FROM deliveries d JOIN clients c ON c.id=d.client_id WHERE d.id=?', [id]))[0]; if (!h) throw new HttpError(404, 'غير موجود');
      h.lines = await Q('SELECT l.*, t.number cut_number, md.code model_code, md.name model_name, md.price model_price FROM delivery_lines l JOIN cuts t ON t.id=l.cut_id JOIN models md ON md.id=t.model_id WHERE l.delivery_id=? ORDER BY l.id', [id]); return h;
    }
    return Q('SELECT d.*, c.name client_name, COALESCE(SUM(l.qty),0) qty, SUM(CASE WHEN l.invoice_id IS NULL THEN 0 ELSE 1 END) billed_lines, COUNT(l.id) line_count FROM deliveries d JOIN clients c ON c.id=d.client_id LEFT JOIN delivery_lines l ON l.delivery_id=d.id GROUP BY d.id, c.name ORDER BY d.date DESC, d.id DESC LIMIT 500');
  }
  needWrite(u);
  if (m === 'POST') {
    if (!isDate(body.date)) throw bad('تاريخ التسليم غير صحيح');
    const client_id = +body.client_id; const cl = (await Q('SELECT id FROM clients WHERE id=?', [client_id]))[0]; if (!cl) throw bad('اختر العميل');
    const lines = (Array.isArray(body.lines) ? body.lines : []).filter(l => l && l.cut_id && Number(l.qty) > 0);
    if (!lines.length) throw bad('أضف سطراً واحداً على الأقل بكمية');
    return C.tx(async (conn) => {
      const sum = {}; for (const l of lines) sum[l.cut_id] = (sum[l.cut_id] || 0) + int(l.qty, 'الكمية');
      for (const cid of Object.keys(sum)) {
        const [c] = await conn.query('SELECT id,client_id,number FROM cuts WHERE id=? FOR UPDATE', [cid]); if (!c[0]) throw bad('أمر قص غير موجود');
        if (c[0].client_id !== client_id) throw bad('أمر القص ' + c[0].number + ' يخص عميلاً آخر');
        const p = (await progressOf(conn, [c[0].id]))[c[0].id];
        if (sum[cid] > p.at_factory) throw bad('أمر ' + c[0].number + ': المتاح للتسليم ' + p.at_factory + ' قطعة فقط (المنتهي ناقص المسلّم)');
      }
      const n = await C.nextSeq(conn, 'DL'); const number = 'DL-' + C.pad(n);
      const [r] = await conn.query('INSERT INTO deliveries(number,client_id,date,driver,notes,created_by) VALUES(?,?,?,?,?,?)', [number, client_id, body.date, str(body.driver, 80), str(body.notes, 255), u.id]);
      for (const l of lines) await conn.query('INSERT INTO delivery_lines(delivery_id,cut_id,qty) VALUES(?,?,?)', [r.insertId, +l.cut_id, int(l.qty, 'الكمية')]);
      await C.audit(u, 'create', 'delivery', r.insertId, number, conn);
      return { id: r.insertId, number };
    });
  }
  if (m === 'DELETE' && id) {
    const b = await Q('SELECT COUNT(*) c FROM delivery_lines WHERE delivery_id=? AND invoice_id IS NOT NULL', [id]);
    if (b[0].c) throw bad('لا يمكن حذف التسليم: تمت فوترته، احذف الفاتورة أولاً');
    await C.tx(async (conn) => { await conn.query('DELETE FROM delivery_lines WHERE delivery_id=?', [id]); await conn.query('DELETE FROM deliveries WHERE id=?', [id]); });
    await C.audit(u, 'delete', 'delivery', id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---------- billing (service charge per piece) ----------
async function unbilled(client_id) {
  return Q('SELECT l.id delivery_line_id, l.qty, d.number delivery_number, d.date, t.id cut_id, t.number cut_number, md.code model_code, md.name model_name, md.price FROM delivery_lines l JOIN deliveries d ON d.id=l.delivery_id JOIN cuts t ON t.id=l.cut_id JOIN models md ON md.id=t.model_id WHERE l.invoice_id IS NULL AND d.client_id=? ORDER BY d.date, l.id', [client_id]);
}
async function invoicesApi(req, u, id, body) {
  const m = req.method;
  if (m === 'GET') {
    if (id) {
      const h = (await Q('SELECT i.*, c.name client_name, c.address client_address, c.phone client_phone FROM invoices i JOIN clients c ON c.id=i.client_id WHERE i.id=?', [id]))[0]; if (!h) throw new HttpError(404, 'غير موجود');
      h.lines = await Q('SELECT * FROM invoice_lines WHERE invoice_id=? ORDER BY id', [id]); return h;
    }
    return Q('SELECT i.*, c.name client_name FROM invoices i JOIN clients c ON c.id=i.client_id ORDER BY i.date DESC, i.id DESC LIMIT 500');
  }
  needWrite(u);
  if (m === 'POST') {
    if (!isDate(body.date)) throw bad('تاريخ الفاتورة غير صحيح');
    const client_id = +body.client_id; const cl = (await Q('SELECT id FROM clients WHERE id=?', [client_id]))[0]; if (!cl) throw bad('اختر العميل');
    const lines = (Array.isArray(body.lines) ? body.lines : []).filter(l => l && (l.delivery_line_id || String(l.description || '').trim()));
    if (!lines.length) throw bad('أضف بنداً واحداً على الأقل');
    return C.tx(async (conn) => {
      const n = await C.nextSeq(conn, 'IN'); const number = 'IN-' + C.pad(n);
      let total = 0; const rows = [];
      for (const l of lines) {
        let desc = str(l.description, 255), qty = Number(l.qty); const price = Number(l.price);
        if (!isFinite(price) || price < 0) throw bad('سعر غير صحيح');
        if (l.delivery_line_id) {
          const [dl] = await conn.query('SELECT l.id,l.qty,l.invoice_id,d.client_id,d.number dn,md.code,md.name FROM delivery_lines l JOIN deliveries d ON d.id=l.delivery_id JOIN cuts t ON t.id=l.cut_id JOIN models md ON md.id=t.model_id WHERE l.id=? FOR UPDATE', [+l.delivery_line_id]);
          if (!dl[0] || dl[0].client_id !== client_id) throw bad('بند تسليم غير صالح لهذا العميل');
          if (dl[0].invoice_id) throw bad('بند التسليم من ' + dl[0].dn + ' تمت فوترته من قبل');
          qty = dl[0].qty; if (!desc) desc = 'خدمة تصنيع ' + dl[0].name + ' (' + dl[0].code + ') - تسليم ' + dl[0].dn;
        } else if (!isFinite(qty) || qty <= 0) throw bad('كمية غير صحيحة');
        const amount = r2(qty * price); total += amount; rows.push({ dl: l.delivery_line_id || null, desc, qty, price: r2(price), amount });
      }
      const [r] = await conn.query('INSERT INTO invoices(number,client_id,date,notes,total,created_by) VALUES(?,?,?,?,?,?)', [number, client_id, body.date, str(body.notes, 255), r2(total), u.id]);
      for (const x of rows) {
        await conn.query('INSERT INTO invoice_lines(invoice_id,delivery_line_id,description,qty,price,amount) VALUES(?,?,?,?,?,?)', [r.insertId, x.dl, x.desc, x.qty, x.price, x.amount]);
        if (x.dl) await conn.query('UPDATE delivery_lines SET invoice_id=? WHERE id=?', [r.insertId, x.dl]);
      }
      await C.audit(u, 'create', 'invoice', r.insertId, number + ' total ' + r2(total), conn);
      return { id: r.insertId, number, total: r2(total) };
    });
  }
  if (m === 'DELETE' && id) {
    await C.tx(async (conn) => { await conn.query('UPDATE delivery_lines SET invoice_id=NULL WHERE invoice_id=?', [id]); await conn.query('DELETE FROM invoice_lines WHERE invoice_id=?', [id]); await conn.query('DELETE FROM invoices WHERE id=?', [id]); });
    await C.audit(u, 'delete', 'invoice', id); return { ok: true };
  }
  throw new HttpError(405, 'طريقة غير مدعومة');
}

// ---------- reports ----------
async function clientPieces(conn) {
  const cuts = await Q('SELECT id,client_id FROM cuts'); const pr = await progressOf(conn, cuts.map(c => c.id)); const out = {};
  for (const c of cuts) { const p = pr[c.id]; const o = out[c.client_id] || (out[c.client_id] = { in_production: 0, finished_at_factory: 0, delivered: 0, defects: 0 });
    o.in_production += p.stages.reduce((a, s) => a + Math.max(s.wip, 0), 0); o.finished_at_factory += p.at_factory; o.delivered += p.delivered; o.defects += p.defects + 0; }
  return out;
}
async function reports(kind, q) {
  if (kind === 'stock') {
    const cid = Number(q.client_id) > 0 ? Math.trunc(Number(q.client_id)) : 0;
    const w = cid ? ' WHERE l.client_id=?' : '';
    const rolls = await Q('SELECT c.id client_id, c.name client_name, COALESCE(l.fabric_type,"") fabric_type, COALESCE(l.color,"") color, COUNT(*) rolls, SUM(l.length_m) received_m, SUM(l.used_m) used_m, SUM(l.length_m-l.used_m) remaining_m, SUM(l.weight_kg) received_kg, SUM(ROUND(l.weight_kg*(l.length_m-l.used_m)/l.length_m,2)) remaining_kg FROM rolls l JOIN clients c ON c.id=l.client_id' + w + ' GROUP BY c.id,c.name,l.fabric_type,l.color ORDER BY c.name,l.fabric_type,l.color', cid ? [cid] : []);
    const pcs = await clientPieces(C.db());
    const clients = await Q('SELECT id,name FROM clients ORDER BY name');
    return { rolls, pieces: clients.filter(c => !cid || c.id === cid).map(c => ({ client_id: c.id, client_name: c.name, ...(pcs[c.id] || { in_production: 0, finished_at_factory: 0, delivered: 0, defects: 0 }) })) };
  }
  if (kind === 'statement') {
    const id = +q.client_id; if (!id) throw bad('اختر العميل');
    const cl = (await Q('SELECT id,name,phone,address FROM clients WHERE id=?', [id]))[0]; if (!cl) throw bad('عميل غير موجود');
    const inv = await Q('SELECT id,date,number,total amount FROM invoices WHERE client_id=?', [id]); const pay = await Q('SELECT id,date,amount,method FROM payments WHERE client_id=?', [id]);
    const rows = [...inv.map(x => ({ date: x.date, kind: 'invoice', ref: x.number, debit: +x.amount, credit: 0 })), ...pay.map(x => ({ date: x.date, kind: 'payment', ref: 'دفعة ' + (x.method || ''), debit: 0, credit: +x.amount }))].sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
    let bal = 0; rows.forEach(r => { bal = r2(bal + r.debit - r.credit); r.balance = bal; });
    return { client: cl, rows, balance: bal };
  }
  if (kind === 'waste') {
    return Q('SELECT t.number, t.date, c.name client_name, md.name model_name, t.fabric_used_m, t.waste_m, ROUND(100*t.waste_m/t.fabric_used_m,2) waste_pct, t.pieces_cut, t.damaged_pcs, COALESCE((SELECT SUM(qty_defect) FROM prod_logs p WHERE p.cut_id=t.id),0) prod_defects FROM cuts t JOIN clients c ON c.id=t.client_id JOIN models md ON md.id=t.model_id WHERE t.date>=? AND t.date<=? ORDER BY t.date DESC,t.id DESC', [q.from || '2000-01-01', q.to || '2999-12-31']);
  }
  if (kind === 'dashboard') {
    const s = (await Q('SELECT (SELECT COUNT(*) FROM clients WHERE active=1) clients, (SELECT COALESCE(SUM(length_m-used_m),0) FROM rolls) fabric_m, (SELECT COUNT(*) FROM rolls WHERE length_m-used_m>0.004) rolls_left, (SELECT COALESCE(SUM(total),0) FROM invoices) invoiced, (SELECT COALESCE(SUM(amount),0) FROM payments) paid, (SELECT COUNT(*) FROM cuts) cuts'))[0];
    const cuts = await Q('SELECT id FROM cuts'); const pr = await progressOf(C.db(), cuts.map(c => c.id));
    let inprod = 0, ready = 0, open = 0, delivered = 0;
    for (const id of Object.keys(pr)) { const p = pr[id]; inprod += p.stages.reduce((a, x) => a + Math.max(x.wip, 0), 0); ready += p.at_factory; delivered += p.delivered; if (p.net - p.delivered - p.defects > 0) open++; }
    const ub = await Q('SELECT COALESCE(SUM(l.qty),0) qty, COALESCE(SUM(l.qty*md.price),0) value FROM delivery_lines l JOIN cuts t ON t.id=l.cut_id JOIN models md ON md.id=t.model_id WHERE l.invoice_id IS NULL');
    return { ...s, balance: r2(s.invoiced - s.paid), in_production: inprod, ready_to_deliver: ready, delivered, open_orders: open, unbilled_qty: +ub[0].qty, unbilled_value: r2(ub[0].value) };
  }
  throw new HttpError(404, 'تقرير غير موجود');
}

/* ---------- quick search: one fast pass over the screens the user may see ---------- */
async function quickSearch(term, u) {
  const t = String(term || '').trim().slice(0, 60);
  const out = { q: t, groups: [] };
  if (t.length < 2) return out;
  const like = '%' + t.replace(/[%_\\]/g, '') + '%';
  const perm = (p) => u.perms.includes('*') || u.perms.includes(p);
  const P = [like, like, like];
  const jobs = [];
  const add = (idx, label, page, permKey, sql, map) => {
    if (!perm(permKey)) return;
    jobs.push(Q(sql, P).then(rows => ({ idx, label, items: (rows || []).map(r => Object.assign({ page }, map(r))) })).catch(() => null));
  };
  add(1, 'العملاء', 'clients', 'masters',
    'SELECT id,code,name,phone FROM clients WHERE name LIKE ? OR code LIKE ? OR phone LIKE ? ORDER BY name LIMIT 5',
    (r) => ({ t: r.name, sub: [r.code, r.phone].filter(Boolean).join(' · ') }));
  add(2, 'الموديلات', 'models', 'masters',
    'SELECT m.code,m.name,m.price,c.name client_name FROM models m LEFT JOIN clients c ON c.id=m.client_id WHERE m.name LIKE ? OR m.code LIKE ? OR c.name LIKE ? ORDER BY m.code LIMIT 5',
    (r) => ({ t: r.name, sub: [r.code, r.client_name, r.price ? 'سعر ' + r.price : ''].filter(Boolean).join(' · ') }));
  add(3, 'أصناف المخزون', 'inv_items', 'inventory',
    'SELECT code,name,unit FROM inv_items WHERE name LIKE ? OR code LIKE ? OR unit LIKE ? ORDER BY code LIMIT 5',
    (r) => ({ t: r.name, sub: [r.code, r.unit].filter(Boolean).join(' · ') }));
  add(4, 'الموظفون', 'employees', 'hr',
    'SELECT code,name,job FROM employees WHERE name LIKE ? OR code LIKE ? OR job LIKE ? ORDER BY name LIMIT 5',
    (r) => ({ t: r.name, sub: [r.code, r.job].filter(Boolean).join(' · ') }));
  add(5, 'الموردون', 'gl_suppliers', 'accounting',
    'SELECT code,name,phone FROM suppliers WHERE name LIKE ? OR code LIKE ? OR phone LIKE ? ORDER BY name LIMIT 5',
    (r) => ({ t: r.name, sub: [r.code, r.phone].filter(Boolean).join(' · ') }));
  add(6, 'فواتير المبيعات والمشتريات', '', 'invoices',
    'SELECT s.id,s.no,s.date,s.total,s.type,COALESCE(c.name,p.name,\'\') party FROM sales_invoices s LEFT JOIN clients c ON c.id=s.client_id LEFT JOIN suppliers p ON p.id=s.supplier_id WHERE s.no LIKE ? OR c.name LIKE ? OR p.name LIKE ? ORDER BY s.id DESC LIMIT 5',
    (r) => ({ t: r.no + ' · ' + r.party, sub: [r.date, 'إجمالي ' + r.total].filter(Boolean).join(' · '), page: 'sinv_view_' + r.id }));
  add(7, 'أوامر القص', 'orders', 'fabric',
    'SELECT o.code,o.date,o.model_name,c.name client_name FROM cut_orders o LEFT JOIN clients c ON c.id=o.client_id WHERE o.code LIKE ? OR c.name LIKE ? OR o.model_name LIKE ? ORDER BY o.id DESC LIMIT 5',
    (r) => ({ t: r.code, sub: [r.date, r.client_name, r.model_name].filter(Boolean).join(' · ') }));
  add(8, 'المقبوضات', 'payments', 'accounts',
    'SELECT p.date,p.amount,c.name client_name FROM payments p JOIN clients c ON c.id=p.client_id WHERE c.name LIKE ? OR p.notes LIKE ? OR p.method LIKE ? ORDER BY p.id DESC LIMIT 5',
    (r) => ({ t: r.client_name + ' · ' + r.amount, sub: [r.date].filter(Boolean).join('') }));
  add(9, 'المصروفات', 'expenses', 'tools',
    'SELECT date,category,amount FROM expenses WHERE category LIKE ? OR notes LIKE ? OR cut_code LIKE ? ORDER BY id DESC LIMIT 5',
    (r) => ({ t: r.category + ' · ' + r.amount, sub: r.date }));
  const got = (await Promise.all(jobs)).filter(Boolean).sort((a, b) => a.idx - b.idx);
  got.forEach(g => { if (g.items.length) out.groups.push({ label: g.label, items: g.items }); });
  return out;
}

// ---------- router ----------
async function route(req, url, body) {
  const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
  const q = Object.fromEntries(url.searchParams); const m = req.method; const head = parts[0];
  if (head === 'health') return { ok: true, t: Date.now(), v: 95 };
  if (head === 'status') { const [r] = await C.db().query('SELECT COUNT(*) c FROM users'); let lt = null; try { const [t] = await C.db().query("SELECT v FROM settings WHERE k='login_theme'"); lt = t[0] ? t[0].v : null; } catch (e) {} return { setup_needed: r[0].c === 0, login_theme: lt }; }
  if (head === 'setup' && m === 'POST') { await setup(body); return { ok: true }; }
  if (head === 'login' && m === 'POST') return login(body, req.socket.remoteAddress || 'ip');
  if (head === 'device-login' && m === 'POST') return deviceLogin(body, req.socket.remoteAddress || 'ip');
  if (head === 'device-forget' && m === 'POST') return deviceForget(body);
  if (head === 'forgot' && m === 'POST') return forgot(body, req.socket.remoteAddress || 'ip');
  const u = await auth(req);
  const HEAD_SCREEN = { po: 'inventory', clients: 'masters', models: 'masters', model_bom: 'masters', stages: 'masters', employees: 'hr', attendance: 'hr', payroll: 'hr', sinv: 'invoices', store: 'fabric', 'store-transfer': 'fabric', 'store-roll': 'fabric', 'cut-rolls': 'fabric', orders: 'fabric', outs: 'fabric', receipts: 'fabric', rolls: 'fabric', cuts: 'fabric', prod: 'fabric', productivity: 'fabric', quality: 'fabric', sizecolor: 'fabric', deliveries: 'fabric', invoices: 'fabric', unbilled: 'fabric', payments: 'accounts', accounts: 'accounts', 'acct-statement': 'accounts', inv: 'inventory', gl: 'accounting', gl2: 'accounting', expenses: 'tools', profit: 'tools', aging: 'tools', reports: 'tools' };
  autoBackupIfDue(u);
  const screenKey = HEAD_SCREEN[head];
  if (screenKey && !u.perms.includes('*') && !u.perms.includes(screenKey)) throw new HttpError(403, 'لا تملك صلاحية الوصول لهذه الشاشة');
  if (screenKey && !u.perms.includes('*')) { if (m !== 'GET' && u.perms.includes('ro:' + screenKey)) throw new HttpError(403, 'صلاحيتك على هذه الشاشة للعرض فقط'); if (m === 'DELETE' && u.perms.includes('nodel:' + screenKey)) throw new HttpError(403, 'لا تملك صلاحية الحذف في هذه الشاشة'); }
  const id = parts[1] && /^\d+$/.test(parts[1]) ? +parts[1] : null;
  await require('./wb2').lockCheck(head, req, id, body);
  if (head === 'me') return { user: pub(u.raw), settings: await C.getSettings() };
  if (head === 'password' && m === 'POST') {
    if (!C.checkPw(String(body.old || ''), u.raw.pass_hash)) throw bad('كلمة المرور الحالية غير صحيحة');
    if (String(body.password || '').length < 8) throw bad('كلمة المرور 8 أحرف على الأقل');
    await C.db().query('UPDATE users SET pass_hash=? WHERE id=?', [C.hashPw(body.password), u.id]); await C.audit(u, 'password', 'user', u.id); return { ok: true };
  }
  if (head === 'theme' && m === 'PUT') {
    const t = String(body.theme || '');
    if (!THEMES.includes(t)) throw bad('سمة غير معروفة');
    await C.db().query('UPDATE users SET theme=? WHERE id=?', [t, u.id]);
    await C.audit(u, 'theme', 'user', u.id); return { ok: true };
  }
  if (head === 'ui' && m === 'PUT') {
    /* personal layout only (menu order + home shortcuts): cosmetic, so every role may save its own */
    let j;
    try { j = JSON.stringify((body && body.ui) || {}); } catch (e) { throw bad('بيانات غير صالحة'); }
    if (j.length > 4000) throw bad('التخصيص أطول من المسموح');
    await C.db().query('UPDATE users SET ui=? WHERE id=?', [j, u.id]);
    return { ok: true };
  }
  if (head === 'settings') {
    if (m === 'GET') return C.getSettings();
    needAdmin(u);
    for (const k of Object.keys(body)) if (/^[a-z_]{2,40}$/.test(k)) { const lim = k === 'inv_tpls' ? 40000 : (k === 'currencies' || k === 'units_list' ? 4000 : 500); await C.db().query('INSERT INTO settings(k,v) VALUES(?,?) ON DUPLICATE KEY UPDATE v=VALUES(v)', [k, String(body[k] ?? '').slice(0, lim)]); }
    await C.audit(u, 'update', 'settings', 0, Object.keys(body).join(',')); return { ok: true };
  }
  if (head === 'users') {
    needAdmin(u);
    if (m === 'GET') { const us = await Q('SELECT * FROM users ORDER BY id'); return us.map(x => ({ id: x.id, username: x.username, name: x.name, role: x.role, email: x.email || '', active: x.active, created_at: x.created_at, perms: x.role === 'admin' ? ['*'] : screenPerms(x), custom_perms: !!x.perms })); }
    if (m === 'POST') {
      const un = String(body.username || '').trim().toLowerCase();
      if (!/^[a-z0-9_.-]{3,40}$/.test(un)) throw bad('اسم المستخدم غير صحيح');
      if (String(body.password || '').length < 8) throw bad('كلمة المرور 8 أحرف على الأقل');
      const role = ['admin', 'staff', 'viewer'].includes(body.role) ? body.role : 'staff';
      const pa = Array.isArray(body.perms) ? JSON.stringify(body.perms.filter(permTok)) : null;
      const em = cleanEmail(body.email);
      const [r] = await C.db().query('INSERT INTO users(username,name,pass_hash,role,perms,email) VALUES(?,?,?,?,?,?)', [un, str(body.name, 120) || un, C.hashPw(body.password), role, pa, em]);
      await C.audit(u, 'create', 'user', r.insertId, un); return { id: r.insertId };
    }
    if (m === 'PUT' && id) {
      const f = [], p = [];
      if (body.name !== undefined) { f.push('name=?'); p.push(str(body.name, 120)); }
      if (body.email !== undefined) { f.push('email=?'); p.push(cleanEmail(body.email)); }
      if (body.role !== undefined) { if (!['admin', 'staff', 'viewer'].includes(body.role)) throw bad('دور غير صحيح'); if (id === u.id && body.role !== 'admin') throw bad('لا يمكنك تغيير دور حسابك'); f.push('role=?'); p.push(body.role); }
      if (body.perms !== undefined) { if (id === u.id) throw bad('لا يمكنك تغيير صلاحيات حسابك'); p.push(body.perms === null ? null : JSON.stringify((Array.isArray(body.perms) ? body.perms : []).filter(permTok))); f.push('perms=?'); }
      if (body.active !== undefined) { if (id === u.id && !+body.active) throw bad('لا يمكنك إيقاف حسابك'); f.push('active=?'); p.push(+body.active ? 1 : 0); }
      if (body.password) { if (String(body.password).length < 8) throw bad('كلمة المرور 8 أحرف على الأقل'); f.push('pass_hash=?'); p.push(C.hashPw(body.password)); }
      if (f.length) await C.db().query('UPDATE users SET ' + f.join(',') + ' WHERE id=?', [...p, id]);
      await C.audit(u, 'update', 'user', id); return { ok: true };
    }
    if (m === 'DELETE' && id) { if (id === u.id) throw bad('لا يمكنك حذف حسابك'); await C.db().query('DELETE FROM users WHERE id=?', [id]); await C.audit(u, 'delete', 'user', id); return { ok: true }; }
  }
  if (head === 'audit') {
    needAdmin(u);
    const w = [], pr = [];
    if (q.user) { w.push('username=?'); pr.push(String(q.user).slice(0, 60)); }
    if (q.action) { w.push('action=?'); pr.push(String(q.action).slice(0, 20)); }
    if (q.entity) { w.push('entity=?'); pr.push(String(q.entity).slice(0, 40)); }
    if (q.from && /^\d{4}-\d{2}-\d{2}$/.test(q.from)) { w.push('ts>=?'); pr.push(q.from + ' 00:00:00'); }
    if (q.to && /^\d{4}-\d{2}-\d{2}$/.test(q.to)) { w.push('ts<=?'); pr.push(q.to + ' 23:59:59'); }
    if (q.q) { w.push('(detail LIKE ? OR entity LIKE ? OR username LIKE ?)'); const k = '%' + String(q.q).slice(0, 60) + '%'; pr.push(k, k, k); }
    const rows = await Q('SELECT * FROM audit_log' + (w.length ? ' WHERE ' + w.join(' AND ') : '') + ' ORDER BY id DESC LIMIT 2000', pr);
    if (q.facets) { const f = {}; for (const c of ['username', 'action', 'entity']) f[c] = (await Q('SELECT DISTINCT ' + c + ' v FROM audit_log ORDER BY v LIMIT 200')).map(x => x.v).filter(Boolean); return { rows, facets: f }; }
    return rows;
  }
  if (head === 'admin-reset' && m === 'POST') {
    needAdmin(u);
    if (String(body.confirm || '') !== 'RESET') throw bad('للتأكيد اكتب RESET بالحروف اللاتينية');
    const WIPE = ['accruals','asset_dep','attendance','audit_log','bank_recs','clients','cut_layers','cut_orders','cut_sizes','cuts','deliveries','delivery_lines','employees','expenses','fixed_assets','gl_entries','gl_lines','inv_items','inv_moves','invoice_lines','invoices','models','outs','payments','payroll_accruals','payroll_inputs','prepaid_amort','prepaids','prod_logs','receipts','rolls','sales_invoice_lines','sales_invoices','seq','store_items','store_transfers','suppliers','vat_docs','vat_settlements'];
    await C.db().query('SET FOREIGN_KEY_CHECKS=0');
    for (const t of WIPE) await C.db().query('TRUNCATE TABLE `' + t + '`');
    await C.db().query("DELETE FROM users WHERE role<>'admin'");
    await C.db().query('SET FOREIGN_KEY_CHECKS=1');
    await C.audit(u, 'reset', 'system', 0, 'factory reset to zero (backup downloaded by user first)');
    return { ok: true };
  }
  { const w = await WB.wbApi(head, req, u, id, body, q, parts); if (w !== undefined) return w; }
  if (SIMPLE[head]) return simple(req, u, head, id, body, q);
  if (head === 'receipts') return receiptsApi(req, u, id, body);
  if (head === 'rolls') return rollsApi(q);
  if (head === 'cuts') return cutsApi(req, u, id, body);
  if (head === 'attach') return attachApi(req, u, id, body, q);
  if (head === 'backups') return backupsApi(req, u, id, body, parts);
  if (head === 'po') return poApi(req, u, id, body, q, parts);
  if (head === 'productivity') return productivity(q);
  if (head === 'quality') return quality(q);
  if (head === 'sizecolor') return sizecolor(q);
  if (head === 'prod') return prodApi(req, u, id, body, q);
  if (head === 'deliveries') return deliveriesApi(req, u, id, body);
  if (head === 'invoices') return invoicesApi(req, u, id, body);
  if (head === 'unbilled') return unbilled(+q.client_id);
  if (head === 'reports') return reports(parts[1], q);
  if (head === 'search' && m === 'GET') return quickSearch(String(q.q || ''), u);
  throw new HttpError(404, 'مسار غير موجود');
}

const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'Authorization,Content-Type', 'Access-Control-Allow-Methods': 'GET,POST,PUT,DELETE,OPTIONS', 'Access-Control-Max-Age': '86400' };
let ready = false, startErr = null;
const server = http.createServer(async (req, res) => {
  const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8', ...CORS }); res.end(JSON.stringify(obj)); };
  if (req.method === 'OPTIONS') { res.writeHead(204, CORS); return res.end(); }
  const url = new URL(req.url, 'http://x');
  if (url.pathname === '/' || url.pathname === '/api/health') return send(200, { ok: true, ready, v: 95, error: startErr ? String(startErr.message || startErr) : undefined });
  if (!ready) return send(503, { error: startErr ? 'تعذر الاتصال بقاعدة البيانات' : 'الخادم يبدأ التشغيل، حاول بعد لحظات' });
  let raw = '';
  req.on('data', (c) => { raw += c; if (raw.length > 2e6) req.destroy(); });
  req.on('end', async () => {
    try {
      let body = {};
      if (raw) { try { body = JSON.parse(raw); } catch (e) { throw bad('بيانات غير صالحة'); } }
      const out = await route(req, url, body);
      send(200, out === undefined ? { ok: true } : out);
    } catch (e) {
      if (e instanceof HttpError) return send(e.code, { error: e.message });
      if (e && e.code === 'ER_DUP_ENTRY') return send(400, { error: 'قيمة مكررة: يوجد سجل بنفس الكود أو الاسم' });
      if (e && e.code === 'ER_DATA_TOO_LONG') return send(400, { error: 'قيمة أطول من المسموح في أحد الحقول' });
      if (e && (e.code === 'ER_TRUNCATED_WRONG_VALUE' || e.code === 'ER_TRUNCATED_WRONG_VALUE_FOR_FIELD' || e.code === 'ER_WARN_DATA_OUT_OF_RANGE' || e.code === 'ER_WRONG_VALUE_FOR_TYPE')) return send(400, { error: 'قيمة غير صالحة في أحد الحقول' });
      console.error(e);
      send(500, { error: 'خطأ في الخادم' });
    }
  });
});
server.listen(process.env.PORT || 8080, () => console.log('listening'));
C.initDb().then(async (n) => {
  try { await C.db().query('ALTER TABLE users ADD COLUMN theme VARCHAR(40) NULL'); }
  catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await C.db().query('ALTER TABLE users ADD COLUMN email VARCHAR(160) NULL'); }
  catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await C.db().query('ALTER TABLE users ADD COLUMN perms TEXT NULL'); }
  catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  try { await C.db().query('ALTER TABLE users ADD COLUMN ui TEXT NULL'); }
  catch (e) { if (e.code !== 'ER_DUP_FIELDNAME') throw e; }
  await WB.migrate(C.db()); ready = true; console.log('db ready', n);
}).catch((e) => { startErr = e; console.error('db init failed', e.message); });
