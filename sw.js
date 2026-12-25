const C='tc-v11',F=['splash.html','img/splash.png','img/logo.png','login.html','patient-home.html','patient-book.html','patient-status.html','patient-family.html','reception.html','doctor-setup.html','doctor-queue.html','doctor-staff.html','css/style.css','js/tc.js','js/config.js','js/i18n.js','js/demo.js','js/trip.js','manifest.json'];
self.addEventListener('install',e=>e.waitUntil(caches.open(C).then(c=>c.addAll(F)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==C).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
// Only app files are cached. API calls (other origin) and non-GET requests always go to the network.
self.addEventListener('fetch',e=>{const u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return;
e.respondWith(fetch(e.request).then(r=>{const k=r.clone();caches.open(C).then(c=>c.put(e.request,k));return r}).catch(()=>caches.match(e.request)))});
