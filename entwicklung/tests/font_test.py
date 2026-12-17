import asyncio, os, re
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
CT = {'.html': 'text/html', '.json': 'application/json', '.png': 'image/png', '.woff2': 'font/woff2', '.js': 'text/javascript'}
async def serve(route):
    path = route.request.url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    fp = REPO + path
    if os.path.isfile(fp): return await route.fulfill(path=fp, content_type=CT.get(os.path.splitext(fp)[1], 'text/plain'))
    await route.fulfill(status=404, body='nf')
async def main():
    ok = True
    async with async_playwright() as p:
        for name in ('chromium', 'webkit'):
            b = await getattr(p, name).launch()
            ctx = await b.new_context(viewport={'width': 390, 'height': 800}, device_scale_factor=2, locale='de-DE')
            pg = await ctx.new_page(); fremd = []; fonts = []; errs = []
            pg.on('request', lambda r: (fremd.append(r.url) if re.search(r'googleapis|gstatic', r.url) else None, fonts.append(r.url) if r.url.endswith('.woff2') else None))
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await ctx.route('https://edgar-p-1983.github.io/**', serve)
            await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
            await ctx.route(re.compile(r'https://esv-handball\..*'), lambda r: r.fulfill(status=404))
            await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-fahrzeit','g');localStorage.setItem('hb-a2hs','x');localStorage.setItem('hb-fav','[\"herren1\"]')")
            await pg.goto(ORIGIN); await pg.wait_for_timeout(1500)
            await pg.evaluate("document.fonts.ready")
            st = await pg.evaluate("[...document.fonts].map(f => f.family + ' ' + f.weight + ' ' + f.status)")
            chk = await pg.evaluate("['400','600','700','800'].map(w => document.fonts.check(w + ' 16px Inter'))")
            # Überprüfen, dass wirklich Inter gerendert wird: Breite eines Textes mit Inter vs. Ersatzschrift
            w = await pg.evaluate("""() => { const c = document.createElement('canvas').getContext('2d');
              c.font = '700 40px Inter, monospace'; const a = c.measureText('Eickener SpVg 38:33').width;
              c.font = '700 40px monospace'; const b = c.measureText('Eickener SpVg 38:33').width; return [Math.round(a), Math.round(b)]; }""")
            good = not fremd and any('inter-latin-wght' in f for f in fonts) and all(chk) and w[0] != w[1] and not errs
            ok = ok and good
            print(name, 'OK ' if good else 'FEHLER', '| Google-Anfragen:', fremd, '| Schriftdateien:', [f.split('/')[-1] for f in fonts], '| Status:', st, '| check:', chk, '| Breite Inter/monospace:', w, '| Fehler:', errs)
            await pg.screenshot(path=f'/tmp/font_{name}.png', clip={'x': 0, 'y': 0, 'width': 390, 'height': 420})
            await b.close()
    print('ALLE OK' if ok else 'FEHLER VORHANDEN')
asyncio.run(main())
