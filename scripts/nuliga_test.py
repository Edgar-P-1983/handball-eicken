"""Einmaliger Test der offiziellen nuLiga-Schnittstelle (nuPortalRS).
Ins öffentliche Protokoll kommen nur Statuscodes und Größen. Die Antworten
selbst werden verschlüsselt abgelegt (können Personendaten enthalten)."""
import json, os, pathlib, sys, urllib.error, urllib.parse, urllib.request

BASE = 'https://hbde-portal.liga.nu/rs'
OUT = pathlib.Path('nuliga-out'); OUT.mkdir(exist_ok=True)
CID, SEC = os.environ.get('NULIGA_CLIENT_ID', '').strip(), os.environ.get('NULIGA_CLIENT_SECRET', '').strip()
if not CID or not SEC:
    print('::error::NULIGA_CLIENT_ID oder NULIGA_CLIENT_SECRET fehlt'); sys.exit(1)
print('::add-mask::' + SEC)

def call(name, url, data=None, headers=None):
    """Abruf per curl – Akamai vor der Schnittstelle weist Pythons eigenes Netzmodul ab."""
    import subprocess, tempfile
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
            if ':' in line: k, v = line.split(':', 1); hd[k.strip()] = v.strip()
    return st, body, hd

def save(name, url, st, body, hd):
    (OUT / f'{name}.txt').write_text(f'URL {url}\nSTATUS {st}\nHEADERS {json.dumps(hd)}\n\n{body}', encoding='utf-8')
    print(f'{name:40s} HTTP {st}  {len(body):7d} Zeichen')

import base64, re
def kurzfehler(st, body, hd):
    """Fehlermeldung ohne Zugangsdaten fürs öffentliche Protokoll."""
    t = body.replace(CID, '<id>').replace(SEC, '<pw>')
    try:
        j = json.loads(t); return {k: j.get(k) for k in ('error', 'error_description', 'message', 'status') if k in j}
    except Exception:
        m = re.search(r'<title>(.*?)</title>', t, re.S | re.I)
        return (m.group(1).strip() if m else re.sub(r'\s+', ' ', t)[:200]) + ' | Server: ' + str(hd.get('Server', '')) + ' ' + str(hd.get('Via', ''))

# 1) Anmelden – drei übliche Varianten
H = {'Content-Type': 'application/x-www-form-urlencoded'}
basic = 'Basic ' + base64.b64encode(f'{CID}:{SEC}'.encode()).decode()
print('::add-mask::' + basic.split(' ')[1])
varianten = [
    ('formular+scope', {'grant_type': 'client_credentials', 'client_id': CID, 'client_secret': SEC, 'scope': 'nuPortalRS_club'}, {}),
    ('basic+scope', {'grant_type': 'client_credentials', 'scope': 'nuPortalRS_club'}, {'Authorization': basic}),
    ('formular ohne scope', {'grant_type': 'client_credentials', 'client_id': CID, 'client_secret': SEC}, {}),
]
for vn, felder, extra in varianten:
    st, body, hd = call('token', BASE + '/auth/token', urllib.parse.urlencode(felder).encode(), dict(H, **extra))
    print(f'Anmeldeversuch {vn}: HTTP {st}', '' if st == 200 else kurzfehler(st, body, hd))
    if st == 200: break
tok = None
try:
    j = json.loads(body); tok = j.get('access_token')
    for k in ('access_token', 'refresh_token'):
        if j.get(k): print('::add-mask::' + j[k]); j[k] = '<entfernt>'
    print('Anmeldung: HTTP', st, '| Felder:', sorted(j.keys()), '| expires_in:', j.get('expires_in'), '| scope:', j.get('scope'))
    body = json.dumps(j, indent=1)
except Exception:
    print('Anmeldung: HTTP', st, '| keine JSON-Antwort')
save('00_token', BASE + '/auth/token', st, body if st == 200 else body[:2000], hd)
if not tok:
    sys.exit(0)
A = {'Authorization': 'Bearer ' + tok}

def get(name, path):
    url = BASE + path
    st, body, hd = call(name, url, headers=A)
    save(name, url, st, body, hd)
    return st, body

def first(obj, *keys):
    if isinstance(obj, dict):
        for k in keys:
            if k in obj and obj[k] not in (None, ''): return obj[k]
        for v in obj.values():
            r = first(v, *keys)
            if r is not None: return r
    if isinstance(obj, list):
        for v in obj:
            r = first(v, *keys)
            if r is not None: return r
    return None

q = urllib.parse.quote
def js(body):
    try: return json.loads(body)
    except Exception: return None
def alle(obj, *keys):
    """Alle Werte zu den Schlüsseln, rekursiv."""
    out = []
    if isinstance(obj, dict):
        for k, v in obj.items():
            if k in keys and isinstance(v, (str, int)): out.append(str(v))
            out += alle(v, *keys)
    elif isinstance(obj, list):
        for v in obj: out += alle(v, *keys)
    return out

st, body = get('10_accessrights', '/2014/persons/clubAccessRights')
ar = js(body)
paare = []
if isinstance(ar, (dict, list)):
    feds = alle(ar, 'fedNickname', 'federationNickname'); nrs = alle(ar, 'clubNr', 'clubNumber')
    print('  Zugriffsrechte: Verbände', sorted(set(feds)), '| Vereinsnummern gefunden:', len(set(nrs)))
    for f in sorted(set(feds)) or ['HVNB']:
        for n in sorted(set(nrs)): paare.append((f, n))
if not paare: print('  keine Vereinsnummer aus den Zugriffsrechten')

meeting_ids = ['8280447', '8267610', '8261055']
for i, (fed, nr) in enumerate(paare[:4]):
    pre = f'/2014/federations/{q(fed, safe="")}/clubs/{q(nr, safe="")}'
    get(f'20_club_{i}', pre)
    st, body = get(f'21_teams_{i}', pre + '/teams')
    teams = js(body)
    tids = alle(teams, 'teamId', 'id')[:3]
    get(f'22_meetings_{i}', pre + '/meetings?fromDate=2026-12-05&toDate=2026-12-20&maxResults=60')
    st, body = get(f'23_live_{i}', f'/2018/federations/{q(fed, safe="")}/clubs/{q(nr, safe="")}/meetings?liveMeetings=true')
    get(f'24_current_{i}', f'/2018/federations/{q(fed, safe="")}/clubs/{q(nr, safe="")}/meetings?currentMeetings=true')
    for t in tids[:2]:
        get(f'25_table_{i}_{t}', pre + f'/teams/{t}/table')
        get(f'26_groupmeet_{i}_{t}', pre + f'/teams/{t}/groupmeetings')
    st, body = get(f'27_meetings_saison_{i}', pre + '/meetings?fromDate=2026-12-12&toDate=2026-12-13&maxResults=40')
    meeting_ids += alle(js(body), 'meetingId')[:4]

for g in ('489364', '505361'):
    get(f'40_group_{g}', f'/2014/groups/{g}')
    get(f'41_gtable_{g}', f'/2014/groups/{g}/table')
for mid in list(dict.fromkeys(meeting_ids))[:6]:
    get(f'30_meeting_{mid}', f'/2014/meetings/{mid}')
    get(f'31_events_{mid}', f'/2014/meetings/{mid}/meetingEvents')
