// Offizielle Schnittstelle im Dienst: ganzes Spiel nachgestellt (ohne Netz). Start: node entwicklung/tests/nuliga_direkt_test.mjs
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// .js des Dienstes als ES-Module laden
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'nuliga-'));
fs.writeFileSync(path.join(tmp, 'package.json'), '{"type":"module"}');
for (const f of ['index.js', 'live.js', 'push.js', 'nuliga.js', 'texte.js', 'versand.js', 'kalender.js']) fs.copyFileSync('worker/src/' + f, path.join(tmp, f));
const {default: dienst, NuligaStand} = await import('file://' + path.join(tmp, 'index.js').replace(/\\/g, '/'));
let fehler = 0;
const ok = (n, x, info) => { console.log((x ? 'OK     ' : 'FEHLER ') + n + (x || info === undefined ? '' : ' ' + JSON.stringify(info))); if (!x) fehler++; };

let now = Date.parse('2027-01-10T14:28:00Z');          // 15:28 Uhr in Deutschland, Anwurf 15:30
Date.now = () => now;
const N = {login: 0, ref: 0, liste: 0, seite: 0, erg: null, loginSt: 200, refSt: 200, listeSt: 200, netz: true, htmlErg: null};
globalThis.fetch = async (u, o = {}) => {
  u = String(u);
  if (u.includes('/data/teams.json')) return Response.json({teams: [{id: 'mB', group: '489951', ch: 'HRWN+26%2F27', club: '32655'}]});
  if (u.includes('/data/mB.json')) return Response.json({team: 'JSG', halbzeitMin: 25, spiele: [
    {nr: 50, datum: new Date(now).toISOString().slice(0, 10), zeit: '15:30', heim: 'JSG', gast: 'Haren', ergebnis: '', meeting: 777},
    {nr: 51, datum: new Date(now).toISOString().slice(0, 10), zeit: '15:30', heim: 'X', gast: 'Y', ergebnis: '', meeting: 778}]});
  if (u.endsWith('/auth/token')) {
    const p = new URLSearchParams(o.body), r = p.get('grant_type') === 'refresh_token';
    r ? N.ref++ : N.login++;
    if (p.get('client_secret') !== 'S&+') return new Response('', {status: 400});
    const st = r ? N.refSt : N.loginSt;
    return st === 200 ? Response.json({access_token: 'TOK', refresh_token: 'REF', expires_in: 300}) : new Response('<html>', {status: st});
  }
  if (u.includes('liveMeetings')) {
    N.liste++;
    if (!N.netz) throw new TypeError('netz');
    if (N.listeSt !== 200) return new Response('', {status: N.listeSt});
    return Response.json({list: N.erg ? [{meetingId: 777, isLive: true, matchesHome: N.erg[0], matchesGuest: N.erg[1], refereeName: 'GEHEIMNAME'}] : []});
  }
  if (u.includes('groupPage')) {
    N.seite++;
    const z = N.htmlErg ? `<a href="groupMeetingReport?meeting=777">${N.htmlErg}</a>` : '';
    return new Response(`<table class="result-set"><tr><th>Nr.</th><th>Heimmannschaft</th></tr><tr><td>So.</td><td>${new Date(now).toISOString().slice(0, 10).split('-').reverse().join('.')}</td><td>15:30</td><td>1</td><td>50</td><td>JSG</td><td>Haren</td><td>${z}</td></tr></table>`, {headers: {'Cache-Control': 'max-age=30', 'Date': new Date(now).toUTCString()}});
  }
  throw new Error('unerwartet ' + u);
};
let speicher, objekte;
function env() {
  speicher = speicher || {}; objekte = {};
  const e = {NULIGA_JSG_CLIENT_ID: 'I', NULIGA_JSG_CLIENT_SECRET: 'S&+', NOTIFY_KEY: 'K'};
  e.NULIGA_STAND = {idFromName: n => n, get: n => objekte[n] = objekte[n] || (() => {
    const m = speicher[n] = speicher[n] || new Map();
    const x = new NuligaStand({storage: {get: async k => m.has(k) ? JSON.parse(m.get(k)) : undefined, put: async (k, v) => { m.set(k, JSON.stringify(v)); }}}, e);
    return {fetch: (u, o) => x.fetch(new Request(u, {}))};
  })()};
  return e;
}
let E = env();
const roh = () => dienst.fetch(new Request('https://d/live?team=mB', {headers: {Origin: 'https://edgar-p-1983.github.io'}}), E);
const live = async () => (await roh()).json();
const weiter = s => { now += s * 1000; };

let j = await live();
ok('vor Anwurf: kein Stand, Spielplan als Reserve', j.quelle === 'spielplan' && !j.spiele['50'], j);
weiter(120); N.erg = [0, 0]; weiter(20); j = await live();
ok('Anwurf 0:0 direkt', j.quelle === 'schnittstelle' && j.spiele['50'].erg === '0:0' && j.spiele['50'].direkt, j);
ok('fremdes Spiel nicht enthalten, keine Namen', !j.spiele['51'] && !JSON.stringify(j).includes('GEHEIM') && ![...speicher['32655'].values()].join().includes('GEHEIM'));
let vor = N.liste; await Promise.all(Array.from({length: 50}, live)); ok('50 Zuschauer gleichzeitig: keine weitere Abfrage', N.liste === vor, N.liste - vor);
weiter(20); vor = N.liste; await Promise.all(Array.from({length: 50}, live)); ok('nach 20 s genau eine Abfrage', N.liste === vor + 1, N.liste - vor);
const seiten = N.seite; vor = N.liste;
for (let i = 1; i <= 210; i++) { weiter(20); N.erg = [Math.floor(i / 8), Math.floor(i / 10)]; j = await live(); if (j.spiele['50'].erg !== N.erg.join(':')) { ok('Stand sofort richtig bei ' + i, false, j); break; } }
ok('70 Minuten: jeder Stand sofort da', j.spiele['50'].erg === '26:21', j);
ok('nur eine Anmeldung, sonst Verlängerungen', N.login === 1 && N.ref >= 14, N);
ok('Spielplanseite nicht gebraucht', N.seite === seiten);
N.erg = [25, 21]; weiter(20); j = await live(); ok('zurückgenommenes Tor sofort', j.spiele['50'].erg === '25:21', j);
E = env(); weiter(20); await live(); ok('Dienst neu gestartet: keine neue Anmeldung', N.login === 1, N);
N.netz = false; weiter(20); j = await live(); ok('kurze Störung: letzter Stand bleibt', j.spiele['50'].erg === '25:21' && j.quelle === 'schnittstelle', j);
N.htmlErg = '24:21'; weiter(60); j = await live(); ok('lange Störung: Spielplan übernimmt', j.quelle === 'spielplan' && j.spiele['50'].erg === '24:21' && !j.spiele['50'].direkt, j);
N.netz = true; N.erg = [27, 21]; weiter(20); j = await live(); ok('Störung vorbei: wieder direkt', j.quelle === 'schnittstelle' && j.spiele['50'].erg === '27:21', j);
const sich = N.erg; N.erg = null; weiter(20); j = await live(); ok('einmal weg: noch nicht beendet', !j.spiele['50'].ende, j);
N.erg = sich; weiter(20); j = await live(); ok('wieder da: läuft weiter', !j.spiele['50'].ende);
N.erg = null; weiter(20); await live(); weiter(20); j = await live(); ok('zweimal weg: beendet, Stand bleibt', j.spiele['50'].ende === true && j.spiele['50'].erg === '27:21', j);
ok('nach Ende seltener', Date.parse(j.neu) - now === 60000);
weiter(600); j = await live(); ok('bleibt beendet', j.spiele['50'].ende === true && j.spiele['50'].erg === '27:21', j);

// Niemand hat das Ende gesehen: alter Zwischenstand darf nicht als Endstand gelten
speicher = null; E = env(); now = Date.parse('2027-01-11T14:50:00Z'); N.erg = [5, 4]; await live(); N.erg = null; N.htmlErg = '30:20'; weiter(3000); await live(); weiter(20); j = await live();
ok('Ende nicht gesehen: Stand aus dem Spielplan', j.spiele['50'].erg === '30:20' && !j.spiele['50'].ende, j);
// Gesperrte Anmeldung
speicher = null; E = env(); now = Date.parse('2027-01-12T14:35:00Z'); N.login = 0; N.loginSt = 403; N.htmlErg = '3:2';
for (let i = 0; i < 180; i++) { j = await live(); weiter(20); }
ok('Anmeldung gesperrt: höchstens 4 Versuche pro Stunde, Spielplan hilft', N.login <= 4 && j.quelle === 'spielplan' && j.spiele['50'].erg === '3:2', [N.login, j]);
// Verlängerung abgelaufen
speicher = null; E = env(); now = Date.parse('2027-01-13T14:35:00Z'); N.login = 0; N.loginSt = 200; N.refSt = 400; N.erg = [1, 0];
for (let i = 0; i < 180; i++) { await live(); weiter(20); }
ok('Verlängern unmöglich: höchstens 4 Anmeldungen pro Stunde', N.login <= 4, N.login);
const p = await (await dienst.fetch(new Request('https://d/nuliga', {headers: {Authorization: 'Bearer K'}}), E)).text();
ok('Prüfung ohne Schlüssel im Text', !/TOK|REF|S&/.test(p), p);
ok('Prüfung nur mit Zugang', (await dienst.fetch(new Request('https://d/nuliga'), E)).status === 401);
fs.rmSync(tmp, {recursive: true, force: true});
console.log(fehler ? fehler + ' Fehler' : 'alles gut'); process.exit(fehler ? 1 : 0);
