// Mitteilungen verschicken – alles außer den Ergebnissen aus der GitHub-Automatik (/notify in index.js).
//
// Eine zentrale Stelle (Durable Object) merkt sich den Spielplan der eigenen Mannschaften und eine
// Warteschlange. Der Zeitplan ruft sie alle 5 Minuten auf. Sie
//   - vergleicht den Spielplan mit dem vorherigen und meldet verlegte Spiele (nie nachts),
//   - erinnert ab 18 Uhr an die Spiele von morgen,
//   - meldet einzelnen Geräten die Abfahrt zu einem Spiel (Zeit aus Treffen und Fahrt, von der App geschickt),
//   - lässt laufende Spiele überwachen (nuliga.js meldet Anpfiff, Halbzeit und Endstand hierher).
// Verschickt wird in kleinen Gruppen, damit die Grenzen von Cloudflare (50 Abrufe je Aufruf) halten.

import {sendPush} from './push.js';
import {uhrDE} from './nuliga.js';
import {APP, ZEILE_MAX, textbreite, kurzname, titelname, paarung} from './texte.js';

export const SUBJECT = APP;  // Kontakt-Angabe für die Push-Dienste (VAPID „sub“)
// Endstand, Halbzeit, Anpfiff, Erinnerung, Spiel verlegt
export const ARTEN = ['erg', 'hz', 'an', 'vor', 'neu'];
const TTL = {erg: 6 * 3600, hz: 1200, an: 900, vor: 4 * 3600, neu: 86400, ab: 1200};   // so lange darf der Push-Dienst es versuchen
const GRUPPE = 10;           // Geräte je Durchgang
const PLAN_NEU = 3 * 3600000;
const TAG = 86400000;
export const VOR_ABFAHRT = 10;   // Minuten, die die Meldung vor der Abfahrt kommt

// Wer noch nichts ausgewählt hat (Anmeldung vor den neuen Arten), bekommt nur Ergebnisse
export const will = (s, art) => Array.isArray(s.n) ? s.n.includes(art) : art === 'erg';

// Einzelne Spiele eines Geräts: g = [[Mannschaft, Spielnummer, Arten, Treffen, Fahrt], …] (Minuten oder null).
// Arten: Liste = genau diese (statt der Auswahl für die Mannschaft), 1 = alle, 0 = wie die Mannschaft
const einzeln = (s, team, nr) => (s.g || []).find(x => x[0] === team && x[1] === String(nr));
// Will dieses Gerät diese Meldung?
export function passt(s, art, e) {
  const eigen = nr => { const x = einzeln(s, e.team, nr); return x && x[2] ? x[2] === 1 || x[2].includes(art) : null; };
  const allgemein = s.t.includes(e.team) && will(s, art);
  return e.nrs ? allgemein || e.nrs.some(eigen) : eigen(e.nr) ?? allgemein;
}

export async function listSubs(env) {
  const out = [];
  let cursor;
  for (let i = 0; i < 20; i++) {
    const r = await env.PUSH.list({prefix: 's:', cursor});
    for (const k of r.keys) {
      let m = k.metadata;
      if (!m || !m.e) m = await env.PUSH.get(k.name, 'json');
      if (m && m.e && Array.isArray(m.t)) out.push({k: k.name, e: m.e, p: m.p, a: m.a, t: m.t, n: m.n, g: m.g});
    }
    if (r.list_complete) break;
    cursor = r.cursor;
  }
  return out.sort((x, y) => (x.k < y.k ? -1 : 1));
}

// ---------- Zeiten in Deutschland
export function berlin(t) { const d = new Date(uhrDE(t)); return {tag: d.toISOString().slice(0, 10), h: d.getUTCHours()}; }
export function zeitpunkt(datum, zeit) {
  const z = Date.parse(datum + 'T' + zeit + ':00Z');
  let t = z - (uhrDE(z) - z);
  t = z - (uhrDE(t) - t);      // zweimal, falls dazwischen die Uhr umgestellt wird
  return t;
}
const plusTag = tag => new Date(Date.parse(tag + 'T12:00:00Z') + TAG).toISOString().slice(0, 10);
// zwischen 21 und 8 Uhr erst am Morgen melden
export function tagsueber(t) {
  const b = berlin(t);
  if (b.h >= 8 && b.h < 21) return 0;
  return zeitpunkt(b.h < 8 ? b.tag : plusTag(b.tag), '08:00');
}

// ---------- Spielplan auf das Nötigste kürzen: nur eigene Spiele
export function kuerze(c, d) {
  const spiele = {};
  for (const g of d.spiele || []) {
    const heim = g.heim === d.team;
    if (!d.team || (!heim && g.gast !== d.team)) continue;
    const h = (d.hallen || {})[g.halle];
    spiele[g.nr] = {d: g.datum || '', z: g.zeit || '', h: g.halle || '', hn: h && h.name || '', heim, dh: g.daheim ?? heim, gg: heim ? g.gast : g.heim, m: +g.meeting || 0, aus: !!g.ergebnis};
  }
  return {club: String(c.club || ''), group: String(c.group || ''), kurz: kurzname(c), titel: titelname(c), hz: d.halbzeitMin || 30,
    punkte: !(d.tabelle || []).some(r => 'tore' in r), spiele};
}

const link = (team, nr, live) => APP + '?t=' + team + (nr ? '&g=' + nr : '') + (live ? '&l=1' : '');
const TAGE = ['So.', 'Mo.', 'Di.', 'Mi.', 'Do.', 'Fr.', 'Sa.'];
function termin(d, z, vorn) {
  const lang = TAGE[new Date(d + 'T12:00:00Z').getUTCDay()] + ' ' + d.slice(8) + '.' + d.slice(5, 7) + '.' + (z ? ', ' + z : '');
  return vorn + (textbreite(vorn + lang) <= ZEILE_MAX ? lang : lang.slice(4));
}

// ---------- Verlegte Spiele: Tag, Uhrzeit oder Halle geändert
export function aenderungen(alt, neu, heute) {
  const out = [];
  for (const [team, n] of Object.entries(neu)) {
    const a = alt[team], mein = [];
    if (!a || a.group !== n.group) continue;           // neue Mannschaft oder neue Staffel
    for (const [nr, g] of Object.entries(n.spiele)) {
      const o = a.spiele[nr];
      if (!o || g.aus || o.aus || o.gg !== g.gg || (g.d && g.d < heute)) continue;
      const zeit = o.d !== g.d || o.z !== g.z, halle = !!g.h && !!o.h && o.h !== g.h;
      if (!zeit && !halle) continue;
      if (!g.d && o.d < heute) continue;
      const p = paarung(n.kurz, g.gg);
      const title = !zeit ? '📍 Neue Halle'
        : !g.d ? '📅 Spiel abgesetzt'
        : termin(g.d, g.z, o.d && o.d !== g.d ? '📅 Verlegt: ' : o.d && o.z ? '📅 Neue Zeit: ' : '📅 Termin: ');
      const dazu = !g.d ? '\nNeuer Termin offen' : halle && g.hn ? '\n' + g.hn : '';
      mein.push({team, nr, title, body: (dazu ? p.eine : p.body) + dazu, kurz: title + ' · ' + p.eine, tag: 'neu-' + team + '-' + nr, url: link(team, nr)});
    }
    if (mein.length > 5) out.push({team, nr: '0', nrs: mein.map(e => e.nr), title: '📅 Neuer Spielplan', body: 'ESV ' + n.kurz + ': ' + mein.length + ' Spiele geändert', kurz: '📅 ESV ' + n.kurz + ': ' + mein.length + ' Spiele', tag: 'neu-' + team, url: link(team)});
    else out.push(...mein);
  }
  return out;
}

// ---------- Erinnerung am Vorabend
export function erinnerungen(teams, tag) {
  const out = [];
  for (const [team, n] of Object.entries(teams)) for (const [nr, g] of Object.entries(n.spiele)) {
    if (g.d !== tag || g.aus) continue;
    const p = paarung(n.kurz, g.gg);
    out.push({z: g.z, e: {team, nr, title: '🤾 Morgen ' + (g.z ? g.z + ' ' : '') + (g.dh ?? g.heim ? 'Heimspiel' : 'auswärts'), body: p.body,
      kurz: (g.z ? g.z + ' ' : '') + p.eine, tag: 'vor-' + tag, url: link(team, nr)}});
  }
  return out.sort((a, b) => (a.z || '99').localeCompare(b.z || '99')).map(x => x.e);
}

// ---------- Abfahrt: je Gerät und Spiel, kurz bevor man losfahren muss
export const abfahrtBald = (teams, t) => Object.values(teams).some(n => Object.values(n.spiele).some(g => { const a = g.d && g.z && !g.aus ? zeitpunkt(g.d, g.z) : 0; return a > t && a < t + 9 * 3600000; }));
export function abfahrten(teams, subs, t) {
  const out = [], uhr = x => new Date(uhrDE(x)).toISOString().slice(11, 16);
  for (const s of subs) for (const [team, nr, , treff, fahrt] of s.g || []) {
    const n = teams[team], g = n && n.spiele[nr];
    if (!g || treff == null || !g.d || !g.z || g.aus) continue;
    const an = zeitpunkt(g.d, g.z), da = an - treff * 60000, los = da - (fahrt || 0) * 60000, meld = los - VOR_ABFAHRT * 60000;
    if (t > los || meld > t + 6 * 60000) continue;      // schon vorbei oder erst bei einem späteren Aufruf
    out.push({art: 'ab', id: 'ab:' + [s.k, team, nr, g.d, g.z, treff, fahrt].join(':'), nur: s.k, ab: Math.max(t, meld), v: treff + '+' + fahrt, events: [{team, nr,
      title: (n.titel || n.kurz) + ' · Abfahrt ' + uhr(los), body: 'gegen ' + g.gg.replace(/\s+e\.\s?V\./g, '') + '\nTreffen ' + uhr(da) + ', Anpfiff ' + g.z, tag: 'ab-' + team + '-' + nr, url: link(team, nr)}]});
  }
  return out;
}

// ---------- Spiele, die gerade laufen können, je Verein (für die Überwachung in nuliga.js)
export function zuBewachen(teams, t) {
  const out = {};
  for (const [team, n] of Object.entries(teams)) for (const [nr, g] of Object.entries(n.spiele)) {
    if (!g.m || !g.d || !g.z) continue;
    const an = zeitpunkt(g.d, g.z), bis = an + (2 * n.hz + 90) * 60000;
    if (t < an - 15 * 60000 || t > bis) continue;
    const p = paarung(n.kurz, g.gg);
    (out[n.club] = out[n.club] || []).push({k: team + ':' + nr + ':' + g.d, team, nr, m: String(g.m), an, bis, hz: n.hz, heim: g.heim, punkte: n.punkte,
      body: p.body, eine: p.eine, url: link(team, nr), live: link(team, nr, true)});
  }
  return out;
}

// Mehrere Meldungen einer Art zu einer Mitteilung zusammenfassen
export function zusammen(art, ev) {
  if (ev.length === 1) return {title: ev[0].title, body: ev[0].body, tag: ev[0].tag, url: ev[0].url, ...(art === 'ab' ? {art} : {})};
  const mehr = ev.length > 5, zeilen = ev.slice(0, mehr ? 4 : 5).map(e => e.kurz);
  if (mehr) zeilen.push('… und ' + (ev.length - 4) + ' weitere');
  return {title: art === 'vor' ? '🤾 Morgen ' + ev.length + ' Spiele' : '📅 ' + ev.length + ' Spiele geändert', body: zeilen.join('\n'), tag: art === 'vor' ? ev[0].tag : 'neu-mehrere', url: APP};
}

export class Versand {
  constructor(state, env) { this.st = state.storage; this.env = env; this.abo = null; }

  async fetch(req) {
    const p = new URL(req.url).pathname;
    if (p === '/takt') return Response.json(await this.takt(Date.now()));
    if (p === '/neu') return Response.json({neu: await this.auf((await req.json()).items || [], Date.now())});
    if (p === '/gemeldet') return Response.json((await this.st.get('erg')) || {});
    if (p === '/status') {
      const plan = await this.st.get('plan'), q = (await this.st.get('q')) || [];
      return Response.json({plan: plan ? {stand: plan.stand, mannschaften: Object.keys(plan.teams).length} : null, wartet: q.map(x => ({art: x.art, spiele: x.events.length, ab: x.ab})), letzte: (await this.st.get('log')) || []});
    }
    return Response.json({error: 'unbekannt'}, {status: 404});
  }

  // In die Warteschlange; „id“ verhindert doppelte Meldungen, „dazu“ wird im selben Schritt gespeichert
  async auf(items, t, dazu = {}) {
    const q = (await this.st.get('q')) || [], ids = (await this.st.get('ids')) || {}, erg = (await this.st.get('erg')) || {};
    let neu = 0;
    for (const x of items) {
      if ((!ARTEN.includes(x.art) && x.art !== 'ab') || !x.events || !x.events.length || (x.id && ids[x.id])) continue;
      if (x.id) ids[x.id] = t;
      if (x.art === 'erg') for (const e of x.events) erg[e.team + ':' + e.nr] = {title: e.title, t};
      q.push({n: t + '-' + q.length + '-' + neu++, art: x.art, events: x.events, ab: x.ab || 0, after: '', ok: 0, fehler: 0, ...(x.nur ? {nur: x.nur, v: x.v} : {})});
    }
    for (const k of Object.keys(ids)) if (t - ids[k] > 4 * TAG) delete ids[k];
    for (const k of Object.keys(erg)) if (t - erg[k].t > 8 * TAG) delete erg[k];
    await this.st.put({q, ids, erg, ...dazu});
    await this.wecke(q, t);
    return neu;
  }

  async wecke(q, t) { if (q.length) await this.st.setAlarm(Math.max(t, Math.min(...q.map(x => x.ab)))); }

  async alarm() {
    const t = Date.now();
    const x = ((await this.st.get('q')) || []).find(y => y.ab <= t);
    if (x) {
      if (!this.abo || t - this.abo.t > 60000) this.abo = {t, liste: await listSubs(this.env)};
      // Abfahrt: nur an das eine Gerät, und nur wenn Treffen und Fahrt noch so eingestellt sind
      const mag = (s, e) => { if (!x.nur) return passt(s, x.art, e); const y = einzeln(s, e.team, e.nr); return !!y && y[3] + '+' + y[4] === x.v; };
      const offen = this.abo.liste.filter(s => s.k > x.after && (!x.nur || s.k === x.nur) && x.events.some(e => mag(s, e)));
      await Promise.all(offen.slice(0, GRUPPE).map(async s => {
        const eilig = x.art === 'an' || x.art === 'hz' || x.art === 'erg' || x.art === 'ab';
        let st = 0;
        try { st = await sendPush(this.env, s, zusammen(x.art, x.events.filter(e => mag(s, e))), SUBJECT, {ttl: TTL[x.art], urgency: eilig ? 'high' : 'normal'}); } catch (e) {}
        if (st >= 200 && st < 300) { x.ok++; return; }
        x.fehler++;
        if (st === 404 || st === 410) { try { await this.env.PUSH.delete(s.k); } catch (e) {} }
      }));
      // Warteschlange neu lesen: Während des Verschickens kann etwas dazugekommen sein
      let q = (await this.st.get('q')) || [];
      if (offen.length > GRUPPE) { x.after = offen[GRUPPE - 1].k; q = q.map(y => y.n === x.n ? x : y); await this.st.put('q', q); }
      else {
        q = q.filter(y => y.n !== x.n);
        const log = [{zeit: new Date(t).toISOString(), art: x.art, spiele: x.events.length, gesendet: x.ok, fehler: x.fehler}, ...((await this.st.get('log')) || [])].slice(0, 30);
        await this.st.put({q, log});
      }
    }
    await this.wecke((await this.st.get('q')) || [], Date.now());
  }

  async takt(t) {
    let plan = await this.st.get('plan');
    const holen = async pfad => { const r = await fetch(APP + 'data/' + pfad + '.json?t=' + Math.floor(t / 60000)); if (!r.ok) throw new Error('daten-' + r.status); return r.json(); };
    try {
      const j = await holen('teams');
      if (Array.isArray(j.teams) && (!plan || plan.stand !== j.stand || t - plan.t > PLAN_NEU)) {
        const teams = {};
        await Promise.all(j.teams.map(async c => {
          if (!/^[A-Za-z0-9]{1,16}$/.test(c.id || '')) return;
          try { teams[c.id] = kuerze(c, await holen(c.id)); } catch (e) { if (plan && plan.teams[c.id]) teams[c.id] = plan.teams[c.id]; }
        }));
        const ev = plan ? aenderungen(plan.teams, teams, berlin(t).tag) : [];
        plan = {stand: j.stand, t, teams};
        await this.auf(ev.length ? [{art: 'neu', events: ev, ab: tagsueber(t)}] : [], t, {plan});
      }
    } catch (e) {}                 // nicht erreichbar: mit dem bekannten Plan weiter
    if (!plan) return {ok: false};
    const b = berlin(t);
    if (b.h >= 18 && b.h < 21) {
      const morgen = plusTag(b.tag), ev = erinnerungen(plan.teams, morgen);
      if (ev.length) await this.auf([{art: 'vor', id: 'vor:' + morgen, events: ev}], t);
    }
    if (abfahrtBald(plan.teams, t)) {
      try { const ab = abfahrten(plan.teams, await listSubs(this.env), t); if (ab.length) { this.abo = null; await this.auf(ab, t); } } catch (e) {}
    }
    const w = zuBewachen(plan.teams, t), ns = this.env.NULIGA_STAND;
    if (ns) for (const [club, spiele] of Object.entries(w)) {
      try { await ns.get(ns.idFromName(club), {locationHint: 'weur'}).fetch('https://stand/wache?club=' + club, {method: 'POST', body: JSON.stringify(spiele)}); } catch (e) {}
    }
    return {ok: true, bewacht: Object.values(w).flat().length};
  }
}

// Die zentrale Stelle ansprechen; null, wenn sie nicht da ist
export async function versand(env, pfad, body) {
  if (!env.VERSAND) return null;
  try {
    const r = await env.VERSAND.get(env.VERSAND.idFromName('alle'), {locationHint: 'weur'}).fetch('https://versand' + pfad, body ? {method: 'POST', body: JSON.stringify(body)} : {});
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}
