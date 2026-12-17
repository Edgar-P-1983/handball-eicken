import asyncio, json, os, re, sys, datetime as dt
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
T0 = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
K = dt.datetime.now() - dt.timedelta(minutes=5)
MOCK = '''<html><head><meta name="viewport" content="width=device-width"></head><body style="margin:0;font:15px Arial;background:#d6d6d6">
<div style="background:#3d4852;color:#fff;padding:14px 16px;font-size:18px">&lsaquo; nuScoreLive</div>
<div style="background:#fff;padding:12px 16px"><div style="display:flex;justify-content:space-between;color:#e8c33a;font-weight:bold">03:59<span style="color:#333;font-weight:normal">18:30</span></div>
<div style="display:flex;justify-content:space-between;align-items:center;margin:10px 0"><span>Eickener SpVg</span><b style="font-size:28px;color:#e8c33a">2:0</b><span>TV 01 Bohmte</span></div></div>
<div style="background:#e8c33a;padding:10px 16px">03:45 | 2:0 | Tor | Spieler</div>
<div style="background:#fff;padding:10px 16px">03:45 &nbsp; 2:0 &nbsp; Tor<br>02:06 &nbsp; 1:0 &nbsp; Tor</div></body></html>'''
def h1():
    d = json.load(open(REPO + 'data/herren1.json'))
    for g in d['spiele']:
        if g.get('ergebnis') == '' and g['heim'] == d['team']:
            g.update(datum=K.strftime('%Y-%m-%d'), zeit=K.strftime('%H:%M')); g.pop('live', None); break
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
    if '/live' in route.request.url:
        d = h1(); g = [x for x in d['spiele'] if x.get('datum') == K.strftime('%Y-%m-%d')][0]
        return await route.fulfill(json={'team': 'herren1', 'stand': T0.isoformat(), 'seite': (T0 - dt.timedelta(minutes=2)).isoformat(), 'neu': (T0 + dt.timedelta(minutes=13)).isoformat(),
            'spiele': {str(g['nr']): {'erg': '1:0', 'datum': g['datum'], 'meeting': 123}}}, headers=hdr)
    if '/route' in route.request.url: return await route.fulfill(json={'km': 0.4, 'min': 2}, headers=hdr)
    await route.fulfill(status=404, headers=hdr)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for w, h in [(390, 1100), (1100, 1000)]:
            ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2 if w < 500 else 1, locale='de-DE', timezone_id='Europe/Berlin')
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await ctx.route('https://edgar-p-1983.github.io/**', serve)
            await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
            await ctx.route(re.compile(r'https://esv-handball\..*'), worker)
            await ctx.route('https://hbde-live.liga.nu/**', lambda r: r.fulfill(body=MOCK, content_type='text/html'))
            await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-fahrzeit','g');localStorage.setItem('hb-a2hs','x');localStorage.setItem('hb-fav','[\"herren1\"]');localStorage.setItem('hb-home', JSON.stringify({lat:52.21,lon:8.37,label:'Test',art:'Adresse'}))")
            await pg.goto(ORIGIN); await pg.wait_for_timeout(4500)
            await pg.click('#ov-next .hero .vs'); await pg.wait_for_timeout(800)
            await pg.screenshot(path=f'/tmp/to_vor_{w}.png')
            await pg.click('#ticker-open'); await pg.wait_for_timeout(800)
            await pg.screenshot(path=f'/tmp/to_nach_{w}.png')
            print(w, 'Mitte:', (await pg.inner_text('#dlg-live')).replace('\n', ' '), '| Fehler', errs)
            await ctx.close()
        await b.close()
asyncio.run(main())
