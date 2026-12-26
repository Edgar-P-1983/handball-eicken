import fs from 'node:fs';
const code = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
const L = {}; let liste = [], abfragen = 0;
const mk = (tag) => ({tag, closed: false, close() { this.closed = true; liste = liste.filter(x => x !== this); }});
const self = {
  navigator: {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'},
  addEventListener: (t, f) => (L[t] = f),
  registration: {scope: 'https://x/handball-eicken/',
    // Mitteilung taucht erst 400 ms nach dem Anzeigen in der Liste auf (wie bei installierten Apps unter Android)
    showNotification: (t, o) => { setTimeout(() => liste.push(mk(o.tag)), 400); return Promise.resolve(); },
    getNotifications: (f = {}) => { abfragen++; return Promise.resolve(liste.filter(n => !f.tag || n.tag === f.tag)); }},
  clients: {claim: () => {}}, skipWaiting: () => {}, location: {origin: 'https://x'},
};
new Function('self', 'caches', 'fetch', code)(self, {}, () => {});
let ok = true; const chk = (n, c, x = '') => { console.log((c ? 'OK  ' : 'FEHLER ') + n, x); if (!c) ok = false; };
liste.push(mk('user_visible_auto_notification'));   // Rest eines früheren Chrome-Hinweises
const ps = []; const t0 = Date.now();
L.push({data: {json: () => ({title: 'Sieg', body: 'x', tag: 'erg-a-1'})}, waitUntil: p => ps.push(p)});
await Promise.all(ps); const dauer = Date.now() - t0;
chk('Ereignis bleibt offen, bis Mitteilung eingetragen ist (+1,5 s)', dauer >= 1850 && dauer < 2600, dauer + ' ms');
chk('eigene Mitteilung vorhanden', liste.some(n => n.tag === 'erg-a-1'));
chk('alter Chrome-Hinweis weggeräumt', !liste.some(n => n.tag === 'user_visible_auto_notification'));
// getNotifications fehlt/wirft -> trotzdem fertig
self.registration.getNotifications = () => Promise.reject(new Error('nicht da'));
const ps2 = []; const t1 = Date.now();
L.push({data: {json: () => ({title: 'T'})}, waitUntil: p => ps2.push(p)});
let fehler = null; await Promise.all(ps2).catch(x => fehler = x);
chk('ohne getNotifications kein Fehler, endet nach ~1,5 s', !fehler && Date.now() - t1 < 2000, Date.now() - t1 + ' ms');
console.log(ok ? 'ALLE OK' : 'FEHLER VORHANDEN');
