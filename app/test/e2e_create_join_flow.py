"""Creating a tribe and joining one, end to end (feat/flowcreate).
1. Desktop, a computer where TribeCode runs: Create (with Customize: a color from the palette, a square picture and the
   longer vision) ends on "Here's how your tribe works" inside the same sheet: the real folder path with Copy and Open
   folder, what friends get, what never leaves, Backup on GitHub (optional), Got it. The color and picture are the
   tribe's look after a reload; the longer vision is the project's vision.
2. A friend on a computer: the join page says whose computer they join; after Join the Dashboard shows "How this tribe
   works" once (netmap.js's words: Camp's computer, a copy, catches up), and not again after a reload.
3. A friend on a 390x844 phone: the same card, with Add to Home Screen; once only.
4. A phone that makes a tribe: it is saved in this browser, with Put it online one tap away. Skipping Customize changes
   nothing.
Usage: python app/test/e2e_create_join_flow.py
"""
import json, os, struct, subprocess, sys, tempfile, time, urllib.request, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or tempfile.mkdtemp(prefix="tribe-cj-shots-", dir="/tmp")); SHOTS.mkdir(parents=True, exist_ok=True)
SEED = "try{localStorage.getItem('tribecode.settings.v1')||localStorage.setItem('tribecode.settings.v1',JSON.stringify({name:'Camp',color:'#38C6B1',onboarded:true,server:{url:'',token:''},hosting:false}));localStorage.setItem('tribecode.personalize.done','1');localStorage.setItem('tribecode.flinttour.offered','1');}catch(e){}"
IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=IPHONE_UA)
BANNED = ("repo", " host", "sync", "ship", "merge", "p2p", "peer")

def png(path, w=6, h=3):
    raw = b"".join(b"\x00" + bytes([200, 80, 30] * w) for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    Path(path).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))

def start(port, tmp):
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(port), "--dir", str(tmp / f"tribe{port}"), "--ollama", "http://localhost:9"], stdout=open(tmp / f"log{port}", "w"), stderr=subprocess.STDOUT, env=env)
    for _ in range(80):
        try: health(port); break
        except Exception: time.sleep(0.25)
    return srv

def health(port):
    with urllib.request.urlopen(f"http://localhost:{port}/api/health", timeout=10) as r: return json.loads(r.read())

def api(port, path, token, method="GET", body=None):
    req = urllib.request.Request(f"http://localhost:{port}/api{path}", method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=10) as r: return json.loads(r.read())

def plain(text, where):
    low = text.lower()
    for w in BANNED: assert w not in low, f"{where}: plain words only, found '{w.strip()}' in: {text[:400]}"

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-cj-", dir="/tmp"))
    p1, p2 = 5893 + OFF, 5894 + OFF
    srvs = [start(p1, tmp), start(p2, tmp)]
    pic = tmp / "pic.png"; png(pic)
    errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            watch = lambda pg, who: pg.on("pageerror", lambda e: errors.append(f"{who}: {e}"))

            # ---------- 1. the creator on a desktop ----------
            ctx = b.new_context(viewport={"width": 1400, "height": 900}); ctx.add_init_script(SEED)
            pg = ctx.new_page(); watch(pg, "creator")
            pg.goto(f"http://localhost:{p1}/?freshopen=1&skipIntro=1#/hub")
            pg.wait_for_function("window.TribeNew && window.TribeHow && window.TribeApp && TribeApp.fresh && TribeApp.fresh()", timeout=20000)
            pg.evaluate("TribeNew.open()"); pg.wait_for_selector("#tn #tn-name", state="visible")
            assert pg.locator("#tn .tn-prog li").count() == 2, "still two steps"
            assert pg.locator("#tn-cust").is_hidden(), "Customize is quiet until asked"
            pg.fill("#tn-name", "Lantern Crew")
            pg.click("#tn-cust-btn"); pg.wait_for_selector("#tn-cust", state="visible")
            assert pg.locator("#tn-cust [data-tn-col]").count() == 6, "Default + five token swatches"
            pg.click("#tn-cust [data-tn-col='peer']")
            pg.set_input_files("#tn-pic-in", str(pic)); pg.wait_for_selector("#tn-pic-prev img")
            src = pg.get_attribute("#tn-pic-prev img", "src"); assert src.startswith("data:image/") and len(src) < 200000, src[:40]
            assert pg.locator("#tn-help").is_hidden(), "no AI here: no Help me write it, and nothing else needs it"
            pg.click("#tn [data-tn-guide='who']"); pg.keyboard.type("our camp friends")
            plain(pg.inner_text("#tn"), "step 1 with Customize")
            pg.click("#tn-create")
            pg.wait_for_selector("#tn[data-step='3'] #tn-how .tnh-row[data-tnh='files'] .tnh-path", timeout=25000)
            assert pg.inner_text("#tn-h") == "Invite friends with this link", pg.inner_text("#tn-h")   # feat/tribetype: the link first, how it works under it
            assert pg.locator("#tn-hero .lh-link").count() == 1
            path = pg.inner_text("#tnh-path"); assert f"tribe{p1}" in path, path   # the real folder on this computer
            how = pg.inner_text("#tn-how")
            for want in ("Your files are in a folder on this computer", "Open folder", "Copy", "Friends get a copy of what they can see",
                         "catches up by itself", "Sign-ins, keys and private messages never leave this computer", "Backup on GitHub", "optional", "Got it"):
                assert want in how, (want, how)
            assert pg.locator("#tn-invite").is_visible(), "the invite part stays on the same step"
            plain(pg.inner_text("#tn"), "how it works")
            pg.mouse.move(5, 5); time.sleep(0.4)
            pg.screenshot(path=str(SHOTS / "cj-1-creator-desktop.png"))
            pg.click("#tnh-ok"); assert pg.locator("#tn-how .tnh-list").is_hidden() and pg.locator("#tn-how-again").is_visible(), "Got it folds it away"
            with pg.expect_navigation(timeout=25000): pg.click("#tn-done")   # a new tribe on this computer: this page signs in to it
            pg.wait_for_function("window.TribeClient && TribeClient.connected() && !(window.TribeOffline && TribeOffline.active())", timeout=25000)
            tok = pg.evaluate("TribeStore.get().server.token")
            look = api(p1, "/look", tok)["look"]["tribe"]
            assert look["accent"] == "#6C7CFF" and look["icon"].startswith("data:image/"), look
            pid = pg.evaluate("TribeClient.project()")
            vis = pg.evaluate(f"TribeClient.api('/vision', {{ project: {pid!r} }}).then(r => r.text || r.vision || JSON.stringify(r))")
            assert "Who it’s for: our camp friends" in vis, vis
            pg.reload(); pg.wait_for_function("window.TribeLook && TribeLook.state().server && TribeLook.state().server.look.tribe.accent === '#6C7CFF'", timeout=20000)
            # later: the same words from the status line's card
            pg.evaluate("TribeHow.open()"); pg.wait_for_selector("#th-sheet .tnh-row[data-tnh='files'] .tnh-path", timeout=10000)
            assert f"tribe{p1}" in pg.inner_text("#th-sheet .tnh-path"); pg.keyboard.press("Escape")

            inv1 = api(p1, "/invites", tok, "POST", {})
            inv2 = api(p1, "/invites", tok, "POST", {})
            code = lambda i: (i.get("invite") or i).get("code") or (i.get("link") or (i.get("invite") or {}).get("link")).rstrip("/").split("/")[-1]

            # ---------- 2. a friend on a computer ----------
            fctx = b.new_context(viewport={"width": 1400, "height": 900})
            fr = fctx.new_page(); watch(fr, "friend")
            fr.goto(f"http://localhost:{p1}/join/{code(inv1)}"); fr.wait_for_selector("#form:not(.hidden)")
            nxt = fr.inner_text("#next"); assert nxt == "You'll join Lantern Crew on Camp's computer, and keep a copy on this device.", nxt
            fr.fill("#name", "Riley"); fr.click("#go")
            fr.wait_for_selector("#th-card", timeout=25000)
            card = fr.inner_text("#th-card")
            assert "how this tribe works" in card.lower() and "Camp's computer" in card and "keep working on their copy" in card and "catch up" in card, card
            assert "Add to Home Screen" not in card, "a computer gets no Home Screen line"
            plain(card, "friend card")
            fr.evaluate("document.getElementById('jw-card') && document.getElementById('jw-card').remove()"); fr.mouse.move(5, 5); time.sleep(0.3)
            fr.locator("#th-card").screenshot(path=str(SHOTS / "cj-2-friend-desktop.png"))
            fr.reload(); fr.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=20000); time.sleep(2.5)
            assert fr.locator("#th-card").count() == 0, "once per tribe: not again after a reload"
            fctx.close()

            # ---------- 3. a friend on a phone ----------
            pctx = b.new_context(**PHONE)
            ph = pctx.new_page(); watch(ph, "phone friend")
            ph.goto(f"http://localhost:{p1}/join/{code(inv2)}"); ph.wait_for_selector("#form:not(.hidden)")
            assert "Camp's computer" in ph.inner_text("#next")
            ph.fill("#name", "Maya"); ph.click("#go")
            ph.wait_for_url("**/m/*/", timeout=20000); ph.wait_for_selector("#install-sheet", timeout=20000); ph.click("#ins-later")
            ph.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=20000)
            ph.evaluate("document.body.dataset.view === 'home' || TribeApp.show('home')")
            ph.wait_for_selector("#th-card", timeout=20000)
            card = ph.inner_text("#th-card")
            assert "Camp's computer" in card and "Add to Home Screen" in card, card
            assert ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            ph.click("#th-card [data-th='install']"); ph.wait_for_selector("#install-sheet"); ph.click("#ins-later")
            time.sleep(0.3); ph.locator("#th-card").scroll_into_view_if_needed()
            ph.screenshot(path=str(SHOTS / "cj-3-friend-phone.png"))
            ph.click("#th-card [data-th='ok']"); assert ph.locator("#th-card").count() == 0
            ph.reload(); ph.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=20000)
            ph.evaluate("document.body.dataset.view === 'home' || TribeApp.show('home')"); time.sleep(2.5)
            assert ph.locator("#th-card").count() == 0, "once per tribe on the phone too"
            pctx.close(); ctx.close()

            # ---------- 4. a phone that makes a tribe: saved in this browser, Put it online one tap away ----------
            mctx = b.new_context(**PHONE); mctx.add_init_script(SEED)
            m = mctx.new_page(); watch(m, "phone creator")
            m.goto(f"http://localhost:{p2}/?freshopen=1&skipIntro=1#/hub")
            m.wait_for_function("window.TribeNew && window.TribeHow && window.TribeApp && TribeApp.fresh && TribeApp.fresh()", timeout=20000)
            m.evaluate("TribeNew.open()"); m.wait_for_selector("#tn #tn-name", state="visible")
            m.fill("#tn-name", "Pocket Crew"); m.click("#tn-create")
            m.wait_for_selector("#tn[data-step='3'] #tn-how .tnh-row[data-tnh='files']", timeout=15000)
            how = m.inner_text("#tn-how")
            assert "Your tribe is saved in this browser" in how and "Put it online" in how and "never leave this browser" in how, how
            assert m.locator("#tn-online").is_visible() and health(p2)["members"] == 0
            assert m.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            assert m.evaluate("localStorage.getItem('tribecode.tribehow.look')") is None, "skipping Customize changes nothing"
            time.sleep(0.4); m.screenshot(path=str(SHOTS / "cj-4-creator-phone.png"))
            mctx.close(); b.close()
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print(f"e2e_create_join_flow: OK (how it works with the real folder, Customize color + picture + vision survive a reload, friend card once on desktop and phone, phone tribe in this browser)  shots: {SHOTS}")
    finally:
        for s in srvs: s.terminate()
        for s in srvs:
            try: s.wait(timeout=5)
            except subprocess.TimeoutExpired: s.kill()

if __name__ == "__main__":
    main()
