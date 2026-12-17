"""Simulierte Tests der Installationshilfe (Chromium mit gefälschtem User-Agent und
gefälschtem beforeinstallprompt). KEIN Test auf echten iPhones/Android-Geräten."""
import asyncio, os, re, json
from playwright.async_api import async_playwright
REPO = str(__import__('pathlib').Path(__file__).resolve().parents[2]) + '/'
ok = True
def chk(n, c, x=''):
    global ok
    print(('OK  ' if c else 'FEHLER ') + n, x); ok = ok and bool(c)
async def serve(route):
    path = route.request.url.split('/handball-eicken/')[-1].split('?')[0] or 'index.html'
    fp = REPO + path
    if os.path.isfile(fp):
        ct = 'text/html' if fp.endswith('.html') else 'application/json' if fp.endswith('.json') else 'image/png' if fp.endswith('.png') else 'text/plain'
        return await route.fulfill(path=fp, content_type=ct)
    await route.fulfill(status=404, body='nf')
IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
IPAD = 'Mozilla/5.0 (iPad; CPU OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1'
IOSWA = IOS.replace('Safari/604.1', 'Safari/604.1 Instagram 300.0')
AND = 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36'
ANDWA = 'Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/126.0.0.0 Mobile Safari/537.36'
FAKE = """
window.__calls = 0; window.__outcome = 'accepted';
window.__fire = () => { const e = new Event('beforeinstallprompt', {cancelable: true});
  e.prompt = () => { window.__calls++; return Promise.resolve(); };
  e.userChoice = Promise.resolve({outcome: window.__outcome});
  window.dispatchEvent(e); return e; };
"""
async def page(b, ua, pre='', standalone=False, w=390):
    ctx = await b.new_context(user_agent=ua, viewport={'width': w, 'height': 800}, locale='de-DE', is_mobile=True, has_touch=True)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await ctx.route('https://edgar-p-1983.github.io/**', serve)
    await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
    await ctx.route(re.compile(r'https://esv-handball\..*'), lambda r: r.fulfill(status=404, body=''))
    init = FAKE + ("localStorage.setItem('hb-news-fahrzeit','g');" if True else '') + pre
    if standalone: init += "Object.defineProperty(navigator,'standalone',{get:()=>true});"
    await pg.add_init_script(init)
    await pg.goto('https://edgar-p-1983.github.io/handball-eicken/')
    await pg.wait_for_timeout(1500)
    return ctx, pg, errs
async def txt(pg, sel): return (await pg.locator(sel).inner_text()) if await pg.locator(sel).count() else ''
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        # 1 iPhone Safari: Einführung (neuer Nutzer)
        ctx, pg, errs = await page(b, IOS)
        t = await txt(pg, '#i-install')
        chk('iOS Einführung offen', await pg.locator('#idlg[open]').count() == 1)
        li = [x.strip() for x in await pg.locator('#i-install > ol.steps > li').all_inner_texts()]
        print('   iOS Schritte:', li)
        chk('iOS Schritt 1 = drei Punkte', 'drei Punkte' in li[0])
        chk('iOS Schritt 2 = Teilen', 'Teilen' in li[1] and 'drei Punkte' not in li[1])
        chk('iOS Schritt 3 = Hinzufügen', 'Home-Bildschirm hinzufügen' in li[2])
        chk('iOS Schritt 4 = Bestätigung', 'Hinzufügen' in li[3] and 'Web-App' in li[3])
        chk('iOS Hilfe "Eintrag fehlt"', 'Eintrag fehlt' in t)
        chk('iOS Knopf "Im Browser weiter"', 'Im Browser weiter' in await txt(pg, '#i-btns'))
        chk('iOS kein Installieren-Knopf', await pg.locator('#i-inst').count() == 0)
        chk('iOS Android-Hinweis eingeklappt', 'So geht es auf Android' in t)
        await ctx.close()
        ctx, pg, errs = await page(b, IOS, pre="localStorage.setItem('hb-intro1','g');")
        await pg.wait_for_timeout(1800)
        chk('iOS Leiste sichtbar', await pg.locator('#a2hs').is_visible())
        await pg.click('#a2-go'); await pg.wait_for_timeout(500)
        chk('iOS Anleitung öffnet', await pg.locator('#adlg[open]').count() == 1)
        chk('iOS Titel', await txt(pg, '#a-title') == 'Zum Home-Bildschirm hinzufügen', await txt(pg, '#a-title'))
        chk('iOS Zeile "Schon sichtbar?"', 'Schon sichtbar' in await txt(pg, '#a-steps'))
        chk('iOS Fertig-Zeile', 'neue Symbol' in await txt(pg, '#a-steps'))
        stx = [x.strip() for x in (await txt(pg, '#a-steps')).split('\n') if x.strip()]; print('   iOS Anleitung:', ' | '.join(stx))
        chk('iOS keine JS-Fehler', not errs, errs); await ctx.close()
        # 2 iPad
        ctx, pg, errs = await page(b, IPAD, w=820)
        li = [x.strip() for x in await pg.locator('#i-install > ol.steps > li').all_inner_texts()]
        chk('iPad Schritt 1 "oben rechts"', 'oben' in li[0] and 'drei Punkte' in li[0], li[0]); chk('iPad ohne Fehler', not errs, errs); await ctx.close()
        # 3 iOS In-App (Instagram)
        ctx, pg, errs = await page(b, IOSWA)
        t = await txt(pg, '#i-install'); chk('iOS In-App: Safari-Hinweis', 'In Safari öffnen' in t, t[:120])
        chk('iOS In-App: Link kopieren', await pg.locator('#a-copy2').count() == 1)
        await ctx.close()
        # 4 Android Chrome, Ereignis vorhanden
        ctx, pg, errs = await page(b, AND, pre="localStorage.setItem('hb-intro1','g');")
        await pg.evaluate('window.__fire()'); await pg.wait_for_timeout(2200)
        chk('Android Leiste sichtbar', await pg.locator('#a2hs').is_visible())
        chk('Android Knopf "Installieren"', (await txt(pg, '#a2-go')).strip() == 'Installieren', await txt(pg, '#a2-go'))
        chk('Android Einstellungen-Text', 'App installieren' in await pg.locator('#s-home').inner_text())
        await pg.click('#a2-go'); await pg.wait_for_timeout(500)
        chk('Android natives prompt() direkt beim Tippen', await pg.evaluate('window.__calls') == 1)
        chk('Android keine Anleitung nach Annahme', await pg.locator('#adlg[open]').count() == 0)
        chk('Android Leiste weg nach Annahme', not await pg.locator('#a2hs').is_visible())
        await pg.evaluate("window.dispatchEvent(new Event('appinstalled'))"); await pg.wait_for_timeout(300)
        chk('Android nach appinstalled: Pref installiert', await pg.evaluate("localStorage.getItem('hb-a2hs')") == 'installiert')
        chk('Android keine JS-Fehler', not errs, errs); await ctx.close()
        # 5 Android: Abbruch
        ctx, pg, errs = await page(b, AND, pre="localStorage.setItem('hb-intro1','g');window.__outcome='dismissed';")
        await pg.evaluate('window.__fire()'); await pg.wait_for_timeout(2200)
        await pg.click('#a2-go'); await pg.wait_for_timeout(500)
        chk('Android Abbruch: prompt einmal', await pg.evaluate('window.__calls') == 1)
        chk('Android Abbruch: keine Anleitung, kein Absturz', await pg.locator('#adlg[open]').count() == 0 and not errs, errs); await ctx.close()
        # 6 Android ohne Ereignis -> Anleitung
        ctx, pg, errs = await page(b, AND, pre="localStorage.setItem('hb-intro1','g');")
        await pg.wait_for_timeout(1800)
        await pg.click('#a2-go'); await pg.wait_for_timeout(500)
        chk('Android ohne Ereignis: Anleitung', await pg.locator('#adlg[open]').count() == 1)
        chk('Android Titel', await txt(pg, '#a-title') == 'App installieren')
        st = await txt(pg, '#a-steps'); print('   Android Schritte:', ' | '.join(s.strip() for s in st.split('\n') if s.strip()))
        chk('Android Schritt "Installieren"', 'Installieren' in st)
        # 7 verspätetes Angebot, Anleitung offen
        await pg.evaluate('window.__fire()'); await pg.wait_for_timeout(300)
        chk('Android verspätetes Angebot: Knopf in Anleitung', await pg.locator('#a-inst').count() == 1)
        await pg.click('#a-inst'); await pg.wait_for_timeout(500)
        chk('Android verspätet: prompt() beim Tippen', await pg.evaluate('window.__calls') == 1)
        chk('Android verspätet: Anleitung zu', await pg.locator('#adlg[open]').count() == 0)
        chk('Android keine JS-Fehler', not errs, errs); await ctx.close()
        # 8 Android neuer Nutzer: Einführung
        ctx, pg, errs = await page(b, AND)
        chk('Android Einführung offen', await pg.locator('#idlg[open]').count() == 1)
        chk('Android Einführung: Installieren-Knopf', await pg.locator('#i-inst').count() == 1, await txt(pg, '#i-btns'))
        await pg.evaluate('window.__fire()'); await pg.wait_for_timeout(300)
        await pg.click('#i-inst'); await pg.wait_for_timeout(500)
        chk('Android Einführung: natives prompt()', await pg.evaluate('window.__calls') == 1)
        chk('Android Einführung zu', await pg.locator('#idlg[open]').count() == 0, errs); await ctx.close()
        # 9 Android In-App (WebView)
        ctx, pg, errs = await page(b, ANDWA, pre="localStorage.setItem('hb-intro1','g');")
        await pg.wait_for_timeout(1800)
        await pg.click('#a2-go'); await pg.wait_for_timeout(400)
        st = await txt(pg, '#a-steps'); chk('Android In-App: Im Browser öffnen', 'Im Browser öffnen' in st)
        chk('Android In-App: Link kopieren', await pg.locator('#a-copy').count() == 1); await ctx.close()
        # 10 Start über App-Symbol (standalone)
        for ua, nm in ((IOS, 'iOS'), (AND, 'Android')):
            ctx, pg, errs = await page(b, ua, standalone=True)
            chk(nm + ' Symbol-Start: keine Einführung', await pg.locator('#idlg[open]').count() == 0)
            chk(nm + ' Symbol-Start: keine Leiste', not await pg.locator('#a2hs').is_visible())
            chk(nm + ' Symbol-Start: kein Fehler', not errs, errs); await ctx.close()
        # 11 Desktop unverändert
        ctx = await b.new_context(viewport={'width': 1200, 'height': 800}, locale='de-DE'); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await ctx.route('https://edgar-p-1983.github.io/**', serve)
        await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await ctx.route(re.compile(r'https://esv-handball\..*'), lambda r: r.fulfill(status=404, body=''))
        await pg.goto('https://edgar-p-1983.github.io/handball-eicken/'); await pg.wait_for_timeout(1500)
        chk('Desktop: Einführung zeigt beide Anleitungen', await pg.locator('#i-install details.other').count() == 2)
        chk('Desktop: keine Fehler', not errs, errs); await ctx.close()
        # 12 Android-Tablet im Desktop-Modus (Chrome meldet sich als Linux-Computer)
        TAB = 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
        ctx, pg, errs = await page(b, TAB, pre="localStorage.setItem('hb-intro1','g');", w=1280)
        chk('Tablet: als Android erkannt (Leiste)', await pg.locator('#a2hs').is_visible())
        chk('Tablet Leiste: Startbildschirm', 'Startbildschirm' in await txt(pg, '#a2hs'), await txt(pg, '#a2hs small'))
        chk('Tablet Leiste: "Installieren"', (await txt(pg, '#a2-go')).strip() == 'Installieren', await txt(pg, '#a2-go'))
        chk('Tablet Teilen-Menü: "App installieren"', (await pg.locator('#s-home').inner_text()).strip() == 'App installieren', await pg.locator('#s-home').inner_text())
        await pg.evaluate('window.__fire()'); await pg.wait_for_timeout(200)
        await pg.click('#a2-go'); await pg.wait_for_timeout(400)
        chk('Tablet: nativer Dialog beim Tippen', await pg.evaluate('window.__calls') == 1)
        chk('Tablet: keine Fehler', not errs, errs); await ctx.close()
        ctx, pg, errs = await page(b, TAB, pre="localStorage.setItem('hb-intro1','g');", w=1280)
        await pg.click('#a2-go'); await pg.wait_for_timeout(400)
        chk('Tablet ohne Angebot: Anleitung "App installieren"', await txt(pg, '#a-title') == 'App installieren', await txt(pg, '#a-title'))
        chk('Tablet Anleitung: Chrome-Menü', 'drei Punkte' in await txt(pg, '#a-steps')); await ctx.close()
        # 13 Tablet Einführung
        ctx, pg, errs = await page(b, TAB, w=1280)
        chk('Tablet Einführung: Knopf "App installieren"', 'App installieren' in await txt(pg, '#i-btns'), await txt(pg, '#i-btns'))
        chk('Tablet Einführung: iPhone-Hinweis eingeklappt', 'So geht es auf dem iPhone' in await txt(pg, '#i-install')); await ctx.close()
        # 14 Android-Tablet in normaler Ansicht
        TABM = 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
        ctx, pg, errs = await page(b, TABM, pre="localStorage.setItem('hb-intro1','g');", w=1280)
        chk('Tablet normal: "App installieren"', (await pg.locator('#s-home').inner_text()).strip() == 'App installieren'); await ctx.close()
        # 15 echter Linux-Computer ohne Touch bleibt Computer
        ctx = await b.new_context(user_agent=TAB, viewport={'width': 1280, 'height': 800}, locale='de-DE'); pg = await ctx.new_page()
        await ctx.route('https://edgar-p-1983.github.io/**', serve)
        await ctx.route('https://cloud.umami.is/**', lambda r: r.fulfill(body='', content_type='text/javascript'))
        await ctx.route(re.compile(r'https://esv-handball\..*'), lambda r: r.fulfill(status=404, body=''))
        await pg.add_init_script(FAKE + "localStorage.setItem('hb-intro1','g');")
        await pg.goto('https://edgar-p-1983.github.io/handball-eicken/'); await pg.wait_for_timeout(2200)
        chk('Linux-PC: keine Handy-Leiste', not await pg.locator('#a2hs').is_visible())
        await pg.evaluate('window.__fire()'); await pg.wait_for_timeout(200)
        chk('PC mit Chrome-Angebot: "App installieren"', (await pg.locator('#s-home').inner_text()).strip() == 'App installieren'); await ctx.close()
        # 16 iPhone bleibt "Zum Home-Bildschirm hinzufügen"
        ctx, pg, errs = await page(b, IOS, pre="localStorage.setItem('hb-intro1','g');")
        chk('iPhone Teilen-Menü unverändert', (await pg.locator('#s-home').inner_text()).strip() == 'Zum Home-Bildschirm hinzufügen'); await ctx.close()
        await b.close()
    print('\nGESAMT:', 'ALLES OK' if ok else 'FEHLER')
asyncio.run(main())
