import asyncio, json, os, re, sys
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ORIGIN = 'https://edgar-p-1983.github.io/handball-eicken/'
H1 = json.load(open(REPO + 'data/herren1.json'))
GNR = str([g for g in H1['spiele'] if g.get('ergebnis') and H1['team'] in (g['heim'], g['gast'])][-1]['nr'])
CALLS = []
sys.path.insert(0, REPO + 'scripts')
import update as U
TEAMS = {t['id']: t for t in json.load(open(REPO + 'data/teams.json'))['teams']}
async def serve(route):
    path = route.request.url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    fp = REPO + path
    tid = path[5:-5] if path.startswith('data/') else ''
    if tid in TEAMS:
        N = json.load(open(fp)); lm = U.letzte_meldung(TEAMS[tid], N, U.now_berlin())
        if lm: N['letzteMeldung'] = lm
        return await route.fulfill(body=json.dumps(N), content_type='application/json')
    if os.path.isfile(fp):
        ct = 'text/html' if fp.endswith('.html') else 'application/json' if fp.endswith('.json') else 'image/png' if fp.endswith('.png') else 'text/javascript' if fp.endswith('.js') else 'text/plain'
        return await route.fulfill(path=fp, content_type=ct)
    await route.fulfill(status=404, body='nf')
async def worker(route):
    req = route.request
    path = req.url.split('workers.dev')[-1]
    body = req.post_data
    CALLS.append((req.method, path, json.loads(body) if body else None))
    hdr = {'Access-Control-Allow-Origin': 'https://edgar-p-1983.github.io', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST'}
    if req.method == 'OPTIONS': return await route.fulfill(status=204, headers=hdr)
    if path == '/push/key': return await route.fulfill(json={'key': 'BKey' + 'A' * 83}, headers=hdr)
    if path == '/push/subscribe': return await route.fulfill(json={'ok': True, 'teams': json.loads(body)['teams']}, headers=hdr)
    return await route.fulfill(json={'ok': True}, headers=hdr)
MOCK = """
(() => {
  const ANS = localStorage.getItem('__perm') || 'granted';
  class N { static permission = localStorage.getItem('__permNow') || 'default';
    static requestPermission() { N.permission = ANS; localStorage.setItem('__permNow', ANS); window.__asked = (window.__asked||0)+1; return Promise.resolve(ANS); } }
  window.Notification = N;
  let sub = null; let n = 0;
  const mk = () => ({endpoint: 'https://fcm.googleapis.com/fcm/send/test' + (++n), options: {applicationServerKey: null},
    toJSON() { return {endpoint: this.endpoint, keys: {p256dh: 'P', auth: 'A'}}; }, unsubscribe() { sub = null; window.__unsub = (window.__unsub||0)+1; return Promise.resolve(true); }});
  const reg = {pushManager: {getSubscription: () => Promise.resolve(sub), subscribe: o => { window.__subOpts = o; sub = mk(); return Promise.resolve(sub); }}};
  Object.defineProperty(ServiceWorkerContainer.prototype, 'ready', {get() { return Promise.resolve(reg); }});
  ServiceWorkerContainer.prototype.register = () => Promise.resolve(reg);
})();
"""
async def ctx_page(b, w=390, init='', ua=None, nopush=False):
    ctx = await b.new_context(viewport={'width': w, 'height': 860}, device_scale_factor=2, locale='de-DE', **({'user_agent': ua} if ua else {}))
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await ctx.route('https://edgar-p-1983.github.io/**', serve)
    await ctx.route(re.compile(r'https://esv-handball\..*workers\.dev/.*'), worker)
    await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='window.umami={track:function(n,d){(window.__ev=window.__ev||[]).push(n)}}', content_type='text/javascript'))
    await pg.add_init_script("localStorage.setItem('hb-intro1','g');localStorage.setItem('hb-news-2612','g');localStorage.setItem('hb-a2hs','x');" + init)
    if nopush: await pg.add_init_script("delete window.PushManager;")
    else: await pg.add_init_script(MOCK)
    return ctx, pg, errs
async def state(pg):
    return await pg.evaluate("""[...document.querySelectorAll('#push-box .prow:not([data-art])')].map(b => (b.dataset.push||'ALLE') + '=' + b.getAttribute('aria-checked') + (b.classList.contains('part')?'~':'') + (b.dataset.pushall!==undefined ? ' (' + b.querySelector('small').textContent + ')' : '')).join(' | ')""")
def last_sub():
    s = [c for c in CALLS if c[1] == '/push/subscribe']
    return s[-1][2]['teams'] if s else None
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # 1) ohne Favoriten
        ctx, pg, errs = await ctx_page(b)
        await pg.goto(ORIGIN); await pg.wait_for_timeout(800)
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(300)
        print('1 ohne Favoriten:', (await pg.inner_text('#push-box')).replace('\n', ' ')[:90])
        await ctx.close()
        # 2) Favoriten, einschalten
        ctx, pg, errs = await ctx_page(b, init="localStorage.setItem('hb-fav','[\"herren1\",\"mC\",\"wD\"]');")
        await pg.goto(ORIGIN); await pg.wait_for_timeout(900)
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(300)
        print('2 Start:', await state(pg))
        await pg.screenshot(path='/tmp/p_1_off.png', full_page=True)
        await pg.click('[data-pushall]'); await pg.wait_for_timeout(600)
        print('3 Alle an:', await state(pg), '| gefragt:', await pg.evaluate('window.__asked'), '| Abo:', last_sub(), '| Schlüssel-Länge:', await pg.evaluate('window.__subOpts && window.__subOpts.applicationServerKey.length'))
        await pg.click('[data-push="mC"]'); await pg.wait_for_timeout(500)
        print('4 mC aus:', await state(pg), '| Abo:', last_sub())
        await pg.screenshot(path='/tmp/p_2_part.png', full_page=True)
        await pg.click('[data-pushtest]'); await pg.wait_for_timeout(500)
        print('5 Test:', [c[1] for c in CALLS][-2:], '|', (await pg.inner_text('#push-box .pmsg')).strip()[:70])
        print('  gesendet:', json.dumps([c[2] for c in CALLS if c[1] == '/push/test'][-1], ensure_ascii=False))
        # neuer Favorit, wenn nicht alle an → bleibt aus
        await pg.evaluate("setFav('mD', true)"); await pg.wait_for_timeout(400)
        print('6 mD neu (nicht alle an):', last_sub(), '| hb-push:', await pg.evaluate("localStorage.getItem('hb-push')"))
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(200)
        await pg.click('[data-pushall]'); await pg.wait_for_timeout(500)
        print('7 Alle an:', last_sub())
        await pg.evaluate("setFav('mE', true)"); await pg.wait_for_timeout(500)
        print('8 mE neu (alle an):', last_sub())
        await pg.evaluate("setFav('herren1', false)"); await pg.wait_for_timeout(500)
        print('9 herren1 entfernt:', last_sub())
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(200)
        await pg.click('[data-pushall]'); await pg.wait_for_timeout(500)
        print('10 Alle aus:', await state(pg), '| abgemeldet:', [c[1] for c in CALLS][-1], '| unsub:', await pg.evaluate('window.__unsub'))
        # Neustart mit Push an: stiller Abgleich nur einmal
        await pg.click('[data-pushall]'); await pg.wait_for_timeout(500)
        n0 = len([c for c in CALLS if c[1] == '/push/subscribe'])
        await pg.reload(); await pg.wait_for_timeout(3500)
        n1 = len([c for c in CALLS if c[1] == '/push/subscribe'])
        print('11 Neustart: neue Anmeldungen', n1 - n0, '(Abo im Mock nach Reload neu → 1 erwartet)')
        print('   Fehler:', errs)
        await ctx.close()
        # 12) abgelehnt
        ctx, pg, errs = await ctx_page(b, init="localStorage.setItem('hb-fav','[\"herren1\"]');localStorage.setItem('__perm','denied');")
        await pg.goto(ORIGIN); await pg.wait_for_timeout(800)
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(200)
        await pg.click('[data-pushall]'); await pg.wait_for_timeout(400)
        print('12 abgelehnt:', (await pg.inner_text('#push-box')).replace('\n', ' ')[:110])
        await ctx.close()
        # 13) iPhone im Browser (ohne PushManager)
        ctx, pg, errs = await ctx_page(b, ua='Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', init="localStorage.setItem('hb-fav','[\"herren1\"]');", nopush=True)
        await pg.goto(ORIGIN); await pg.wait_for_timeout(800)
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(200)
        print('13 iPhone Browser:', (await pg.inner_text('#push-box')).replace('\n', ' ')[:120])
        await pg.screenshot(path='/tmp/p_3_ios.png', full_page=True)
        await pg.click('#push-box [data-guide]'); await pg.wait_for_timeout(300)
        print('   Anleitung offen:', await pg.evaluate("document.getElementById('adlg').open"))
        await ctx.close()
        # 14) Link aus Mitteilung
        ctx, pg, errs = await ctx_page(b, init="localStorage.setItem('hb-fav','[\"mC\"]');localStorage.setItem('hb-view','uebersicht');")
        await pg.goto(ORIGIN + '?t=herren1&g=' + GNR); await pg.wait_for_timeout(1500)
        print('14 Link: Dialog offen', await pg.evaluate("document.getElementById('dlg').open"), '| Ansicht', await pg.evaluate("localStorage.getItem('hb-view')"), '| URL', pg.url, '| Titel', (await pg.inner_text('#dlg')).split('\n')[0][:60])
        await pg.screenshot(path='/tmp/p_4_link.png')
        await pg.keyboard.press('Escape')
        await pg.evaluate("navigator.serviceWorker.dispatchEvent(new MessageEvent('message', {data: {type: 'oeffne', url: '" + ORIGIN + "?t=herren1&g=" + GNR + "'}}))"); await pg.wait_for_timeout(800)
        print('15 Nachricht vom Service Worker: Dialog offen', await pg.evaluate("document.getElementById('dlg').open"), '| Fehler:', errs)
        await ctx.close()
        # 16) schmal
        ctx, pg, errs = await ctx_page(b, w=320, init="localStorage.setItem('hb-fav','[\"herren1\",\"mC\",\"wD\"]');localStorage.setItem('__permNow','granted');localStorage.setItem('hb-push','[\"herren1\",\"wD\"]');")
        await pg.goto(ORIGIN); await pg.wait_for_timeout(900)
        await pg.click('#setbtn'); await pg.evaluate("document.querySelectorAll('.fold').forEach(d => d.open = true)"); await pg.wait_for_timeout(300)
        await pg.evaluate("document.getElementById('set-push').scrollIntoView()")
        await pg.screenshot(path='/tmp/p_5_320.png')
        print('16 schmal:', await state(pg), '| overflow', await pg.evaluate("document.documentElement.scrollWidth > 320"), '| Fehler:', errs)
        await ctx.close(); await b.close()
asyncio.run(main())
