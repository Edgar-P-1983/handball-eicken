// Anmeldetest: genau eine Anmeldung, eine Verlängerung und eine Live-Abfrage (nur Zugang ESV).
// Zurück kommen nur Statuscodes und Anzahlen, nie Schlüssel oder Inhalte der Antworten.
const BASE = 'https://hbde-portal.liga.nu/rs';
const LIVE = '/2018/federations/HVNB/clubs/462/meetings?liveMeetings=true';

async function ruf(url, opt) {
  const t = Date.now();
  try {
    const r = await fetch(url, {...opt, redirect: 'manual', signal: AbortSignal.timeout(20000)});
    const text = await r.text();
    let j = null; try { j = JSON.parse(text); } catch (e) {}
    const art = (r.headers.get('content-type') || '').split(';')[0];
    return {j, info: {http: r.status, art, server: r.headers.get('server') || '', json: j !== null, ms: Date.now() - t}};
  } catch (e) { return {j: null, info: {http: 0, fehler: e.name, ms: Date.now() - t}}; }
}
const token = (env, felder) => ruf(BASE + '/auth/token', {
  method: 'POST',
  headers: {'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'},
  body: new URLSearchParams({client_id: env.NULIGA_CLIENT_ID, client_secret: env.NULIGA_CLIENT_SECRET, ...felder}).toString(),
});
const zahl = o => Array.isArray(o) ? o.reduce((n, x) => n + zahl(x), 0)
  : o && typeof o === 'object' ? ('meetingId' in o ? 1 : zahl(Object.values(o))) : 0;

export default {
  async fetch(req, env) {
    if (!env.TEST_KEY || !env.NULIGA_CLIENT_ID || !env.NULIGA_CLIENT_SECRET || req.headers.get('Authorization') !== 'Bearer ' + env.TEST_KEY) return new Response('nein', {status: 403});
    if (req.method !== 'POST') return Response.json({bereit: true});   // GET: nur nachsehen, keine Anmeldung
    const out = {ort: req.cf && req.cf.colo || ''};
    const a = await token(env, {grant_type: 'client_credentials', scope: 'nuPortalRS_club'});
    let tok = a.j && a.j.access_token;
    out.anmeldung = {...a.info, ok: !!tok};
    if (tok && a.j.refresh_token) {
      const v = await token(env, {grant_type: 'refresh_token', refresh_token: a.j.refresh_token});
      out.verlaengerung = {...v.info, ok: !!(v.j && v.j.access_token)};
      tok = v.j && v.j.access_token || tok;
    }
    if (tok) {
      const l = await ruf(BASE + LIVE, {headers: {'Authorization': 'Bearer ' + tok, 'Accept': 'application/json'}});
      out.live = {...l.info, ok: l.info.http === 200 && l.j !== null, spiele: zahl(l.j)};
    }
    out.ok = !!(out.anmeldung.ok && out.verlaengerung && out.verlaengerung.ok && out.live && out.live.ok);
    return Response.json(out, {headers: {'Cache-Control': 'no-store'}});
  },
};
