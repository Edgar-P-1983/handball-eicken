// Texte der Mitteilungen, z. B. „Männl. B · Sieg 28:25“ und darunter „gegen HSG Osnabrück“. Das Zeichen oder Bild davor setzt
// sw.js nach der Art. Ergebnisse sind genauso aufgebaut wie in scripts/update.py (push_event).

export const APP = 'https://edgar-p-1983.github.io/handball-eicken/';

// „Männl. E“, „Weibl. C“, „1. Herren“ – wie in der Leiste der App
export const titelname = t => ({männlich: 'Männl. ', weiblich: 'Weibl. '}[t.barSub] && t.bar ? {männlich: 'Männl. ', weiblich: 'Weibl. '}[t.barSub] + t.bar[0] : t.label || t.id || '');

// „gegen HSG Osnabrück“
export const gegen = g => 'gegen ' + String(g || '').replace(/\s+e\.\s?V\./g, '').trim();

// Ergebnis aus unserer Sicht: unsere Tore zuerst
export const ergTitel = (wir, die) => (wir > die ? 'Sieg ' : wir < die ? 'Verloren ' : 'Remis ') + wir + ':' + die;
// Bild dazu (Ordner meldung, siehe sw.js)
export const ergBild = (wir, die) => (wir > die ? 'erg' : wir < die ? 'ende' : 'remis');
