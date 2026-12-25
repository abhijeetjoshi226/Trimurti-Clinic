// Creates (or resets) the doctor login from DOCTOR_NAME / DOCTOR_PHONE / DOCTOR_PASSWORD in .env.local.
// Usage: node scripts/create-doctor.mjs
import { scryptSync, randomBytes } from 'node:crypto';
import { client, env } from './db.mjs';
const e = env();
const phone = String(e.DOCTOR_PHONE || '').replace(/\D/g, '').slice(-10);
if (phone.length !== 10 || (e.DOCTOR_PASSWORD || '').length < 6) {
  console.error('Set DOCTOR_PHONE (10 digits) and DOCTOR_PASSWORD (6+ chars) in .env.local first.');
  process.exit(1);
}
const salt = randomBytes(16);
const hash = salt.toString('hex') + ':' + scryptSync(e.DOCTOR_PASSWORD, salt, 64).toString('hex');
const c = await client();
await c.query(
  `insert into users (phone, name, role, pass_hash) values ($1,$2,'doctor',$3)
   on conflict (phone) do update set name=excluded.name, role='doctor', pass_hash=excluded.pass_hash, active=true`,
  [phone, e.DOCTOR_NAME || 'Doctor', hash]);
console.log('Doctor login ready for mobile ending ' + phone.slice(-4));
await c.end();
