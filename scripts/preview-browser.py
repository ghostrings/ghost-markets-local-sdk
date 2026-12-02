"""Exercise the offline build in Chromium without wallet or network access.
Pass --screenshots to save the tested views under docs/previews.
"""
from pathlib import Path
import re, subprocess, sys
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
subprocess.run(['node',str(ROOT/'scripts/build-preview.mjs')],check=True,cwd=ROOT)
DIST=ROOT/'dist'
HTML=re.sub(r'<link[^>]*>','',(DIST/'index.html').read_text())
HTML=re.sub(r'<script[^>]*></script>','',HTML)
OUT=ROOT/'docs/previews'
CAPTURE='--screenshots' in sys.argv
if CAPTURE: OUT.mkdir(parents=True,exist_ok=True)
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    try:
        for width,height in [(1280,950),(390,844)]:
            page=browser.new_page(viewport={'width':width,'height':height},device_scale_factor=1)
            page.set_content(HTML)
            for name in ['preview.css','local.css']:page.add_style_tag(content=(DIST/name).read_text())
            page.add_script_tag(content=(DIST/'preview.js').read_text())
            assert page.locator('#launch-form').is_visible() and page.locator('#trade-form').is_hidden()
            for selector in ['#wallet','#connect','#account','#ack','#launch-button','#trade-button']:assert page.locator(selector).is_disabled()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            if CAPTURE and width==1280:page.screenshot(path=str(OUT/'launch-desktop.png'),full_page=True,animations='disabled')
            page.locator('#route-token').click()
            assert page.locator('#trade-form').is_visible() and page.locator('#launch-form').is_hidden()
            assert page.locator('#amount').input_value()=='0.1' and page.locator('#amount').evaluate('(e)=>e.readOnly')
            assert page.locator('#trade-button').is_disabled()
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
            if CAPTURE:page.screenshot(path=str(OUT/('trade-desktop.png' if width==1280 else 'trade-mobile.png')),full_page=True,animations='disabled')
            page.locator('#route-create').click();assert page.locator('#launch-form').is_visible()
            assert page.locator('#progress').get_attribute('value')=='0'
            page.close();print(f'PASS {width}px offline launch/trade navigation, disabled wallet controls and fixed values')
    finally:browser.close()
print('GHOST_OFFLINE_PREVIEW_BROWSER 2/2 PASS')
