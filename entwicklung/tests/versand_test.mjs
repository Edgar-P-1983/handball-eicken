// Mitteilungen: ein ganzes Wochenende nachgestellt (ohne Netz, mit eigener Uhr). Start: node entwicklung/tests/versand_test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'versand-'));
fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
for (const f of fs.readdirSync('worker/src')) fs.copyFileSync('worker/src/' + f, path.join(tmp, f));
const lade = f => import('file://' + path.join(tmp, f).replace(/\\/g, '/'));
const {default: dienst, NuligaStand, Versand} = await lade('index.js');
const {neuigkeiten} = await lade('nuliga.js');
const {zeitpunkt, tagsueber} = await lade('versand.js');
let fehler = 0;
const ok = (n, x, info) => { console.log((x ? 'OK     ' : 'FEHLER ') + n + (x || info === undefined ? '' : ' ' + JSON.stringify(info))); if (!x) fehler++; };

// ---------- Uhr
let now = zeitpunkt('2027-01-08', '12:00');
Date.now = () => now;
const uhr = t => new Date(t).toLocaleString('de-DE', {timeZone: 'Europe/Berlin', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit'}).replace(',', '');
ok('Zeitzone Winter/Sommer', new Date(zeitpunkt('2027-01-10', '15:30')).toISOString() === '2027-01-10T14:30:00.000Z' && new Date(zeitpunkt('2027-04-18', '14:00')).toISOString() === '2027-04-18T12:00:00.000Z');
ok('nachts bis 8 Uhr warten', tagsueber(zeitpunkt('2027-01-09', '04:23')) === zeitpunkt('2027-01-09', '08:00') && tagsueber(zeitpunkt('2027-01-09', '22:00')) === zeitpunkt('2027-01-10', '08:00') && tagsueber(zeitpunkt('2027-01-09', '12:00')) === 0);

// ---------- Geräte: entschlüsseln wie ein Browser
const u64 = b => Buffer.from(b).toString('base64url');
const geraete = {}, post = [], neue = [], NEUE = new Set(['einz', 'fahr', 'beid', 'umgest', 'aus', 'spaet', 'wahl', 'still']);   // neue: Geräte mit einzelnen Spielen
function geraet(name) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16), endpoint = 'https://web.push.apple.com/' + name;
  return geraete[endpoint] = {name, ecdh, auth, endpoint, keys: {p256dh: u64(ecdh.getPublicKey()), auth: u64(auth)}, status: 201};
}
function lesen(body, c) {
  const salt = body.subarray(0, 16), asPub = body.subarray(21, 86), ct = body.subarray(86), ua = c.ecdh.getPublicKey();
  const h = (i, s, n, l) => Buffer.from(crypto.hkdfSync('sha256', i, s, n, l));
  const ikm = h(c.ecdh.computeSecret(asPub), c.auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32);
  const d = crypto.createDecipheriv('aes-128-gcm', h(ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16), h(ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  return JSON.parse(pt.subarray(0, pt.lastIndexOf(2)).toString('utf8'));
}

// ---------- Netz
const J = 'JSG Eicken-Buer-Oldendorf', E3 = 'Eickener SpVg III';
const tab = [{team: 'x', tore: '1:1'}];
const D = {
  mB: {team: J, halbzeitMin: 25, tabelle: tab, hallen: {a: {name: 'Sporthalle Eicken-Bruche'}, b: {name: 'Grönenberghalle'}}, spiele: [
    {nr: 39, datum: '2027-01-10', zeit: '15:30', halle: 'a', heim: J, gast: 'TuS Haren II', ergebnis: '', meeting: 777},
    {nr: 45, datum: '2027-01-23', zeit: '15:30', halle: 'a', heim: J, gast: 'HSG Osnabrück', ergebnis: '', meeting: 780},
    {nr: 40, datum: '2027-01-10', zeit: '11:00', halle: 'a', heim: 'Fremd', gast: 'Fremd II', ergebnis: '', meeting: 700}]},
  herren3: {team: E3, halbzeitMin: 30, tabelle: tab, hallen: {}, spiele: [{nr: 60, datum: '2027-01-10', zeit: '13:00', halle: 'c', heim: 'SG Teuto Handball II', gast: E3, ergebnis: '', meeting: 888}]},
  mF: {team: J, halbzeitMin: 15, tabelle: [{team: 'x'}], hallen: {}, spiele: [{nr: 7, datum: '2027-01-10', zeit: '15:30', halle: 'a', heim: J, gast: 'TV Bissendorf-Holte', ergebnis: '', meeting: 999}]},
};
const T = {stand: 's1', teams: [
  {id: 'mB', label: 'Männliche B-Jugend', bar: 'B-Jugend', barSub: 'männlich', club: '32655', group: '1', ch: 'x'},
  {id: 'mF', label: 'Männliche F-Jugend', bar: 'F-Jugend', barSub: 'männlich', club: '32655', group: '2', ch: 'x'},
  {id: 'herren3', label: '3. Herren', bar: '3. Herren', barSub: '', club: '32392', group: '3', ch: 'x'}]};
const live = {};       // meetingId → {h, a, hh, hg}
let apiAus = false, apiLeer = false, abfragen = 0, anmeldungen = 0;
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (geraete[u]) { const g = geraete[u]; (NEUE.has(g.name) ? neue : post).push({t: now, an: g.name, ttl: +o.headers.TTL, eilig: o.headers.Urgency, ...lesen(Buffer.from(o.body), g)}); return new Response('', {status: g.status}); }
  if (u.includes('/data/teams.json')) return Response.json(T);
  if (u.includes('/data/fenster.json')) return Response.json({fenster: []});
  const m = /\/data\/(\w+)\.json/.exec(u); if (m) return Response.json(D[m[1]]);
  if (u.endsWith('/auth/token')) { if (new URLSearchParams(o.body).get('grant_type') !== 'refresh_token') anmeldungen++; return Response.json({access_token: 'TOK', refresh_token: 'REF', expires_in: 300}); }
  if (u.includes('liveMeetings')) {
    abfragen++;
    if (apiAus) throw new TypeError('netz');
    return Response.json({list: apiLeer ? [] : Object.entries(live).map(([id, x]) => ({meetingId: +id, isLive: true, matchesHome: x.h, matchesGuest: x.a, halftimeMatchesHome: x.hh ?? null, halftimeMatchesGuest: x.hg ?? null, refereeName: 'GEHEIM'}))});
  }
  throw new Error('unerwartet ' + u);
};

// ---------- Cloudflare nachgebaut: KV, Durable Objects mit Wecker, Zeitplan
const kvm = new Map();
const KV = {
  async get(k, t) { const v = kvm.get(k); return v ? (t === 'json' ? JSON.parse(v.v) : v.v) : null; },
  async put(k, v, o = {}) { kvm.set(k, {v, meta: o.metadata}); }, async delete(k) { kvm.delete(k); },
  async list({prefix}) { return {keys: [...kvm.keys()].filter(k => k.startsWith(prefix)).sort().map(k => ({name: k, metadata: kvm.get(k).meta})), list_complete: true}; },
};
const {privateKey} = crypto.generateKeyPairSync('ec', {namedCurve: 'P-256'});
const env = {PUSH: KV, VAPID_JWK: JSON.stringify(privateKey.export({format: 'jwk'})), NOTIFY_KEY: 'K', NULIGA_CLIENT_ID: 'I', NULIGA_CLIENT_SECRET: 'S', NULIGA_JSG_CLIENT_ID: 'I', NULIGA_JSG_CLIENT_SECRET: 'S'};
const stellen = [];
const ns = Klasse => { const da = {}; return {idFromName: n => n, get: n => da[n] = da[n] || (() => {
  const m = new Map(), s = {wecker: null, m};
  const st = {get: async k => m.has(k) ? JSON.parse(m.get(k)) : undefined, delete: async k => m.delete(k),
    put: async (k, v) => { if (typeof k === 'object') for (const [a, b] of Object.entries(k)) m.set(a, JSON.stringify(b)); else m.set(k, JSON.stringify(v)); },
    setAlarm: async t => { s.wecker = +t; }, getAlarm: async () => s.wecker};
  s.obj = new Klasse({storage: st}, env); stellen.push(s);
  return {fetch: (u, o) => s.obj.fetch(new Request(u, o || {}))};
})()}; };
env.NULIGA_STAND = ns(NuligaStand); env.VERSAND = ns(Versand);
async function cron() { const p = []; await dienst.scheduled({scheduledTime: now}, env, {waitUntil: x => p.push(x)}); await Promise.all(p); }
let naechsterCron = Math.ceil(now / 300000) * 300000;
// Uhr bis „bis“ vorstellen; schritt(t) ändert unterwegs die Spielstände
async function bis(ziel, schritt) {
  for (;;) {
    const w = stellen.filter(s => s.wecker !== null).map(s => s.wecker);
    const t = Math.max(now, Math.min(naechsterCron, ...w));
    if (t > ziel) { now = ziel; if (schritt) schritt(now); return; }
    now = t; if (schritt) schritt(now);
    if (naechsterCron <= t) { naechsterCron += 300000; await cron(); }
    for (const s of stellen) if (s.wecker !== null && s.wecker <= t) { s.wecker = null; await s.obj.alarm(); }
  }
}
const app = (p, b) => dienst.fetch(new Request('https://d' + p, {method: 'POST', headers: {Origin: 'https://edgar-p-1983.github.io'}, body: JSON.stringify(b)}), env);
const anmelden = (g, teams, arten) => app('/push/subscribe', {sub: {endpoint: g.endpoint, keys: g.keys}, teams, arten});
const fuer = n => post.filter(x => x.an === n);
const zeig = l => l.forEach(x => console.log('         ' + uhr(x.t) + '  ' + x.an.padEnd(6) + x.title + ' | ' + x.body.replace(/\n/g, ' / ')));
const Z = (d, z) => zeitpunkt('2027-01-' + d, z);

const alles = geraet('alles'), alt = geraet('alt'), nurAn = geraet('nurAn'), papa = geraet('papa'), weg = geraet('weg');
await anmelden(alles, ['mB', 'mF', 'herren3'], ['erg', 'hz', 'an', 'vor', 'neu']);
await anmelden(alt, ['mB']);                       // Fassung ohne Auswahl
await anmelden(nurAn, ['mB'], ['an']);
await anmelden(papa, ['herren3'], ['vor', 'neu']);
await anmelden(weg, ['mB'], ['vor']); weg.status = 410;
for (let i = 0; i < 25; i++) await anmelden(geraet('v' + i), ['mB'], ['hz']);

// Einzelne Spiele: [Mannschaft, Spiel, alle Meldungen, Treffen, Fahrt]
const einz = geraet('einz'), fahr = geraet('fahr'), beid = geraet('beid'), umgest = geraet('umgest'), aus = geraet('aus'), spaet = geraet('spaet');
const spiel = async (g, teams, arten, spiele) => (await app('/push/subscribe', {sub: {endpoint: g.endpoint, keys: g.keys}, teams, arten, spiele})).json();
const titel = n => neue.filter(x => x.an === n).map(x => uhr(x.t).slice(-8, -3) + ' ' + x.title);
await spiel(einz, [], ['erg'], [['mB', 39, 1, null, null], ['mB', '45', 1, null, null]]);
await spiel(fahr, [], ['erg'], [['mB', '39', 0, 60, 36]]);
await spiel(beid, ['mF'], ['vor'], [['herren3', '60', 1, 45, 25], ['mB', '45', 0, 60, 30]]);
// Mannschaft ganz an, aber zu mB 39 nur Anpfiff und Abfahrt bzw. gar nichts; zu mB 45 nur „verlegt“
const wahl = geraet('wahl'), still = geraet('still'), ALLE = ['erg', 'hz', 'an', 'vor', 'neu'];
await spiel(wahl, ['mB'], ALLE, [['mB', '39', ['an', 'quatsch'], 45, 10], ['mB', '45', ['neu'], null, null]]);
await spiel(still, ['mB', 'herren3'], ALLE, [['mB', '39', [], null, null], ['mB', '45', [], null, null], ['herren3', '60', 0, 30, 20]]);
const murks = await spiel(aus, [], ['erg'], [['mB', '1', 0, null, 5], ['<x>', '1', 1], 'x', ['mB', '2', 0, 999, 5], [['a'], '3', 1]]);
ok('unsinnige Spiele werden verworfen, leeres Abo nicht gespeichert', !murks.teams.length && !murks.spiele && ![...kvm.values()].some(x => x.v.includes('/aus"')), murks);

// ---------- Freitag: Plan wird gemerkt, noch nichts gemeldet
await bis(Z('08', '18:30'));
ok('erster Blick auf den Spielplan: keine Meldung', post.length === 0, post);
// ---------- Samstag früh: Spiel verlegt
T.stand = 's2'; D.mB.spiele[1] = {...D.mB.spiele[1], datum: '2027-01-24', zeit: '14:00', halle: 'b'};
now = Z('09', '04:30'); naechsterCron = now;
await bis(Z('09', '07:59')); ok('nachts keine Meldung', post.length === 0, post);
await bis(Z('09', '08:05')); zeig(post);
ok('verlegt: um 8 Uhr, nur wer es will', post.length === 1 && post[0].an === 'alles' && uhr(post[0].t).includes('08:00') && post[0].title === 'Männl. B · Spiel verlegt' && /^gegen .+\nNeu: So\. 24\.01\., 14:00 Uhr\nGrönenberghalle/.test(post[0].body) && post[0].art === 'neu', post);
post.length = 0;
// ---------- Samstag 18 Uhr: Erinnerung
await bis(Z('09', '23:00')); zeig(post);
ok('Erinnerung genau einmal je Gerät um 18 Uhr', post.length === 3 && post.every(x => uhr(x.t).includes('18:00')), post.length);
ok('mehrere Spiele zusammengefasst', fuer('alles')[0].title === 'Morgen 3 Spiele' && fuer('alles')[0].art === 'vor' && fuer('alles')[0].body.startsWith('13:00 3. Herren gegen SG Teuto'), fuer('alles')[0]);
ok('ein Spiel: auswärts', fuer('papa')[0].title === '3. Herren · Morgen 13:00' && /^gegen SG Teuto.*\nAuswärtsspiel$/.test(fuer('papa')[0].body), fuer('papa')[0]);
ok('abgelaufenes Gerät gelöscht', ![...kvm.values()].some(v => v.v.includes('/weg"')));
post.length = 0;

// ---------- Sonntag: 3. Herren mit Störung, mB mit allem, mF ohne Tore
const min = (a, t) => (t - a) / 60000;
const anH = Z('10', '13:06');                       // beginnt 6 Minuten später
await bis(Z('10', '15:00'), t => {
  const m = min(anH, t);
  if (m >= -1 && m < 78) live[888] = {h: Math.max(0, Math.floor(m / 2.5)), a: Math.max(0, Math.floor(m / 3)), ...(m >= 33 ? {hh: 13, hg: 11} : {})}; else delete live[888];
  apiLeer = m > 50 && m < 52;                      // Liste zwei Minuten lang leer
  apiAus = m > 60 && m < 62;                       // Schnittstelle zwei Minuten weg
});
zeig(fuer('alles'));
ok('3. Herren: Anpfiff, Halbzeit, Endstand – je einmal', fuer('alles').map(x => x.art + ' ' + x.title).join('|') === 'an 3. Herren · Jetzt live|hz 3. Herren · Halbzeit 11:13|ende 3. Herren · Verloren 25:31' && fuer('alles').every(x => /^gegen SG Teuto/.test(x.body)), fuer('alles').map(x => x.title));
ok('Anpfiff erst, wenn das Spiel wirklich in der Liste steht', Math.abs(min(anH, fuer('alles')[0].t)) <= 1.5);
ok('Endstand höchstens 90 Sekunden nach Ende', min(anH, fuer('alles')[2].t) - 78 <= 1.5 && min(anH, fuer('alles')[2].t) > 78, min(anH, fuer('alles')[2].t));
ok('Anpfiff und Halbzeit öffnen den Ticker, Endstand das Spiel', /&l=1$/.test(fuer('alles')[0].url) && /&l=1$/.test(fuer('alles')[1].url) && /t=herren3&g=60$/.test(fuer('alles')[2].url), fuer('alles').map(x => x.url));
ok('gleiche Kennung: neue Mitteilung ersetzt die alte', new Set(fuer('alles').map(x => x.tag)).size === 1);
ok('eilig und nicht zu lange nachgereicht', fuer('alles').every(x => x.eilig === 'high') && fuer('alles').map(x => x.ttl).join() === '900,1200,21600');
ok('andere Geräte still', post.length === 3, post.map(x => x.an));
post.length = 0;
const an = Z('10', '15:30');
await bis(Z('10', '17:30'), t => {
  const m = min(an, t);
  if (m >= -4 && m < 65) { live[777] = {h: Math.max(0, Math.floor(Math.min(m, 63) / 2.4)), a: Math.max(0, Math.floor(Math.min(m, 63) / 3)), ...(m >= 26 ? {hh: 10, hg: 8} : {})}; live[999] = {h: 0, a: 0}; } else { delete live[777]; delete live[999]; }
});
zeig(post.filter(x => !/^v\d/.test(x.an)));
ok('mB: alle Arten', fuer('alles').filter(x => x.tag.includes('mB')).map(x => x.art + ' ' + x.title).join('|') === 'an Männl. B · Jetzt live|hz Männl. B · Halbzeit 10:8|erg Männl. B · Sieg 26:21', fuer('alles').map(x => x.title));
ok('Anpfiff nicht vor der Anwurfzeit', fuer('nurAn').length === 1 && min(an, fuer('nurAn')[0].t) >= 0 && min(an, fuer('nurAn')[0].t) < 0.7, fuer('nurAn'));
ok('bisherige Anmeldung bekommt nur den Endstand', fuer('alt').map(x => x.title).join() === 'Männl. B · Sieg 26:21', fuer('alt'));
ok('F-Jugend (nur Punkte): Anpfiff, sonst nichts', fuer('alles').filter(x => x.tag.includes('mF')).length === 1);
const v = post.filter(x => /^v\d/.test(x.an));
ok('25 Geräte in Gruppen: jedes genau einmal, in Sekunden', v.length === 25 && new Set(v.map(x => x.an)).size === 25 && Math.max(...v.map(x => x.t)) - Math.min(...v.map(x => x.t)) < 5000, v.length);
ok('keine Namen gespeichert', !stellen.some(s => [...s.m.values()].join().includes('GEHEIM')));
ok('nur eine Anmeldung je Verein, höchstens 3 Abfragen pro Minute', anmeldungen === 2 && abfragen < 3 * 310, [anmeldungen, abfragen]);
const vorher = abfragen; await bis(Z('10', '21:00')); ok('nach den Spielen keine Abfragen mehr', abfragen - vorher < 5, abfragen - vorher);

// ---------- Einzelne Spiele und Abfahrt
neue.forEach(x => console.log('         ' + uhr(x.t) + '  ' + x.an.padEnd(6) + x.title + ' | ' + x.body.replace(/\n/g, ' / ')));
ok('nur dieses Spiel: verlegt, Erinnerung, Anpfiff, Halbzeit, Endstand', titel('einz').join('|') === '08:00 Männl. B · Spiel verlegt|18:00 Männl. B · Morgen 15:30|15:30 Männl. B · Jetzt live|' + titel('einz').slice(3).join('|') && titel('einz').length === 5 && /Halbzeit 10:8/.test(titel('einz')[3]) && /Sieg 26:21/.test(titel('einz')[4]), titel('einz'));
const f1 = neue.filter(x => x.an === 'fahr');
ok('Abfahrt: genau einmal, 10 Minuten vorher, mit Treffen und Anpfiff', f1.length === 1 && titel('fahr')[0] === '13:44 Männl. B · Abfahrt 13:54' && f1[0].body === 'gegen TuS Haren II\nTreffen 14:30, Anpfiff 15:30' && f1[0].art === 'ab' && f1[0].eilig === 'high' && /t=mB&g=39$/.test(f1[0].url), f1);
ok('Spiel und Abfahrt zusammen, dazu die Mannschaft mF nur mit Erinnerung', titel('beid')[0] === '18:00 Morgen 2 Spiele' && titel('beid')[1] === '11:40 3. Herren · Abfahrt 11:50' && titel('beid').length === 5, titel('beid'));
ok('eigene Auswahl für ein Spiel gilt statt der Mannschaft', titel('wahl').join('|') === '08:00 Männl. B · Spiel verlegt|14:25 Männl. B · Abfahrt 14:35|15:30 Männl. B · Jetzt live', titel('wahl'));
ok('ein Spiel ganz aus, das andere wie die Mannschaft und mit Abfahrt', titel('still').length === 5 && titel('still').join('|').startsWith('18:00 3. Herren · Morgen 13:00|12:00 3. Herren · Abfahrt 12:10|13:05 3. Herren · Jetzt live'), titel('still'));

// ---------- Später kommt das amtliche Ergebnis über die GitHub-Automatik
post.length = 0;
const notify = async e => (await dienst.fetch(new Request('https://d/notify', {method: 'POST', headers: {Authorization: 'Bearer K'}, body: JSON.stringify({events: e})}), env)).json();
const basis = {team: 'mB', nr: '39', title: 'Männl. B · Sieg 26:21', body: 'x', kurz: 'Männl. B · Sieg 26:21 x', art: 'erg', url: 'https://edgar-p-1983.github.io/handball-eicken/?t=mB&g=39'};
let j = await notify([basis]); ok('gleiches Ergebnis: nicht noch einmal', post.length === 0 && j.events.length === 0, j);
j = await notify([{...basis, team: 'herren3', nr: '60', title: '3. Herren · Verloren 26:31', art: 'ende'}]);
ok('anderes Ergebnis: korrigiert', fuer('alles')[0]?.title === '3. Herren · Verloren 26:31 (korrigiert)' && fuer('alles')[0].art === 'ende' && !fuer('papa').length, post);
post.length = 0; j = await notify([{...basis, nr: '99', title: 'Männl. B · Sieg 5:4'}]);
ok('Spiel ohne Live-Ticker: wie bisher, nur an „Endstand“', post.map(x => x.an).sort().join() === 'alles,alt', post.map(x => x.an));

// ---------- An- und Abmelden, Test
post.length = 0; await app('/push/test', {endpoint: alles.endpoint, liste: [{title: 'A', body: '1'}, {title: 'B', body: '2', url: 'https://boese.example/'}]});
ok('Test-Mitteilungen: mehrere Beispiele, fremde Adresse ersetzt', post.length === 2 && post[1].url === 'https://edgar-p-1983.github.io/handball-eicken/' && post[0].tag !== post[1].tag, post);
const umzug = geraet('umzug'); await app('/push/subscribe', {sub: {endpoint: umzug.endpoint, keys: umzug.keys}, old: nurAn.endpoint});
const rec = [...kvm.values()].map(x => x.v).find(x => x.includes('/umzug"'));
ok('Umzug des Abos behält Mannschaften und Arten', rec && JSON.parse(rec).n.join() === 'an' && JSON.parse(rec).t.join() === 'mB', rec);
await anmelden(umzug, ['mB'], []); ok('alle Arten aus: Abo gelöscht', ![...kvm.values()].some(x => x.v.includes('/umzug"')));
const s = await (await dienst.fetch(new Request('https://d/versand', {headers: {Authorization: 'Bearer K'}}), env)).json();
ok('Prüfung zeigt nur Zahlen', s.plan.mannschaften === 3 && s.letzte.length > 5 && !JSON.stringify(s).includes('push.apple'), s);
ok('Prüfung nur mit Zugang', (await dienst.fetch(new Request('https://d/versand'), env)).status === 401);

// ---------- 24. Januar: verlegtes Spiel, Einstellungen kurz vor der Meldung geändert
neue.length = 0; now = Z('24', '08:00'); naechsterCron = now;
await spiel(umgest, [], ['erg'], [['mB', '45', 0, 90, 20]]);            // Abfahrt 12:10, Meldung 12:00
await spiel(aus, [], ['erg'], [['mB', '45', 0, 60, 50]]);               // ebenso
await bis(Z('24', '11:57'));
ok('vorher nichts', neue.length === 0, neue);
await spiel(umgest, [], ['erg'], [['mB', '45', 0, 60, 20]]);            // jetzt Abfahrt 12:40
await spiel(aus, [], ['erg'], []);
await spiel(spaet, [], ['erg'], [['mB', '45', 0, 90, 25]]);             // Abfahrt 12:05: Meldung wäre 11:55 gewesen
await bis(Z('24', '13:55'));
ok('neue Uhrzeit nach der Verlegung gilt', titel('beid').join() === '12:20 Männl. B · Abfahrt 12:30', titel('beid'));
ok('Treffen kurz vorher geändert: nur die neue Zeit', titel('umgest').join() === '12:30 Männl. B · Abfahrt 12:40', titel('umgest'));
ok('kurz vorher ausgeschaltet: keine Meldung, Abo gelöscht', !titel('aus').length && ![...kvm.values()].some(x => x.v.includes('/aus"')), titel('aus'));
ok('spät eingeschaltet: Meldung kommt noch vor der Abfahrt', titel('spaet').join() === '12:00 Männl. B · Abfahrt 12:05', titel('spaet'));
const um2 = geraet('beid2'); NEUE.add('beid2'); await app('/push/subscribe', {sub: {endpoint: um2.endpoint, keys: um2.keys}, old: beid.endpoint});
const r2 = JSON.parse([...kvm.values()].map(x => x.v).find(x => x.includes('/beid2"')) || '{}');
ok('Umzug behält einzelne Spiele, ältere App ebenso', (r2.g || []).length === 2 && r2.t.join() === 'mF', r2);
await anmelden(um2, ['mF', 'mB'], ['vor']); ok('ältere App ohne Spiele löscht sie nicht', JSON.parse([...kvm.values()].map(x => x.v).find(x => x.includes('/beid2"'))).g.length === 2);

// ---------- Einzelfälle der Überwachung
const lauf = (g, l) => l.flatMap(([m, s]) => neuigkeiten(g, s, g.an + m * 60000).map(x => x + '@' + m));
const G = () => ({an: Z('17', '15:00'), hz: 25});
ok('mitten im Spiel zugeschaltet: Anpfiff nicht nachreichen', lauf(G(), [[20, {erg: '9:8'}], [31, {erg: '12:9', hz: '12:9'}]]).join() === 'hz@31');
ok('nach der Pause zugeschaltet: Halbzeit nicht nachreichen', lauf(G(), [[40, {erg: '15:12', hz: '12:9'}], [41, {erg: '15:12', hz: '12:9'}]]).join() === '');
const e = m => G().an + m * 60000;
ok('Abbruch nach 20 Minuten: kein Endstand', lauf(G(), [[-1], [0, {erg: '0:0'}], [25, {erg: '5:4', ende: e(20)}]]).join() === 'an@0');
ok('Endstand nach Wiederauftauchen berichtigt', lauf(G(), [[-1], [0, {erg: '0:0'}], [58, {erg: '20:20', ende: e(57)}], [59, {erg: '20:20'}], [66, {erg: '22:21', ende: e(65)}]]).join() === 'an@0,erg@58,erg@66');
fs.rmSync(tmp, {recursive: true, force: true});
console.log(fehler ? fehler + ' Fehler' : 'alles gut'); process.exit(fehler ? 1 : 0);
