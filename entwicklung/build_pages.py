"""Erzeugt die GitHub-Pages-Fassung im Klon: index.html (ohne eingebettete Daten), Symbole, Manifest."""
import json, pathlib, re, shutil, sys
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parent.parent
SRC = str(ROOT / 'entwicklung') + '/'   # Vorlage src.html und Wappen-Quelldateien
DST = str(ROOT) + '/'                     # veröffentlichte Dateien im Repository-Hauptordner
URL = 'https://edgar-p-1983.github.io/handball-eicken/'
COPY_DATA = '--data' in sys.argv  # Datendateien nur auf Wunsch überschreiben (sonst pflegt sie die Automatik)

html = open(SRC + 'src.html').read()

# Eingebettete Ersatzdaten entfernen: Auf GitHub liegen die Daten immer neben der Seite
import time
BUILD = time.strftime('%Y%m%d%H%M%S')
assert html.count("'__BUILD__'") == 1
html = html.replace("'__BUILD__'", "'" + BUILD + "'")
json.dump({'build': BUILD}, open(DST + 'version.json', 'w'))

DESC = 'Spielplan, Ergebnisse und Tabellen aller Handball-Mannschaften der Eickener SpVg und der JSG Eicken-Buer-Oldendorf.'
html, n1 = re.subn(r'<link rel="apple-touch-icon" href="data:[^"]*">',
                   '<link rel="apple-touch-icon" sizes="180x180" href="apple-touch-icon.png">', html)
html, n2 = re.subn(r'<link rel="icon" type="image/png" href="data:[^"]*">',
                   '<link rel="icon" type="image/png" sizes="192x192" href="icon-192.png">\n'
                   '<link rel="manifest" href="manifest.webmanifest">\n'
                   f'<link rel="canonical" href="{URL}">\n'
                   f'<meta name="description" content="{DESC}">\n'
                   '<meta property="og:type" content="website">\n'
                   '<meta property="og:title" content="ESV Handball">\n'
                   f'<meta property="og:description" content="{DESC}">\n'
                   f'<meta property="og:url" content="{URL}">\n'
                   f'<meta property="og:image" content="{URL}icon-512.png">\n'
                   '<meta property="og:image:width" content="512">\n'
                   '<meta property="og:image:height" content="512">\n'
                   '<meta name="twitter:card" content="summary">\n'
                   '<meta name="apple-mobile-web-app-capable" content="yes">\n'
                   '<meta name="mobile-web-app-capable" content="yes">\n'
                   '<meta name="apple-mobile-web-app-status-bar-style" content="default">\n'
                   '<meta name="theme-color" content="#ffffff">\n'
                   '<script defer src="https://cloud.umami.is/script.js" data-website-id="69e2fbd4-4ee9-46af-8850-2bb3a8e236a5"'
                   ' data-domains="edgar-p-1983.github.io" data-do-not-track="true"></script>', html)
assert n1 == 1 and n2 == 1, (n1, n2)
assert 'data:image/png' not in html
open(DST + 'index.html', 'w').write(html)


big = Image.open(SRC + 'icon/esv-1024.png').convert('RGB')
shutil.copy(SRC + 'icon/rund_A156.png', DST + 'esv-rund.png')
for name, size in (('apple-touch-icon.png', 180), ('icon-192.png', 192), ('icon-512.png', 512)):
    big.resize((size, size), Image.LANCZOS).save(DST + name, optimize=True)

manifest = {
    'name': 'ESV Handball',
    'short_name': 'ESV Handball',
    'description': DESC,
    'id': './',
    'start_url': './',
    'lang': 'de',
    'scope': './',
    'display': 'standalone',
    'background_color': '#ffffff',
    'theme_color': '#ffffff',
    'icons': [
        {'src': 'icon-192.png', 'sizes': '192x192', 'type': 'image/png'},
        {'src': 'icon-512.png', 'sizes': '512x512', 'type': 'image/png'},
    ],
}
json.dump(manifest, open(DST + 'manifest.webmanifest', 'w'), ensure_ascii=False, indent=2)
open(DST + '.nojekyll', 'w').write('')
print('index.html', len(html) // 1024, 'KB')
