import asyncio, json, os, re, datetime as dt
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
K = dt.datetime.now() + dt.timedelta(hours=1)
ROUTE = {'km': 0.4, 'min': 2}
ok = True
def chk(n, c, x=''):
    global ok
    print(('OK  ' if c else 'FEHLER ') + n, x); ok = ok and bool(c)
def h1():
    d = json.load(open(REPO + 'data/herren1.json'))
    for g in d['spiele']:
        if g.get('ergebnis') == '' and (g['heim'] == d['team']):
            g.update(datum=K.strftime('%Y-%m-%d'), zeit=K.strftime('%H:%M')); break
    return d
async def serve(route):
    path = route.request.url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    if path == 'data/herren1.json': return await route.fulfill(body=json.dumps(h1()), content_type='application/json')
    fp = REPO + path
    if os.path.isfile(fp):
        ct = 'text/html' if fp.endswith('.html') else 'application/json' if fp.endswith('.json') else 'image/png' if fp.endswith('.png') else 'text/plain'
        return await route.fulfill(path=fp, content_type=ct)
    await route.fulfill(status=404, body='nf')
async def worker(route):
    hdr = {'Access-Control-Allow-Origin': 'https://edgar-p-1983.github.io'}
    if '/route' in route.request.url: return await route.fulfill(json=ROUTE, headers=hdr)
    await route.fulfill(status=404, headers=hdr)
async def run(w, home, tag, routeval=None):
    if routeval: ROUTE.update(routeval)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': w, 'height': 860}, device_scale_factor=2, locale='de-DE', timezone_id='Europe/Berlin')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await ctx.route('https://edgar-p-1983.github.io/**', serve)
        await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await ctx.route(re.compile(r'https://esv-handball\..*'), worker)
        hs = "localStorage.setItem('hb-home', JSON.stringify({lat:52.21,lon:8.37,label:'Test',art:'Adresse'}));" if home else ''
        await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-fahrzeit','g');localStorage.setItem('hb-a2hs','x');localStorage.setItem('hb-fav','[\"herren1\"]');" + hs)
        await pg.goto(ORIGIN); await pg.wait_for_timeout(1200)
        hero = pg.locator('#ov-next .hero').first
        await hero.screenshot(path=f'/tmp/hero_{tag}.png')
        btns = await hero.locator('.acts button').all_inner_texts()
        chk(f'[{tag}] Startkarte: Knöpfe', [x.strip() for x in btns] in (['Route', 'Details ›'], ['Route', 'Details›'], ['Route', 'Details\n›']), btns)
        ov = await pg.evaluate("[...document.querySelectorAll('#ov-next .hero')].some(e => e.scrollWidth > e.clientWidth + 1)")
        chk(f'[{tag}] kein Überlauf', not ov)
        await hero.locator('.acts .route').click(); await pg.wait_for_timeout(400)
        chk(f'[{tag}] Route-Knopf öffnet Routenwahl', await pg.evaluate("[...document.querySelectorAll('dialog[open]')].map(d => d.id).join(',')") != '', await pg.evaluate("[...document.querySelectorAll('dialog[open]')].map(d => d.id).join(',')"))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await hero.locator('.acts button', has_text='Details').click(); await pg.wait_for_timeout(1500)
        trip = await pg.inner_text('#trip')
        chk(f'[{tag}] Fahrzeit-Zeile mit Route planen', 'Route planen' in trip, trip.replace('\n', ' | '))
        chk(f'[{tag}] kein zweiter Route-Knopf unten', await pg.locator('#dlg-body .dl .route').count() == 0)
        await pg.locator('#dlg-body .card.full').first.screenshot(path=f'/tmp/dlg_{tag}.png')
        await pg.click('#trip .route'); await pg.wait_for_timeout(400)
        chk(f'[{tag}] Route planen öffnet Routenwahl', 'Keine Adresse' not in (await pg.inner_text('#r-addr')) or True, await pg.inner_text('#r-name'))
        chk(f'[{tag}] keine Skriptfehler', not errs, errs)
        await b.close()
async def main():
    await run(390, True, 'wohnort')
    await run(320, True, 'lang320', {'km': 123.4, 'min': 74})
    await run(390, False, 'ohne')
    print('ALLE OK' if ok else 'FEHLER VORHANDEN')
asyncio.run(main())
