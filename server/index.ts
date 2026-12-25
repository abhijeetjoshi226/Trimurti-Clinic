// Trimurti Clinic API — runs as a Neon Function next to the database.
// Every route except /health and /auth/* needs "Authorization: Bearer <token>".
import { Hono, type Context } from "hono";
import { cors } from "hono/cors";
import { Pool, type PoolClient } from "pg";
import { SignJWT, jwtVerify } from "jose";
import { attachDatabasePool } from "@neon/functions";
import { scrypt as _scrypt, randomBytes, randomInt, createHmac, timingSafeEqual } from "node:crypto";
import { PRIVACY_HTML } from "./privacy";
import { promisify } from "node:util";

const scrypt = promisify(_scrypt) as (p: string, s: Buffer, n: number) => Promise<Buffer>;
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
attachDatabasePool(pool);
const secret = new TextEncoder().encode(process.env.JWT_SECRET || "");

type Role = "patient" | "reception" | "doctor";
type User = { id: number; name: string; phone: string; role: Role };
type Env = { Variables: { user: User } };

/* ---------- helpers ---------- */
const today = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date()); // YYYY-MM-DD in IST
// Indian mobile number: exactly 10 digits starting 6-9. "+91" or a leading 0 is dropped. Returns "" if not valid.
const mobile = (p: unknown) => {
  let d = String(p ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
};
const BAD_MOBILE = "Please enter a valid 10-digit mobile number.";
const nowMin = () => { const [h, m] = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date()).split(":").map(Number); return h * 60 + m; };
const toMin = (t: string) => { const [h, m] = String(t).split(":").map(Number); return h * 60 + m; };
const hhmm = (n: number) => String(Math.floor(n / 60)).padStart(2, "0") + ":" + String(n % 60).padStart(2, "0");
const clean = (t: unknown, max = 80) => String(t ?? "").trim().slice(0, max);
const err = (c: Context, msg: string, status = 400) => c.json({ err: msg }, status as 400);

async function hashPass(p: string) {
  const salt = randomBytes(16);
  return salt.toString("hex") + ":" + (await scrypt(p, salt, 64)).toString("hex");
}
async function checkPass(p: string, stored: string) {
  const [s, h] = String(stored || "").split(":");
  if (!s || !h) return false;                       // accounts made with OTP have no password
  const got = await scrypt(p, Buffer.from(s, "hex"), 64);
  return timingSafeEqual(got, Buffer.from(h, "hex"));
}
const sign = (u: User) =>
  new SignJWT({ role: u.role, name: u.name, phone: u.phone }).setProtectedHeader({ alg: "HS256" })
    .setSubject(String(u.id)).setIssuedAt().setExpirationTime("30d").sign(secret);
const pubUser = (u: any): User => ({ id: Number(u.id), name: u.name, phone: u.phone, role: u.role });

async function tx<T>(fn: (db: PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try { await db.query("begin"); const r = await fn(db); await db.query("commit"); return r; }
  catch (e) { await db.query("rollback").catch(() => {}); throw e; }
  finally { db.release(); }
}

// Get (and lock) today's clinic row, creating it from the last day's settings.
async function dayRow(db: PoolClient, lock = false) {
  const d = today();
  await db.query(
    `insert into clinic_days (day, start_time, end_time, slot_min, capacity, online, avg_min)
     select $1, coalesce(p.start_time,'09:00'), coalesce(p.end_time,'13:00'), coalesce(p.slot_min,30), coalesce(p.capacity,30), coalesce(p.online,15), coalesce(p.avg_min,10)
     from (select 1) x left join lateral (select * from clinic_days where day < $1 order by day desc limit 1) p on true
     on conflict (day) do nothing`, [d]);
  const { rows } = await db.query(`select * from clinic_days where day=$1 ${lock ? "for update" : ""}`, [d]);
  return rows[0];
}
const apptOut = (a: any) => ({ id: a.id, name: a.name, phone: a.phone, age: a.age, reason: a.reason, mode: a.mode,
  status: a.status, token: a.token, priority: a.priority, mine: a.mine, slot: a.slot ?? null,
  member_id: a.member_id == null ? null : Number(a.member_id),
  health: a.member_id == null ? null : { gender: a.gender || "", allergies: a.allergies || "", bp: !!a.bp, sugar: !!a.sugar, surgery: a.surgery || "", notes: a.notes || "" } });
const APPT_SQL = `select a.*, a.user_id=$2 as mine, m.gender, m.allergies, m.bp, m.sugar, m.surgery, m.notes
  from appointments a left join members m on m.id=a.member_id`;
const memberOut = (m: any) => ({ id: Number(m.id), name: m.name, age: m.age, gender: m.gender, allergies: m.allergies,
  bp: m.bp, sugar: m.sugar, surgery: m.surgery, notes: m.notes });

// The doctor's window (start to end) split into 30-minute slots. Online bookings are shared evenly across slots.
function clinicOut(day: any) {
  const start = toMin(day.start_time), end = Math.max(toMin(day.end_time), start + day.slot_min);
  return { open: day.open, start: day.start_time, end: hhmm(end), capacity: day.capacity, online: day.online,
    slotMin: day.slot_min, avg: Math.max(1, Math.floor((end - start) / Math.max(1, day.capacity))) };
}
function slotPlan(day: any, appts: any[]) {
  const c = clinicOut(day), start = toMin(c.start), end = toMin(c.end), now = nowMin(), times: number[] = [];
  for (let t = start; t < end; t += c.slotMin) times.push(t);
  const per = times.length ? Math.ceil(c.online / times.length) : 0;
  return times.map(t => ({ t: hhmm(t), cap: per, past: t + c.slotMin <= now,
    used: appts.filter(a => a.mode === "online" && a.status !== "cancelled" && a.slot === hhmm(t)).length }));
}
async function ensureSelf(db: { query: PoolClient["query"] }, u: User) {
  await db.query(`insert into members (user_id, name) select $1, $2 where not exists (select 1 from members where user_id=$1)`, [u.id, u.name]);
  const { rows } = await db.query(`select * from members where user_id=$1 and active order by id`, [u.id]);
  return rows.map(memberOut);
}
const counts = (appts: any[]) => {
  const live = appts.filter(a => a.status !== "cancelled");
  return { total: live.length, online: live.filter(a => a.mode === "online").length };
};
const newId = (day: any, seq: number) => "TC-" + today().slice(2).replace(/-/g, "") + "-" + String(seq).padStart(3, "0");

/* ---------- app ---------- */
const app = new Hono<Env>();
app.use("*", cors({ origin: "*", allowHeaders: ["Authorization", "Content-Type"], allowMethods: ["GET", "POST", "PUT", "OPTIONS"] }));
app.onError((e, c) => { console.error(e); return c.json({ err: "Something went wrong. Please try again." }, 500); });

app.get("/health", c => c.json({ ok: true, date: today() }));

app.post("/auth/register", async c => {
  const b = await c.req.json().catch(() => ({}));
  const name = clean(b.name), phone = mobile(b.phone), pass = String(b.password ?? "");
  if (!name) return err(c, "Please enter your name.");
  if (!phone) return err(c, BAD_MOBILE);
  if (pass.length < 6) return err(c, "Password must be at least 6 characters.");
  const { rows } = await pool.query(
    `insert into users (phone, name, role, pass_hash) values ($1,$2,'patient',$3) on conflict (phone) do nothing returning *`,
    [phone, name, await hashPass(pass)]);
  if (!rows[0]) return err(c, "This mobile number already has an account. Please log in.");
  const u = pubUser(rows[0]);
  await ensureSelf(pool, u);
  return c.json({ token: await sign(u), user: u });
});

app.post("/auth/login", async c => {
  const b = await c.req.json().catch(() => ({}));
  const { rows } = await pool.query(`select * from users where phone=$1 and active`, [mobile(b.phone)]);
  if (!rows[0] || !(await checkPass(String(b.password ?? ""), rows[0].pass_hash)))
    return err(c, "Wrong mobile number or password.", 401);
  const u = pubUser(rows[0]);
  return c.json({ token: await sign(u), user: u });
});

/* ---------- mobile OTP login ----------
   OTP_PROVIDER=msg91 sends the code by SMS through MSG91 (needs MSG91_AUTHKEY and MSG91_TEMPLATE_ID,
   a DLT-approved template with one ##OTP## variable). OTP_PROVIDER=test is for local testing only:
   no SMS is sent and the code is returned in the response. With no provider, OTP login is off. */
const OTP_PROVIDER = (process.env.OTP_PROVIDER || "").toLowerCase();
const otpOn = () => OTP_PROVIDER === "test" || (OTP_PROVIDER === "msg91" && !!process.env.MSG91_AUTHKEY && !!process.env.MSG91_TEMPLATE_ID);
const otpHash = (phone: string, code: string) => createHmac("sha256", secret).update(phone + ":" + code).digest("hex");
async function sendSms(phone: string, code: string) {
  if (OTP_PROVIDER === "test") return true;
  const u = new URL("https://control.msg91.com/api/v5/otp");
  u.searchParams.set("template_id", process.env.MSG91_TEMPLATE_ID || "");
  u.searchParams.set("mobile", "91" + phone);
  u.searchParams.set("otp", code);
  u.searchParams.set("otp_expiry", "5");
  const r = await fetch(u, { method: "POST", headers: { authkey: process.env.MSG91_AUTHKEY || "", "content-type": "application/json" }, body: "{}" }).catch(() => null);
  const j: any = r ? await r.json().catch(() => ({})) : {};
  if (!r || !r.ok || j.type === "error") { console.error("msg91 send failed", r && r.status, j.message); return false; }
  return true;
}

app.get("/auth/options", c => c.json({ otp: otpOn() }));
app.get("/privacy", c => c.html(PRIVACY_HTML(process.env.CLINIC_CONTACT || "")));

app.post("/auth/otp/send", async c => {
  if (!otpOn()) return err(c, "OTP login is not available yet. Please use your password.");
  const b = await c.req.json().catch(() => ({}));
  const phone = mobile(b.phone);
  if (!phone) return err(c, BAD_MOBILE);
  const { rows } = await pool.query(`select * from otp_codes where phone=$1`, [phone]);
  const o = rows[0], now = Date.now();
  if (o && now - new Date(o.sent_at).getTime() < 30_000) return err(c, "Please wait 30 seconds before asking for a new code.", 429);
  const newHour = !o || now - new Date(o.hour_start).getTime() > 3_600_000;
  if (o && !newHour && o.sends >= 5) return err(c, "Too many codes sent. Please try again in an hour.", 429);
  const code = String(randomInt(0, 1_000_000)).padStart(6, "0");
  if (!(await sendSms(phone, code))) return err(c, "Could not send the SMS. Please try again.", 502);
  await pool.query(
    `insert into otp_codes (phone, code_hash, expires_at, attempts, sent_at, hour_start, sends)
     values ($1,$2, now() + interval '5 minutes', 0, now(), now(), 1)
     on conflict (phone) do update set code_hash=$2, expires_at=now() + interval '5 minutes', attempts=0, sent_at=now(),
       hour_start = case when $3 then now() else otp_codes.hour_start end,
       sends = case when $3 then 1 else otp_codes.sends + 1 end`,
    [phone, otpHash(phone, code), newHour]);
  return c.json(OTP_PROVIDER === "test" ? { ok: true, test_code: code } : { ok: true });
});

app.post("/auth/otp/verify", async c => {
  if (!otpOn()) return err(c, "OTP login is not available yet. Please use your password.");
  const b = await c.req.json().catch(() => ({}));
  const phone = mobile(b.phone), code = String(b.code ?? "").replace(/\D/g, ""), name = clean(b.name);
  if (!phone) return err(c, BAD_MOBILE);
  const { rows } = await pool.query(`select * from otp_codes where phone=$1`, [phone]);
  const o = rows[0];
  if (!o || new Date(o.expires_at).getTime() < Date.now()) return err(c, "This code has expired. Please ask for a new one.");
  if (o.attempts >= 5) return err(c, "Too many wrong tries. Please ask for a new code.");
  const ok = code.length === 6 && timingSafeEqual(Buffer.from(otpHash(phone, code)), Buffer.from(o.code_hash));
  if (!ok) { await pool.query(`update otp_codes set attempts=attempts+1 where phone=$1`, [phone]); return err(c, "Wrong code. Please check the SMS and try again."); }
  let { rows: us } = await pool.query(`select * from users where phone=$1`, [phone]);
  if (us[0] && !us[0].active) return err(c, "This account is switched off. Please contact the clinic.", 403);
  if (!us[0]) {
    if (!name) return c.json({ needName: true });          // new number: ask for a name, the code stays valid
    ({ rows: us } = await pool.query(
      `insert into users (phone, name, role, pass_hash) values ($1,$2,'patient','') on conflict (phone) do nothing returning *`, [phone, name]));
    if (!us[0]) return err(c, "Please try again.");
    await ensureSelf(pool, pubUser(us[0]));
  }
  await pool.query(`delete from otp_codes where phone=$1`, [phone]);
  const u = pubUser(us[0]);
  return c.json({ token: await sign(u), user: u });
});

// Everything below needs a valid token from an active account.
app.use("*", async (c, next) => {
  const h = c.req.header("authorization") || "";
  try {
    const { payload } = await jwtVerify(h.replace(/^Bearer\s+/i, ""), secret, { algorithms: ["HS256"] });
    const { rows } = await pool.query(`select * from users where id=$1 and active`, [payload.sub]);
    if (!rows[0]) throw new Error("inactive");
    c.set("user", pubUser(rows[0]));
  } catch { return err(c, "Please log in again.", 401); }
  await next();
});
const allow = (...roles: Role[]) => async (c: Context<Env>, next: () => Promise<void>) =>
  roles.includes(c.get("user").role) ? next() : err(c, "You don't have access to this.", 403);
const staff = allow("reception", "doctor");

app.get("/me", c => c.json({ user: c.get("user") }));

// Today's clinic state. Patients get other patients' rows with personal details removed.
app.get("/state", async c => {
  const u = c.get("user");
  const db = await pool.connect();
  try {
    const day = await dayRow(db);
    const { rows } = await db.query(`${APPT_SQL} where a.day=$1 order by a.token nulls last, a.slot nulls last, a.id`, [day.day, u.id]);
    let appts = rows.map(apptOut);
    if (u.role === "patient")
      appts = appts.map(a => a.mine ? a : { ...a, name: "Patient", phone: "", age: "", reason: "", id: "", member_id: null, health: null });
    const mine = rows.filter(a => a.mine && a.status !== "cancelled").map(a => a.id);
    return c.json({
      date: today(), nextToken: day.next_token, me: mine[mine.length - 1] ?? null, mine,
      clinic: { ...clinicOut(day), loc: (await db.query(`select value from settings where key='clinic_location'`)).rows[0]?.value ?? null },
      slots: slotPlan(day, rows), appts,
      ...(u.role === "patient" ? { members: await ensureSelf(db, u) } : {}),
    });
  } finally { db.release(); }
});

// Patient books an online appointment.
app.post("/appointments", allow("patient"), async c => {
  const u = c.get("user"), b = await c.req.json().catch(() => ({}));
  return tx(async db => {
    const mr = await db.query(`select * from members where id=$1 and user_id=$2 and active`, [Number(b.member_id) || 0, u.id]);
    const m = mr.rows[0];
    if (!m) return err(c, "Please choose who the appointment is for.");
    if (m.age == null) return err(c, `Please add ${m.name}'s age and health details in Family first.`);
    const day = await dayRow(db, true);
    if (!day.open) return err(c, "The doctor has not opened today's clinic yet. Please try again later.");
    const { rows } = await db.query(`select * from appointments where day=$1 and status<>'cancelled'`, [day.day]);
    if (rows.some(a => Number(a.member_id) === Number(m.id) && ["booked", "arrived", "in"].includes(a.status)))
      return err(c, `${m.name} already has an appointment today.`);
    const slot = slotPlan(day, rows).find(s => s.t === b.slot);
    if (!slot) return err(c, "Please choose a time slot.");
    if (slot.past) return err(c, "This time slot has already passed. Please choose another.");
    if (slot.used >= slot.cap) return err(c, "This time slot is full. Please choose another.");
    const n = counts(rows);
    if (n.online >= day.online) return err(c, "Online appointments for today are full. Please walk in or try tomorrow.");
    if (n.total >= day.capacity) return err(c, "Clinic is at full capacity for today.");
    const id = newId(day.day, day.next_seq);
    const r = await db.query(
      `insert into appointments (id, day, user_id, member_id, slot, name, phone, age, reason, mode, status)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$9,'online','booked') returning *, true as mine`,
      [id, day.day, u.id, m.id, slot.t, m.name, u.phone, String(m.age), clean(b.reason) || "General check-up"]);
    await db.query(`update clinic_days set next_seq=next_seq+1 where day=$1`, [day.day]);
    return c.json({ ok: apptOut({ ...m, ...r.rows[0] }) });
  });
});

// Reception or doctor adds a walk-in (gets a token straight away). priority=true puts them first.
app.post("/appointments/walkin", staff, async c => {
  const b = await c.req.json().catch(() => ({}));
  const name = clean(b.name), phone = String(b.phone ?? "").trim() ? mobile(b.phone) : "";
  if (!name) return err(c, "Enter the patient name.");
  if (String(b.phone ?? "").trim() && !phone) return err(c, BAD_MOBILE);
  return tx(async db => {
    const day = await dayRow(db, true);
    const { rows } = await db.query(`select * from appointments where day=$1 and status<>'cancelled'`, [day.day]);
    if (counts(rows).total >= day.capacity) return err(c, "Clinic is at full capacity for today.");
    const id = newId(day.day, day.next_seq);
    const r = await db.query(
      `insert into appointments (id, day, name, phone, age, reason, mode, status, token, priority) values ($1,$2,$3,$4,$5,$6,'walkin','arrived',$7,$8) returning *`,
      [id, day.day, name, phone, clean(b.age, 3), clean(b.reason) || "Walk-in visit", day.next_token, !!b.priority]);
    await db.query(`update clinic_days set next_seq=next_seq+1, next_token=next_token+1 where day=$1`, [day.day]);
    return c.json({ ok: apptOut(r.rows[0]) });
  });
});

app.post("/appointments/:id/checkin", staff, async c => tx(async db => {
  const day = await dayRow(db, true);
  const r = await db.query(
    `update appointments set status='arrived', token=$3 where id=$1 and day=$2 and status='booked' returning *`,
    [c.req.param("id"), day.day, day.next_token]);
  if (!r.rows[0]) return err(c, "This appointment can't be checked in.");
  await db.query(`update clinic_days set next_token=next_token+1 where day=$1`, [day.day]);
  return c.json({ ok: apptOut(r.rows[0]) });
}));

app.post("/appointments/:id/priority", staff, async c => {
  const r = await pool.query(
    `update appointments set priority=not priority where id=$1 and day=$2 and status in ('booked','arrived') returning *`,
    [c.req.param("id"), today()]);
  return r.rows[0] ? c.json({ ok: apptOut(r.rows[0]) }) : err(c, "Can't change priority for this patient.");
});

// Patients can cancel only their own; staff can cancel any.
app.post("/appointments/:id/cancel", async c => {
  const u = c.get("user");
  const r = await pool.query(
    `update appointments set status='cancelled' where id=$1 and status in ('booked','arrived') ${u.role === "patient" ? "and user_id=$2" : "and $2::bigint is not null"} returning *`,
    [c.req.param("id"), u.id]);
  return r.rows[0] ? c.json({ ok: apptOut(r.rows[0]) }) : err(c, "This appointment can't be cancelled.");
});

// Doctor finishes the current patient and calls the next one in the queue.
app.post("/queue/next", allow("doctor"), async c => tx(async db => {
  const day = await dayRow(db, true);
  await db.query(`update appointments set status='done' where day=$1 and status='in'`, [day.day]);
  const r = await db.query(
    `update appointments set status='in' where id=(select id from appointments where day=$1 and status='arrived' order by priority desc, token asc limit 1) returning *`,
    [day.day]);
  return c.json({ ok: r.rows[0] ? apptOut(r.rows[0]) : null });
}));

app.put("/clinic", allow("doctor"), async c => {
  const b = await c.req.json().catch(() => ({}));
  const int = (v: unknown, min: number, max: number) => Math.min(max, Math.max(min, Math.round(Number(v) || 0)));
  const capacity = int(b.capacity, 0, 500), online = Math.min(capacity, int(b.online, 0, 500));
  const t = (v: unknown, d: string) => /^([01]\d|2[0-3]):[0-5]\d$/.test(String(v)) ? String(v) : d;
  const start = t(b.start, "09:00"), end = t(b.end, "13:00");
  if (toMin(end) - toMin(start) < 30) return err(c, "End time must be at least 30 minutes after the start time.");
  return tx(async db => {
    const day = await dayRow(db, true);
    await db.query(`update clinic_days set open=$2, start_time=$3, end_time=$4, capacity=$5, online=$6, avg_min=$7 where day=$1`,
      [day.day, !!b.open, start, end, capacity, online, Math.max(1, Math.floor((toMin(end) - toMin(start)) / Math.max(1, capacity)))]);
    return c.json({ ok: true });
  });
});

// Doctor saves the clinic's map position (taken at the clinic) so patients can estimate travel time.
app.put("/clinic/location", allow("doctor"), async c => {
  const b = await c.req.json().catch(() => ({}));
  const lat = Number(b.lat), lng = Number(b.lng);
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180) || (!lat && !lng)) return err(c, "Could not read the location. Please try again.");
  const value = { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
  await pool.query(`insert into settings (key, value) values ('clinic_location', $1) on conflict (key) do update set value=excluded.value`, [value]);
  return c.json({ ok: value });
});

/* ---------- family members (patient only) ---------- */
function memberIn(b: any) {
  const age = Number(b.age);
  if (!clean(b.name)) return "Enter the member's name.";
  if (String(b.age ?? "").trim() === "" || !Number.isInteger(age) || age < 0 || age > 120) return "Enter a valid age (0 to 120).";
  return { name: clean(b.name), age, gender: ["male", "female", "other"].includes(b.gender) ? b.gender : "",
    allergies: clean(b.allergies, 200), bp: !!b.bp, sugar: !!b.sugar, surgery: clean(b.surgery, 200), notes: clean(b.notes, 300) };
}
app.get("/members", allow("patient"), async c => c.json({ members: await ensureSelf(pool, c.get("user")) }));
app.post("/members", allow("patient"), async c => {
  const u = c.get("user"), m = memberIn(await c.req.json().catch(() => ({})));
  if (typeof m === "string") return err(c, m);
  const n = await pool.query(`select count(*)::int n from members where user_id=$1 and active`, [u.id]);
  if (n.rows[0].n >= 10) return err(c, "You can add up to 10 family members.");
  const { rows } = await pool.query(
    `insert into members (user_id, name, age, gender, allergies, bp, sugar, surgery, notes) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning *`,
    [u.id, m.name, m.age, m.gender, m.allergies, m.bp, m.sugar, m.surgery, m.notes]);
  return c.json({ ok: memberOut(rows[0]) });
});
app.put("/members/:id", allow("patient"), async c => {
  const u = c.get("user"), m = memberIn(await c.req.json().catch(() => ({})));
  if (typeof m === "string") return err(c, m);
  const { rows } = await pool.query(
    `update members set name=$3, age=$4, gender=$5, allergies=$6, bp=$7, sugar=$8, surgery=$9, notes=$10
     where id=$1 and user_id=$2 and active returning *`,
    [Number(c.req.param("id")) || 0, u.id, m.name, m.age, m.gender, m.allergies, m.bp, m.sugar, m.surgery, m.notes]);
  return rows[0] ? c.json({ ok: memberOut(rows[0]) }) : err(c, "Family member not found.");
});
app.post("/members/:id/remove", allow("patient"), async c => {
  const u = c.get("user"), id = Number(c.req.param("id")) || 0;
  const busy = await pool.query(`select 1 from appointments where member_id=$1 and day=$2 and status in ('booked','arrived','in')`, [id, today()]);
  if (busy.rows[0]) return err(c, "This member has an appointment today. Cancel it first.");
  const { rows } = await pool.query(`update members set active=false where id=$1 and user_id=$2 and active returning id`, [id, u.id]);
  return rows[0] ? c.json({ ok: true }) : err(c, "Family member not found.");
});

/* ---------- staff accounts (doctor only) ---------- */
app.get("/staff", allow("doctor"), async c => {
  const { rows } = await pool.query(`select id, name, phone, role, active from users where role<>'patient' order by role, name`);
  return c.json({ staff: rows });
});
app.post("/staff", allow("doctor"), async c => {
  const b = await c.req.json().catch(() => ({}));
  const name = clean(b.name), phone = mobile(b.phone), pass = String(b.password ?? "");
  const role: Role = b.role === "doctor" ? "doctor" : "reception";
  if (!name || !phone) return err(c, "Enter a name and a valid 10-digit mobile number.");
  if (pass.length < 6) return err(c, "Password must be at least 6 characters.");
  const dup = await pool.query(`select 1 from users where phone=$1 and role='patient'`, [phone]);
  if (dup.rows[0]) return err(c, "This mobile number is already registered to a patient account.");
  const { rows } = await pool.query(
    `insert into users (phone, name, role, pass_hash) values ($1,$2,$3,$4)
     on conflict (phone) do update set name=excluded.name, role=excluded.role, pass_hash=excluded.pass_hash, active=true
     returning id, name, phone, role, active`, [phone, name, role, await hashPass(pass)]);
  return c.json({ ok: rows[0] });
});
app.post("/staff/:id/active", allow("doctor"), async c => {
  const u = c.get("user");
  if (Number(c.req.param("id")) === u.id) return err(c, "You can't switch off your own account.");
  const r = await pool.query(`update users set active=not active where id=$1 and role<>'patient' returning id, name, phone, role, active`, [c.req.param("id")]);
  return r.rows[0] ? c.json({ ok: r.rows[0] }) : err(c, "Staff member not found.");
});

app.post("/me/password", async c => {
  const u = c.get("user"), b = await c.req.json().catch(() => ({}));
  const { rows } = await pool.query(`select pass_hash from users where id=$1`, [u.id]);
  if (!(await checkPass(String(b.old ?? ""), rows[0].pass_hash))) return err(c, "Current password is wrong.");
  if (String(b.password ?? "").length < 6) return err(c, "New password must be at least 6 characters.");
  await pool.query(`update users set pass_hash=$2 where id=$1`, [u.id, await hashPass(String(b.password))]);
  return c.json({ ok: true });
});

// Delete my account (patients only): removes the login and family list, cancels open bookings,
// and blanks name and phone on past visits. Staff accounts are switched off by the doctor instead.
app.post("/me/delete", async c => {
  const u = c.get("user");
  if (u.role !== "patient") return err(c, "Staff accounts are managed by the doctor.", 403);
  await tx(async db => {
    await db.query(`update appointments set status='cancelled' where user_id=$1 and status='booked'`, [u.id]);
    await db.query(`update appointments set user_id=null, member_id=null, name='Deleted patient', phone='', age='' where user_id=$1`, [u.id]);
    await db.query(`delete from members where user_id=$1`, [u.id]);
    await db.query(`delete from otp_codes where phone=$1`, [u.phone]);
    await db.query(`delete from users where id=$1`, [u.id]);
  });
  return c.json({ ok: true });
});

export default app;
