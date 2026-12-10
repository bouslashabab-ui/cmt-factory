'use strict';
/* Big calendar on the home screen (bottom): today's date, weekday, the whole month
   with the other days visible, and both the Gregorian and the Hijri dates. */
(function () {
  const orig = MZ.pages.home;
  const AR_M = ['يناير', 'فبراير', 'مارس', 'أبريل', 'مايو', 'يونيو', 'يوليو', 'أغسطس', 'سبتمبر', 'أكتوبر', 'نوفمبر', 'ديسمبر'];
  const EN_M = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const AR_W = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
  const EN_W = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  /* week starts on Saturday in Egypt: السبت … الجمعة */
  const WEEK = [6, 0, 1, 2, 3, 4, 5];
  const isEN = () => !!(window.I18N && I18N.lang === 'en');
  const TZ = 'Africa/Cairo';
  const AR_D = '٠١٢٣٤٥٦٧٨٩';
  const latn = (s) => String(s == null ? '' : s).replace(/[٠-٩]/g, c => String(AR_D.indexOf(c)));

  function parts(d, opts) {
    try {
      const f = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura', Object.assign({ timeZone: TZ }, opts));
      const o = {};
      f.formatToParts(d).forEach(p => { if (p.type !== 'literal') o[p.type] = p.value; });
      return o;
    } catch (e) { return {}; }
  }
  const hijriDay = (d) => latn(parts(d, { day: 'numeric' }).day || '');
  function hijriFull(d) {
    const o = parts(d, { day: 'numeric', month: 'long', year: 'numeric' });
    if (!o.day) return '';
    return latn(o.day) + ' ' + (o.month || '') + ' ' + latn(o.year || '') + (isEN() ? ' AH' : ' هـ');
  }
  const hijriLong = (d) => hijriFull(d);
  function gregLong(d) {
    try { return new Intl.DateTimeFormat(isEN() ? 'en-GB' : 'ar-EG-u-nu-latn', { timeZone: TZ, day: 'numeric', month: 'long', year: 'numeric' }).format(d); } catch (e) { return ''; }
  }
  /* length of the Hijri month that contains d: walk to its 1st, then to the next 1st */
  function hijriMonthDays(d) {
    const dayNum = (x) => parseInt(hijriDay(x), 10) || 0;
    let x = new Date(d.getTime()), back = 0;
    while (back < 40 && dayNum(x) !== 1) { x = new Date(x.getTime() - 86400000); back++; }
    let n = 1;
    let y = new Date(x.getTime());
    while (n < 40) { y = new Date(y.getTime() + 86400000); n++; if (dayNum(y) === 1) break; }
    return n - 1;
  }
  const ymd = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const todayKey = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ });

  function build() {
    const now = new Date();
    const view = { y: now.getFullYear(), m: now.getMonth() };
    const wrap = h('div', { class: 'panel cal-panel' });
    const head = h('div', { class: 'ph' }, '📅 التقويم');
    const body = h('div', { class: 'pb' });

    function render() {
      body.innerHTML = '';
      const t = new Date();
      const todayNum = t.getDate(), todayM = t.getMonth(), todayY = t.getFullYear();
      const hj = parts(t, { day: 'numeric', month: 'long', year: 'numeric' });
      const hjNum = parseInt(hijriDay(t), 10) || 0;
      const hmDays = hjNum ? hijriMonthDays(t) : 0;

      /* ---- big header: weekday + both dates ---- */
      const top = h('div', { class: 'cal-top' },
        h('div', { class: 'cal-hero' },
          h('div', { class: 'cal-hero-day' }, String(todayNum)),
          h('div', { class: 'cal-hero-tx' },
            h('div', { class: 'cal-hero-w' }, (isEN() ? EN_W[t.getDay()] : AR_W[t.getDay()])),
            h('div', { class: 'cal-hero-g' }, gregLong(t)),
            h('div', { class: 'cal-hero-h' }, hijriLong(t)),
            h('div', { class: 'cal-hero-n' }, (isEN() ? 'Hijri day ' : 'اليوم الهجري ') + hjNum + (hmDays ? (isEN() ? ' of ' + hmDays : ' من ' + hmDays) : '')))),
        h('div', { class: 'cal-nav' },
          h('button', { class: 'btn sm', type: 'button', title: 'الشهر السابق', onclick: () => { view.m--; if (view.m < 0) { view.m = 11; view.y--; } render(); } }, '‹'),
          h('div', { class: 'cal-mlabel' },
            h('b', null, (isEN() ? EN_M[view.m] : AR_M[view.m]) + ' ' + view.y),
            h('small', null, (view.y === todayY && view.m === todayM) ? (isEN() ? 'this month' : 'الشهر الحالي') : '')),
          h('button', { class: 'btn sm', type: 'button', title: 'الشهر التالي', onclick: () => { view.m++; if (view.m > 11) { view.m = 0; view.y++; } render(); } }, '›'),
          h('button', { class: 'btn sm', type: 'button', onclick: () => { view.y = todayY; view.m = todayM; render(); } }, isEN() ? 'Today' : 'اليوم')));
      body.append(top);

      /* ---- month grid ---- */
      const first = new Date(view.y, view.m, 1);
      const startOff = WEEK.indexOf(first.getDay());
      const start = new Date(view.y, view.m, 1 - startOff);
      const cells = [];
      for (let i = 0; i < 42; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        const other = d.getMonth() !== view.m;
        const isToday = d.getDate() === todayNum && d.getMonth() === todayM && d.getFullYear() === todayY;
        const wd = d.getDay();
        const fri = wd === 5;
        cells.push(h('div', { class: 'cal-d' + (other ? ' other' : '') + (isToday ? ' today' : '') + (fri ? ' fri' : ''), title: gregLong(d) + ' — ' + hijriLong(d) },
          h('b', null, String(d.getDate())),
          h('small', null, hijriDay(d))));
      }
      const grid = h('div', { class: 'cal-grid' },
        WEEK.map(i => h('div', { class: 'cal-wd' + (i === 5 ? ' fri' : '') }, isEN() ? EN_W[i] : AR_W[i])),
        cells);
      body.append(grid);
      body.append(h('div', { class: 'cal-foot' },
        h('span', null, isEN() ? 'Big number = Gregorian day, small number = Hijri day' : 'الرقم الكبير ميلادي والصغير هجري'),
        h('span', null, (isEN() ? 'Hijri month: ' : 'الشهر الهجري: ') + (hj.month || '') + ' ' + (hj.year || ''))));
    }
    render();
    wrap.append(head, body);
    /* refresh the calendar after midnight */
    const tick = setInterval(() => {
      if (!wrap.isConnected) { clearInterval(tick); return; }
      if (wrap._day !== todayKey()) { wrap._day = todayKey(); render(); }
    }, 60000);
    wrap._day = todayKey();
    return wrap;
  }

  MZ.pages.home = async () => {
    const root = await orig();
    try { root.append(build()); } catch (e) { /* never break the home screen */ }
    return root;
  };
})();
