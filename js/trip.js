/* Trimurti Clinic – "when should I leave home?" for patients.
   Uses the live queue to estimate when the patient's turn comes, the distance from the patient's
   saved home location to the clinic to estimate travel time, and adds a buffer. The home location
   stays on this phone only. A phone notification is scheduled for the leave-home time and is
   re-scheduled whenever the queue moves while the app is open. */
(function (w) {
  const KEY = 'tc_trip';
  const MODES = { walk: ['Walk', 4.5], bike: ['Bike / scooter', 22], car: ['Car / auto', 18] };   // km/h in town
  const BUFFERS = [5, 10, 15, 20, 30];
  const ROAD = 1.35;                     // roads are longer than a straight line
  const get = () => { try { return { mode: 'bike', buffer: 10, remind: true, home: null, sent: {}, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch (e) { return { mode: 'bike', buffer: 10, remind: true, home: null, sent: {} }; } };
  const put = t => localStorage.setItem(KEY, JSON.stringify(t));
  const native = () => !!(w.Capacitor && w.Capacitor.isNativePlatform && w.Capacitor.isNativePlatform());
  const LN = () => native() && w.Capacitor.Plugins && w.Capacitor.Plugins.LocalNotifications;
  const toMin = t => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };
  const nowMin = () => { const d = new Date(); return d.getHours() * 60 + d.getMinutes(); };
  const atMin = m => { const d = new Date(); d.setHours(0, 0, 0, 0); return new Date(d.getTime() + m * 60000); };
  const hhmm = m => { m = Math.max(0, Math.round(m)); return String(Math.floor(m / 60) % 24).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0'); };
  function km(a, b) {
    const r = x => x * Math.PI / 180, dLat = r(b.lat - a.lat), dLng = r(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a.lat)) * Math.cos(r(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 6371 * 2 * Math.asin(Math.sqrt(h));
  }
  // Numeric id for the phone notification, from the appointment id (TC-YYMMDD-NNN).
  const T = x => (w.I18N ? I18N.t(x) : x);
  const nid = id => Number(String(id).replace(/\D/g, '').slice(-9)) || 1;

  // Everything the patient screens show for one appointment.
  function plan(s, a) {
    const t = get(), c = { ...(s.clinic || {}) }, avg = c.avg || 10;
    // Test mode has no real clinic: pretend it is about 4 km from the patient's home.
    if (!c.loc && t.home && TC.isDemo && TC.isDemo()) c.loc = { lat: t.home.lat + 0.03, lng: t.home.lng + 0.02 };
    const q = TC.queue(s), cur = TC.current(s), now = nowMin();
    const out = { serving: cur ? cur.token : null, waiting: q.length, avg, mode: t.mode, buffer: t.buffer, remind: t.remind,
      home: t.home, clinicLoc: c.loc || null, status: a.status };
    if (a.status === 'arrived') { const idx = q.findIndex(x => x.id === a.id); out.ahead = Math.max(idx, 0) + (cur ? 1 : 0); out.turn = now + out.ahead * avg; return out; }
    if (a.status !== 'booked') return out;
    out.ahead = q.length + (cur ? 1 : 0);                                  // everyone already at the clinic goes first
    out.turn = Math.max(a.slot ? toMin(a.slot) : now, now + out.ahead * avg);
    if (t.home && c.loc) {
      out.km = km(t.home, c.loc);
      out.travel = Math.max(3, Math.ceil(out.km * ROAD / MODES[t.mode][1] * 60) + 3);   // + 3 min to park / walk in
      out.leave = out.turn - out.travel - t.buffer;
      out.leaveNow = out.leave <= now;
    }
    return out;
  }

  async function ask() {
    const L = LN(); if (!L) return true;
    try { const p = await L.requestPermissions(); return p.display === 'granted'; } catch (e) { return false; }
  }
  // Schedule (or move, or cancel) the leave-home notification for each of my booked appointments.
  let busy = false;
  async function sync(s) {
    const L = LN(); if (!L || busy || !s || !s.appts) return;
    busy = true;
    try {
      const t = get(), mine = s.appts.filter(a => a.mine), pending = (await L.getPending().catch(() => ({ notifications: [] }))).notifications || [];
      for (const a of mine) {
        const id = nid(a.id), p = plan(s, a), has = pending.find(n => n.id === id);
        const want = t.remind && a.status === 'booked' && p.leave != null;
        if (!want) { if (has) await L.cancel({ notifications: [{ id }] }).catch(() => {}); continue; }
        const who = a.name.split(' ')[0], body = `${who}'s slot ${TC.fmtTime(a.slot)}. Now serving token ${p.serving || '–'} · ${p.waiting} waiting. About ${p.travel} min to reach.`;
        if (p.leaveNow) {   // already time to go: tell once
          if (!t.sent[a.id]) { await L.schedule({ notifications: [{ id, title: T('Time to leave for Trimurti Clinic'), body: T(body), schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: true } }] }).catch(() => {}); t.sent[a.id] = 1; put(t); }
          continue;
        }
        const at = atMin(p.leave), old = has && has.schedule && has.schedule.at ? new Date(has.schedule.at).getTime() : 0;
        if (!has || Math.abs(old - at.getTime()) > 90000 || has.body !== T(body)) {
          if (has) await L.cancel({ notifications: [{ id }] }).catch(() => {});
          await L.schedule({ notifications: [{ id, title: T(`Leave home at ${TC.fmtTime(hhmm(p.leave))}`), body: T(body), schedule: { at, allowWhileIdle: true } }] }).catch(() => {});
          if (t.sent[a.id]) { delete t.sent[a.id]; put(t); }
        }
      }
    } finally { busy = false; }
  }

  // The "Travel & reminder" card. onChange re-renders the page after a setting changes.
  function card(s, a, onChange) {
    const p = plan(s, a), I = w.I18N, esc = TC.esc, f = TC.fmtTime;
    if (a.status === 'arrived') return `<div class="card"><div class="kv"><span>Your turn in about</span><b>${p.ahead * p.avg} min (${f(hhmm(p.turn))})</b></div></div>`;
    if (a.status !== 'booked') return '';
    const chips = (k, list, lbl) => `<div class="chips" style="margin-top:6px">${list.map(v => `<button class="chip ${String(p[k]) === String(v) ? 'on' : ''}" data-trip="${k}" data-v="${v}">${lbl(v)}</button>`).join('')}</div>`;
    const id = 'trip' + Math.random().toString(36).slice(2, 7);
    setTimeout(() => {
      const root = document.getElementById(id); if (!root) return;
      root.querySelectorAll('[data-trip]').forEach(b => b.onclick = () => { const t = get(); t[b.dataset.trip] = b.dataset.trip === 'buffer' ? +b.dataset.v : b.dataset.v; put(t); sync(s); onChange && onChange(); });
      const loc = root.querySelector('[data-loc]');
      if (loc) loc.onclick = async () => {
        loc.disabled = true; loc.textContent = I ? I.t('Finding your location…') : 'Finding your location…';
        const r = await TC.position();
        if (r.err) { TC.toast(r.err); onChange && onChange(); return; }
        const t = get(); t.home = { lat: r.lat, lng: r.lng }; t.remind = true; put(t);
        await ask(); sync(s); onChange && onChange();
      };
      const rem = root.querySelector('[data-remind]');
      if (rem) rem.onclick = async () => { const t = get(); t.remind = !t.remind; put(t); if (t.remind) await ask(); await sync(s); onChange && onChange(); };
    }, 0);
    const turn = `<div class="kv"><span>Expected turn</span><b>about ${f(hhmm(p.turn))}</b></div>
      <div class="kv"><span>Now serving</span><b>${p.serving ? 'Token ' + p.serving : '–'} · ${p.waiting} waiting</b></div>`;
    if (!p.clinicLoc) return `<div class="card" id="${id}"><h3 style="margin:0 0 6px">When to leave home</h3>${turn}<p style="color:var(--mut);font-size:12.5px;margin-top:8px">The clinic has not set its location yet, so travel time can't be worked out.</p></div>`;
    if (!p.home) return `<div class="card" id="${id}"><h3 style="margin:0 0 6px">When to leave home</h3>${turn}
      <p style="color:var(--mut);font-size:12.5px;margin:8px 0 10px">Share your location once (at home) and we'll tell you when to leave, and remind you on your phone.</p>
      <button class="btn" data-loc>${TC.icon('arrow', 18)} Use my location</button></div>`;
    return `<div class="card" id="${id}"><h3 style="margin:0 0 6px">When to leave home</h3>
      <div class="leave ${p.leaveNow ? 'now' : ''}"><span>${p.leaveNow ? 'Leave now' : 'Leave home by'}</span><b>${p.leaveNow ? f(hhmm(nowMin())) : f(hhmm(p.leave))}</b></div>
      ${turn}
      <div class="kv"><span>Distance</span><b>${p.km < 1 ? Math.round(p.km * 1000) + ' m' : p.km.toFixed(1) + ' km'} · about ${p.travel} min</b></div>
      <div class="kv"><span>Buffer</span><b>${p.buffer} min</b></div>
      <div style="margin-top:10px;font-size:12.5px;font-weight:700;color:var(--mut)">How will you come?</div>${chips('mode', Object.keys(MODES), v => MODES[v][0])}
      <div style="margin-top:10px;font-size:12.5px;font-weight:700;color:var(--mut)">Extra buffer time</div>${chips('buffer', BUFFERS, v => v + ' min')}
      <div class="stepper" style="border:0;padding-bottom:0"><div class="l"><b>Remind me on this phone</b><span>${native() ? 'A notification when it is time to leave' : 'Works in the phone app'}</span></div><button class="toggle ${p.remind ? 'on' : ''}" data-remind></button></div>
      <a class="btn sm ghost" href="${TC.mapUrl(p.clinicLoc)}" style="margin-top:10px">Get directions to clinic</a>
      <button class="btn sm ghost" data-loc style="margin-top:8px">Update my location</button></div>`;
  }
  // One line for lists, e.g. "Leave home by 1:35 PM".
  function line(s, a) {
    const p = plan(s, a);
    if (p.leave == null) return '';
    return `<div class="leave ${p.leaveNow ? 'now' : ''}" style="margin:10px 0 0;padding:8px 12px"><span>${p.leaveNow ? 'Leave now' : 'Leave home by'}</span><b style="font-size:16px">${TC.fmtTime(hhmm(p.leaveNow ? nowMin() : p.leave))}</b></div>`;
  }

  w.TRIP = { plan, sync, card, line, ask };
})(window);
