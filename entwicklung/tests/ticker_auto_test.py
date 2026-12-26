import asyncio, json, os, re, datetime as dt
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
T0 = dt.datetime.now(dt.timezone.utc).replace(microsecond=0)
K = dt.datetime.now() - dt.timedelta(minutes=30)
M = {'neu': T0 + dt.timedelta(minutes=8), 'seite': T0 - dt.timedelta(minutes=7)}
CALLS = []
ok = True
def chk(n, c, x=''):
    global ok
    print(('OK  ' if c else 'FEHLER ') + n, x)
    ok = ok and bool(c)
def wc():
    d = json.load(open(REPO + 'data/wC.json'))
    for g in d['spiele']:
        if g['nr'] == 21:
            g.update(datum=K.strftime('%Y-%m-%d'), zeit=K.strftime('%H:%M'), ergebnis=''); g.pop('bericht', None); g.pop('live', None); g.pop('meeting', None)
        elif g['datum'] >= K.strftime('%Y-%m-%d') and g['nr'] != 21:
            g['datum'] = '2027-03-01'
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
    hdr = {'Access-Control-Allow-Origin': 'https://edgar-p-1983.github.io'}
    if '/live' in route.request.url:
        CALLS.append(1)
        return await route.fulfill(json={'team': 'wC', 'stand': T0.isoformat(), 'seite': M['seite'].isoformat(), 'neu': M['neu'].isoformat(),
            'spiele': {'21': {'erg': '11:9', 'datum': K.strftime('%Y-%m-%d'), 'meeting': 8267688}}}, headers=hdr)
    await route.fulfill(status=404, headers=hdr)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 390, 'height': 860}, device_scale_factor=2, locale='de-DE', timezone_id='Europe/Berlin')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await ctx.route('https://edgar-p-1983.github.io/**', serve)
        await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await ctx.route(re.compile(r'https://esv-handball\..*'), worker)
        await ctx.route('https://hbde-live.liga.nu/**', lambda r: r.fulfill(body='<html><body style="font:16px sans-serif;padding:20px">nuScoreLive (Testseite)</body></html>', content_type='text/html'))
        await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-2612','g');localStorage.setItem('hb-a2hs','x');localStorage.setItem('hb-fav','[\"wC\"]')")
        await pg.clock.install(time=T0.timestamp())
        await pg.goto(ORIGIN); await pg.wait_for_timeout(800)
        await pg.clock.run_for(3500); await pg.wait_for_timeout(800)
        chk('erste Live-Abfrage nach Start', len(CALLS) == 1, len(CALLS))
        hero = await pg.inner_text('#ov-next')
        stand = (T0 - dt.timedelta(minutes=7)).astimezone().strftime('%H:%M'); stand2 = (T0 - dt.timedelta(minutes=13)).astimezone().strftime('%H:%M')
        chk('Startkarte zeigt Zeit des nuLiga-Stands', ('Stand ' + stand + ' Uhr') in hero, hero.replace('\n', ' | ')[:160])
        chk('Startkarte hat Live-Ticker-Knopf statt Details', await pg.locator('#ov-next [data-tnr]').count() == 1 and 'Details' not in hero)
        await pg.locator('#ov-next .hero').first.screenshot(path='/tmp/hero_live.png')
        # Abfragetakt: nächster Stand erst in 8 Min -> höchstens alle 90 s
        await pg.clock.run_for(60000); await pg.wait_for_timeout(500)
        chk('innerhalb 60 s keine weitere Abfrage', len(CALLS) == 1, len(CALLS))
        await pg.clock.run_for(31000); await pg.wait_for_timeout(500)
        chk('nach 90 s nächste Abfrage', len(CALLS) == 2, len(CALLS))
        M['neu'] = T0 + dt.timedelta(seconds=120); M['seite'] = M['neu'] - dt.timedelta(minutes=15)   # Freigabe kurz bevor -> Abfrage kurz danach
        await pg.clock.run_for(91000); await pg.wait_for_timeout(500)
        n = len(CALLS)
        await pg.clock.run_for(25000); await pg.wait_for_timeout(500)
        chk('Abfrage kurz nach Freigabe (spätestens 15 s Takt)', len(CALLS) == n + 1, (n, len(CALLS)))
        # Knopf auf der Startkarte öffnet Spiel mit Ticker
        await pg.click('#ov-next [data-tnr]'); await pg.wait_for_timeout(600)
        chk('Ticker sofort geladen über Startkarte', await pg.locator('#dlg iframe.ticker').count() == 1)
        live = await pg.inner_text('#dlg-live')
        chk('Dialog mit Ticker: oben LIVE statt veraltetem Stand', 'LIVE' in live and '11:9' not in live, live.replace('\n', ' '))
        chk('Hinweis verschwindet, wenn Ticker offen', await pg.locator('#dlg-next').count() == 0)
        chk('kein "automatisch"-Hinweis ohne Zustimmung', await pg.locator('[data-tickoff]').count() == 0)
        await pg.screenshot(path='/tmp/dlg_ticker.png')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        # Ohne Zustimmung: Antippen der Karte -> Knopf + Kästchen
        await pg.click('#ov-next .hero .vs'); await pg.wait_for_timeout(500)
        chk('ohne Zustimmung: Knopf und Kästchen, kein Ticker', await pg.locator('#ticker-open').count() == 1 and await pg.locator('#ticker-auto').count() == 1 and await pg.locator('iframe.ticker').count() == 0)
        nx = await pg.inner_text('#dlg-next'); live = await pg.inner_text('#dlg-live')
        chk('ohne Ticker: Stand mit Zeit + Hinweis 15 Minuten', ('Stand ' + stand2 + ' Uhr') in live and '15 Minuten' in nx, (live.replace('\n', ' '), nx))
        await pg.locator('#tick-card').screenshot(path='/tmp/tickc.png')
        await pg.check('#ticker-auto'); await pg.wait_for_timeout(200)
        chk('Kästchen speichert Zustimmung', await pg.evaluate("localStorage.getItem('hb-ticker-auto')") == 'an')
        await pg.click('#ticker-open'); await pg.wait_for_timeout(400)
        chk('Ticker geladen, Abschalt-Link sichtbar', await pg.locator('iframe.ticker').count() == 1 and await pg.locator('[data-tickoff]').count() == 1)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        await pg.click('#ov-next .hero .vs'); await pg.wait_for_timeout(500)
        chk('mit Zustimmung: Ticker lädt automatisch', await pg.locator('iframe.ticker').count() == 1 and await pg.locator('#ticker-open').count() == 0)
        await pg.click('[data-tickoff]'); await pg.wait_for_timeout(200)
        chk('Abschalt-Link nimmt Zustimmung zurück', await pg.evaluate("localStorage.getItem('hb-ticker-auto')") is None and await pg.locator('[data-tickoff]').count() == 0)
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(300)
        # Einstellungen
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(300)
        chk('Schalter in Einstellungen aus', await pg.get_attribute('#tick-sw', 'aria-checked') == 'false')
        await pg.click('#tick-sw'); await pg.wait_for_timeout(200)
        chk('Schalter an -> gespeichert', await pg.get_attribute('#tick-sw', 'aria-checked') == 'true' and await pg.evaluate("localStorage.getItem('hb-ticker-auto')") == 'an', await pg.inner_text('#tick-st'))
        await pg.locator('#tick-sw').evaluate("e => e.closest('.card').scrollIntoView()")
        await pg.locator('#v-einst .card', has=pg.locator('#tick-sw')).screenshot(path='/tmp/einst_ticker.png')
        await pg.click('#tick-sw'); await pg.wait_for_timeout(200)
        chk('Schalter wieder aus', await pg.get_attribute('#tick-sw', 'aria-checked') == 'false' and await pg.evaluate("localStorage.getItem('hb-ticker-auto')") is None)
        chk('keine Skriptfehler', not errs, errs)
        await b.close()
    print('ALLE OK' if ok else 'FEHLER VORHANDEN')
asyncio.run(main())
