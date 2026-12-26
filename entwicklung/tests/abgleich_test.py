"""Holt ein ausgefallener Komplettabgleich sich selbst nach? main() aus update.py ohne nuLiga, in einer Kopie der Daten."""
import copy, datetime as dt, json, os, shutil, sys, tempfile
sys.dont_write_bytecode = True
R = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, R + '/scripts')
import update as u

fehler = 0
JETZT = u.now_berlin().replace(second=0, microsecond=0)
vor = lambda h: (JETZT - dt.timedelta(hours=h)).isoformat()

def lauf(modus, abgleich, kaputt=()):
    t = tempfile.mkdtemp(); d = t + '/data'; shutil.copytree(R + '/data', d)
    for n in ('DATA', 'INDEX', 'FENSTER', 'GEO'):
        setattr(u, n, getattr(ORIG, n).replace(ORIG.DATA, d))
    ix = json.load(open(u.INDEX, encoding='utf-8')); ix['stand'] = vor(40)
    if abgleich is None: ix.pop('abgleich', None)
    else: ix['abgleich'] = vor(abgleich)
    json.dump(ix, open(u.INDEX, 'w', encoding='utf-8'), ensure_ascii=False)
    for c in ix['teams']:
        D = json.load(open(f'{d}/{c["id"]}.json', encoding='utf-8')); D['stand'] = vor(40)
        json.dump(D, open(f'{d}/{c["id"]}.json', 'w', encoding='utf-8'), ensure_ascii=False)
    gerufen = []
    def team(c, D, now, pool):
        gerufen.append(c['id'])
        if kaputt == 'alle' or c['id'] in kaputt: raise ValueError('nicht erreichbar')
        return copy.deepcopy(D), [], []
    u.update_team = team; u.discover = lambda: copy.deepcopy(ix['teams']); u.update_geo = lambda *a: False
    u.needs_check = lambda *a: None; u.now_berlin = lambda: JETZT; u.fenster = lambda *a: json.load(open(u.FENSTER)) if os.path.exists(u.FENSTER) else None
    u.log = lambda *a: None
    os.environ['GITHUB_OUTPUT'] = t + '/aus'; sys.argv = ['update.py', '--mode', modus]
    alt = sys.stdout; sys.stdout = open(os.devnull, 'w'); ende = 0
    try: u.main()
    except SystemExit as e: ende = e.code
    finally: sys.stdout = alt
    ix = json.load(open(u.INDEX, encoding='utf-8'))
    neu = sum(json.load(open(f'{d}/{c["id"]}.json', encoding='utf-8'))['stand'] == JETZT.isoformat() for c in ix['teams'])
    aus = open(t + '/aus').read().split('\n')[0]; shutil.rmtree(t)
    alter = round((JETZT - dt.datetime.fromisoformat(ix['abgleich'])).total_seconds() / 3600) if ix.get('abgleich') else None
    return len(gerufen), neu, alter, ix['stand'] == JETZT.isoformat(), aus, ende

class ORIG: DATA, INDEX, FENSTER, GEO = u.DATA, u.INDEX, u.FENSTER, u.GEO
N = len(json.load(open(ORIG.INDEX, encoding='utf-8'))['teams'])
def ok(name, ist, soll):
    global fehler
    fehler += ist != soll
    print('ok    ' if ist == soll else 'FEHLER', name, '' if ist == soll else f'{ist} statt {soll}')

# (abgefragte Teams, neuer Stand, Alter des Abgleichs in Stunden, Gesamtstand neu, Ausgabe, Ende)
ok('vor 5 Stunden: nichts zu tun', lauf('auto', 5), (0, 0, 5, False, 'changed=false', 0))
ok('vor 11 Stunden: wird nachgeholt', lauf('auto', 11), (N, N, 0, True, 'changed=true', 0))
ok('noch nie vermerkt: wird nachgeholt', lauf('auto', None), (N, N, 0, True, 'changed=true', 0))
ok('nuLiga nicht erreichbar: Stand bleibt alt, neuer Versuch in 2 Stunden', lauf('auto', 11, 'alle'), (N, 0, 8, False, 'changed=true', 0))
ok('danach nicht bei jedem Lauf', lauf('auto', 9, 'alle'), (0, 0, 9, False, 'changed=false', 0))
ok('eine Mannschaft fehlt: die übrigen sind neu', lauf('auto', 11, ('mF',)), (N, N - 1, 0, True, 'changed=true', 0))
ok('geplanter Abgleich wie bisher', lauf('daily', 2), (N, N, 0, True, 'changed=true', 0))
ok('geplanter Abgleich, nuLiga nicht erreichbar: Lauf schlägt weiter fehl', lauf('daily', 2, 'alle')[1:2] + lauf('daily', 2, 'alle')[5:], (0, 1))
print('falsch:', fehler); sys.exit(1 if fehler else 0)
