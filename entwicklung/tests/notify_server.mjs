import http from 'node:http';
import crypto from 'node:crypto';
import w from '../../worker/src/index.js';
import {b64uEnc} from '../../worker/src/push.js';
const m = new Map();
const KV = {
  async get(k, t) { const v = m.get(k); return v ? (t === 'json' ? JSON.parse(v.v) : v.v) : null; },
  async put(k, v, o = {}) { m.set(k, {v, meta: o.metadata}); }, async delete(k) { m.delete(k); },
  async list({prefix, cursor}) { const ks = [...m.keys()].filter(k => k.startsWith(prefix)).sort(); const st = +(cursor || 0); return {keys: ks.slice(st, st + 5).map(k => ({name: k, metadata: m.get(k).meta})), list_complete: st + 5 >= ks.length, cursor: String(st + 5)}; },
};
const {privateKey} = crypto.generateKeyPairSync('ec', {namedCurve: 'P-256'});
const env = {PUSH: KV, VAPID_JWK: JSON.stringify(privateKey.export({format: 'jwk'})), NOTIFY_KEY: process.argv[2]};
let pushes = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = async (u) => { pushes++; return new Response('', {status: String(u).includes('dev7') ? 410 : 201}); };
for (let i = 0; i < 15; i++) {
  const e = crypto.createECDH('prime256v1'); e.generateKeys();
  const sub = {endpoint: 'https://fcm.googleapis.com/fcm/send/dev' + i, keys: {p256dh: b64uEnc(e.getPublicKey()), auth: b64uEnc(crypto.randomBytes(16))}};
  await w.fetch(new Request('https://x/push/subscribe', {method: 'POST', headers: {Origin: 'https://edgar-p-1983.github.io', 'Content-Type': 'application/json'}, body: JSON.stringify({sub, teams: i < 14 ? ['herren1'] : ['wD']})}), env);
}
http.createServer(async (req, res) => {
  let body = ''; for await (const c of req) body += c;
  const r = await w.fetch(new Request('https://x' + req.url, {method: req.method, headers: req.headers, body: req.method === 'POST' ? body : undefined}), env);
  res.writeHead(r.status, {'Content-Type': 'application/json'}); res.end(await r.text());
  if (req.url === '/notify') console.error('[server] pushes bisher:', pushes);
}).listen(8788);
