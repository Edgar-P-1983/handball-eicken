import w from '../../worker/src/index.js';
let ok = 0, bad = 0; const check = (n, c, x = '') => { c ? ok++ : bad++; console.log((c ? 'OK  ' : 'FAIL') + ' ' + n + (x ? '  ' + x : '')); };
const m = new Map();
const KV = {async get(k, t) { const v = m.get(k); return v == null ? null : t === 'json' ? JSON.parse(v) : v; }, async put(k, v) { m.set(k, v); }, async delete(k) { m.delete(k); }, async list() { return {keys: [], list_complete: true}; }};
const T0 = Date.parse('2026-11-29T11:00:00+01:00');
const FENSTER = {fenster: [{spiel: 'mE:21', von: '2026-11-29T11:50:00+01:00', bis: '2026-11-29T17:50:00+01:00'}, {spiel: 'wD:20', von: '2026-11-29T13:45:00+01:00', bis: '2026-11-29T19:45:00+01:00'}]};
const calls = []; let ghStatus = 204;
globalThis.fetch = async (u, o = {}) => {
  u = String(u); calls.push([u, o]);
  if (u.includes('/data/fenster.json')) return new Response(JSON.stringify(FENSTER));
  if (u.includes('api.github.com')) return new Response(ghStatus === 204 ? null : '{"message":"Bad credentials"}', {status: ghStatus});
  return new Response('?', {status: 500});
};
const env = {PUSH: KV, GH_DISPATCH_TOKEN: 'github_pat_x', NOTIFY_KEY: 'k'};
const run = async (t) => { const ps = []; await w.scheduled({scheduledTime: t}, env, {waitUntil: p => ps.push(p)}); await Promise.all(ps); };
const gh = () => calls.filter(c => c[0].includes('api.github.com')).length;
// ohne Schlüssel: nichts
await w.scheduled({scheduledTime: T0}, {PUSH: KV}, {waitUntil: () => {}});
check('ohne Schlüssel: kein Abruf', calls.length === 0);
// vor dem Fenster
await run(T0);
check('vor Spielende: kein Anstoß', gh() === 0 && calls.length === 1);
// alle 5 Minuten von 11:50 bis 17:55 durchspielen
const times = [];
for (let t = Date.parse('2026-11-29T11:50:00+01:00'); t <= Date.parse('2026-11-29T20:00:00+01:00'); t += 5 * 60000) {
  const n = gh(); await run(t); if (gh() > n) times.push(new Date(t).toLocaleTimeString('de-DE', {timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit'}));
}
console.log('Anstöße um:', times.join(', '));
check('erste 90 Min. etwa alle 10 Min.', times[0] === '11:50' && times[1] === '12:00' && times[2] === '12:10');
check('kein Anstoß nach dem letzten Fenster', !times.some(x => x > '19:45'));
check('insgesamt überschaubar', times.length >= 15 && times.length <= 30, times.length + ' Anstöße');
const d = calls.find(c => c[0].includes('api.github.com'));
const body = JSON.parse(d[1].body);
check('richtiger Aufruf', d[0].endsWith('/actions/workflows/update.yml/dispatches') && d[1].method === 'POST' && body.ref === 'main' && body.inputs.mode === 'auto' && d[1].headers.Authorization === 'Bearer github_pat_x' && d[1].headers['User-Agent']);
// Fehler des Schlüssels wird gemerkt
ghStatus = 401; m.delete('a:last');
await run(Date.parse('2026-11-29T14:00:00+01:00'));
const st = JSON.parse(m.get('a:status'));
check('Fehler wird im Status gemerkt', st.status === 401 && st.antwort.includes('Bad credentials'));
let r = await w.fetch(new Request('https://x/anstoss', {headers: {Authorization: 'Bearer k'}}), env);
const j = await r.json();
check('/anstoss zeigt Status (mit Zugang)', r.status === 200 && j.eingerichtet && j.letzter.status === 401);
r = await w.fetch(new Request('https://x/anstoss'), env);
check('/anstoss ohne Zugang 401', r.status === 401);
console.log(`\n${ok} OK, ${bad} FAIL`);
