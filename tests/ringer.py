from playwright.sync_api import sync_playwright
from pathlib import Path
import os
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"),args=["--no-sandbox","--disable-dev-shm-usage"])
    page=browser.new_page(viewport={"width":1400,"height":940})
    page.add_init_script("""window.tones=[];const start=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(){window.tones.push(this);return start.call(this)}""")
    page.goto(Path(os.getenv("PREVIEW","app/dist/index.html")).resolve().as_uri())
    def press(label):
        page.get_by_text(label,exact=True).first.click(timeout=10000)
    def pending():
        press("Book Bike")
        page.wait_for_function("tones.length>0 && !tones.at(-1).paused && tones.at(-1).currentTime>0",timeout=6500)
        assert page.evaluate("tones.at(-1).loop")
    def silent():
        page.wait_for_function("tones.every(a=>a.paused)",timeout=4000)
    pending()
    press("Reject")
    silent()
    press("Reset demo")
    pending()
    press("Accept ride")
    silent()
    press("Reset demo")
    pending()
    page.wait_for_timeout(21000)
    silent()
    assert "Accept ride" not in page.locator(".second").inner_text()
    print("Loop playback verified. Reject, acceptance and expiry stopped the ringer.")
