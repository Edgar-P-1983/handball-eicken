import fs from 'node:fs';
const code = fs.readFileSync(new URL('../../sw.js', import.meta.url), 'utf8');
const L = {}, shown = [], posted = [], opened = [], fetched = [];
let clientsList = [];
const self = {
  navigator: {userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko)'},
  addEventListener: (t, f) => (L[t] = f),
  registration: {scope: 'https://edgar-p-1983.github.io/handball-eicken/', showNotification: (t, o) => { shown.push([t, o]); return Promise.resolve(); },
    pushManager: {subscribe: o => Promise.resolve({toJSON: () => ({endpoint: 'https://fcm.googleapis.com/neu', keys: {}})})}},
  clients: {matchAll: () => Promise.resolve(clientsList), openWindow: u => { opened.push(u); return Promise.resolve(); }, claim: () => {}},
  skipWaiting: () => {}, location: {origin: 'https://edgar-p-1983.github.io'},
};
const fetchMock = (u, o) => { fetched.push([u, o && JSON.parse(o.body)]); return Promise.resolve({ok: true}); };
new Function('self', 'caches', 'fetch', code)(self, {}, fetchMock);
const ev = (extra) => { const ps = []; return {...extra, waitUntil: p => ps.push(p), done: () => Promise.all(ps)}; };
let e = ev({data: {json: () => ({title: '1. Herren: Sieg', body: 'A – B 31:28', tag: 'erg-herren1-1', url: 'https://edgar-p-1983.github.io/handball-eicken/?t=herren1&g=1'})}});
L.push(e); await e.done();
console.log('push:', JSON.stringify(shown[0]));
e = ev({data: {json: () => { throw new Error('x'); }, text: () => 'nur Text'}}); L.push(e); await e.done();
console.log('push ohne JSON:', shown[1][0], '/', shown[1][1].body);
const n = {data: shown[0][1].data, close() { this.closed = true; }};
e = ev({notification: n}); L.notificationclick(e); await e.done();
console.log('Klick ohne offenes Fenster → öffnet:', opened[0], n.closed);
clientsList = [{url: 'https://edgar-p-1983.github.io/handball-eicken/', postMessage: m => posted.push(m), focus: () => Promise.resolve()}];
e = ev({notification: {data: shown[0][1].data, close() {}}}); L.notificationclick(e); await e.done();
console.log('Klick mit offenem Fenster → Nachricht:', JSON.stringify(posted[0]));
e = ev({oldSubscription: {endpoint: 'https://fcm.googleapis.com/alt', options: {applicationServerKey: new Uint8Array(65)}}}); L.pushsubscriptionchange(e); await e.done();
console.log('Abo-Umzug:', fetched[0][0], JSON.stringify(fetched[0][1]));
