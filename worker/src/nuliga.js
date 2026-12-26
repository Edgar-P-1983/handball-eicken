// Live-Stände aus der offiziellen nuLiga-Schnittstelle (nuPortalRS).
//
// Je Verein gibt es genau eine zentrale Stelle (Durable Object). Sie hält die Anmeldung und den letzten
// Stand, damit unabhängig von der Zahl der Zuschauer höchstens alle 20 Sekunden abgefragt und nur einmal
// angemeldet wird: Neuanmeldungen sind begrenzt (gemessen: etwa 5 pro Stunde), Verlängern nicht.
// Von den Antworten bleiben nur Spiel-ID, Tore und Halbzeitstand übrig, keine Namen.
//
// Während eigener Spiele fragt sie von selbst ab (wache, alarm) und meldet Anpfiff, Halbzeit und Endstand
// an die Warteschlange für Mitteilungen (versand.js).

import {ergTitel, ergBild} from './texte.js';

const BASE = 'https://hbde-portal.liga.nu/rs';
const VEREIN = {'32392': ['462', 'NULIGA'], '32655': ['680', 'NULIGA_JSG']};   // Website-ID → Vereinsnummer, Secrets
export const TAKT = 20000;              // höchstens so oft bei nuLiga nachfragen
const ABSTAND = 15 * 60000;             // Mindestabstand zwischen zwei Neuanmeldungen
const FRIST = 8000;                     // so lange auf eine Antwort warten
const FRISCH = 75000;                   // Endstand nur glauben, wenn das Spiel so kurz vor dem Ende noch gesehen wurde
const BEHALTEN = 12 * 3600000;

export function spieleAus(o, out = []) {
  if (Array.isArray(o)) for (const x of o) spieleAus(x, out);
  else if (o && typeof o === 'object') {
    if ('meetingId' in o) {
      const h = o.matchesHome, g = o.matchesGuest;
      if (/^\d+$/.test(String(o.meetingId)) && Number.isInteger(h) && Number.isInteger(g) && o.isLive !== false) {
        const hh = o.halftimeMatchesHome, hg = o.halftimeMatchesGuest;
        out.push({id: String(o.meetingId), erg: h + ':' + g, ...(Number.isInteger(hh) && Number.isInteger(hg) && hh + hg > 0 ? {hz: hh + ':' + hg} : {})});
      }
    } else for (const x of Object.values(o)) spieleAus(x, out);
  }
  return out;
}

// Neue Live-Liste einarbeiten. Fehlt ein Spiel in zwei Antworten nacheinander, ist es beendet.
export function einarbeiten(alt, liste, t) {
  const neu = {};
  for (const [id, s] of Object.entries(alt || {})) if (t - s.t < BEHALTEN) neu[id] = {...s};
  const da = new Set();
  for (const x of liste) { da.add(x.id); neu[x.id] = {erg: x.erg, t, ...(x.hz ? {hz: x.hz} : {})}; }
  for (const [id, s] of Object.entries(neu)) {
    if (da.has(id) || s.ende || s.unklar) continue;
    if (!s.weg) s.weg = t;
    else if (s.weg - s.t <= FRISCH) s.ende = s.weg;
    else s.unklar = true;               // lange niemand zugeschaut: letzter Stand muss nicht der Endstand sein
  }
  return neu;
}

// Was gibt es zu einem bewachten Spiel Neues zu melden? g = Merkzettel des Spiels (wird fortgeschrieben),
// s = Eintrag aus der Live-Liste, t = Zeitpunkt der Abfrage. Liefert 'an', 'hz' und 'erg'.
export function neuigkeiten(g, s, t) {
  const out = [];
  if (!s || s.unklar) { if (!g.start) g.vorher = true; return out; }
  const [h, a] = s.erg.split(':').map(Number);
  if (!g.start && !s.ende) {
    if (t < g.an && h + a === 0) { g.vorher = true; return out; }      // steht schon kurz vor dem Anwurf in der Liste
    // Erst mitten im Spiel dazugekommen (z. B. nach einer Störung): Anpfiff und Halbzeit nicht nachreichen
    const spaet = (!g.vorher || h + a > 5) && t > g.an + 10 * 60000;
    g.start = spaet ? g.an : t;
    if (!spaet) out.push('an'); else if (s.hz) g.pause = t;
  }
  if (!g.start) return out;
  if (!s.ende) {
    if (s.hz && !g.pause && t - g.start >= g.hz * 48000) { g.pause = t; if (!g.punkte) out.push('hz'); }
    return out;
  }
  // Ende erst glauben, wenn das Spiel lang genug lief und eine halbe Minute lang verschwunden bleibt
  if (s.ende - g.start < (2 * g.hz + 5) * 60000 || t - s.ende < 30000) return out;
  if (g.erg !== s.erg) { g.erg = s.erg; if (!g.punkte) out.push('erg'); }
  else if (t - s.ende > 10 * 60000) g.zu = true;                        // kein Wiederauftauchen mehr zu erwarten
  return out;
}

function meldung(art, g, s) {
  const dreh = x => { const [h, a] = x.split(':').map(Number); return g.heim ? [h, a] : [a, h]; };
  const was = art === 'an' ? 'Jetzt live' : art === 'hz' ? 'Halbzeit ' + dreh(s.hz).join(':') : ergTitel(...dreh(s.erg)), title = (g.name ? g.name + ' · ' : '') + was;
  // Eine Kennung je Spiel: Die neue Mitteilung ersetzt auf dem Handy die vorige
  return {art, id: art + ':' + g.k + (art === 'erg' ? ':' + s.erg : ''), events: [{team: g.team, nr: g.nr, title, body: g.body,
    kurz: title + ' ' + g.body, ...(art === 'erg' ? {bild: ergBild(...dreh(s.erg))} : {}), tag: 'erg-' + g.team + '-' + g.nr, url: art === 'erg' ? g.url : g.live}]};
}

export class NuligaStand {
  constructor(state, env) { this.st = state.storage; this.env = env; this.lauf = null; this.d = null; }

  async fetch(req) {
    const u = new URL(req.url), club = u.searchParams.get('club');
    if (!VEREIN[club]) return Response.json({ok: false, grund: 'verein'});
    if (u.pathname === '/wache') return Response.json({bewacht: await this.wache(club, await req.json())});
    const d = await this.frisch(club);
    return Response.json({ok: d.t > 0 && Date.now() - d.t < 60000, t: d.t, spiele: d.spiele, http: d.http || 0, grund: d.grund || ''});
  }

  async frisch(club) {
    if (!this.d) this.d = (await this.st.get('d')) || {spiele: {}, t: 0, naechste: 0, versuch: 0};
    if (Date.now() - this.d.versuch >= TAKT - 1000) {
      if (!this.lauf) this.lauf = this.hole(club).finally(() => { this.lauf = null; });
      await this.lauf;
    }
    return this.d;
  }

  // Spiele bewachen (kommt alle 5 Minuten vom Zeitplan, solange ein Spiel laufen kann)
  async wache(club, liste) {
    const w = (await this.st.get('w')) || {spiele: []};
    w.club = club;
    for (const g of liste) {
      const o = w.spiele.find(x => x.k === g.k);
      if (o) Object.assign(o, g); else w.spiele.push(g);
    }
    w.spiele = w.spiele.filter(g => Date.now() <= g.bis);
    await this.st.put('w', w);
    if (!(await this.st.getAlarm())) await this.weiter(w);
    return w.spiele.filter(g => !g.zu).length;
  }

  async weiter(w) {
    const t = Date.now(), an = w.spiele.filter(g => !g.zu && t <= g.bis).map(g => g.an - 5 * 60000);
    if (an.length) await this.st.setAlarm(Math.max(t + TAKT, Math.min(...an)));
  }

  async alarm() {
    const w = await this.st.get('w');
    if (!w) return;
    try {
      const t = Date.now(), d = await this.frisch(w.club);
      if (d.t >= t - TAKT) {                                    // nur mit frischer Antwort urteilen
        // Mit Kopien arbeiten: Klappt das Weitergeben nicht, wird es beim nächsten Mal wiederholt
        const neu = w.spiele.map(g => ({...g})), items = [];
        for (const g of neu) if (!g.zu && t >= g.an - 6 * 60000 && t <= g.bis) for (const art of neuigkeiten(g, d.spiele[g.m], d.t)) items.push(meldung(art, g, d.spiele[g.m]));
        if (items.length) {
          const v = this.env.VERSAND, r = await v.get(v.idFromName('alle'), {locationHint: 'weur'}).fetch('https://versand/neu', {method: 'POST', body: JSON.stringify({items})});
          if (!r.ok) throw new Error('versand');
        }
        w.spiele = neu;
        await this.st.put('w', w);
      }
    } catch (e) {}
    await this.weiter(w);
  }

  async hole(club) {
    const d = this.d; d.versuch = Date.now(); d.grund = '';
    try {
      if (await this.anmelden(club)) {
        const r = await fetch(BASE + '/2018/federations/HVNB/clubs/' + VEREIN[club][0] + '/meetings?liveMeetings=true',
          {headers: {'Authorization': 'Bearer ' + d.tok, 'Accept': 'application/json'}, signal: AbortSignal.timeout(FRIST)});
        d.http = r.status;
        if (r.status === 401 || r.status === 403) d.bis = 0;      // beim nächsten Mal verlängern
        if (r.ok) { const j = await r.json(); d.t = Date.now(); d.spiele = einarbeiten(d.spiele, spieleAus(j), d.t); }
        else { d.grund = 'liste'; try { await r.body.cancel(); } catch (e) {} }
      }
    } catch (e) { d.grund = 'netz'; }
    try { await this.st.put('d', d); } catch (e) {}
  }

  async anmelden(club) {
    const d = this.d;
    if (d.tok && Date.now() < (d.bis || 0)) return true;
    d.tok = '';
    if (d.ref) {
      const st = await this.token(club, {grant_type: 'refresh_token', refresh_token: d.ref});
      if (st === 200) return true;
      if (st >= 400 && st < 500 && st !== 429) d.ref = '';   // abgelaufen; bei Störungen behalten
      else { d.grund = 'verlaengerung'; return false; }
    }
    if (Date.now() < d.naechste) { d.grund = 'anmeldepause'; return false; }
    d.naechste = Date.now() + ABSTAND;
    await this.st.put('d', d);                                // Pause gilt auch, wenn der Dienst jetzt neu startet
    if (await this.token(club, {grant_type: 'client_credentials', scope: 'nuPortalRS_club'}) === 200) return true;
    d.grund = 'anmeldung';
    return false;
  }

  async token(club, felder) {
    const d = this.d, n = VEREIN[club][1];
    const id = this.env[n + '_CLIENT_ID'], sec = this.env[n + '_CLIENT_SECRET'];
    if (!id || !sec) { d.http = 0; return 0; }
    const r = await fetch(BASE + '/auth/token', {
      method: 'POST', signal: AbortSignal.timeout(FRIST),
      headers: {'Content-Type': 'application/x-www-form-urlencoded', 'Accept': 'application/json'},
      body: new URLSearchParams({client_id: id, client_secret: sec, ...felder}).toString(),
    });
    d.http = r.status;
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok || !j || !j.access_token) return r.ok ? 502 : r.status;
    d.tok = j.access_token; d.ref = j.refresh_token || d.ref || '';
    d.bis = Date.now() + Math.max(30, Math.min(+j.expires_in || 300, 300) - 45) * 1000;
    return 200;
  }
}

// Stand eines Vereins holen; null, wenn die Schnittstelle gerade nicht hilft
export async function vereinsStand(env, club) {
  if (!env.NULIGA_STAND || !VEREIN[club]) return null;
  try {
    const ns = env.NULIGA_STAND;
    const r = await ns.get(ns.idFromName(club), {locationHint: 'weur'}).fetch('https://stand/?club=' + club, {signal: AbortSignal.timeout(7000)});
    return await r.json();
  } catch (e) { return null; }
}

// Datum und Uhrzeit in Deutschland als Zahl (nur zum Vergleichen)
export const uhrDE = t => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'}).formatToParts(t).map(x => [x.type, x.value])); return Date.parse(p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':00Z'); };

// Eigene Spiele, die gerade laufen können (gleiches Zeitfenster wie in der App)
export function laufende(d, t) {
  const jetzt = uhrDE(t), hz = d.halbzeitMin || 30;
  return (d.spiele || []).filter(g => {
    if ((g.heim !== d.team && g.gast !== d.team) || !g.datum || !g.zeit || g.bericht) return false;
    const an = Date.parse(g.datum + 'T' + g.zeit + ':00Z');
    return jetzt >= an - 6 * 60000 && jetzt <= an + (2 * hz + 71) * 60000;
  }).map(g => ({nr: String(g.nr), datum: g.datum, meeting: +g.meeting || 0}));
}

// Einträge für die App; alle = true, wenn die Schnittstelle jedes laufende Spiel abdeckt
export function eintraege(spiele, stand) {
  const out = {}; let alle = spiele.length > 0, offen = false;
  for (const g of spiele) {
    const s = stand && stand.ok && g.meeting && stand.spiele[String(g.meeting)];
    if (!s || s.unklar) { alle = false; continue; }
    out[g.nr] = {erg: s.erg, datum: g.datum, meeting: g.meeting, zeit: new Date(s.ende || stand.t).toISOString(), direkt: true, ...(s.ende ? {ende: true} : {})};
    if (!s.ende) offen = true;
  }
  return {out, alle, offen};
}
