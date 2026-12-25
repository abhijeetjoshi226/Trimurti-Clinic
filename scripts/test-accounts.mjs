// Creates or removes throwaway test logins (mobile 91111000xx, password test123) for checking the app.
// Usage: node scripts/test-accounts.mjs create | delete
import { scryptSync, randomBytes } from 'node:crypto';
import { client } from './db.mjs';
const ACC = [['9111100011', 'Test Doctor', 'doctor'], ['9111100012', 'Test Reception', 'reception'], ['9111100013', 'Test Patient', 'patient']];
const phones = ACC.map(a => a[0]);
const c = await client();
if (process.argv[2] === 'create') {
  for (const [phone, name, role] of ACC) {
    const salt = randomBytes(16), hash = salt.toString('hex') + ':' + scryptSync('test123', salt, 64).toString('hex');
    await c.query(`insert into users (phone,name,role,pass_hash) values ($1,$2,$3,$4) on conflict (phone) do update set pass_hash=excluded.pass_hash, role=excluded.role, active=true`, [phone, name, role, hash]);
  }
  console.log('Test logins created.');
} else {
  await c.query(`delete from appointments where user_id in (select id from users where phone=any($1)) or name like 'Test %'`, [phones]);
  await c.query(`delete from users where phone=any($1)`, [phones]);
  console.log('Test logins and their appointments removed.');
}
await c.end();
