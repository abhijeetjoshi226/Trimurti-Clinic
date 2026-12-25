/* Trimurti Clinic – shared data layer (talks to the clinic API) + UI helpers */
(function (w) {
  const API_BASE = (w.TC_API || '').replace(/\/$/, '');
  const TOK = 'tc_token', USR = 'tc_user', CACHE = 'tc_state_cache';
  const get = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} };
  const pad = (n, l = 3) => String(n).padStart(l, '0');
  if (w.Capacitor && w.Capacitor.isNativePlatform && w.Capacitor.isNativePlatform()) document.documentElement.classList.add('native');

  /* ---------- session + role guard ---------- */
  const HOME = { patient: 'patient-home.html', reception: 'reception.html', doctor: 'doctor-queue.html' };
  const PAGE_ROLE = { 'patient-home.html': 'patient', 'patient-book.html': 'patient', 'patient-status.html': 'patient', 'patient-family.html': 'patient',
    'reception.html': 'reception', 'doctor-setup.html': 'doctor', 'doctor-queue.html': 'doctor', 'doctor-staff.html': 'doctor' };
  const page = (location.pathname.split('/').pop() || 'index.html');
  const user = () => { try { return JSON.parse(get(USR)); } catch (e) { return null; } };
  const go = p => location.replace(p);
  if (PAGE_ROLE[page]) {
    const u = user();
    if (!get(TOK) || !u) go('login.html');
    else if (u.role !== PAGE_ROLE[page]) go(HOME[u.role]);
  }

  const DEMO = () => get('tc_demo') === '1' && !!w.TC_DEMO;   // test mode: sample data on this phone only
  async function req(path, method = 'GET', body) {
    if (DEMO()) return w.TC_DEMO.handle(user() || {}, path, method, body);
    let r;
    try {
      r = await fetch(API_BASE + path, { method, headers: { 'Content-Type': 'application/json', ...(get(TOK) ? { Authorization: 'Bearer ' + get(TOK) } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body) });
    } catch (e) { return { err: 'No internet connection. Please check and try again.' }; }
    const j = await r.json().catch(() => ({}));
    if (r.status === 401 && PAGE_ROLE[page]) { logout(); return { err: j.err || 'Please log in again.' }; }
    if (!r.ok) return { err: j.err || 'Something went wrong. Please try again.' };
    return j;
  }
  function saveSession(j) { set(TOK, j.token); set(USR, JSON.stringify(j.user)); set(CACHE, null); }
  function logout() { set('tc_demo', null); set(TOK, null); set(USR, null); set(CACHE, null); go('login.html'); }

  /* ---------- state cache (pages render synchronously from it) ---------- */
  const EMPTY = { date: '', nextToken: 1, me: null, mine: [], members: [], slots: [], clinic: { open: false, start: '09:00', end: '13:00', slotMin: 30, capacity: 0, online: 0, avg: 10 }, appts: [], loading: true };
  let state = (() => { try { const c = JSON.parse(get(CACHE)); return c ? { ...EMPTY, ...c, clinic: { ...EMPTY.clinic, ...(c.clinic || {}) }, loading: false } : EMPTY; } catch (e) { return EMPTY; } })();
  const subs = [];
  const notify = () => subs.forEach(f => { const e = document.activeElement; if (e && /INPUT|SELECT|TEXTAREA/.test(e.tagName)) return; f(); });
  async function refresh(force) {
    if (!get(TOK)) return;
    const j = await req('/state');
    if (j.err) return;
    const before = JSON.stringify(state); j.clinic = { ...EMPTY.clinic, ...(j.clinic || {}) }; j.slots = j.slots || []; j.members = j.members || []; j.mine = j.mine || (j.me ? [j.me] : []); state = j; set(CACHE, JSON.stringify(j));
    if (force || before !== JSON.stringify(j)) notify();
    if (w.TRIP && (user() || {}).role === 'patient') w.TRIP.sync(j);   // keep leave-home reminders in step with the queue
  }
  // After a change, reload the state so every screen shows the latest data.
  const act = async (path, method, body) => { const r = await req(path, method || 'POST', body); if (!r.err) await refresh(true); return r; };

  const load = () => state;
  const live = s => s.appts.filter(a => a.status !== 'cancelled');
  const queue = s => s.appts.filter(a => a.status === 'arrived')
    .sort((a, b) => (b.priority - a.priority) || (a.token - b.token));
  const current = s => s.appts.find(a => a.status === 'in');
  const onlineUsed = s => live(s).filter(a => a.mode === 'online').length;
  const stats = s => {
    const l = live(s);
    return { total: l.length, online: onlineUsed(s), booked: l.filter(a => a.status === 'booked').length,
      waiting: l.filter(a => a.status === 'arrived').length, done: l.filter(a => a.status === 'done').length };
  };
  const find = (s, id) => id ? s.appts.find(a => a.id === id) : undefined;
  const mine = s => s.appts.filter(a => a.mine && a.status !== 'cancelled');
  const slotsLeft = s => (s.slots || []).filter(x => !x.past).reduce((n, x) => n + Math.max(0, x.cap - x.used), 0);

  const API = {
    load, refresh, queue, current, stats, find, live, user, logout, HOME, mine, slotsLeft,
    me: () => state.me,
    onChange(cb) {
      subs.push(cb);
      if (subs.length === 1 && get(TOK)) {
        refresh(true);
        setInterval(() => { if (!document.hidden) refresh(); }, 5000);   // live queue updates
        document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
      }
    },
    isDemo: DEMO,
    mapUrl(l) { return l ? 'https://www.google.com/maps/dir/?api=1&destination=' + l.lat + ',' + l.lng : ''; },
    demo(role) { set('tc_demo', '1'); saveSession({ token: 'demo', user: w.TC_DEMO.USERS[role] }); go(HOME[role]); },
    async login(phone, password) { const j = await req('/auth/login', 'POST', { phone, password }); if (!j.err) saveSession(j); return j; },
    authOptions: () => DEMO() ? Promise.resolve({ otp: false }) : req('/auth/options'),
    otpSend: phone => req('/auth/otp/send', 'POST', { phone }),
    async otpVerify(phone, code, name) { const j = await req('/auth/otp/verify', 'POST', { phone, code, name }); if (j.token) saveSession(j); return j; },
    privacyUrl: () => (w.TC_API || '') + '/privacy',
    async deleteAccount() { if (DEMO()) { logout(); return { ok: true }; } const j = await req('/me/delete', 'POST'); if (!j.err) logout(); return j; },
    async register(name, phone, password) { const j = await req('/auth/register', 'POST', { name, phone, password }); if (!j.err) saveSession(j); return j; },
    book: d => act('/appointments', 'POST', d),
    addMember: d => act('/members', 'POST', d),
    saveMember: (id, d) => act('/members/' + id, 'PUT', d),
    removeMember: id => act('/members/' + id + '/remove'),
    addWalkin: d => act('/appointments/walkin', 'POST', d),
    checkIn: async id => { const r = await act('/appointments/' + encodeURIComponent(id) + '/checkin'); return r.ok || r; },
    togglePriority: id => act('/appointments/' + encodeURIComponent(id) + '/priority'),
    cancel: id => act('/appointments/' + encodeURIComponent(id) + '/cancel'),
    callNext: () => act('/queue/next'),
    saveClinic: c => act('/clinic', 'PUT', c),
    saveClinicLocation: p => act('/clinic/location', 'PUT', p),
    // Current position of this phone: { lat, lng } or { err }.
    async position() {
      const G = w.Capacitor && w.Capacitor.isNativePlatform && w.Capacitor.isNativePlatform() && w.Capacitor.Plugins && w.Capacitor.Plugins.Geolocation;
      const fail = 'Could not get your location. Please turn on location and allow it for this app.';
      try {
        if (G) {
          const perm = await G.requestPermissions().catch(() => null);
          if (perm && perm.location === 'denied' && perm.coarseLocation === 'denied') return { err: fail };
          const p = await G.getCurrentPosition({ enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 });
          return { lat: p.coords.latitude, lng: p.coords.longitude };
        }
        if (!navigator.geolocation) return { err: fail };
        return await new Promise(ok => navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lng: p.coords.longitude }), () => ok({ err: fail }), { enableHighAccuracy: true, timeout: 20000, maximumAge: 60000 }));
      } catch (e) { return { err: fail }; }
    },
    staff: () => req('/staff'),
    addStaff: d => req('/staff', 'POST', d),
    toggleStaff: id => req('/staff/' + id + '/active', 'POST'),
    changePassword: (old, password) => req('/me/password', 'POST', { old, password })
  };

  /* ---------- UI helpers ---------- */
  const P = {
    home: '<path d="M3 11l9-8 9 8"/><path d="M5 10v10h14V10"/>', plus: '<path d="M12 5v14M5 12h14"/>',
    ticket: '<path d="M3 9a2 2 0 0 0 0 6v3h18v-3a2 2 0 0 0 0-6V6H3z"/><path d="M13 6v12" stroke-dasharray="2 2"/>',
    list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
    settings: '<path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/>',
    users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c0-3.6 2.9-6 6.5-6s6.5 2.4 6.5 6"/><path d="M16 4.5a3.5 3.5 0 0 1 0 7M18 14.5c2.2.7 3.5 2.6 3.5 5.5"/>',
    logout: '<path d="M9 4H5v16h4M16 8l4 4-4 4M20 12H9"/>',
    star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
    check: '<path d="M5 12l5 5 9-10"/>', clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/>',
    heart: '<path d="M12 21s-8-5.2-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 10c0 5.8-8 11-8 11z"/>',
    search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>', arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 8h.01M11 12h1v5h1"/>', cal: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>'
  };
  const icon = (n, sz = 22) => `<svg viewBox="0 0 24 24" width="${sz}" height="${sz}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${P[n]}</svg>`;
  const esc = t => String(t == null ? '' : t).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const fmtTime = t => { if (!t) return '–'; const [h, m] = t.split(':').map(Number); return ((h % 12) || 12) + ':' + pad(m, 2) + ' ' + (h < 12 ? 'AM' : 'PM'); };
  const addMin = (t, n) => { const [h, m] = t.split(':').map(Number), x = h * 60 + m + n; return pad(Math.floor(x / 60) % 24, 2) + ':' + pad(x % 60, 2); };
  const slotLabel = (t, n = 30) => t ? fmtTime(t) + ' – ' + fmtTime(addMin(t, n)) : '';
  // Health notes as small badges (staff screens and the Family page).
  const healthBadges = h => !h ? '' : [
    h.allergies && `<span class="badge red">Allergy: ${esc(h.allergies)}</span>`,
    h.bp && '<span class="badge amber">BP</span>', h.sugar && '<span class="badge amber">Sugar</span>',
    h.surgery && `<span class="badge red">Surgery: ${esc(h.surgery)}</span>`,
    h.notes && `<span class="badge">${esc(h.notes)}</span>`].filter(Boolean).join('');
  const GENDER = { male: 'Male', female: 'Female', other: 'Other' };
  const fmtDate = () => new Date().toLocaleDateString((w.I18N && I18N.locale()) || 'en-IN', { weekday: 'long', day: 'numeric', month: 'short' });
  const TABS = {
    patient: [['patient-home.html', 'home', 'Home'], ['patient-book.html', 'plus', 'Book'], ['patient-status.html', 'ticket', 'My Token'], ['patient-family.html', 'users', 'Family'], ['#account', 'user', 'Account']],
    reception: [['reception.html', 'list', 'Appointments'], ['#account', 'user', 'Account']],
    doctor: [['doctor-queue.html', 'users', 'Queue'], ['doctor-setup.html', 'settings', 'Day Setup'], ['doctor-staff.html', 'heart', 'Staff'], ['#account', 'user', 'Account']]
  };
  function shell(role, active, header, body, extra) {
    const tabs = role ? `<nav class="tabbar">${TABS[role].map(t => `<a class="tab ${t[0] === active ? 'on' : ''}" href="${t[0]}">${icon(t[1])}${t[2]}</a>`).join('')}</nav>` : '';
    const flag = DEMO() ? '<div class="demo-flag">Test mode · sample data</div>' : '';
    return `<div class="sb"><span>9:41</span><span>●●● &nbsp;100%</span></div>${flag}${header}<main class="scroll">${body}</main>${tabs}${extra || ''}`;
  }
  // Account sheet: who is logged in, language choice, log out.
  function accountSheet() {
    const u = user() || {}, I = w.I18N, cur = I ? I.lang() : 'en';
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet"><h3>${esc(u.name || '')}</h3><p style="color:var(--mut);font-size:13px;margin:-8px 0 14px">${esc(u.phone || '')}</p>
      <div class="field" style="margin-bottom:8px"><label>Language</label></div>
      <div class="seg" style="margin-bottom:16px">${(I ? I.LANGS : [['en', 'English']]).map(l => `<button data-l="${l[0]}" class="${l[0] === cur ? 'on' : ''}">${l[1]}</button>`).join('')}</div>
      <button class="btn danger" id="lo">${icon('logout', 20)} Log out</button>
      <div style="display:flex;justify-content:space-between;gap:10px;margin-top:14px;font-size:13px;font-weight:700">
        <a href="${(w.TC_API || '') + '/privacy'}" style="color:var(--p)">Privacy policy</a>
        ${u.role === 'patient' ? '<a href="#" id="del" style="color:var(--red,#d33)">Delete my account</a>' : ''}</div></div>`;
    document.querySelector('.app').appendChild(bg);
    bg.onclick = e => { if (e.target === bg) bg.remove(); };
    bg.querySelectorAll('[data-l]').forEach(b => b.onclick = () => I && I.setLang(b.dataset.l));
    const del = bg.querySelector('#del');
    if (del) del.onclick = async e => {
      e.preventDefault();
      const T = x => I ? I.t(x) : x;
      if (!confirm(T('Delete your account? Your family list and open bookings will be removed. This cannot be undone.'))) return;
      const r = await TC.deleteAccount(); if (r && r.err) alert(T(r.err));
    };
    bg.querySelector('#lo').onclick = () => { if (confirm(I ? I.t('Log out of Trimurti Clinic?') : 'Log out of Trimurti Clinic?')) logout(); };
  }
  function toast(msg) {
    const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg;
    document.querySelector('.app').appendChild(t); setTimeout(() => t.remove(), 1800);
  }
  function prioritySheet(done) {
    const bg = document.createElement('div'); bg.className = 'sheet-bg';
    bg.innerHTML = `<div class="sheet"><h3>★ Add priority patient</h3><p style="color:var(--mut);font-size:12.5px;margin:-8px 0 12px">Goes to the front of the queue and gets the next token.</p><div class="banner err" id="pe" style="display:none"></div>
      <div class="field"><label>Name</label><input id="pn" placeholder="Patient name"></div><div class="field"><label>Mobile (optional)</label><input id="pp" inputmode="tel"></div>
      <div class="field"><label>Reason</label><input id="pr" value="Priority visit"></div><button class="btn" id="ps">Add as first patient</button></div>`;
    document.querySelector('.app').appendChild(bg);
    bg.onclick = e => { if (e.target === bg) bg.remove(); };
    bg.querySelector('#ps').onclick = async e => {
      const n = bg.querySelector('#pn').value.trim(), pe = bg.querySelector('#pe');
      if (!n) { pe.style.display = 'flex'; pe.textContent = 'Enter the patient name.'; return; }
      e.target.disabled = true;
      const r = await API.addWalkin({ name: n, phone: bg.querySelector('#pp').value, age: '', reason: bg.querySelector('#pr').value || 'Priority visit', priority: true });
      e.target.disabled = false;
      if (r.err) { pe.style.display = 'flex'; pe.textContent = r.err; return; }
      bg.remove(); done(r.ok);
    };
  }
  // Pages re-render by replacing their HTML; keep the list where the user had scrolled it.
  let keepTop = 0;
  document.addEventListener('scroll', e => { if (e.target.classList && e.target.classList.contains('scroll')) keepTop = e.target.scrollTop; }, true);
  new MutationObserver(() => { const m = document.querySelector('.app > .scroll'); if (m && !m.dataset.kept) { m.dataset.kept = '1'; m.scrollTop = keepTop; } })
    .observe(document.documentElement, { childList: true, subtree: true });
  if (w.top !== w) document.documentElement.classList.add('framed');
  document.addEventListener('click', e => {
    const a = e.target.closest && e.target.closest('a[href="#account"]');
    if (a) { e.preventDefault(); accountSheet(); }
  });
  w.TC = Object.assign(API, { icon, esc, fmtTime, fmtDate, slotLabel, healthBadges, GENDER, shell, toast, prioritySheet });
})(window);
