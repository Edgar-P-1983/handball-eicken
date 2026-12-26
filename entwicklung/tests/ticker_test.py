import asyncio, json, os, re, datetime as dt
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
now = dt.datetime.now()
K = now - dt.timedelta(minutes=30)
SCORE = {'v': '11:9'}
CALLS = []
def wc():
    d = json.load(open(REPO + 'data/wC.json'))
    for g in d['spiele']:
        if g['nr'] == 21:
            g.update(datum=K.strftime('%Y-%m-%d'), zeit=K.strftime('%H:%M'), ergebnis=''); g.pop('bericht', None); g.pop('live', None); g.pop('meeting', None)
    return d
async def serve(route):
    path = route.request.url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    if path == 'data/wC.json': return await route.fulfill(body=json.dumps(wc()), content_type='application/json')
    fp = REPO + path
    if os.path.isfile(fp):
        ct = 'text/html' if fp.endswith('.html') else 'application/json' if fp.endswith('.json') else 'image/png' if fp.endswith('.png') else 'text/plain'
        return await route.fulfill(path=fp, content_type=ct)
    await route.fulfill(status=404, body='nf')
async def worker(route):
    CALLS.append(route.request.url)
    hdr = {'Access-Control-Allow-Origin': 'https://edgar-p-1983.github.io'}
    if '/live' in route.request.url:
        return await route.fulfill(json={'team': 'wC', 'stand': dt.datetime.now(dt.timezone.utc).isoformat(), 'spiele': {'21': {'erg': SCORE['v'], 'datum': K.strftime('%Y-%m-%d'), 'meeting': 8267688}, '5': {'erg': '20:20', 'datum': '2026-09-01', 'meeting': 1}}}, headers=hdr)
    await route.fulfill(status=404, headers=hdr)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 860}, device_scale_factor=2, locale='de-DE')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await ctx.route('https://edgar-p-1983.github.io/**', serve)
        await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await ctx.route(re.compile(r'https://esv-handball\..*'), worker)
        await ctx.route('https://hbde-live.liga.nu/**', lambda r: r.fulfill(body='<html><body style="font:16px sans-serif;padding:20px">nuScoreLive (Testseite)</body></html>', content_type='text/html'))
        await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-2612','g');localStorage.setItem('hb-a2hs','x');localStorage.setItem('hb-fav','[\"wC\",\"herren1\"]')")
        await pg.goto(ORIGIN); await pg.wait_for_timeout(1000)
        print('vor Abfrage:', (await pg.inner_text('#ov-next')).replace('\n', ' | ')[:130])
        await pg.wait_for_timeout(3000)
        print('Abfragen:', [c.split('workers.dev')[1] for c in CALLS])
        print('nach Abfrage:', (await pg.inner_text('#ov-next')).replace('\n', ' | ')[:150])
        await pg.click('#nav-teams'); await pg.click('.tbtn[data-view="wC"]'); await pg.wait_for_timeout(400)
        await pg.click('#next'); await pg.wait_for_timeout(400)
        print('Dialog:', (await pg.inner_text('#dlg-live')).replace('\n', ' '))
        print('Ticker-Knopf:', await pg.evaluate("document.getElementById('ticker-open') && document.getElementById('ticker-open').dataset.url"))
        await pg.click('#ticker-open'); await pg.wait_for_timeout(800)
        print('Ticker eingebettet:', await pg.evaluate("document.querySelector('iframe.ticker') && document.querySelector('iframe.ticker').src"))
        await pg.screenshot(path='/tmp/ticker_dlg.png')
        # neuer Stand, während der Dialog offen ist
        SCORE['v'] = '12:9'
        print("typen:", await pg.evaluate("[typeof setFav, typeof pollLive, typeof applyLive, typeof livePolling, typeof showTicker, typeof updDlgLive, document.scripts.length]"))
        await pg.evaluate("document.dispatchEvent(new Event('visibilitychange'))"); await pg.wait_for_timeout(1000)
        print('Dialog nach neuem Stand:', (await pg.inner_text('#dlg-live')).replace('\n', ' '), '| Ticker noch da:', await pg.evaluate("!!document.querySelector('iframe.ticker')"))
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        print('Spielzeile:', (await pg.inner_text('#next')).replace('\n', ' | ')[:120])
        # Spiel ohne Live (herren1) – kein Ticker
        await pg.click('#nav-teams'); await pg.click('.tbtn[data-view="herren1"]'); await pg.wait_for_timeout(300)
        await pg.evaluate("document.querySelector('#results [data-nr]').click()"); await pg.wait_for_timeout(400)
        print('Fertiges Spiel: Ticker-Knopf?', await pg.evaluate("!!document.getElementById('ticker-open')"))
        print('Fehler:', errs)
        await b.close()
asyncio.run(main())
