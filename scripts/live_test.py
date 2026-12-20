"""Live-Test am 20.12.2026: Wie schnell liefert die offizielle nuLiga-Schnittstelle (nuPortalRS)
einen geänderten Spielstand? Vergleich mit dem Live-Stand, den die App heute nutzt (Worker /live,
öffentliche nuLiga-Spielplanseite).

Datensparsam: Jede Antwort wird direkt nach dem Abruf auf Uhrzeit, Spielstand und Status reduziert.
Vollständige Antworten werden nirgends gespeichert. Ins Protokoll kommen nur diese Werte sowie die
Feldnamen (ohne Inhalte) der Spieldatensätze, damit wir sehen, ob es weitere Live-Felder gibt.

Modi: LIVE_MODE=probe  – ein Durchlauf für einen vergangenen Spieltag (Funktionsprobe)
      LIVE_MODE=live   – Abfrage in den Spielfenstern unten
"""
import datetime as dt, json, os, re, subprocess, sys, tempfile, time, urllib.parse

BASE = 'https://hbde-portal.liga.nu/rs'
DIENST = 'https://esv-handball.esv-eicken.workers.dev'
FED = 'HVNB'
TAKT = 20          # Sekunden zwischen zwei Abfragen der Schnittstelle
TAKT_APP = 60      # Sekunden zwischen zwei Abfragen des App-Dienstes (der hat ohnehin einen Zwischenspeicher)
CET = dt.timezone(dt.timedelta(hours=1))

FENSTER = [
    # Name, Verein (Vereinsnummer), Secrets, App-Mannschaft, Spielnummer, Tag, von, bis (MEZ)
    ('JSG mB', '680', 'NULIGA_JSG_CLIENT_ID', 'NULIGA_JSG_CLIENT_SECRET', 'mB', '39', '2026-12-20', '14:45', '16:50'),
    ('ESV 2. Herren', '462', 'NULIGA_CLIENT_ID', 'NULIGA_CLIENT_SECRET', 'herren2', '45', '2026-12-20', '16:45', '19:00'),
]
PROBE_TAG = os.environ.get('PROBE_TAG', '2026-12-13')
MODE = os.environ.get('LIVE_MODE', 'probe')

FELDER = ('meetingId', 'meetingNumber', 'scheduled', 'meetingState', 'live', 'isCompleted',
          'matchesHome', 'matchesGuest', 'teamHome', 'teamGuest')
MUSTER = re.compile(r'(goal|score|period|minute|time|half|state|status|update|modif|result|live|clock|phase)', re.I)
ZEIT = re.compile(r'[\d:\-T.+Z ]{1,40}')

def jetzt(): return dt.datetime.now(CET)
def ts(): return jetzt().strftime('%H:%M:%S')

def call(url, data=None, headers=None):
    """curl – der Schutzdienst vor der Schnittstelle weist Pythons Netzmodul ab."""
    h = {'Accept': 'application/json'}
    h.update(headers or {})
    with tempfile.NamedTemporaryFile() as b, tempfile.NamedTemporaryFile() as hd_f:
        args = ['curl', '-s', '--max-time', '25', '-D', hd_f.name, '-o', b.name, '-w', '%{http_code}']
        for k, v in h.items(): args += ['-H', f'{k}: {v}']
        if data is not None: args += ['--data-binary', '@-']
        r = subprocess.run(args + [url], input=data or b'', capture_output=True)
        try: st = int(r.stdout.decode().strip() or 0)
        except ValueError: st = 0
        body = open(b.name, 'rb').read().decode('utf-8', 'replace')
        hd = {}
        for line in open(hd_f.name, 'rb').read().decode('latin-1').splitlines():
            if ':' in line: k, v = line.split(':', 1); hd[k.strip().lower()] = v.strip()
    return st, body, hd

ABSTAND = 12 * 60   # Sekunden zwischen zwei Neuanmeldungen (vermutlich sind nur etwa 5 pro Stunde erlaubt)

class Zugang:
    """Meldet sich einmal an und verlängert danach mit dem refresh_token, statt sich alle 4 Minuten neu
    anzumelden. Geht das nicht, höchstens alle ABSTAND Sekunden eine Neuanmeldung."""
    def __init__(self, id_var, sec_var):
        self.name = id_var.replace('_CLIENT_ID', '')
        self.cid = os.environ.get(id_var, '').strip(); self.sec = os.environ.get(sec_var, '').strip()
        if self.sec: print('::add-mask::' + self.sec)
        self.tok, self.bis = None, 0
        self.ref, self.ref_geht, self.naechste = None, None, 0
    def _hole(self, art, felder):
        f = {'client_id': self.cid, 'client_secret': self.sec}; f.update(felder)
        st, body, _ = call(BASE + '/auth/token', urllib.parse.urlencode(f).encode(),
                           {'Content-Type': 'application/x-www-form-urlencoded'})
        try: j = json.loads(body)
        except Exception: j = {}
        if not isinstance(j, dict): j = {}
        for k in ('access_token', 'refresh_token'):
            if j.get(k): print('::add-mask::' + j[k])
        ok = st == 200 and bool(j.get('access_token'))
        print(ts(), self.name, art, 'ok' if ok else 'fehlgeschlagen', '| HTTP', st, '| expires_in', j.get('expires_in'),
              '| refresh_token', bool(j.get('refresh_token')), '| refresh_expires_in', j.get('refresh_expires_in'), flush=True)
        if ok:
            self.tok = j['access_token']; self.bis = time.time() + min(int(j.get('expires_in') or 300), 300) - 45
            self.ref = j.get('refresh_token') or self.ref
        return ok
    def header(self):
        if not self.tok or time.time() > self.bis:
            self.tok = None
            if self.ref and self.ref_geht is not False:
                if self._hole('Verlängerung', {'grant_type': 'refresh_token', 'refresh_token': self.ref}): self.ref_geht = True
                else:
                    self.ref = None
                    if self.ref_geht is None: self.ref_geht = False   # hat noch nie geklappt: nicht weiter versuchen
            if not self.tok:
                if time.time() < self.naechste: return None
                self.naechste = time.time() + ABSTAND
                if not self._hole('Anmeldung', {'grant_type': 'client_credentials', 'scope': 'nuPortalRS_club'}): return None
        return {'Authorization': 'Bearer ' + self.tok}

def spiele(obj):
    out = []
    if isinstance(obj, dict):
        if 'meetingId' in obj: out.append(obj)
        else:
            for v in obj.values(): out += spiele(v)
    elif isinstance(obj, list):
        for v in obj: out += spiele(v)
    return out

def teamname(v):
    if isinstance(v, dict):
        v = next((v[k] for k in ('teamName', 'name', 'shortName') if isinstance(v.get(k), str)), '')
    return v[:80] if isinstance(v, str) else ''

def kurz(m):
    """Nur Spielstand und Status. Weitere Felder nur, wenn ihr Name nach Zeit/Stand klingt und der Wert
    eine Zahl, ein Wahrheitswert oder eine reine Zeitangabe ist (keine Namen)."""
    r = {k: m.get(k) for k in FELDER if k in m}
    # Mannschaften: nur der Teamname als Text, alles andere (z. B. Ansprechpartner) wird verworfen.
    for k in ('teamHome', 'teamGuest'):
        if k in r: r[k] = teamname(r[k])
    for k, v in m.items():
        if k in r or not MUSTER.search(k): continue
        if isinstance(v, bool) or isinstance(v, (int, float)) or (isinstance(v, str) and ZEIT.fullmatch(v)):
            r[k] = v
    return r

SCHLUESSEL = {}
def schluessel(quelle, m):
    k = tuple(sorted(m.keys())); mid = m.get('meetingId')
    if SCHLUESSEL.get((quelle, mid)) != k:
        SCHLUESSEL[(quelle, mid)] = k
        print(json.dumps({'t': ts(), 'felder': quelle, 'meetingId': mid, 'namen': list(k)}, ensure_ascii=False))

# Alle Felder beobachten: harmlose Werte (Zahl, Ja/Nein, Zeit, Kenn-Code) mit Inhalt, Listen und
# verschachtelte Angaben nur als Anzahl und Feldnamen, alles andere nur als "geändert".
# Felder mit Personen-/Freitextbezug bekommen nie einen Wert. Erst ein vollständiger Stand je Spiel,
# danach nur Änderungen. Vergleich über Prüfsummen im Arbeitsspeicher (werden nicht ausgegeben).
GESPERRT = re.compile(r'(referee|remark|person|contact|name|phone|mobile|fax|mail|address|street|zip|city|'
                      r'coach|trainer|official|user|signat|comment|note|player|spieler|text|descr|info$)', re.I)
CODE = re.compile(r'[A-Z][A-Z0-9_]{0,39}|[a-z][a-z0-9_]{0,39}')
ZUSTAND = {}

def wert(k, v):
    """(sichtbar, Ausgabe): Ausgabe nur, wenn sichtbar."""
    if GESPERRT.search(k): return False, None
    if v is None or isinstance(v, (bool, int, float)): return True, v
    if isinstance(v, str) and (ZEIT.fullmatch(v) or CODE.fullmatch(v)): return True, v
    if isinstance(v, list):
        namen = sorted({n for e in v if isinstance(e, dict) for n in e})
        return True, {'anzahl': len(v), 'felder': namen}
    if isinstance(v, dict): return True, {'felder': sorted(v)}
    return False, None

def beobachte(quelle, m):
    import hashlib
    mid = m.get('meetingId'); alt = ZUSTAND.get((quelle, mid)); neu = {}; aus = {}; still = []
    for k, v in m.items():
        neu[k] = hashlib.sha256(json.dumps(v, sort_keys=True, default=str).encode()).hexdigest()
        if alt is not None and alt.get(k) == neu[k]: continue
        sichtbar, a = wert(k, v)
        if sichtbar: aus[k] = a
        else: still.append(k)
    weg = sorted(set(alt or {}) - set(neu))
    ZUSTAND[(quelle, mid)] = neu
    if alt is None:
        print(json.dumps({'t': ts(), 'werte': quelle, 'meetingId': mid, 'w': aus, 'ohne_inhalt': sorted(still)}, ensure_ascii=False))
    elif aus or still or weg:
        print(json.dumps({'t': ts(), 'aenderung': quelle, 'meetingId': mid, 'w': aus, 'geaendert_ohne_inhalt': sorted(still),
                          'entfallen': weg}, ensure_ascii=False))

def log(quelle, st, hd, daten):
    zeile = {'t': ts(), 'q': quelle, 'http': st, 'date': hd.get('date'), 'age': hd.get('age'),
             'cc': hd.get('cache-control'), 'm': daten}
    print(json.dumps(zeile, ensure_ascii=False), flush=True)

# Komplettablage (nur wenn ROH_DATEI gesetzt ist): vollständige Antworten in eine Datei auf dem
# GitHub-Rechner, nie ins Protokoll. Der Workflow verschlüsselt sie danach mit Edgars öffentlichem
# Schlüssel; öffnen kann sie nur Edgar. Unveränderte Antworten werden nur als "gleich" vermerkt.
ROH = os.environ.get('ROH_DATEI')
ROH_LETZTE = {}
def roh(quelle, st, hd, body):
    if not ROH: return
    import hashlib
    h = hashlib.sha256(body.encode()).hexdigest()
    z = {'zeit': jetzt().isoformat(timespec='seconds'), 'q': quelle, 'http': st, 'kopf': hd}
    if ROH_LETZTE.get(quelle) == h: z['gleich'] = True
    else:
        ROH_LETZTE[quelle] = h
        try: z['antwort'] = json.loads(body)
        except Exception: z['text'] = body[:20000]
    with open(ROH, 'a', encoding='utf-8') as f: f.write(json.dumps(z, ensure_ascii=False) + '\n')

def abfrage(name, nr, zug, tag):
    A = zug.header()
    if not A: return
    nrq = urllib.parse.quote(nr, safe='')
    for quelle, pfad in (('live', f'/2018/federations/{FED}/clubs/{nrq}/meetings?liveMeetings=true'),
                         ('tag', f'/2014/federations/{FED}/clubs/{nrq}/meetings?fromDate={tag}&toDate={tag}&maxResults=50')):
        st, body, hd = call(BASE + pfad, headers=A)
        roh(f'{name}|{quelle}', st, hd, body)
        try: ms = spiele(json.loads(body)) if st == 200 else []
        except Exception: ms = []
        for m in ms: schluessel(quelle, m); beobachte(quelle, m)
        log(f'{name}|{quelle}', st, hd, [kurz(m) for m in ms])
        del body  # vollständige Antwort wird verworfen

def app(name, team, nr_spiel):
    st, body, hd = call(DIENST + '/live?team=' + team, headers={'Origin': 'https://edgar-p-1983.github.io'})
    roh(f'{name}|app', st, hd, body)
    try:
        j = json.loads(body)
        d = {'stand': j.get('stand'), 'seite': j.get('seite'), 'neu': j.get('neu'), 'spiel': nr_spiel,
             'erg': ((j.get('spiele') or {}).get(nr_spiel) or {}).get('erg')}
    except Exception:
        d = {'fehler': 'antwort_unlesbar'}
    log(f'{name}|app', st, hd, d)

def zeitpunkt(tag, hm):
    return dt.datetime.fromisoformat(f'{tag}T{hm}:00').replace(tzinfo=CET)

if MODE == 'probe':
    print('Funktionsprobe für', PROBE_TAG)
    for name, nr, iv, sv, team, sp, tag, von, bis in FENSTER:
        z = Zugang(iv, sv)
        abfrage(name, nr, z, PROBE_TAG)
        app(name, team, os.environ.get('PROBE_SPIEL_' + team, sp))
    sys.exit(0)

fenster = [(n, nr, Zugang(iv, sv), team, sp, tag, zeitpunkt(tag, von), zeitpunkt(tag, bis))
           for n, nr, iv, sv, team, sp, tag, von, bis in FENSTER]
ende = max(f[7] for f in fenster)
if jetzt() > ende:
    print('Testzeitraum vorbei – nichts zu tun'); sys.exit(0)
start = min(f[6] for f in fenster)
if jetzt() < start:
    warte = (start - jetzt()).total_seconds()
    print(ts(), f'warte {int(warte // 60)} Minuten bis {start:%H:%M}', flush=True)
    if warte > 3 * 3600: print('zu früh gestartet – Abbruch'); sys.exit(0)
    time.sleep(warte)
naechste_app = 0
while jetzt() < ende:
    t0 = time.time()
    for n, nr, z, team, sp, tag, von, bis in fenster:
        if von <= jetzt() <= bis:
            abfrage(n, nr, z, tag)
            if t0 >= naechste_app: app(n, team, sp)
    if t0 >= naechste_app: naechste_app = t0 + TAKT_APP
    time.sleep(max(1, TAKT - (time.time() - t0)))
print(ts(), 'Test beendet')
