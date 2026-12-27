// Persönlicher Kalender: der Spielplan aus scripts/kalender.mjs, auf Wunsch mit der Abfahrt als eigenem Eintrag vor jedem Spiel.
//   GET  /kalender/<Kennung>/<Mannschaft>.ics       → alle Spiele
//   GET  /kalender/<Kennung>/<Mannschaft>-<Nr>.ics  → nur dieses Spiel
//        …?datei                                → zum einmaligen Eintragen (Android, falls das Abo nicht klappt): als Datei, nur kommende Spiele
//   POST /kalender {id, m, g, f}                    → Abfahrt einstellen, alles in Minuten (leer = löschen):
//          m: {Mannschaft: Treffen vor dem Anwurf}, f: {Halle: Fahrzeit},
//          g: {"Mannschaft:Nr": [Treffen, 1 = Abfahrt auch im Kalender für nur dieses Spiel]}
// Die Kennung erzeugt die App zufällig. Gespeichert werden nur diese Minuten, nie der Wohnort. Ohne Eintrag im
// Speicher kommt der Spielplan ohne Abfahrt, ein Abo läuft also immer weiter.

import {APP} from './texte.js';
import {uhrDE} from './nuliga.js';

const ADRESSE = /^\/kalender\/([0-9a-f]{32})\/([A-Za-z0-9]{1,16})(?:-([A-Za-z0-9-]{1,24}))?\.ics$/;
const BEHALTEN = 400 * 86400;   // Sekunden; die App frischt den Eintrag vorher auf
const MEM = new Map();          // Zwischenspeicher pro Cloudflare-Instanz
const fehler = (status, code) => Object.assign(new Error(code), {status, code});

async function spielplan(team) {
  const c = MEM.get(team);
  if (c && Date.now() - c.t < 5 * 60000) return c.v;
  try {
    const r = await fetch(APP + 'kalender/' + team + '.ics?t=' + Math.floor(Date.now() / 300000));
    if (!r.ok) throw fehler(r.status === 404 ? 404 : 502, 'kalender-' + r.status);
    const v = await r.text();
    if (!v.startsWith('BEGIN:VCALENDAR') || !v.trimEnd().endsWith('END:VCALENDAR')) throw fehler(502, 'kalender-unvollstaendig');
    MEM.set(team, {t: Date.now(), v});
    return v;
  } catch (e) { if (c) return c.v; throw e.status ? e : fehler(502, 'kalender-abruf'); }
}

// Zeilen dürfen höchstens 75 Bytes lang sein (wie falten() in scripts/kalender.mjs)
const enc = new TextEncoder();
function falten(zeile) {
  let aus = '', n = 0;
  for (const z of zeile) {
    const b = enc.encode(z).length;
    if (n + b > 74) { aus += '\r\n '; n = 1; }
    aus += z; n += b;
  }
  return aus;
}
const feld = (ev, name) => { const m = new RegExp('^' + name + '(?:;[^:\\r\\n]*)?:(.*)$', 'm').exec(ev); return m ? m[1].trim() : ''; };
const zeit = s => { const m = /^(\d{4})(\d\d)(\d\d)T(\d\d)(\d\d)(\d\d)Z$/.exec(s); return m ? Date.UTC(m[1], m[2] - 1, m[3], m[4], m[5], m[6]) : 0; };
const utc = t => new Date(t).toISOString().replace(/[-:]|\.\d+/g, '');
const uhr = t => new Date(uhrDE(t)).toISOString().slice(11, 16);

// Eintrag „Abfahrt“ zu einem kommenden Spiel, sonst leer
export function abfahrt(roh, treff, fahrt, stand) {
  const ev = roh.replace(/\r\n /g, ''), an = zeit(feld(ev, 'DTSTART')), titel = feld(ev, 'SUMMARY'), wo = feld(ev, 'LOCATION');
  if (!an || !titel.startsWith('Anwurf ') || !Number.isInteger(treff) || !Number.isInteger(fahrt)) return '';
  const da = an - treff * 60000, los = da - fahrt * 60000, neu = [feld(ev, 'LAST-MODIFIED'), stand || ''].sort().pop();
  return ['BEGIN:VEVENT', 'UID:ab-' + feld(ev, 'UID'), 'DTSTAMP:' + neu, 'LAST-MODIFIED:' + neu,
    'DTSTART:' + utc(los), 'DTEND:' + utc(Math.max(da, los + 60000)),
    'SUMMARY:Abfahrt (Treffen ' + uhr(da) + '): ' + titel.replace(/^Anwurf (Heimspiel|Auswärtsspiel): /, ''),
    ...(wo ? ['LOCATION:' + wo] : []),
    'DESCRIPTION:' + ['Abfahrt: ' + uhr(los) + ' Uhr', 'Treffen an der Halle: ' + uhr(da) + ' Uhr', 'Anwurf: ' + uhr(an) + ' Uhr', '',
      'Fahrt etwa ' + fahrt + ' Min. (Richtwert ohne aktuellen Verkehr). Treffen und Abfahrt änderst du in der App ESV Handball.'].join('\\n').replace(/([,;])/g, '\\$1'),
    'END:VEVENT'].map(falten).join('\r\n') + '\r\n';
}

// Spielplan zusammensetzen: alle Spiele oder nur eins, dazu die Abfahrten aus dem gespeicherten Eintrag; mit „ab“ nur Spiele nach diesem Zeitpunkt
export function zusammen(ics, team, nr, rec, ab) {
  const i = ics.indexOf('BEGIN:VEVENT'), kopf = i < 0 ? ics.slice(0, ics.lastIndexOf('END:VCALENDAR')) : ics.slice(0, i);
  const evs = i < 0 ? [] : ics.slice(i, ics.lastIndexOf('END:VCALENDAR')).split(/(?=BEGIN:VEVENT\r\n)/);
  const g = (rec && rec.g) || {}, m = (rec && rec.m) || {}, f = (rec && rec.f) || {};
  let aus = '', tag = '';
  for (const ev of evs) {
    const n = (/^[^-]+-[^-]+-(.+)@/.exec(feld(ev, 'UID')) || [])[1];
    if (nr != null && n !== nr) continue;
    if (ab) { const d = feld(ev, 'DTSTART'), t = zeit(d); if (t ? t < ab : d < utc(ab).slice(0, 8)) continue; }
    const x = g[team + ':' + n], treff = nr != null ? (x && x[1] ? x[0] : null) : m[team] == null ? null : x ? x[0] : m[team];
    if (nr != null) { const d = feld(ev, 'DTSTART'), t = zeit(d), s = t ? new Date(uhrDE(t)).toISOString().slice(0, 10).replace(/-/g, '') : d; tag = ' am ' + s.slice(6, 8) + '.' + s.slice(4, 6) + '.'; }
    aus += (treff == null ? '' : abfahrt(ev, treff, f[feld(ev.replace(/\r\n /g, ''), 'X-ESV-HALLE')], rec.z)) + ev;
  }
  return (tag ? kopf.replace(/^((?:NAME|X-WR-CALNAME):[^\r\n]*)/gm, '$1' + tag) : kopf) + aus + 'END:VCALENDAR\r\n';
}

export const istKalender = pfad => ADRESSE.test(pfad);
export async function kalender(url, env) {
  if (url.protocol === 'http:') { const z = new URL(url); z.protocol = 'https:'; return new Response(null, {status: 301, headers: {Location: z.href}}); }
  const [, id, team, nr] = ADRESSE.exec(url.pathname);
  // Speicher nicht erreichbar: Fehler statt eines Kalenders ohne Abfahrt, dann behält das Gerät die letzte Fassung
  const [ics, rec] = await Promise.all([spielplan(team), env.PUSH ? env.PUSH.get('k:' + id, 'json') : null]);
  const datei = url.searchParams.has('datei');
  return new Response(zusammen(ics, team, nr, rec, datei ? Date.now() : 0), {headers: {...(datei ? {'Content-Disposition': 'attachment; filename="Spiele-' + team + '.ics"'} : {}), 'Content-Type': 'text/calendar; charset=utf-8', 'Cache-Control': 'private, max-age=300', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex'}});
}

const auswahl = (o, schluessel, wert, max) => Object.fromEntries(Object.entries(o && typeof o === 'object' && !Array.isArray(o) ? o : {}).filter(([k, v]) => schluessel.test(k) && wert(v)).slice(0, max));
const minuten = x => Number.isInteger(x) && x >= 0 && x <= 240;
export async function kalenderSpeichern(b, env) {
  if (!env.PUSH) throw fehler(503, 'kein-speicher');
  if (typeof b.id !== 'string' || !/^[0-9a-f]{32}$/.test(b.id)) throw fehler(400, 'kennung');
  const m = auswahl(b.m, /^[A-Za-z0-9]{1,16}$/, minuten, 30), f = auswahl(b.f, /^[A-Za-z0-9]{1,16}$/, minuten, 150);
  const g = auswahl(b.g, /^[A-Za-z0-9]{1,16}:[A-Za-z0-9-]{1,24}$/, v => Array.isArray(v) && v.length === 2 && minuten(v[0]) && (v[1] === 0 || v[1] === 1), 100);
  if (!Object.keys(m).length && !Object.values(g).some(v => v[1])) { await env.PUSH.delete('k:' + b.id); return {ok: true, gespeichert: false}; }
  await env.PUSH.put('k:' + b.id, JSON.stringify({m, g, f, z: utc(Date.now())}), {expirationTtl: BEHALTEN});
  return {ok: true, gespeichert: true};
}
