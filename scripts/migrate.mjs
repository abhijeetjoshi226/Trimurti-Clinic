// Creates or updates the database tables: node scripts/migrate.mjs
import { readFileSync } from 'node:fs';
import { client } from './db.mjs';
const c = await client();
await c.query(readFileSync('server/schema.sql', 'utf8'));
console.log('Schema is up to date.');
await c.end();
