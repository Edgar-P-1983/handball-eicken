// Texte der Mitteilungen – kurz, damit im iPhone-Banner nichts abgeschnitten wird.
// Ergebnis und Paarung sind genauso aufgebaut wie in scripts/update.py (push_event).

export const APP = 'https://edgar-p-1983.github.io/handball-eicken/';

// Ungefähre Zeichenbreiten der iPhone-Systemschrift, abgeglichen mit Bildschirmfotos
const BREITE = {' ': 0.27, '-': 0.38};
for (const [zeichen, b] of [['abcdeghknopqsuvxyzäöüß', 0.55], ['fjrt', 0.36], ["il.,:;|!'", 0.25], ['mw', 0.82],
  ['ABCDEFGHKNOPRSTUVXYZÄÖÜ', 0.66], ['MW', 0.85], ['IJL', 0.32], ['0123456789', 0.58]]) for (const c of zeichen) BREITE[c] = b;
export const ZEILE_MAX = 13.5;
export const textbreite = t => [...t].reduce((n, c) => n + (BREITE[c] ?? (c.codePointAt(0) > 0x2000 ? 1 : 0.6)), 0);

// „w. E-Jugend“, „m. C-Jugend“, „1. Herren“
export function kurzname(t) {
  const sub = String(t.barSub || '').trim();
  for (const g of ['weiblich', 'männlich']) if (sub.toLowerCase().startsWith(g) && t.bar) return g[0] + '. ' + t.bar + sub.slice(g.length);
  return t.label || t.id || '';
}

// „Männl. E“, „Weibl. C“, „1. Herren“ – wie in der Leiste der App
export const titelname = t => ({männlich: 'Männl. ', weiblich: 'Weibl. '}[t.barSub] && t.bar ? {männlich: 'Männl. ', weiblich: 'Weibl. '}[t.barSub] + t.bar[0] : t.label || t.id || '');

// Eine Zeile, wenn sie sicher passt, sonst Umbruch nach „vs“ (nie mitten im Namen)
export function paarung(kurz, gegner) {
  const g = String(gegner || '').replace(/\s+e\.\s?V\./g, '').trim();
  const eine = 'ESV ' + kurz + ' vs ' + g;
  return {eine, body: textbreite(eine) <= ZEILE_MAX ? eine : 'ESV ' + kurz + ' vs\n' + g};
}

// Ergebnis aus unserer Sicht: unsere Tore zuerst
export const ergTitel = (wir, die) => (wir > die ? '🏆 Sieg ' : wir < die ? '😔 Niederlage ' : '🤝 Unentschieden ') + wir + ':' + die;
