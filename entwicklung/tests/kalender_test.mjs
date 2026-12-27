// Prüft den persönlichen Kalender des Cloudflare-Dienstes (simuliert): node entwicklung/tests/kalender_test.mjs
import {mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import w from '../../worker/src/index.js';
import {abfahrt} from '../../worker/src/kalender.js';

const ziel = mkdtempSync(join(tmpdir(), 'kal-'));
execFileSync(process.execPath, ['scripts/kalender.mjs', 'data', ziel]);
let kaputt = false, abrufe = 0;
globalThis.fetch = async u => {
  abrufe++;
  const m = /\/kalender\/([A-Za-z0-9]+)\.ics/.exec(String(u));
  if (kaputt) return new Response('x', {status: 503});
  try { return new Response(readFileSync(join(ziel, m[1] + '.ics'), 'utf8')); } catch (e) { return new Response('x', {status: 404}); }
};
const KV = new Map(), ttl = {};
const env = {PUSH: {get: async (k, a) => { const v = KV.get(k); return v == null ? null : a === 'json' ? JSON.parse(v) : v; }, put: async (k, v, o) => { KV.set(k, v); ttl[k] = o && o.expirationTtl; }, delete: async k => { KV.delete(k); }}};
const O = 'https://edgar-p-1983.github.io', BASIS = 'https://esv-handball.x.workers.dev', id = '0123456789abcdef'.repeat(2);
const hol = (p, o = {}) => w.fetch(new Request((o.http ? BASIS.replace('https', 'http') : BASIS) + p, {method: o.m || 'GET'}), env);
const schick = (b, o = O) => w.fetch(new Request(BASIS + '/kalender', {method: 'POST', headers: {...(o ? {Origin: o} : {}), 'Content-Type': 'application/json'}, body: JSON.stringify(b)}), env);
let gut = 0, schlecht = 0;
const ok = (name, x, zusatz = '') => { x ? gut++ : schlecht++; console.log((x ? 'ok     ' : 'FEHLER ') + name, x ? '' : zusatz); };
const lesen = s => s.replace(/\r\n /g, '').split('BEGIN:VEVENT').slice(1).map(b => Object.fromEntries(b.split('\r\n').filter(z => z.includes(':')).map(z => [z.slice(0, z.indexOf(':')), z.slice(z.indexOf(':') + 1)])));
const T = s => Date.parse(s.replace(/(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z/, '$1-$2-$3T$4:$5:$6Z'));

const mB = JSON.parse(readFileSync('data/mB.json', 'utf8')), statisch = readFileSync(join(ziel, 'mB.ics'), 'utf8');
const offen = mB.spiele.filter(g => (g.heim === mB.team || g.gast === mB.team) && g.datum && g.zeit && !g.ergebnis), hallen = [...new Set(offen.map(g => g.halle))];
const f = Object.fromEntries(hallen.map((h, i) => [h, 7 + i * 11]));

let r = await hol('/kalender/' + id + '/mB.ics'), s = await r.text();
ok('ohne Eintrag: genau der Spielplan', r.status === 200 && s === statisch);
ok('Dateiart Kalender, nicht für Suchmaschinen', r.headers.get('content-type') === 'text/calendar; charset=utf-8' && r.headers.get('x-robots-tag') === 'noindex');
ok('unverschlüsselt → weiter auf https', (r = await hol('/kalender/' + id + '/mB.ics', {http: true})).status === 301 && r.headers.get('location') === BASIS + '/kalender/' + id + '/mB.ics');
ok('HEAD geht', (await hol('/kalender/' + id + '/mB.ics', {m: 'HEAD'})).status === 200);
for (const p of ['/kalender/abc/mB.ics', '/kalender/' + id + '/../mB.ics', '/kalender/' + id + '/m%20B.ics', '/kalender/mB.ics']) ok('falsche Adresse ' + p.replace(id, 'ID'), (await hol(p)).status === 404);
ok('unbekannte Mannschaft 404', (await hol('/kalender/' + id + '/xx.ics')).status === 404);

ok('speichern nur aus der App', (await schick({id, m: {mB: 45}, f}, 'https://example.com')).status === 403 && (await schick({id, m: {mB: 45}, f}, '')).status === 403 && !KV.size);
ok('falsche Kennung abgelehnt', (await schick({id: 'x', m: {mB: 45}})).status === 400 && !KV.size);
ok('nichts eingeschaltet: nichts gespeichert', (await (await schick({id, m: {}, g: {}, f})).json()).gespeichert === false && !KV.size);
ok('speichern', (await (await schick({id, m: {mB: 45, 'x y': 5, wC: 999}, g: {'mB:43': [60, 0], 'mB:x y': [1, 1], 'mB:47': ['a', 1]}, f: {...f, h1: -3}, name: 'Test', ort: 'irgendwo'})).json()).gespeichert === true);
const rec = JSON.parse(KV.get('k:' + id));
ok('nur saubere Minuten gespeichert', JSON.stringify(Object.keys(rec)) === '["m","g","f","z"]' && JSON.stringify(rec.m) === '{"mB":45}' && JSON.stringify(rec.g) === '{"mB:43":[60,0]}' && JSON.stringify(rec.f) === JSON.stringify(f), JSON.stringify(rec));
ok('Eintrag läuft nach 400 Tagen ab', ttl['k:' + id] === 400 * 86400);

s = await (await hol('/kalender/' + id + '/mB.ics')).text();
const evs = lesen(s), ab = evs.filter(e => e.UID.startsWith('ab-')), spiele = evs.filter(e => !e.UID.startsWith('ab-'));
ok('alle Spiele unverändert drin', s.replace(/BEGIN:VEVENT\r\nUID:ab-[\s\S]*?END:VEVENT\r\n/g, '') === statisch);
ok('zu jedem kommenden Spiel eine Abfahrt (' + ab.length + ')', ab.length === offen.length && offen.length > 3);
let zeiten = true;
for (const g of offen) {
  const a = ab.find(e => e.UID === 'ab-mB-' + JSON.parse(readFileSync('data/teams.json', 'utf8')).teams.find(t => t.id === 'mB').group + '-' + g.nr + '@handball-eicken'), sp = spiele.find(e => a && e.UID === a.UID.slice(3));
  const tr = g.nr === 43 ? 60 : 45, u = m => { const [h, x] = g.zeit.split(':').map(Number), n = h * 60 + x - m; return String(Math.floor(n / 60)).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0'); };
  if (!a || T(a.DTSTART) !== T(sp.DTSTART) - (tr + f[g.halle]) * 60000 || T(a.DTEND) !== T(sp.DTSTART) - tr * 60000 || !a.SUMMARY.startsWith('Abfahrt (Treffen ' + u(tr) + '): ') || !a.DESCRIPTION.startsWith('Abfahrt: ' + u(tr + f[g.halle]) + ' Uhr\\nTreffen an der Halle: ' + u(tr) + ' Uhr\\nAnwurf: ' + g.zeit + ' Uhr') || a.LOCATION !== sp.LOCATION || !sp.SUMMARY.endsWith(a.SUMMARY.split('): ')[1])) { zeiten = false; console.log('  ', g.nr, a); }
}
ok('Zeiten, Titel und Ort je Spiel nachgerechnet', zeiten);
ok('Zeilen höchstens 75 Bytes, überall CRLF', s.split('\r\n').every(z => Buffer.byteLength(z) <= 75) && !/[^\r]\n/.test(s));
ok('jede Kennung nur einmal', new Set(evs.map(e => e.UID)).size === evs.length);
ok('keine App-Adresse', !/github|workers\.dev/.test(s));
ok('andere Mannschaft ohne Abfahrt', !(await (await hol('/kalender/' + id + '/wC.ics')).text()).includes('UID:ab-'));
ok('fremde Kennung ohne Abfahrt', !(await (await hol('/kalender/' + 'f'.repeat(32) + '/mB.ics')).text()).includes('UID:ab-'));

s = await (await hol('/kalender/' + id + '/mB-43.ics')).text();
ok('ein Spiel, Abfahrt dafür nicht eingeschaltet', lesen(s).length === 1 && lesen(s)[0].UID.includes('-43@') && /X-WR-CALNAME:ESV m\. B-Jugend am 10\.01\.\r\n/.test(s), s.slice(0, 400));
await schick({id, g: {'mB:43': [60, 1]}, f});
s = await (await hol('/kalender/' + id + '/mB-43.ics')).text();
ok('ein Spiel mit Abfahrt', lesen(s).length === 2 && lesen(s)[0].SUMMARY.startsWith('Abfahrt (Treffen 14:30)') && s.endsWith('END:VCALENDAR\r\n'));
ok('ganze Mannschaft dann ohne Abfahrt', !(await (await hol('/kalender/' + id + '/mB.ics')).text()).includes('UID:ab-'));
ok('unbekanntes Spiel: leerer, gültiger Kalender', lesen(s = await (await hol('/kalender/' + id + '/mB-999.ics')).text()).length === 0 && /^BEGIN:VCALENDAR[\s\S]*END:VCALENDAR\r\n$/.test(s));
await schick({id, m: {mB: 45}, f: {}});
ok('Fahrzeit unbekannt: keine falsche Abfahrt', !(await (await hol('/kalender/' + id + '/mB.ics')).text()).includes('UID:ab-'));
{ const r = await hol('/kalender/' + id + '/mB.ics?datei'), s = await r.text(), z = [...s.matchAll(/DTSTART:(\d{8}T\d{6}Z)/g)].map(x => x[1]), jetzt = new Date().toISOString().replace(/[-:]|\.\d+/g, ''), alle = await (await hol('/kalender/' + id + '/mB.ics')).text();
  ok('Datei fürs Handy: zum Herunterladen, nur kommende Spiele (' + z.length + ')', /^attachment; filename="Spiele-mB\.ics"$/.test(r.headers.get('Content-Disposition')) && z.length > 0 && z.every(x => x >= jetzt) && s.endsWith('END:VCALENDAR\r\n') && z.length === [...alle.matchAll(/DTSTART:(\d{8}T\d{6}Z)/g)].filter(x => x[1] >= jetzt).length); }
await schick({id});
ok('ausschalten löscht den Eintrag', !KV.has('k:' + id));

const sommer = 'BEGIN:VEVENT\r\nUID:mB-1-7@handball-eicken\r\nLAST-MODIFIED:20270101T000000Z\r\nDTSTART:20270417T143000Z\r\nSUMMARY:Anwurf Auswärtsspiel: A – ESV m. B-Jugend\r\nEND:VEVENT\r\n';
ok('Sommerzeit richtig', abfahrt(sommer, 45, 30, '20270201T000000Z').includes('Abfahrt (Treffen 15:45)') && abfahrt(sommer, 45, 30).includes('DTSTART:20270417T131500Z'));
ok('Halle nebenan: Ende nach Anfang', /DTSTART:20270417T134500Z\r\nDTEND:20270417T134600Z/.test(abfahrt(sommer, 45, 0)));
ok('gespielt oder ohne Uhrzeit: keine Abfahrt', !abfahrt(sommer.replace('Anwurf ', ''), 45, 30) && !abfahrt(sommer.replace('T143000Z', ''), 45, 30));
kaputt = true;
ok('GitHub gestört: letzte Fassung bleibt oder Fehler, nie leer', (await hol('/kalender/' + id + '/mB.ics')).status === 200 && (await hol('/kalender/' + id + '/mC.ics')).status === 502);
const alt = env.PUSH.get; env.PUSH.get = async () => { throw new Error('KV'); };
ok('Speicher gestört: Fehler statt Kalender ohne Abfahrt', (await hol('/kalender/' + id + '/mB.ics')).status === 502); env.PUSH.get = alt;
ok('Abrufe bei GitHub werden gebündelt (' + abrufe + ')', abrufe <= 6);
rmSync(ziel, {recursive: true, force: true});
console.log(gut + ' richtig, ' + schlecht + ' falsch'); process.exitCode = schlecht ? 1 : 0;
