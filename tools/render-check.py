import sys, json, time
from playwright.sync_api import sync_playwright
import os
url = os.environ.get('URL', 'http://127.0.0.1:8765/csp.html')
plan = json.loads(sys.argv[1]) if len(sys.argv) > 1 else []
w, h = (int(x) for x in (sys.argv[2] if len(sys.argv) > 2 else '1280x720').split('x'))
quality = sys.argv[3] if len(sys.argv) > 3 else 'mid'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'])
    pg = b.new_page(viewport={'width': w, 'height': h})
    logs = []
    pg.on('console', lambda m: logs.append(f'{m.type}: {m.text}'[:400]) if m.type in ('error', 'warning') else None)
    pg.on('pageerror', lambda e: logs.append('PAGEERROR: ' + str(e)[:600]))
    pg.add_init_script(f"try{{localStorage.setItem('l4.quality','{quality}')}}catch(e){{}}; const _raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f)=> window.__app ? 0 : _raf(f);" if quality else '')
    t0 = time.time()
    pg.goto(url)
    try:
        pg.wait_for_function('window.__app || document.getElementById("loadText").textContent.includes("오류")', timeout=240000)
    except Exception as e:
        print('timeout waiting', e)
    print('loaded in', round(time.time() - t0, 1), 's')
    print(pg.evaluate('document.getElementById("loadText").textContent'))
    if pg.evaluate('!!window.__app'):
        print(pg.evaluate('JSON.stringify({key: __app.key, s0: __app.s0, stop: __app.run.route.stopS})'))
    for i, step in enumerate(plan):
        if step.get('click'): pg.click(step['click'])
        for k in step.get('keys', []): pg.keyboard.press(k)
        js = step.get('js', '')
        if js: pg.evaluate(js)
        pg.wait_for_timeout(450)
        pg.screenshot(path=f"shots/{step['name']}.png", timeout=180000)
        print(pg.evaluate('(window.__log||[]).join(" | ") + " INFO " + (window.__info||"")'))
        print('shot', step['name'], round(time.time() - t0, 1))
    for l in logs[:30]: print(l)
    b.close()
