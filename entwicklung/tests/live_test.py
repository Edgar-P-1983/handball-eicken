import asyncio, json, os, re, datetime as dt
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
now = dt.datetime.now()
def wc():
    d = json.load(open(REPO + 'data/wC.json'))
    for g in d['spiele']:
        if g['nr'] == 21:
            k = now - dt.timedelta(minutes=40)
            g.update(datum=k.strftime('%Y-%m-%d'), zeit=k.strftime('%H:%M'), ergebnis='17:16', live=True); g.pop('bericht', None)
        if g['nr'] == 22:
            k = now - dt.timedelta(minutes=150)
            g.update(datum=k.strftime('%Y-%m-%d'), zeit=k.strftime('%H:%M'), ergebnis='17:15', live=True); g.pop('bericht', None)
    return d
async def serve(route):
    path = route.request.url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    if path == 'data/wC.json': return await route.fulfill(body=json.dumps(wc()), content_type='application/json')
    fp = REPO + path
    if os.path.isfile(fp):
        ct = 'text/html' if fp.endswith('.html') else 'application/json' if fp.endswith('.json') else 'image/png' if fp.endswith('.png') else 'text/plain'
        return await route.fulfill(path=fp, content_type=ct)
    await route.fulfill(status=404, body='nf')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 860}, device_scale_factor=2, locale='de-DE')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await ctx.route('https://edgar-p-1983.github.io/**', serve)
        await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await ctx.route(re.compile(r'https://esv-handball\..*'), lambda r: r.abort())
        await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-2612','g');localStorage.setItem('hb-a2hs','x');localStorage.setItem('hb-fav','[\"wC\"]')")
        await pg.goto(ORIGIN); await pg.wait_for_timeout(1200)
        print('Übersicht nächstes Spiel:', (await pg.inner_text('#ov-next')).replace('\n', ' | ')[:160])
        print('Übersicht letzte Ergebnisse (ohne Live):', (await pg.inner_text('#ov-last')).replace('\n', ' | ')[:120])
        await pg.click('#nav-teams'); await pg.click('.tbtn[data-view="wC"]'); await pg.wait_for_timeout(500)
        await pg.screenshot(path='/tmp/live_team.png')
        print('Ergebnisse oben:', (await pg.inner_text('#results')).replace('\n', ' | ')[:230])
        await pg.click('#next'); await pg.wait_for_timeout(500)
        print('Dialog:', (await pg.inner_text('#dlg')).replace('\n', ' | ')[:200])
        print('Ticker-Link:', await pg.evaluate("[...document.querySelectorAll('#dlg a')].map(a=>a.textContent+' '+a.href).filter(t=>/Live/.test(t))"))
        await pg.screenshot(path='/tmp/live_dlg.png')
        print('Fehler:', errs)
        await b.close()
asyncio.run(main())
