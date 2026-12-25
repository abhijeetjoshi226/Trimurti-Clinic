/* Trimurti Clinic – test/demo mode.
   The "Test the app" buttons on the login screen use this instead of the real server:
   sample patients live only on this phone, no login or password is involved, and
   nothing reaches the clinic database. Leaving (Log out) wipes the sample data. */
(function (w) {
  const KEY = 'tc_demo_state';
  const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kolkata' }).format(new Date());
  const nowMin = () => { const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).split(':').map(Number); return h * 60 + m; };
  const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const hhmm = n => String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0');
  const pad = (n, l = 3) => String(n).padStart(l, '0');
  const mobile = p => { let d = String(p || '').replace(/\D/g, ''); if (d.length === 12 && d.startsWith('91')) d = d.slice(2); if (d.length === 11 && d.startsWith('0')) d = d.slice(1); return /^[6-9]\d{9}$/.test(d) ? d : ''; };
  const USERS = {
    patient: { id: 9001, name: 'Aarav Deshmukh', phone: '9822011003', role: 'patient' },
    reception: { id: 9002, name: 'Demo Reception', phone: '9822011100', role: 'reception' },
    doctor: { id: 9003, name: 'Demo Doctor', phone: '9822011200', role: 'doctor' }
  };
  const H = (o = {}) => ({ gender: '', allergies: '', bp: false, sugar: false, surgery: '', notes: '', ...o });
  function seed() {
    const d = today(), c = d.slice(2).replace(/-/g, '');
    // The sample clinic runs from now for 4 hours so there are always open slots to try.
    const start = Math.floor(nowMin() / 30) * 30, end = Math.min(start + 240, 23 * 60 + 59);
    const nSlots = Math.max(1, Math.ceil((end - start) / 30)), S = i => hhmm(start + Math.min(i, nSlots - 1) * 30);
    const members = [
      { id: 1, name: 'Aarav Deshmukh', age: 34, ...H({ gender: 'male' }) },
      { id: 2, name: 'Priya Deshmukh', age: 31, ...H({ gender: 'female', allergies: 'Penicillin' }) },
      { id: 3, name: 'Ishaan Deshmukh', age: 6, ...H({ gender: 'male', notes: 'Asthma' }) }
    ];
    const mk = (n, name, phone, age, reason, mode, status, token, slot, health, user_id, member_id) =>
      ({ id: 'TC-' + c + '-' + pad(n), name, phone, age: String(age), reason, mode, status, token, priority: false, slot, health: health || null, user_id: user_id || null, member_id: member_id || null });
    return {
      date: d, nextSeq: 6, nextToken: 4, nextMember: 4, members,
      clinic: { open: true, start: hhmm(start), end: hhmm(end), slotMin: 30, capacity: 60, online: 40 },
      appts: [
        mk(1, 'Ramesh Kulkarni', '9822011001', 54, 'Fever & cold', 'online', 'in', 1, S(0), H({ gender: 'male', bp: true, sugar: true })),
        mk(2, 'Sunita Patil', '9822011002', 38, 'Stomach pain', 'online', 'arrived', 2, S(0), H({ gender: 'female', surgery: 'Appendix, Oct 2026' })),
        mk(3, 'Ishaan Deshmukh', '9822011003', 6, 'General check-up', 'online', 'booked', null, S(1), members[2], 9001, 3),
        mk(4, 'Meera Joshi', '9822011004', 67, 'BP / Sugar', 'online', 'booked', null, S(2), H({ gender: 'female', bp: true })),
        mk(5, 'Vijay More', '9822011005', 45, 'Walk-in visit', 'walkin', 'arrived', 3, null, null)
      ],
      staff: [{ ...USERS.doctor, active: true }, { ...USERS.reception, active: true }]
    };
  }
  const load = () => { let s; try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) {} if (!s || s.date !== today() || !s.members) { s = seed(); save(s); } return s; };
  const save = s => localStorage.setItem(KEY, JSON.stringify(s));
  const out = (a, me) => ({ ...a, mine: a.user_id === me.id });
  const live = s => s.appts.filter(a => a.status !== 'cancelled');
  const find = (s, id) => s.appts.find(a => a.id === id);
  const clinicOut = c => { const st = toMin(c.start), en = Math.max(toMin(c.end), st + 30); return { ...c, end: hhmm(en), avg: Math.max(1, Math.floor((en - st) / Math.max(1, c.capacity))) }; };
  function slots(s) {
    const c = clinicOut(s.clinic), st = toMin(c.start), en = toMin(c.end), now = nowMin(), t = [];
    for (let x = st; x < en; x += 30) t.push(x);
    const per = t.length ? Math.ceil(c.online / t.length) : 0;
    return t.map(x => ({ t: hhmm(x), cap: per, past: x + 30 <= now, used: live(s).filter(a => a.mode === 'online' && a.slot === hhmm(x)).length }));
  }
  function memberIn(b) {
    const age = Number(b.age);
    if (!String(b.name || '').trim()) return "Enter the member's name.";
    if (String(b.age ?? '').trim() === '' || !Number.isInteger(age) || age < 0 || age > 120) return 'Enter a valid age (0 to 120).';
    return { name: String(b.name).trim(), age, ...H({ gender: ['male', 'female', 'other'].includes(b.gender) ? b.gender : '', allergies: (b.allergies || '').trim(), bp: !!b.bp, sugar: !!b.sugar, surgery: (b.surgery || '').trim(), notes: (b.notes || '').trim() }) };
  }

  // Same answers as the real API, for the signed-in demo role.
  function handle(me, path, method, b) {
    const s = load(); b = b || {};
    const staff = me.role !== 'patient', doctor = me.role === 'doctor';
    const no = () => ({ err: "You don't have access to this." });
    let m;
    if (path === '/state') {
      let appts = s.appts.map(a => out(a, me));
      if (!staff) appts = appts.map(a => a.mine ? a : { ...a, name: 'Patient', phone: '', age: '', reason: '', id: '', member_id: null, health: null });
      const mine = s.appts.filter(a => a.user_id === me.id && a.status !== 'cancelled').map(a => a.id);
      return { date: s.date, nextToken: s.nextToken, me: mine[mine.length - 1] || null, mine, clinic: clinicOut(s.clinic), slots: slots(s), appts, ...(staff ? {} : { members: s.members }) };
    }
    if (path === '/members' && method === 'POST') {
      if (staff) return no();
      const x = memberIn(b); if (typeof x === 'string') return { err: x };
      if (s.members.length >= 10) return { err: 'You can add up to 10 family members.' };
      const nm = { id: s.nextMember++, ...x }; s.members.push(nm); save(s); return { ok: nm };
    }
    if ((m = path.match(/^\/members\/(\d+)$/))) {
      if (staff) return no();
      const x = memberIn(b); if (typeof x === 'string') return { err: x };
      const i = s.members.findIndex(y => y.id === +m[1]); if (i < 0) return { err: 'Family member not found.' };
      s.members[i] = { id: +m[1], ...x }; save(s); return { ok: s.members[i] };
    }
    if ((m = path.match(/^\/members\/(\d+)\/remove$/))) {
      if (staff) return no();
      if (live(s).some(a => a.member_id === +m[1] && ['booked', 'arrived', 'in'].includes(a.status))) return { err: 'This member has an appointment today. Cancel it first.' };
      s.members = s.members.filter(y => y.id !== +m[1]); save(s); return { ok: true };
    }
    if (path === '/appointments' && method === 'POST') {
      if (staff) return no();
      const mm = s.members.find(y => y.id === +b.member_id);
      if (!mm) return { err: 'Please choose who the appointment is for.' };
      if (mm.age == null) return { err: `Please add ${mm.name}'s age and health details in Family first.` };
      if (!s.clinic.open) return { err: "The doctor has not opened today's clinic yet. Please try again later." };
      if (live(s).some(a => a.member_id === mm.id && ['booked', 'arrived', 'in'].includes(a.status))) return { err: `${mm.name} already has an appointment today.` };
      const sl = slots(s).find(x => x.t === b.slot);
      if (!sl) return { err: 'Please choose a time slot.' };
      if (sl.past) return { err: 'This time slot has already passed. Please choose another.' };
      if (sl.used >= sl.cap) return { err: 'This time slot is full. Please choose another.' };
      if (live(s).filter(a => a.mode === 'online').length >= s.clinic.online) return { err: 'Online appointments for today are full. Please walk in or try tomorrow.' };
      const a = { id: 'TC-' + s.date.slice(2).replace(/-/g, '') + '-' + pad(s.nextSeq++), name: mm.name, phone: me.phone, age: String(mm.age), reason: b.reason || 'General check-up', mode: 'online', status: 'booked', token: null, priority: false, slot: sl.t, health: H(mm), user_id: me.id, member_id: mm.id };
      s.appts.push(a); save(s); return { ok: out(a, me) };
    }
    if (path === '/appointments/walkin') {
      if (!staff) return no();
      if (!b.name) return { err: 'Enter the patient name.' };
      const phone = String(b.phone || '').trim() ? mobile(b.phone) : '';
      if (String(b.phone || '').trim() && !phone) return { err: 'Please enter a valid 10-digit mobile number.' };
      const a = { id: 'TC-' + s.date.slice(2).replace(/-/g, '') + '-' + pad(s.nextSeq++), name: b.name, phone, age: b.age || '', reason: b.reason || 'Walk-in visit', mode: 'walkin', status: 'arrived', token: s.nextToken++, priority: !!b.priority, slot: null, health: null, user_id: null, member_id: null };
      s.appts.push(a); save(s); return { ok: out(a, me) };
    }
    if ((m = path.match(/^\/appointments\/(.+)\/(checkin|priority|cancel)$/))) {
      const a = find(s, decodeURIComponent(m[1]));
      if (m[2] === 'checkin') { if (!staff) return no(); if (!a || a.status !== 'booked') return { err: "This appointment can't be checked in." }; a.status = 'arrived'; a.token = s.nextToken++; }
      if (m[2] === 'priority') { if (!staff) return no(); if (!a || !['booked', 'arrived'].includes(a.status)) return { err: "Can't change priority for this patient." }; a.priority = !a.priority; }
      if (m[2] === 'cancel') { if (!a || !['booked', 'arrived'].includes(a.status) || (!staff && a.user_id !== me.id)) return { err: "This appointment can't be cancelled." }; a.status = 'cancelled'; }
      save(s); return { ok: out(a, me) };
    }
    if (path === '/queue/next') {
      if (!doctor) return no();
      s.appts.filter(a => a.status === 'in').forEach(a => a.status = 'done');
      const q = s.appts.filter(a => a.status === 'arrived').sort((x, y) => (y.priority - x.priority) || (x.token - y.token));
      if (q[0]) q[0].status = 'in'; save(s); return { ok: q[0] ? out(q[0], me) : null };
    }
    if (path === '/clinic') {
      if (!doctor) return no();
      const t = (v, d) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : d;
      const start = t(b.start, s.clinic.start), end = t(b.end, s.clinic.end);
      if (toMin(end) - toMin(start) < 30) return { err: 'End time must be at least 30 minutes after the start time.' };
      Object.assign(s.clinic, { open: !!b.open, start, end, capacity: +b.capacity, online: Math.min(+b.online, +b.capacity) }); save(s); return { ok: true };
    }
    if (path === '/clinic/location') { if (!doctor) return no(); s.clinic.loc = { lat: +b.lat, lng: +b.lng }; save(s); return { ok: s.clinic.loc }; }
    if (path === '/staff' && method === 'GET') return doctor ? { staff: s.staff } : no();
    if (path === '/staff') {
      if (!doctor) return no();
      const phone = mobile(b.phone);
      if (!b.name || !phone) return { err: 'Enter a name and a valid 10-digit mobile number.' };
      if (phone === USERS.patient.phone) return { err: 'This mobile number is already registered to a patient account.' };
      const st = { id: Date.now(), name: b.name, phone, role: b.role === 'doctor' ? 'doctor' : 'reception', active: true };
      s.staff = s.staff.filter(x => x.phone !== phone).concat(st); save(s); return { ok: st };
    }
    if ((m = path.match(/^\/staff\/(\d+)\/active$/))) {
      if (!doctor) return no();
      if (+m[1] === me.id) return { err: "You can't switch off your own account." };
      const st = s.staff.find(x => x.id === +m[1]); if (st) st.active = !st.active; save(s); return { ok: st };
    }
    if (path === '/me/password') return { err: 'Passwords cannot be changed in test mode.' };
    return { err: 'Something went wrong. Please try again.' };
  }
  w.TC_DEMO = {
    USERS, handle,
    reset() { localStorage.removeItem(KEY); }
  };
})(window);
