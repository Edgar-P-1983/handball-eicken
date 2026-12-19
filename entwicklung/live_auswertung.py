"""Auswertung des Live-Tests: liest das Job-Protokoll (Pfad als Argument) und zeigt je Spiel,
wann sich der Stand in der Schnittstelle (live/tag) und im App-Dienst (app) geändert hat."""
import json, re, sys
from collections import defaultdict

zeilen = []
for raw in open(sys.argv[1], encoding='utf-8', errors='replace'):
    raw = re.sub(r'^\S+Z ', '', raw.strip())
    if raw.startswith('{"t"'):
        try: zeilen.append(json.loads(raw))
        except Exception: pass

felder = [z for z in zeilen if 'felder' in z]
daten = [z for z in zeilen if 'q' in z]
print('Abfragen:', len(daten), '| Feldlisten:', len(felder))
for f in felder[:4]:
    print('Felder', f['felder'], f['meetingId'], ', '.join(n for n in f['namen'] if re.search(r'live|state|time|minute|period|score|goal|update|result|clock|phase', n, re.I)))

# Abfrageabstände und Fehler
fehler = [z for z in daten if z['http'] != 200]
print('HTTP-Fehler:', len(fehler), fehler[:3])

verlauf = defaultdict(list)   # (spiel, quelle) -> [(t, stand, status)]
for z in daten:
    name, quelle = z['q'].split('|')
    if quelle == 'app':
        m = z['m']; st = m.get('erg') if isinstance(m, dict) else None
        key = (name, 'app'); wert = (st, (m or {}).get('stand', '')[11:19] if isinstance(m, dict) else '')
        if not verlauf[key] or verlauf[key][-1][1] != wert[0]:
            verlauf[key].append((z['t'], wert[0], 'Seitenstand ' + wert[1]))
        continue
    for m in z['m']:
        if 'Eicken' not in (m.get('teamHome', '') + m.get('teamGuest', '')): continue
        stand = f"{m.get('matchesHome')}:{m.get('matchesGuest')}"
        status = f"{m.get('meetingState')} live={m.get('live')}"
        extra = {k: v for k, v in m.items() if k not in ('meetingId', 'meetingNumber', 'scheduled', 'meetingState', 'live', 'isCompleted', 'matchesHome', 'matchesGuest', 'teamHome', 'teamGuest', 'halftimeLength', 'nuScoreLiveEnabled', 'overtimeEnabled')}
        key = (name, quelle)
        eintrag = (z['t'], stand, status + (' ' + json.dumps(extra, ensure_ascii=False) if extra else ''))
        if not verlauf[key] or verlauf[key][-1][1:] != eintrag[1:]:
            verlauf[key].append(eintrag)

for key in sorted(verlauf):
    print(f'\n== {key[0]} – {key[1]} ({len(verlauf[key])} Änderungen)')
    for t, s, st in verlauf[key]:
        print(f'  {t}  {s:>7}  {st}')

# Feldbeobachtung: Startwerte und jede Änderung je Spiel (nur Spiele mit Eicken)
eigene = {m.get('meetingId') for z in daten if z['q'].split('|')[1] != 'app' for m in z['m']
          if 'Eicken' in (m.get('teamHome', '') + m.get('teamGuest', ''))}
for z in zeilen:
    if ('werte' in z or 'aenderung' in z) and z.get('meetingId') in eigene:
        if 'werte' in z:
            print(f"\n## Spiel {z['meetingId']} ({z['werte']}) Startwerte um {z['t']}: {json.dumps(z['w'], ensure_ascii=False)}")
            print('   ohne Inhalt:', ', '.join(z['ohne_inhalt']))
        else:
            print(f"  {z['t']} {z['aenderung']} {z['meetingId']}: {json.dumps(z['w'], ensure_ascii=False)}"
                  + (f" | geändert ohne Inhalt: {', '.join(z['geaendert_ohne_inhalt'])}" if z['geaendert_ohne_inhalt'] else '')
                  + (f" | entfallen: {', '.join(z['entfallen'])}" if z['entfallen'] else ''))
