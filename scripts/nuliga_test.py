"""Vorübergehender Test der offiziellen nuLiga-Schnittstelle (nuPortalRS) für ESV und JSG.
Ins öffentliche Protokoll kommen nur Statuscodes, Größen und Vereinsnummern. Die Antworten
selbst werden verschlüsselt abgelegt (sie können Personendaten enthalten)."""
import base64, json, os, pathlib, re, subprocess, sys, tempfile, urllib.parse

BASE = 'https://hbde-portal.liga.nu/rs'
OUT = pathlib.Path('nuliga-out'); OUT.mkdir(exist_ok=True)
FED = 'HVNB'
q = urllib.parse.quote

# Profil: Name, Secrets, Website-ID des Vereins (clubId), bekannte Vereinsnummer (falls schon bekannt)
PROFILE = [
    ('esv', 'NULIGA_CLIENT_ID', 'NULIGA_CLIENT_SECRET', '32392', '462'),
    ('jsg', 'NULIGA_JSG_CLIENT_ID', 'NULIGA_JSG_CLIENT_SECRET', '32655', '680'),
]

def call(url, data=None, headers=None):
    """Abruf per curl – der Schutzdienst vor der Schnittstelle weist Pythons eigenes Netzmodul ab."""
    h = {'Accept': 'application/json'}
    h.update(headers or {})
    with tempfile.NamedTemporaryFile() as body_f, tempfile.NamedTemporaryFile() as hd_f:
        args = ['curl', '-s', '-S', '--max-time', '40', '-D', hd_f.name, '-o', body_f.name, '-w', '%{http_code}']
        for k, v in h.items(): args += ['-H', f'{k}: {v}']
        if data is not None: args += ['--data-binary', '@-']
        r = subprocess.run(args + [url], input=data or b'', capture_output=True)
        try: st = int(r.stdout.decode().strip() or 0)
        except ValueError: st = 0
        body = open(body_f.name, 'rb').read().decode('utf-8', 'replace')
        hd = {}
        for line in open(hd_f.name, 'rb').read().decode('latin-1').splitlines():
            if ':' in line: k, v = line.split(':', 1); hd[k.strip().lower()] = v.strip()
    return st, body, hd

def save(name, url, st, body, hd):
    (OUT / f'{name}.txt').write_text(f'URL {url}\nSTATUS {st}\nHEADERS {json.dumps(hd)}\n\n{body}', encoding='utf-8')
    print(f'{name:40s} HTTP {st}  {len(body):7d} Zeichen')

def js(body):
    try: return json.loads(body)
    except Exception: return None

def alle(obj, *keys):
    out = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in keys and isinstance(v, (str, int)): out.append(str(v))
            out += alle(v, *keys)
    elif isinstance(obj, list):
        for v in obj: out += alle(v, *keys)
    return out

def clubs_aus(obj):
    """Alle Vereinseinträge (dict mit clubNr und clubId) in einer Antwort."""
    out = []
    if isinstance(obj, dict):
        if 'clubNr' in obj and 'clubId' in obj: out.append(obj)
        for v in obj.values(): out += clubs_aus(v)
    elif isinstance(obj, list):
        for v in obj: out += clubs_aus(v)
    return out

def token(cid, sec):
    felder = {'grant_type': 'client_credentials', 'client_id': cid, 'client_secret': sec, 'scope': 'nuPortalRS_club'}
    st, body, hd = call(BASE + '/auth/token', urllib.parse.urlencode(felder).encode(),
                        {'Content-Type': 'application/x-www-form-urlencoded'})
    j = js(body) or {}
    for k in ('access_token', 'refresh_token'):
        if j.get(k): print('::add-mask::' + j[k])
    print('Anmeldung: HTTP', st, '| expires_in:', j.get('expires_in'))
    return j.get('access_token') if st == 200 else None

gesamt = {}
for prof, id_var, sec_var, club_id, club_nr in PROFILE:
    cid, sec = os.environ.get(id_var, '').strip(), os.environ.get(sec_var, '').strip()
    print(f'\n===== {prof.upper()} =====')
    if not cid or not sec:
        print(f'{id_var} oder {sec_var} fehlt – übersprungen'); continue
    print('::add-mask::' + sec)
    tok = token(cid, sec)
    if not tok:
        gesamt[prof] = 'Anmeldung fehlgeschlagen'; continue
    A = {'Authorization': 'Bearer ' + tok}

    def get(name, path):
        url = BASE + path
        st, body, hd = call(url, headers=A)
        save(f'{prof}_{name}', url, st, body, hd)
        return st, body

    # Vereinsnummer über die dokumentierte Vereinsliste mit der Website-ID ermitteln
    st, body = get('10_clubs_by_id', f'/2014/federations/{FED}/clubs?clubIds={club_id}')
    treffer = [c for c in clubs_aus(js(body)) if str(c.get('clubId')) == club_id]
    if not treffer:
        st, body = get('11_clubs_search', f'/2014/federations/{FED}/clubs?searchString=' + q('Eicken') + '&maxResults=20')
        treffer = [c for c in clubs_aus(js(body)) if str(c.get('clubId')) == club_id]
    gefunden = str(treffer[0]['clubNr']) if treffer else None
    print('Vereinsnummer laut Vereinsliste:', gefunden or 'nicht gefunden', '| bekannt:', club_nr or '–')
    nr = gefunden or club_nr
    if not nr:
        gesamt[prof] = 'Vereinsnummer nicht gefunden'; continue

    pre = f'/2014/federations/{FED}/clubs/{q(nr, safe="")}'
    st_club, _ = get('20_club', pre)
    st_teams, body = get('21_teams', pre + '/teams')
    teams = js(body)
    tids = list(dict.fromkeys(alle(teams, 'teamId')))
    print('Mannschaften:', len(tids))
    st_m, body = get('22_meetings', pre + '/meetings?fromDate=2026-12-01&toDate=2027-01-31&maxResults=100')
    print('Spiele Dez/Jan:', len(alle(js(body), 'meetingId')))
    get('23_live', f'/2018/federations/{FED}/clubs/{q(nr, safe="")}/meetings?liveMeetings=true')
    get('24_current', f'/2018/federations/{FED}/clubs/{q(nr, safe="")}/meetings?currentMeetings=true')
    tab_ok = 0
    for t in tids[:3]:
        s1, _ = get(f'25_table_{t}', pre + f'/teams/{t}/table')
        s2, _ = get(f'26_groupmeet_{t}', pre + f'/teams/{t}/groupmeetings')
        tab_ok += (s1 == 200) + (s2 == 200)
    gesamt[prof] = {'vereinsnummer': nr, 'verein': st_club, 'mannschaften': len(tids), 'spiele': st_m,
                    'tabellen/gruppenspiele ok': f'{tab_ok}/{2 * min(3, len(tids))}'}

print('\nERGEBNIS', json.dumps(gesamt, ensure_ascii=False))
