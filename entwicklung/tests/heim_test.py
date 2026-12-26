"""Prüft heim_nach_halle() aus update.py an den vorhandenen Daten: python3 entwicklung/tests/heim_test.py [Ordner für eine Kopie mit „daheim“]"""
import copy, json, os, shutil, sys
sys.dont_write_bytecode = True
R = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, R + '/scripts')
import update as u

fehler = 0
def ok(name, x):
    global fehler
    fehler += not x
    print('ok    ' if x else 'FEHLER', name)

ziel = sys.argv[1] if len(sys.argv) > 1 else ''
if ziel:
    shutil.rmtree(ziel, ignore_errors=True); shutil.copytree(R + '/data', ziel)
anders = {}
for c in json.load(open(R + '/data/teams.json', encoding='utf-8'))['teams']:
    D = json.load(open(f'{R}/data/{c["id"]}.json', encoding='utf-8'))
    for g in D['spiele']:
        g.pop('daheim', None)
    vor = copy.deepcopy(D['spiele'])
    u.heim_nach_halle(D['spiele'], D['team'], D['hallen'])
    anders[c['id']] = [(g['datum'], g['zeit'], g['halle'], g['heim'] == D['team'], g['daheim']) for g in D['spiele'] if 'daheim' in g]
    for g in D['spiele']:
        g2 = {k: v for k, v in g.items() if k != 'daheim'}
        if g2 not in vor: fehler += 1
    if ziel:
        json.dump(D, open(f'{ziel}/{c["id"]}.json', 'w', encoding='utf-8'), ensure_ascii=False, indent=1)
for k, v in anders.items():
    if v: print('  ', k, v)

H = {'1': {'adresse': 'Weg 1, 49324 Melle'}, '2': {'adresse': 'Weg 2, 49078 Osnabrück'}}
def lauf(*sp):
    l = [{'datum': d, 'halle': h, 'heim': a, 'gast': b} for d, h, a, b in sp]
    u.heim_nach_halle(l, 'WIR', H); return [g.get('daheim') for g in l]
ok('normale Spiele bleiben', lauf(('2027-01-01', '2', 'WIR', 'A'), ('2027-01-08', '1', 'B', 'WIR')) == [None, None])
ok('Spielfest auswärts: Heimspiel wird Auswärtsspiel', lauf(('2027-01-01', '1', 'WIR', 'A'), ('2027-01-08', '2', 'WIR', 'A'), ('2027-01-08', '2', 'B', 'WIR')) == [None, False, None])
ok('Spielfest zu Hause: Auswärtsspiel wird Heimspiel', lauf(('2027-01-01', '1', 'WIR', 'A'), ('2027-01-08', '1', 'WIR', 'A'), ('2027-01-08', '1', 'B', 'WIR')) == [None, None, True])
ok('nur Spielfeste: Halle in Melle zählt', lauf(('2027-01-08', '1', 'B', 'WIR'), ('2027-01-08', '1', 'WIR', 'C'), ('2027-01-09', '2', 'WIR', 'A'), ('2027-01-09', '2', 'B', 'WIR')) == [True, None, False, None])
ok('fremde Spiele und Termin offen unberührt', lauf(('2027-01-08', '1', 'A', 'B'), ('2027-01-08', '1', 'C', 'D'), ('', '1', 'B', 'WIR'), ('', '1', 'C', 'WIR')) == [None] * 4)
# Der ganze Ablauf update_team() mit den vorhandenen Daten statt nuLiga (kein Abruf)
import datetime as dt
u.API_AN = False; u.fetch = lambda *a, **k: ''; u.team_page = lambda *a: 'x'
gleich = True
for c in json.load(open(R + '/data/teams.json', encoding='utf-8'))['teams']:
    D = json.load(open(f'{R}/data/{c["id"]}.json', encoding='utf-8'))
    roh = [{k: v for k, v in g.items() if k not in ('daheim', 'bericht', 'live')} for g in copy.deepcopy(D['spiele'])]
    u.spielplan = lambda q, roh=roh: roh
    u.parse_table = lambda h, D=D: copy.deepcopy(D['tabelle'])
    N, erg, ber = u.update_team(c, D, dt.datetime.now(u.TZ) if hasattr(u, 'TZ') else dt.datetime.now(dt.timezone.utc), {})
    neu = [(g['datum'], g['zeit'], g['halle'], g['heim'] == N['team'], g['daheim']) for g in N['spiele'] if 'daheim' in g]
    ohne = lambda l: [{k: v for k, v in g.items() if k not in ('daheim', 'live')} for g in l]
    if neu != anders[c['id']] or ohne(N['spiele']) != ohne(D['spiele']) or erg or ber or N['halbzeitMin'] != D['halbzeitMin']:
        gleich = False; print('   weicht ab:', c['id'], neu, len(erg), len(ber))
ok('ganzer Abruf-Ablauf: nur die Spielfeste ändern sich, keine neuen Ergebnisse', gleich)
print('falsch:', fehler); sys.exit(1 if fehler else 0)
