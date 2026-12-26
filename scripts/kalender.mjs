// Kalender-Abo: aus data/*.json je Mannschaft eine Kalenderdatei (.ics) schreiben.
// Aufruf: node scripts/kalender.mjs <Datenordner> <Zielordner>   (läuft beim Zusammenstellen der Seite, nichts davon wird eingecheckt)
//         node scripts/kalender.mjs --pruefen <Datenordner>      (nach dem Veröffentlichen: Sind alle Kalender online und vollständig?)
// Klappt eine Mannschaft nicht oder hat sie noch keinen Spielplan, bleibt ihre bisherige Kalenderdatei online.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {join, basename} from 'node:path';

const APP = 'https://edgar-p-1983.github.io/handball-eicken/';
const ONLINE = process.env.KALENDER_ONLINE || APP + 'kalender/';   // für Tests umstellbar
const pruefen = process.argv[2] === '--pruefen';
const [quelle = 'data', ziel = '_site/kalender'] = process.argv.slice(pruefen ? 3 : 2);

// Wie kurzname() in update.py: „m. B-Jugend“, „1. Herren“
const kurzname = c => {
  const sub = (c.barSub || '').trim(), g = ['weiblich', 'männlich'].find(x => sub.toLowerCase().startsWith(x));
  return g && c.bar ? g[0] + '. ' + c.bar + sub.slice(g.length) : c.label || c.id;
};
const zwei = n => String(n).padStart(2, '0');
const utc = d => d.toISOString().replace(/[-:]|\.\d+/g, '');
// Deutsche Uhrzeit in einen Zeitpunkt umrechnen (Sommer- und Winterzeit)
const berlin = new Intl.DateTimeFormat('en-CA', {timeZone: 'Europe/Berlin', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit'});
function anpfiff(datum, zeit) {
  const soll = Date.parse(datum + 'T' + zeit + ':00Z');
  let t = soll;
  for (let i = 0; i < 2; i++) {
    const p = Object.fromEntries(berlin.formatToParts(new Date(t)).map(x => [x.type, x.value]));
    t += soll - Date.parse(p.year + '-' + p.month + '-' + p.day + 'T' + p.hour + ':' + p.minute + ':00Z');
  }
  return new Date(t);
}
const text = s => String(s).replace(/\\/g, '\\\\').replace(/\r?\n/g, '\\n').replace(/([,;])/g, '\\$1');
// Zeilen dürfen höchstens 75 Bytes lang sein, längere gehen mit einem Leerzeichen in der nächsten Zeile weiter
function falten(zeile) {
  let aus = '', n = 0;
  for (const z of zeile) {
    const b = Buffer.byteLength(z);
    if (n + b > 74) { aus += '\r\n '; n = 1; }
    aus += z; n += b;
  }
  return aus;
}

// Auch der Gegner kann eine eigene Mannschaft sein, z. B. 2. gegen 3. Herren in derselben Staffel
const esv = (n, c) => { const t = c.team === n ? c : teams.find(x => x.team === n && x.group === c.group); return t ? 'ESV ' + kurzname(t) : n; };

function kalender(c, D) {
  const name = kurzname(c), stand = utc(new Date(D.stand || Date.now())), hz = D.halbzeitMin || c.hz || 30;
  const z = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//ESV Handball//Spielplan//DE', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    'NAME:' + text('ESV ' + name), 'X-WR-CALNAME:' + text('ESV ' + name), 'X-WR-TIMEZONE:Europe/Berlin',
    'REFRESH-INTERVAL;VALUE=DURATION:PT4H', 'X-PUBLISHED-TTL:PT4H'];
  if (/^#[0-9a-f]{6}$/i.test(c.dot || '')) z.push('X-APPLE-CALENDAR-COLOR:' + c.dot);
  // Offizielle Seite der Mannschaft bei nuLiga, ersatzweise der Spielplan der Staffel
  const seite = [D.teamSeite, ...(D.links || []).map(l => l.url).filter(u => /displayDetail=meetings/.test(u))].find(u => /^https:\/\/hvnb-handball\.liga\.nu\/\S+$/.test(u || '')) || '';
  let n = 0;
  for (const g of D.spiele || []) {
    if (g.heim !== D.team && g.gast !== D.team) continue;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(g.datum || '')) continue;   // noch kein Termin
    const heim = g.heim === D.team, zeit = /^\d{2}:\d{2}$/.test(g.zeit || ''), fertig = /^\d+:\d+$/.test(g.ergebnis || '');
    const h = (D.hallen || {})[g.halle] || {};
    z.push('BEGIN:VEVENT', 'UID:' + [c.id, c.group, g.nr].join('-') + '@handball-eicken', 'DTSTAMP:' + stand, 'LAST-MODIFIED:' + stand);
    if (zeit) {
      const an = anpfiff(g.datum, g.zeit);
      z.push('DTSTART:' + utc(an), 'DTEND:' + utc(new Date(+an + (2 * hz + 30) * 60e3)));
    } else {
      const tag = new Date(g.datum + 'T00:00:00Z'), kurz = d => d.getUTCFullYear() + zwei(d.getUTCMonth() + 1) + zwei(d.getUTCDate());
      z.push('DTSTART;VALUE=DATE:' + kurz(tag), 'DTEND;VALUE=DATE:' + kurz(new Date(+tag + 864e5)), 'TRANSP:TRANSPARENT');
    }
    // „Anwurf Heimspiel: ESV m. B-Jugend – TuS Haren II“, nach dem Spiel „Heimspiel: ESV m. B-Jugend – TuS Haren II 28:25 (gewonnen)“
    // Eigene Mannschaften heißen im Kalender immer „ESV“ mit Mannschaft, auch die der JSG Eicken-Buer-Oldendorf (Wunsch von Edgar)
    const art = g.daheim ?? heim ? 'Heimspiel' : 'Auswärtsspiel',   // daheim: Spielfest, da zählt die Halle (update.py)
      paar = [g.heim, g.gast].map(n => esv(n, c)).join(' – ');
    const [a, b] = fertig ? g.ergebnis.split(':').map(Number) : [], aus = a === b ? 'unentschieden' : (a > b) === heim ? 'gewonnen' : 'verloren';
    z.push('SUMMARY:' + text((zeit && !fertig ? 'Anwurf ' : '') + art + ': ' + paar + (fertig ? ' ' + g.ergebnis + ' (' + aus + ')' : zeit ? '' : ' (Uhrzeit offen)')));
    const wo = [h.name, h.adresse].filter(Boolean).join(', ');
    if (wo) z.push('LOCATION:' + text(wo));
    if (g.halle) z.push('X-ESV-HALLE:' + g.halle);   // daraus rechnet der Cloudflare-Dienst die Abfahrt (worker/src/kalender.js)
    z.push('DESCRIPTION:' + text([art + ': ' + paar + (fertig ? ' ' + g.ergebnis : ''), D.liga, zeit ? 'Anwurf: ' + g.zeit + ' Uhr' : fertig ? '' : 'Die Anwurfzeit steht noch nicht fest.',
      '', 'Kurzfristige Änderungen sind möglich.' + (seite ? ' Offizieller Termin und Spielort bei nuLiga:' : ' Angaben von nuLiga.'), seite].filter((x, i) => x || i === 3).join('\n')),
      'END:VEVENT');   // die Adresse der App bewusst nicht nennen (Wunsch von Edgar)
    n++;
  }
  z.push('END:VCALENDAR');
  return [z.map(falten).join('\r\n') + '\r\n', n];
}

const teams = JSON.parse(readFileSync(join(quelle, 'teams.json'), 'utf8')).teams;
const daten = c => JSON.parse(readFileSync(join(quelle, basename(c.file)), 'utf8'));
const termine = s => s.split('BEGIN:VEVENT').length - 1;
async function online(id) {
  const r = await fetch(ONLINE + id + '.ics?x=' + Date.now(), {signal: AbortSignal.timeout(15000)});
  if (!r.ok) throw Error('Antwort ' + r.status);
  const s = await r.text();
  if (!s.startsWith('BEGIN:VCALENDAR') || !s.trimEnd().endsWith('END:VCALENDAR')) throw Error('Datei unvollständig');
  return s;
}

async function schreiben() {
  mkdirSync(ziel, {recursive: true});
  let fehler = 0;
  for (const c of teams) {
    if (!/^[A-Za-z0-9]{1,16}$/.test(c.id)) { fehler++; console.log('::warning::Kalender: ungültige Kennung'); continue; }
    let ics, n = 0;
    try { [ics, n] = kalender(c, daten(c)); }
    catch (e) { fehler++; console.log('::warning::Kalender ' + c.id + ' nicht erstellt: ' + e.message); }
    if (!n) {
      try { ics = await online(c.id); console.log('Kalender ' + c.id + ': bisherige Fassung bleibt'); }
      catch (e) { console.log('Kalender ' + c.id + ': keine bisherige Fassung (' + e.message + ')'); }
    } else console.log('Kalender ' + c.id + ': ' + n + ' Spiele');
    if (ics) writeFileSync(join(ziel, c.id + '.ics'), ics);
  }
  return fehler;
}

// Bis zu fünf Versuche, weil GitHub die neue Fassung manchmal erst nach etwa einer Minute überall ausliefert
async function kontrolle() {
  let offen = teams.map(c => [c, '']);
  for (let i = 0; i < 5 && offen.length; i++) {
    if (i) await new Promise(r => setTimeout(r, process.env.KALENDER_ONLINE ? 50 : 20000));
    offen = (await Promise.all(offen.map(async ([c]) => {
      try {
        const [soll, n] = kalender(c, daten(c));
        if (!n) return null;   // noch kein Spielplan
        const ist = await online(c.id);
        return ist === soll ? null : [c, termine(ist) === n ? 'online ist noch ein alter Stand' : 'online sind ' + termine(ist) + ' statt ' + n + ' Spiele'];
      } catch (e) { return [c, e.message]; }
    }))).filter(Boolean);
  }
  for (const [c, grund] of offen) console.log('::error::Kalender ' + c.id + ': ' + grund);
  console.log(teams.length - offen.length + ' von ' + teams.length + ' Kalendern online und vollständig');
  return offen.length;
}

process.exitCode = await (pruefen ? kontrolle() : schreiben()) ? 1 : 0;
