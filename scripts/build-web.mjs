// Copies the app's web pages into www/ for Capacitor and points them at the live API.
// API address comes from TC_API_URL (env or .env.local); falls back to the local dev server.
import { cpSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
const out = 'www';
let api = process.env.TC_API_URL;
if (!api && existsSync('.env.local')) api = (readFileSync('.env.local', 'utf8').match(/^TC_API_URL="?([^"\r\n]+)"?/m) || [])[1];
api = (api || 'http://10.0.2.2:8787').replace(/\/$/, '');
rmSync(out, { recursive: true, force: true });
mkdirSync(out);
for (const p of ['css', 'js', 'img', 'icons', 'manifest.json', 'splash.html', 'login.html', 'welcome.html',
  'patient-home.html', 'patient-book.html', 'patient-status.html', 'patient-family.html', 'reception.html',
  'doctor-setup.html', 'doctor-queue.html', 'doctor-staff.html']) {
  cpSync(p, `${out}/${p}`, { recursive: true });
}
writeFileSync(`${out}/index.html`, '<!doctype html><meta charset="utf-8"><script>location.replace("splash.html")</script>');
writeFileSync(`${out}/js/config.js`, `window.TC_API = ${JSON.stringify(api)};\nwindow.TC_TEST_BUTTONS = ${process.env.TC_TEST_BUTTONS !== '0'};\n`);
console.log('Web files copied to www/ (API: ' + api + ')');
