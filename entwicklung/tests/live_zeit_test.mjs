import fs from 'node:fs';
import w from '../../worker/src/index.js';
import {seitenZeit} from '../../worker/src/live.js';
const html = fs.readFileSync(process.env.NULIGA_DUMP || 'herren_gesamt.html', 'utf8');
let ok = true; const chk = (n, c, x = '') => { console.log((c ? 'OK  ' : 'FEHLER ') + n, x); if (!c) ok = false; };
// Hilfsfunktion
let T = Date.parse('2026-12-12T15:00:00Z');
const H = o => new Headers(o);
let z = seitenZeit(H({Date: new Date(T).toUTCString(), Age: '300', 'Cache-Control': 'public, max-age=900'}), T);
chk('Seite = Date − Age', z.seite === T - 300000, new Date(z.seite).toISOString());
chk('Neu = Seite + 15 Min', z.neu === T + 600000, new Date(z.neu).toISOString());
z = seitenZeit(H({}), T); chk('ohne Kopfzeilen: jetzt / +45 s', z.seite === T && z.neu === T + 45000);
z = seitenZeit(H({Date: 'Unsinn', 'Cache-Control': 'max-age=0'}), T); chk('Unsinn/max-age=0', z.seite === T && z.neu === T + 45000);
z = seitenZeit(H({Date: new Date(T + 3600e3).toUTCString()}), T); chk('Serveruhr geht vor -> jetzt', z.seite === T);
// Endpunkt mit gesteuerter Zeit
const realNow = Date.now; Date.now = () => T;
let calls = 0, hdr = {};
globalThis.fetch = async (u) => { u = String(u);
  if (u.includes('/data/teams.json')) return new Response(JSON.stringify({teams: [{id: 'herren1', ch: 'HVNB+26%2F27', group: '489364'}, {id: 'herren9', ch: 'HVNB+26%2F27', group: '489364'}]}));
  if (u.includes('groupPage')) { calls++; return new Response(html, {headers: hdr}); }
  return new Response('?', {status: 500}); };
const go = async (id = 'herren1') => (await w.fetch(new Request('https://x/live?team=' + id, {headers: {Origin: 'https://edgar-p-1983.github.io'}}), {})).json();
hdr = {Date: new Date(T).toUTCString(), Age: '600', 'Cache-Control': 'public, max-age=900'};
let j = await go();
chk('erster Abruf holt nuLiga', calls === 1);
chk('seite 10 Min alt', j.seite === new Date(T - 600000).toISOString(), j.seite);
chk('neu in 5 Min', j.neu === new Date(T + 300000).toISOString(), j.neu);
chk('Spiele enthalten', Object.keys(j.spiele).length > 10);
T += 4 * 60000; j = await go();
chk('vor Freigabe kein neuer nuLiga-Abruf (4 Min später)', calls === 1);
chk('andere Mannschaft gleicher Staffel bekommt eigene team-ID', (await go('herren9')).team === 'herren9' && calls === 1);
T += 63000; // 5:03 nach Start -> nach neu+2s
hdr = {Date: new Date(T).toUTCString(), Age: '0', 'Cache-Control': 'public, max-age=900'};
j = await go();
chk('nach Freigabe sofort neu geholt', calls === 2);
chk('neuer Stand mit neuer Zeit', j.seite === new Date(T).toISOString());
T += 30000; hdr = {Date: new Date(T).toUTCString(), Age: '0', 'Cache-Control': 'public, max-age=900'};
await go(); chk('danach wieder bis zur nächsten Freigabe gehalten', calls === 2);
// Zwischenspeicher liefert noch alten Stand (grace) -> frühestens alle 20 s erneut
T += 15 * 60000 + 5000; const seiteVorher = j.seite;
hdr = {Date: new Date(T).toUTCString(), Age: String(15 * 60 + 400), 'Cache-Control': 'public, max-age=900'};
j = await go(); chk('älterer Stand wird nicht übernommen', calls === 3 && j.seite === seiteVorher, j.seite);
T += 10000; await go(); chk('kein erneuter Abruf innerhalb 20 s', calls === 3);
T += 11000; await go(); chk('nach 20 s erneuter Abruf', calls === 4);
// Ohne Zeitangaben: wie bisher 45 s
MEM_RESET: { T += 3600e3; hdr = {}; await go(); const c1 = calls; T += 30000; await go(); chk('ohne Angaben: innerhalb 45 s gehalten', calls === c1); T += 20000; await go(); chk('ohne Angaben: nach 45 s neu', calls === c1 + 1); }
Date.now = realNow;
console.log(ok ? 'ALLE OK' : 'FEHLER VORHANDEN');
