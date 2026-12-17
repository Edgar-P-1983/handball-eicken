import asyncio, json, os, re, sys
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
async def serve(route):
    path = route.request.url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    fp = REPO + path
    if os.path.isfile(fp):
        ct = 'text/html' if fp.endswith('.html') else 'application/json' if fp.endswith('.json') else 'image/png' if fp.endswith('.png') else 'text/plain'
        return await route.fulfill(path=fp, content_type=ct)
    await route.fulfill(status=404, body='nf')
async def run(b, name, init, w=390):
    ctx = await b.new_context(viewport={'width': w, 'height': 800}, device_scale_factor=2, locale='de-DE')
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await ctx.route('https://edgar-p-1983.github.io/**', serve)
    await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='window.umami={track:function(n,d){(window.__ev=window.__ev||[]).push(n)}}', content_type='text/javascript'))
    await ctx.route(re.compile(r'https://esv-handball\..*'), lambda r: r.abort())
    if init: await pg.add_init_script(init)
    await pg.goto(ORIGIN); await pg.wait_for_timeout(2000)
    st = await pg.evaluate("({n: document.getElementById('ndlg').open, i: document.getElementById('idlg').open, flag: localStorage.getItem('hb-news-fahrzeit')})")
    print(name, st, 'errors:', errs)
    return ctx, pg
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        FAV = "localStorage.setItem('hb-fav','[\"herren1\"]');localStorage.setItem('hb-a2hs','ausgeblendet');"
        # a) bekannter Nutzer, noch kein Wohnort
        ctx, pg = await run(b, 'bekannt     ', FAV + "if(!localStorage.getItem('hb-intro1'))localStorage.setItem('hb-intro1','gesehen');")
        await pg.screenshot(path='/tmp/n_popup.png')
        await pg.reload(); await pg.wait_for_timeout(1800)
        print('  nach Neuladen offen:', await pg.evaluate("document.getElementById('ndlg').open"))
        await ctx.close()
        # b) Knopf Wohnort festlegen
        ctx, pg = await run(b, 'knopf       ', FAV + "localStorage.setItem('hb-intro1','gesehen');")
        await pg.click('#n-set'); await pg.wait_for_timeout(400)
        print('  Ansicht:', await pg.evaluate("localStorage.getItem('hb-view')"), '| Einstellungen sichtbar:', await pg.evaluate("!document.getElementById('v-einst').hidden"), '| Popup offen:', await pg.evaluate("document.getElementById('ndlg').open"))
        await ctx.close()
        # c) Später + Klick daneben
        ctx, pg = await run(b, 'später      ', FAV + "localStorage.setItem('hb-intro1','gesehen');")
        await pg.click('#n-ok'); await pg.wait_for_timeout(300)
        print('  nach Später offen:', await pg.evaluate("document.getElementById('ndlg').open"))
        await ctx.close()
        # d) Wohnort schon festgelegt
        ctx, pg = await run(b, 'mit Wohnort ', FAV + "localStorage.setItem('hb-intro1','gesehen');localStorage.setItem('hb-home','{\"lat\":52.2,\"lon\":8.3,\"label\":\"x\"}');")
        await ctx.close()
        # e) neuer Nutzer
        ctx, pg = await run(b, 'neu         ', "")
        await pg.screenshot(path='/tmp/n_intro.png')
        await pg.click('#i-ok'); await pg.wait_for_timeout(300)
        await pg.reload(); await pg.wait_for_timeout(1800)
        print('  neu, nach Neuladen: Neuigkeit offen:', await pg.evaluate("document.getElementById('ndlg').open"), '| Einführung offen:', await pg.evaluate("document.getElementById('idlg').open"))
        await ctx.close()
        # f) schmales Handy
        ctx, pg = await run(b, 'schmal 320  ', FAV + "localStorage.setItem('hb-intro1','gesehen');", 320)
        await pg.screenshot(path='/tmp/n_popup320.png')
        print('  overflow:', await pg.evaluate("document.documentElement.scrollWidth > 320"))
        await ctx.close(); await b.close()
asyncio.run(main())
