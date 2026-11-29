// Live-Stände aus der öffentlichen nuLiga-Spielplan-Seite lesen (wie parse_meetings in update.py)

export function ohneTags(h) {
  return String(h || '').replace(/<[^>]*>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
}

// Spielplan-Tabelle: Zellen inklusive colspan wie in update.py (Tag, Datum, Zeit, Halle, Nr., Heim, Gast, Ergebnis)
export function parseLive(html) {
  for (const part of String(html).split(/<table[^>]*class="[^"]*result-set[^"]*"[^>]*>/i).slice(1)) {
    const t = part.split(/<\/table>/i)[0];
    if (!/Heimmannschaft/.test(t) || !/Nr\./.test(t)) continue;
    const out = {};
    let datum = '';
    for (const row of t.split(/<tr[\s>]/i).slice(1)) {
      if (/<th[\s>]/i.test(row)) continue;
      const c = [];
      for (const m of row.matchAll(/<td([^>]*)>([\s\S]*?)<\/td>/gi)) {
        const span = +((/colspan="?(\d+)/i.exec(m[1]) || [])[1] || 1);
        c.push(m[2]);
        for (let i = 1; i < span; i++) c.push('');
      }
      if (c.length < 8) continue;
      const d = /(\d\d)\.(\d\d)\.(\d{4})/.exec(ohneTags(c[1]));
      if (/Termin offen/.test(ohneTags(c[0]))) continue;
      if (d) datum = d[3] + '-' + d[2] + '-' + d[1];
      const nr = ohneTags(c[4]);
      const a = /<a[^>]*href="[^"]*groupMeetingReport[^"]*?meeting=(\d+)[^"]*"[^>]*>([\s\S]*?)<\/a>/i.exec(c[7]);
      const sc = a && /(\d+)\s*:\s*(\d+)/.exec(ohneTags(a[2]));
      if (sc && /^\d+$/.test(nr)) out[nr] = {erg: sc[1] + ':' + sc[2], datum, meeting: +a[1]};
    }
    return out;
  }
  return null;
}

