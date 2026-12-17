import crypto from 'node:crypto';
import {createRequire} from 'node:module';
const require = createRequire('/tmp/wt/');
const ece = require('http_ece');
import {encrypt, b64uDec, b64uEnc} from '../../worker/src/push.js';
import w from '../../worker/src/index.js';
let ok = 0, bad = 0;
const check = (name, cond, extra = '') => { cond ? ok++ : bad++; console.log((cond ? 'OK  ' : 'FAIL') + ' ' + name + (extra ? '  ' + extra : '')); };

// --- Empfänger (Browser) simulieren
function client() {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return {ecdh, auth, keys: {p256dh: b64uEnc(ecdh.getPublicKey()), auth: b64uEnc(auth)}};
}
// unabhängige Entschlüsselung nach RFC 8291 mit Node-crypto
function decryptManual(body, c) {
  const salt = body.subarray(0, 16), rs = body.readUInt32BE(16), idlen = body[20], asPub = body.subarray(21, 21 + idlen), ct = body.subarray(21 + idlen);
  const shared = c.ecdh.computeSecret(asPub);
  const ua = c.ecdh.getPublicKey();
  const ikm = Buffer.from(crypto.hkdfSync('sha256', shared, c.auth, Buffer.concat([Buffer.from('WebPush: info\0'), ua, asPub]), 32));
  const cek = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: aes128gcm\0'), 16));
  const nonce = Buffer.from(crypto.hkdfSync('sha256', ikm, salt, Buffer.from('Content-Encoding: nonce\0'), 12));
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const pt = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  let end = pt.length - 1; while (end >= 0 && pt[end] === 0) end--;
  return {rs, idlen, delim: pt[end], text: pt.subarray(0, end).toString('utf8')};
}
const c1 = client();
const msg = JSON.stringify({title: '1. Herren: Sieg', body: 'Eickener SpVg – TuS Bramsche 31:28 äöü ✓'});
const body = Buffer.from(await encrypt(msg, c1.keys.p256dh, c1.keys.auth));
const m = decryptManual(body, c1);
check('RFC 8291: eigene Entschlüsselung', m.text === msg && m.delim === 2 && m.rs === 4096 && m.idlen === 65);
const viaEce = ece.decrypt(body, {version: 'aes128gcm', privateKey: c1.ecdh, authSecret: c1.keys.auth});
check('RFC 8291: Referenz-Bibliothek http_ece', viaEce.toString('utf8') === msg);
const body2 = Buffer.from(await encrypt(msg, c1.keys.p256dh, c1.keys.auth));
check('jedes Mal anderer Schlüssel/Salt', !body2.equals(body));
let threw = false; try { await encrypt('x', 'AAAA', c1.keys.auth); } catch (e) { threw = true; }
check('ungültiger Abo-Schlüssel wird abgelehnt', threw);

// --- VAPID-Schlüssel wie im Workflow
const {privateKey, publicKey} = crypto.generateKeyPairSync('ec', {namedCurve: 'P-256'});
const VAPID_JWK = JSON.stringify(privateKey.export({format: 'jwk'}));
const pubRaw = publicKey.export({format: 'jwk'});

// --- KV-Speicher nachbauen
function kv() {
  const m = new Map(); let ops = 0;
  return {
    m, get ops() { return ops; },
    async get(k, t) { ops++; const v = m.get(k); if (!v) return null; return t === 'json' ? JSON.parse(v.v) : v.v; },
    async put(k, v, o = {}) { ops++; m.set(k, {v, meta: o.metadata}); },
    async delete(k) { ops++; m.delete(k); },
    async list({prefix = '', cursor} = {}) { ops++; const ks = [...m.keys()].filter(k => k.startsWith(prefix)).sort(); const st = cursor ? +cursor : 0; const page = ks.slice(st, st + 4); return {keys: page.map(k => ({name: k, metadata: m.get(k).meta})), list_complete: st + 4 >= ks.length, cursor: String(st + 4)}; },
  };
}
const KV = kv();
const env = {VAPID_JWK, PUSH: KV, NOTIFY_KEY: 'geheim123', ORS_API_KEY: 'k'};
const O = 'https://edgar-p-1983.github.io';
const call = (method, path, body, headers = {}) => w.fetch(new Request('https://esv-handball.esv-eicken.workers.dev' + path, {method, headers: {'Content-Type': 'application/json', ...headers}, body: body ? JSON.stringify(body) : undefined}), env);
const app = (method, path, body) => call(method, path, body, {Origin: O});

// Push-Dienst nachbauen: entschlüsselt und prüft das Token
const pushed = []; let pushStatus = {};
const clients = {};
globalThis.fetch = async (url, opt = {}) => {
  url = String(url);
  const c = clients[url];
  if (!c) return new Response('?', {status: 500});
  const auth = opt.headers.Authorization;
  const mm = /^vapid t=([^,]+), k=(.+)$/.exec(auth);
  const [h, p, s] = mm[1].split('.');
  const claims = JSON.parse(Buffer.from(b64uDec(p)).toString());
  const vOk = crypto.verify('sha256', Buffer.from(h + '.' + p), {key: publicKey, dsaEncoding: 'ieee-p1363'}, Buffer.from(b64uDec(s)));
  const kOk = mm[2] === b64uEnc(Buffer.concat([Buffer.from([4]), Buffer.from(pubRaw.x, 'base64url'), Buffer.from(pubRaw.y, 'base64url')]));
  const text = decryptManual(Buffer.from(opt.body), c).text;
  pushed.push({url, claims, vOk, kOk, payload: JSON.parse(text), headers: opt.headers});
  return new Response('', {status: pushStatus[url] || 201});
};

// Schlüssel abrufen
let r = await app('GET', '/push/key');
const key = (await r.json()).key;
check('/push/key liefert öffentlichen Schlüssel', r.status === 200 && b64uDec(key).length === 65 && r.headers.get('access-control-allow-origin') === O);
r = await call('GET', '/push/key', null, {Origin: 'https://example.com'});
check('/push/key fremde Seite abgelehnt', r.status === 403);
r = await call('OPTIONS', '/push/subscribe', null, {Origin: O});
check('Preflight erlaubt POST + Content-Type', r.status === 204 && /POST/.test(r.headers.get('access-control-allow-methods')) && /Content-Type/.test(r.headers.get('access-control-allow-headers')));

// Abos anlegen: 13 Geräte
const devs = [];
for (let i = 0; i < 13; i++) {
  const c = client();
  const host = ['https://fcm.googleapis.com/fcm/send/', 'https://web.push.apple.com/QG', 'https://updates.push.services.mozilla.com/wpush/v2/'][i % 3];
  c.endpoint = host + 'dev' + i + 'x'.repeat(140);
  clients[c.endpoint] = c; devs.push(c);
  const teams = i < 10 ? ['herren1'] : i < 12 ? ['mC', 'herren1'] : ['wD'];
  r = await app('POST', '/push/subscribe', {sub: {endpoint: c.endpoint, keys: c.keys}, teams});
  if (r.status !== 200) console.log(await r.text());
}
check('13 Abos gespeichert', [...KV.m.keys()].filter(k => k.startsWith('s:')).length === 13);
const anyMeta = [...KV.m.values()].find(v => v.meta && v.meta.e);
check('Metadaten enthalten das Abo', !!anyMeta && anyMeta.meta.t.length >= 1);
r = await app('POST', '/push/subscribe', {sub: {endpoint: 'https://evil.example.com/x', keys: devs[0].keys}, teams: ['herren1']});
check('fremder Push-Server abgelehnt', r.status === 400);
r = await app('POST', '/push/subscribe', {sub: {endpoint: devs[0].endpoint, keys: {p256dh: 'abc', auth: 'x'}}, teams: ['herren1']});
check('kaputte Schlüssel abgelehnt', r.status === 400);

// Notify ohne / mit falschem Zugang
r = await call('POST', '/notify', {events: []});
check('/notify ohne Zugang 401', r.status === 401);
r = await call('POST', '/notify', {events: []}, {Authorization: 'Bearer falsch'});
check('/notify falscher Zugang 401', r.status === 401);

// Ergebnis 1. Herren → 12 Empfänger, in Seiten zu 10
const ev = [{team: 'herren1', nr: 105053, title: '1. Herren: Sieg', body: 'Eickener SpVg – TuS Bramsche 31:28', url: 'https://edgar-p-1983.github.io/handball-eicken/?t=herren1&g=105053'}];
pushStatus[devs[3].endpoint] = 410;
r = await call('POST', '/notify', {events: ev}, {Authorization: 'Bearer geheim123'});
let j = await r.json();
check('Seite 1: 6 verschickt, weiter, 12 offen', r.status === 200 && j.rest === 12 && typeof j.next === 'string' && j.sent + j.failed === 6, JSON.stringify({sent: j.sent, failed: j.failed, removed: j.removed, codes: j.codes}));
check('abgelaufenes Abo (410) gelöscht', j.removed === 1 && [...KV.m.keys()].filter(k => k.startsWith('s:')).length === 12);
const p1 = pushed[0];
check('Token gültig signiert, Schlüssel passt', pushed.every(x => x.vOk && x.kOk));
check('Token aud/exp/sub', pushed.every(x => x.claims.aud === new URL(x.url).origin && x.claims.exp - Date.now() / 1000 > 11 * 3600 && x.claims.exp - Date.now() / 1000 <= 12 * 3600 && x.claims.sub.startsWith('https://')));
check('Header TTL/Encoding', p1.headers['Content-Encoding'] === 'aes128gcm' && p1.headers.TTL === '21600');
check('Inhalt kommt richtig an', p1.payload.title === '1. Herren: Sieg' && p1.payload.url.includes('g=105053'), JSON.stringify(p1.payload));
const n1 = pushed.length;
let pages = 1;
while (j.next) { r = await call('POST', '/notify', {events: j.events, after: j.next}, {Authorization: 'Bearer geheim123'}); j = await r.json(); pages++; }
check('weitere Seiten: restliche 6 Geräte versucht', pages === 2 && pushed.length - n1 === 6, 'Seiten ' + pages);
const got = new Set(pushed.map(x => x.url));
check('jedes passende Gerät genau einmal (bis auf das gelöschte)', devs.slice(0, 12).filter((d, i) => i !== 3).every(d => pushed.filter(x => x.url === d.endpoint).length === 1) && !got.has(devs[12].endpoint));
// gleiches Ergebnis nochmal → nichts
const before = pushed.length;
r = await call('POST', '/notify', {events: ev}, {Authorization: 'Bearer geheim123'});
j = await r.json();
check('doppeltes Ergebnis wird nicht erneut gemeldet', j.events.length === 0 && pushed.length === before);
// zwei Ergebnisse gleichzeitig für Geräte mit mC + herren1
pushed.length = 0;
r = await call('POST', '/notify', {events: [{team: 'mC', nr: 1, title: 'C-Jugend m: Sieg', body: 'JSG – X 20:10', url: 'https://edgar-p-1983.github.io/handball-eicken/?t=mC&g=1'}, {team: 'herren1', nr: 2, title: '1. Herren: Niederlage', body: 'A – B 20:21'}]}, {Authorization: 'Bearer geheim123'});
j = await r.json();
const multi = pushed.find(x => x.url === devs[10].endpoint);
check('mehrere Ergebnisse → eine zusammengefasste Mitteilung', multi && multi.payload.title === '🤾 2 neue Ergebnisse' && multi.payload.body.split('\n').length === 2, multi && JSON.stringify(multi.payload));
check('Mitteilungs-Token wird wiederverwendet (KV)', [...KV.m.keys()].some(k => k.startsWith('j:https://fcm.googleapis.com')));

// Test-Mitteilung
pushed.length = 0;
r = await app('POST', '/push/test', {endpoint: devs[0].endpoint});
check('Test-Mitteilung (Standard)', r.status === 200 && pushed.length === 1 && pushed[0].payload.tag === 'test' && pushed[0].payload.title === '🔔 Test geklappt!');
await new Promise(res => setTimeout(res, 15100));
pushed.length = 0;
r = await app('POST', '/push/test', {endpoint: devs[0].endpoint, title: '🏆 Gewonnen! · Weibliche E-Jugend', body: '🤾 A 9:24 B\n🚌 Auswärtssieg', url: 'https://evil.example/x'});
check('Test-Mitteilung mit Beispiel-Ergebnis', r.status === 200 && pushed[0].payload.title === '🏆 Gewonnen! · Weibliche E-Jugend' && pushed[0].payload.body.includes('\n') && pushed[0].payload.url === 'https://edgar-p-1983.github.io/handball-eicken/', JSON.stringify(pushed[0] && pushed[0].payload));
r = await app('POST', '/push/test', {endpoint: devs[0].endpoint});
check('Test zu oft → 429', r.status === 429);
r = await app('POST', '/push/test', {endpoint: 'https://fcm.googleapis.com/fcm/send/unbekannt'});
check('Test unbekanntes Gerät → 404', r.status === 404);

// Umzug eines Abos (pushsubscriptionchange) übernimmt Mannschaften
const nc = client(); nc.endpoint = 'https://fcm.googleapis.com/fcm/send/neu' + 'y'.repeat(100); clients[nc.endpoint] = nc;
r = await app('POST', '/push/subscribe', {sub: {endpoint: nc.endpoint, keys: nc.keys}, old: devs[10].endpoint});
j = await r.json();
check('Abo-Umzug übernimmt Mannschaften', r.status === 200 && j.teams.join() === 'mC,herren1');
// Abmelden: leere Liste und unsubscribe
r = await app('POST', '/push/subscribe', {sub: {endpoint: devs[1].endpoint, keys: devs[1].keys}, teams: []});
r = await app('POST', '/push/unsubscribe', {endpoint: devs[2].endpoint});
check('Abmelden löscht', [...KV.m.keys()].filter(k => k.startsWith('s:')).length === 10, String([...KV.m.keys()].filter(k => k.startsWith('s:')).length));
r = await call('GET', '/health');
check('health', JSON.stringify(await r.json()) === '{"ok":true,"ors":true,"push":true,"notify":true,"anstoss":false}');

// Rechenzeit grob: 10 Verschlüsselungen
const t0 = performance.now();
for (let i = 0; i < 10; i++) await encrypt(msg, c1.keys.p256dh, c1.keys.auth);
console.log('10 Verschlüsselungen:', (performance.now() - t0).toFixed(1), 'ms (Node)');
console.log(`\n${ok} OK, ${bad} FAIL`);
