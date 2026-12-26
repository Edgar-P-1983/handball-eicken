import asyncio, json, os, re, sys, datetime as dt
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
K = dt.datetime.now() + dt.timedelta(hours=1)
def h1():
    d = json.load(open(REPO + 'data/herren1.json'))
    for g in d['spiele']:
        if g.get('ergebnis') == '' and g['heim'] == d['team']:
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
async def main():
    css = sys.argv[1] if len(sys.argv) > 1 else ''
    tag = sys.argv[2] if len(sys.argv) > 2 else 'a'
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for w, h, dpr in [(390, 860, 2), (1260, 900, 1), (320, 800, 2)]:
            ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=dpr, locale='de-DE', timezone_id='Europe/Berlin')
            pg = await ctx.new_page(); errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            await ctx.route('https://edgar-p-1983.github.io/**', serve)
            await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
            await ctx.route(re.compile(r'https://esv-handball\..*'), lambda r: r.fulfill(status=404))
            await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-2612','g');localStorage.setItem('hb-a2hs','x');localStorage.setItem('hb-fav','[\"herren1\",\"wC\",\"mE\"]')")
            await pg.goto(ORIGIN); await pg.wait_for_timeout(1000)
            if css: await pg.add_style_tag(content=css)
            await pg.click('#nav-teams'); await pg.click('.tbtn[data-view="herren1"]'); await pg.wait_for_timeout(400)
            hero = pg.locator('#v-team .hero').first
            if not await hero.count(): hero = pg.locator('.hero').first
            await hero.screenshot(path=f'/tmp/k_{tag}_{w}.png')
            ov = await pg.evaluate("[...document.querySelectorAll('.hero')].some(e => e.scrollWidth > e.clientWidth + 1)")
            print(w, 'Überlauf', ov, 'Fehler', errs)
            await ctx.close()
        await b.close()
asyncio.run(main())
