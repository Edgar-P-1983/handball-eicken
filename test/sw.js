// ESV Handball: Service Worker
// Immer zuerst das Netz fragen (damit Daten und Seite aktuell sind); die Seite selbst wird dabei
// am Zwischenspeicher des Browsers vorbei geholt. Nur ohne Verbindung wird die zuletzt geladene
// Fassung gezeigt.
const CACHE = 'esv-handball-v2';
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
self.addEventListener('fetch', e => {
  const req = e.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || url.origin !== self.location.origin) return;
  const key = url.origin + url.pathname;
  const net = req.mode === 'navigate' ? fetch(req.url, {cache: 'no-cache', credentials: 'same-origin'}) : fetch(req);
  e.respondWith(
    net.then(res => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then(c => c.put(key, copy)); }
      return res;
    }).catch(() => caches.match(key).then(r => r || Response.error()))
  );
});

// ---------- Mitteilungen bei neuen Ergebnissen
const API = 'https://esv-handball.esv-eicken.workers.dev';
// Chrome prüft genau beim Abschluss des Push-Ereignisses, ob eine Mitteilung sichtbar ist. Bei installierten
// Apps unter Android ist unsere Mitteilung in diesem Moment manchmal noch nicht eingetragen – dann zeigt Chrome
// zusätzlich seinen eigenen Hinweis "Website im Hintergrund aktualisiert". Deshalb das Ereignis nach dem
// Anzeigen kurz offen halten, bis die Mitteilung sicher da ist.
const CHROME_ERSATZ = 'user_visible_auto_notification';
const warte = ms => new Promise(r => setTimeout(r, ms));
async function ersatzWeg() {
  try { (await self.registration.getNotifications({tag: CHROME_ERSATZ})).forEach(n => n.close()); } catch (x) {}
}
// Eigenes Icon je Art (Ordner meldung). Apple zeigt statt dessen immer das App-Wappen, dort kommt ein Zeichen vor den Text
const ZEICHEN = {an: '📣🤾', hz: '⏸️', erg: '🏆', ende: '😔', remis: '🤝', vor: '🔔', neu: '⚠️', ab: '🚗'};
const APPLE = /AppleWebKit/.test(self.navigator.userAgent) && !/Chrome|Chromium|Android/.test(self.navigator.userAgent);
function artVon(d) {
  let a = d.art; try { a = a || new URL(d.url).searchParams.get('a'); } catch (x) {}
  return Object.prototype.hasOwnProperty.call(ZEICHEN, a) ? a : '';
}
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (x) { d = {body: e.data ? e.data.text() : ''}; }
  const tag = d.tag || undefined, art = artVon(d);
  e.waitUntil((async () => {
    await self.registration.showNotification((art && APPLE ? ZEICHEN[art] + ' ' : '') + (d.title || 'ESV Handball'), {
      body: d.body || '',
      icon: art ? 'meldung/' + art + '.png' : 'icon-192.png',
      badge: 'badge-96.png',
      tag,
      renotify: !!tag,
      data: {url: d.url || self.registration.scope},
    });
    try {
      const bis = Date.now() + 3000;
      while (Date.now() < bis && !(await self.registration.getNotifications(tag ? {tag} : {})).length) await warte(150);
    } catch (x) {}
    await warte(1500);
    await ersatzWeg();   // Reste früherer Chrome-Hinweise aufräumen
  })());
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  // Testseite: Mitteilungen nennen die richtige App, hier aber die Testseite öffnen
  const url = self.registration.scope + new URL((e.notification.data && e.notification.data.url) || './', self.registration.scope).search;
  e.waitUntil(self.clients.matchAll({type: 'window', includeUncontrolled: true}).then(list => {
    const c = list.find(w => w.url.startsWith(self.registration.scope));
    if (c) { c.postMessage({type: 'oeffne', url}); return c.focus ? c.focus() : undefined; }
    return self.clients.openWindow(url);
  }));
});
// Der Browser hat das Abo erneuert: beim Dienst umziehen (Mannschaften bleiben erhalten)
self.addEventListener('pushsubscriptionchange', e => {
  e.waitUntil((async () => {
    const old = e.oldSubscription;
    let sub = e.newSubscription;
    if (!sub) {
      const key = old && old.options && old.options.applicationServerKey;
      if (!key) return;
      sub = await self.registration.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: key});
    }
    await fetch(API + '/push/subscribe', {method: 'POST', headers: {'Content-Type': 'application/json'},
      body: JSON.stringify({sub: sub.toJSON(), old: old ? old.endpoint : undefined})});
  })().catch(() => {}));
});
