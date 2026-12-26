import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
GEO = {}
for f in os.listdir(REPO + 'data'):
    if f.endswith('.json') and f not in ('teams.json', 'hallen-geo.json'):
        for hid, h in json.load(open(REPO + 'data/' + f)).get('hallen', {}).items():
            GEO[hid] = {'adresse': h.get('adresse'), 'lat': 52.2 + (int(hid) % 7) / 50, 'lon': 8.1 + (int(hid) % 5) / 30, 'genau': int(hid) % 3 != 0}
MODE = {'route': 'ok', 'geo': 'ok'}
CALLS = []

async def serve(route):
    url = route.request.url
    path = url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    if path == 'data/hallen-geo.json':
        return await route.fulfill(body=json.dumps(GEO), content_type='application/json')
    fp = REPO + path
    if os.path.isfile(fp):
        ct = 'text/html' if fp.endswith('.html') else 'application/json' if fp.endswith('.json') else 'image/png' if fp.endswith('.png') else 'text/plain'
        return await route.fulfill(path=fp, content_type=ct)
    await route.fulfill(status=404, body='nf')

async def worker(route):
    url = route.request.url
    CALLS.append(url)
    hdr = {'Access-Control-Allow-Origin': 'https://edgar-p-1983.github.io'}
    await asyncio.sleep(0.4)
    if '/route' in url:
        if MODE['route'] == 'fail':
            return await route.fulfill(status=502, body='{"error":"x"}', headers=hdr, content_type='application/json')
        return await route.fulfill(body=json.dumps({'km': 23.4, 'min': 74}), headers=hdr, content_type='application/json')
    if '/geocode' in url:
        if MODE['geo'] == 'fail':
            return await route.fulfill(status=502, body='{}', headers=hdr, content_type='application/json')
        res = [] if 'nix' in url else [{'label': 'Musterstraße 1, Eicken-Bruche, Melle, Landkreis Osnabrück, Niedersachsen', 'lat': 52.21, 'lon': 8.37}, {'label': 'Musterstraße, Melle', 'lat': 52.2, 'lon': 8.33}]
        return await route.fulfill(body=json.dumps({'results': res}), headers=hdr, content_type='application/json')
    await route.fulfill(status=404)

async def main():
    w, h = int(sys.argv[1]) if len(sys.argv) > 1 else 390, 860
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2, geolocation={'latitude': 52.2161, 'longitude': 8.3712}, permissions=['geolocation'], locale='de-DE')
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.on('console', lambda m: errs.append('console: ' + m.text) if m.type == 'error' else None)
        await ctx.route('https://edgar-p-1983.github.io/**', serve)
        await ctx.route(re.compile(r'https://esv-handball\..*workers\.dev/.*'), worker)
        await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='window.umami={track:function(n,d){(window.__ev=window.__ev||[]).push([n,d])}}', content_type='text/javascript'))
        await pg.add_init_script("localStorage.setItem('hb-intro1','1');localStorage.setItem('hb-news-2612','g');localStorage.setItem('hb-fav','[\"herren1\",\"mC\"]');localStorage.setItem('hb-a2hs','ausgeblendet')")
        await pg.goto(ORIGIN)
        await pg.wait_for_timeout(1200)
        await pg.screenshot(path=f'/tmp/t_{w}_1_header.png', clip={'x': 0, 'y': 0, 'width': w, 'height': 200})
        # Spiel ohne Wohnort öffnen
        await pg.click('#nav-teams'); await pg.click('.tbtn[data-view="herren1"]'); await pg.wait_for_timeout(500)
        await pg.click('#next'); await pg.wait_for_timeout(600)
        print('ohne Wohnort:', await pg.inner_text('#trip'))
        await pg.screenshot(path=f'/tmp/t_{w}_2_dlg_nohome.png')
        await pg.click('#trip button'); await pg.wait_for_timeout(500)
        print('nach Klick: view', await pg.evaluate("localStorage.getItem('hb-view')"), 'dlg open', await pg.evaluate("document.getElementById('dlg').open"))
        await pg.screenshot(path=f'/tmp/t_{w}_3_einst.png', full_page=True)
        # Suche: zu kurz, nichts, Fehler, Treffer
        await pg.fill('#home-q', 'ab'); await pg.press('#home-q', 'Enter'); await pg.wait_for_timeout(200)
        print('kurz:', await pg.inner_text('#home-res'))
        await pg.fill('#home-q', 'nix da'); await pg.click('#home-go'); await pg.wait_for_timeout(900)
        print('nichts:', await pg.inner_text('#home-res'))
        MODE['geo'] = 'fail'
        await pg.fill('#home-q', 'Musterstraße 1 Melle'); await pg.click('#home-go'); await pg.wait_for_timeout(900)
        print('fehler:', await pg.inner_text('#home-res'))
        MODE['geo'] = 'ok'
        await pg.click('#home-go'); await pg.wait_for_timeout(900)
        print('treffer:', (await pg.inner_text('#home-res')).replace('\n', ' | '))
        await pg.screenshot(path=f'/tmp/t_{w}_4_treffer.png', full_page=True)
        await pg.click('[data-hres="0"]'); await pg.wait_for_timeout(400)
        print('gespeichert:', await pg.evaluate("localStorage.getItem('hb-home')"))
        await pg.screenshot(path=f'/tmp/t_{w}_5_saved.png', full_page=True)
        # Spiel mit Wohnort
        await pg.click('#nav-teams'); await pg.click('.tbtn[data-view="herren1"]'); await pg.wait_for_timeout(400)
        await pg.click('#next'); await pg.wait_for_timeout(150)
        print('während:', (await pg.inner_text('#trip')).replace('\n', ' | '))
        await pg.screenshot(path=f'/tmp/t_{w}_6_wait.png')
        await pg.wait_for_timeout(900)
        print('fertig:', (await pg.inner_text('#trip')).replace('\n', ' | '))
        await pg.screenshot(path=f'/tmp/t_{w}_7_dlg_home.png')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(200)
        n = len(CALLS)
        await pg.click('#next'); await pg.wait_for_timeout(300)
        print('cache, neue Anfragen:', len(CALLS) - n, '|', (await pg.inner_text('#trip')).replace('\n', ' | '))
        await pg.keyboard.press('Escape')
        # Fehlerfall: anderes Spiel, Dienst kaputt
        # Standort verwenden
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(300)
        await pg.click('#home-gps'); await pg.wait_for_timeout(800)
        print('gps:', await pg.evaluate("localStorage.getItem('hb-home')"))
        MODE['route'] = 'fail'
        await pg.click('#nav-teams'); await pg.click('.tbtn[data-view="herren1"]'); await pg.wait_for_timeout(300)
        await pg.click('#next'); await pg.wait_for_timeout(1200)
        print('fehler-route:', (await pg.inner_text('#trip')).replace('\n', ' | '))
        await pg.screenshot(path=f'/tmp/t_{w}_8_fail.png', clip={'x':0,'y':0,'width':w,'height':420})
        await pg.keyboard.press('Escape'); await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(300)
        print('anfrage-url:', [c for c in CALLS if '/route' in c][:1])
        await pg.click('#home-del'); await pg.wait_for_timeout(300)
        print('entfernt:', await pg.evaluate("[localStorage.getItem('hb-home'), localStorage.getItem('hb-rt')]"))
        print('events:', await pg.evaluate("window.__ev"))
        sw = await pg.evaluate("document.documentElement.scrollWidth")
        print('overflow:', sw > w, 'errors:', errs)
        await b.close()

asyncio.run(main())
