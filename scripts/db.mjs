// Shared helper for local scripts: reads .env.local and opens a direct DB connection.
import { readFileSync } from 'node:fs';
import pg from 'pg';
export function env() {
  const out = {};
  for (const line of readFileSync('.env.local', 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (m) out[m[1]] = m[2];
  }
  return out;
}
export async function client() {
  const c = new pg.Client({ connectionString: env().DATABASE_URL_UNPOOLED || env().DATABASE_URL });
  await c.connect();
  return c;
}
