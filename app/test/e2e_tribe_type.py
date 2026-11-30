"""What kind of group, and the invite link up front (feat/tribetype).
1. Desktop: create a tribe choosing Game studio, with Customize › Roles (rename one, add one). The server has the kind's
   style, main-version rule, words and roles, and the type API says "studio". The last step shows the invite link big,
   with Copy and QR; the Dashboard's Sharing card shows the same link; a friend joins with that link, and the join page
   says "a game studio".
2. A 390x844 phone: choose Class. The tribe is kept on the phone's browser with the choice, and once it is online the
   server has Teacher, hints-only AI and the teacher's OK on the main version.
3. Default: no chip touched still makes a Friends tribe in two steps, and nothing about how the group decides changes.
Usage: python app/test/e2e_tribe_type.py
"""
import json, os, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or tempfile.mkdtemp(prefix="tribe-tt-shots-", dir="/tmp")); SHOTS.mkdir(parents=True, exist_ok=True)
SEED = "try{localStorage.getItem('tribecode.settings.v1')||localStorage.setItem('tribecode.settings.v1',JSON.stringify({name:'Camp',color:'#38C6B1',onboarded:true,server:{url:'',token:''},hosting:false}));localStorage.setItem('tribecode.personalize.done','1');localStorage.setItem('tribecode.flinttour.offered','1');}catch(e){}"
BANNED = ("repo", " host", "sync", "ship", "merge", "p2p", "peer")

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

def open_sheet(pg, port):
    pg.goto(f"http://localhost:{port}/?freshopen=1&skipIntro=1#/hub")
    pg.wait_for_function("window.TribeNew && window.TribeType && window.TribeLinkHero && window.TribeApp && TribeApp.fresh && TribeApp.fresh()", timeout=20000)
    pg.evaluate("TribeNew.open()"); pg.wait_for_selector("#tn #tn-name", state="visible")

def chips_ok(pg):
    assert pg.locator("#tn-type [data-tt]").count() == 5, "five kinds"
    names = [pg.inner_text(f"#tn-type [data-tt='{k}']").strip() for k in ("friends", "studio", "class", "company", "open")]
    assert names == ["Friends", "Game studio", "Class", "Company", "Open project"], names
    assert pg.get_attribute("#tn-type [data-tt='friends']", "aria-checked") == "true", "Friends is picked from the start"
    assert pg.locator("#tn-type [data-tt] svg").count() == 5, "stroke icons"
    assert "AI helpers ask first" in pg.inner_text("#tn-type-line")
    for k in ("friends", "studio", "class", "company", "open"):
        h = pg.evaluate(f"document.querySelector(\"#tn-type [data-tt='{k}']\").getBoundingClientRect().height")
        assert h >= 36, (k, h)

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-tt-", dir="/tmp"))
    p1, p2, p3 = 5971 + OFF, 5972 + OFF, 5973 + OFF
    srvs = [start(p1, tmp), start(p2, tmp), start(p3, tmp)]
    errors = []
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            watch = lambda pg, who: pg.on("pageerror", lambda e: errors.append(f"{who}: {e}"))

            # ---------- 1. Game studio on a desktop ----------
            ctx = b.new_context(viewport={"width": 1400, "height": 900}); ctx.add_init_script(SEED)
            ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=f"http://localhost:{p1}")
            pg = ctx.new_page(); watch(pg, "studio")
            open_sheet(pg, p1); chips_ok(pg)
            assert pg.locator("#tn .tn-prog li").count() == 2, "still two steps"
            pg.fill("#tn-name", "Pixel Crew")
            pg.click("#tn-type [data-tt='studio']")
            assert pg.get_attribute("#tn-type [data-tt='studio']", "aria-checked") == "true"
            line = pg.inner_text("#tn-type-line"); assert "director" in line.lower() and "wait for an OK" in line, line
            pg.mouse.move(5, 5); time.sleep(0.3)
            pg.locator("#tn").screenshot(path=str(SHOTS / "tt-1-step1-desktop.png"))
            pg.click("#tn-cust-btn"); pg.wait_for_selector("#tn-cust #tt-roles", state="visible")
            roles = pg.eval_on_selector_all("#tt-roles [data-tt-role]", "l => l.map(i => i.value)")
            assert roles == ["Programmer", "Artist", "Designer", "Tester"], roles
            pg.fill("#tt-roles [data-tt-role='3']", "Playtester")
            pg.click("#tt-role-add"); pg.keyboard.type("Writer")
            plain(pg.inner_text("#tn"), "step 1 studio")
            pg.locator("#tt-roles").screenshot(path=str(SHOTS / "tt-1b-roles.png"))
            pg.click("#tn-create")
            pg.wait_for_selector("#tn[data-step='3'] #tn-hero .lh-link", timeout=25000)
            assert pg.inner_text("#tn-h") == "Invite friends with this link", pg.inner_text("#tn-h")
            link = pg.get_attribute("#tn-hero", "data-link"); assert "/t/pixel-crew" in link, link
            assert pg.locator("#tn-hero #lh-copy").is_visible() and pg.locator("#tn-hero #lh-qrb").is_visible(), "Copy and QR"
            pg.click("#tn-hero #lh-copy"); pg.wait_for_function("document.querySelector('#lh-copy').textContent.includes('Copied')", timeout=3000)
            assert pg.evaluate("navigator.clipboard.readText()") == link
            pg.click("#tn-hero #lh-qrb"); pg.wait_for_selector("#tn-hero #lh-qr svg", state="visible")
            note = pg.inner_text("#tn-hero .lh-note"); assert "Make it permanent" in note, note   # no internet address in the test
            assert pg.locator("#tn-invite").is_visible(), "Invite friends stays for the fuller sheet"
            assert pg.locator("#tn-how").count() == 1, "how your tribe works stays under the link"
            plain(pg.inner_text("#tn").replace(link, ""), "last step")
            pg.mouse.move(5, 5); time.sleep(0.3)
            pg.locator("#tn").screenshot(path=str(SHOTS / "tt-2-link-hero.png"))
            with pg.expect_navigation(timeout=25000): pg.click("#tn-done")
            pg.wait_for_function("window.TribeClient && TribeClient.connected() && !(window.TribeOffline && TribeOffline.active())", timeout=25000)
            tok = pg.evaluate("TribeStore.get().server.token")
            g = api(p1, "/groupstyle", tok)
            assert g["type"] == "studio" and g["typeInfo"]["word"] == "a game studio", (g["type"], g["typeInfo"])
            assert g["style"] == "lead" and g["main"] == "leads" and g["ai"] == "asks", (g["style"], g["main"], g["ai"])
            assert g["words"]["group"] == "Studio" and g["words"]["lead"] == "Director" and g["words"]["checkin"] == "Standup", g["words"]
            names = [r["name"] for r in g["roles"]]
            assert names == ["Programmer", "Artist", "Designer", "Playtester", "Writer"], names
            prog = next(r for r in g["roles"] if r["name"] == "Programmer"); assert "repo.merge" in prog["caps"], prog
            pid = pg.evaluate("TribeClient.project()")
            assert api(p1, f"/projects/{pid}/living", tok)["rule"] == "leads", "the main-version rule follows the kind"
            # the Dashboard's Sharing card has the same link
            pg.evaluate("TribeApp.show('home')")
            pg.wait_for_selector("#share-card #sc-link .lh-link", timeout=20000)
            pg.wait_for_function("l => { const e = document.querySelector('#sc-link'); return e && e.dataset.link === l && e.querySelector('#lh-copy'); }", arg=link, timeout=10000)
            try:   # the card redraws when the dashboard does: a picture only, never a failure
                pg.locator("#share-card").scroll_into_view_if_needed(timeout=5000); time.sleep(0.3)
                pg.locator("#share-card").screenshot(path=str(SHOTS / "tt-3-dashboard-link.png"), timeout=5000)
            except Exception as e: print("  (dashboard screenshot skipped:", str(e).splitlines()[0], ")")
            # Settings: the same chips at the top of How we decide
            pg.evaluate("TribeGroupStyle.open()"); pg.wait_for_selector("#gs-sheet #gs-type [data-tt='studio'][aria-checked='true']", timeout=10000)
            pg.keyboard.press("Escape")

            # a friend joins with that link
            fctx = b.new_context(viewport={"width": 1400, "height": 900})
            fr = fctx.new_page(); watch(fr, "friend")
            try: fr.goto(link, timeout=8000)
            except Exception: fr.goto(f"http://localhost:{p1}/t/pixel-crew")
            fr.wait_for_selector("#form:not(.hidden)", timeout=15000)
            nxt = fr.inner_text("#next"); assert "Pixel Crew, a game studio, on Camp's computer" in nxt, nxt
            fr.fill("#name", "Riley"); fr.click("#go")
            fr.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=25000)
            assert fr.evaluate("TribeClient.state().me.name") == "Riley" and health(p1)["members"] >= 2, "Riley joined"
            fctx.close(); ctx.close()

            # ---------- 2. Class on a 390x844 phone ----------
            pctx = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, has_touch=True); pctx.add_init_script(SEED)
            ph = pctx.new_page(); watch(ph, "class phone")
            open_sheet(ph, p2); chips_ok(ph)
            ph.fill("#tn-name", "Room 12")
            ph.click("#tn-type [data-tt='class']")
            assert "hints only" in ph.inner_text("#tn-type-line")
            assert ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            ph.click("#tn-cust-btn"); ph.wait_for_selector("#tt-roles", state="visible")
            assert ph.eval_on_selector_all("#tt-roles [data-tt-role]", "l => l.map(i => i.value)") == ["Class helper"]
            ph.click("#tn-cust-btn")
            ph.mouse.move(5, 5); time.sleep(0.3)
            ph.screenshot(path=str(SHOTS / "tt-4-step1-phone.png"))
            ph.click("#tn-create"); ph.wait_for_selector("#tn[data-step='3'] #tn-done", timeout=20000)
            pend = json.loads(ph.evaluate("localStorage.getItem('tribecode.tribetype.pending')") or "null")
            assert pend and pend["type"] == "class" and pend["tribe"] == "Room 12", pend
            ph.click("#tn-done"); ph.wait_for_selector("#tn", state="detached")
            # the same browser on a wide window puts it online on this computer: the kind goes along
            ph.set_viewport_size({"width": 1400, "height": 900})
            with ph.expect_navigation(timeout=30000): ph.evaluate("() => { setTimeout(() => TribeShare.online('friends'), 0); }")   # not awaited: the page reloads
            ph.wait_for_function("window.TribeClient && TribeClient.connected() && !(window.TribeOffline && TribeOffline.solo && TribeOffline.solo())", timeout=25000)
            ph.wait_for_function("!localStorage.getItem('tribecode.tribetype.pending')", timeout=15000)
            tok2 = ph.evaluate("TribeStore.get().server.token")
            g = api(p2, "/groupstyle", tok2)
            assert g["type"] == "class" and g["style"] == "lead" and g["main"] == "leads" and g["ai"] == "hints", (g["type"], g["style"], g["main"], g["ai"])
            assert g["words"]["group"] == "Class" and g["words"]["lead"] == "Teacher", g["words"]
            assert [r["name"] for r in g["roles"]] == ["Class helper"], g["roles"]
            assert api(p2, "/chatsense", tok2)["aiHintsOnly"] is True, "chat suggestions read the kind"
            pctx.close()

            # ---------- 3. default: nothing touched ----------
            dctx = b.new_context(viewport={"width": 1400, "height": 900}); dctx.add_init_script(SEED)
            pg = dctx.new_page(); watch(pg, "default")
            open_sheet(pg, p3)
            pg.fill("#tn-name", "Camp Friends"); pg.click("#tn-create")
            pg.wait_for_selector("#tn[data-step='3'] #tn-hero .lh-link", timeout=25000)
            assert pg.locator("#tn .tn-prog li").count() == 2 and pg.locator("#tn .tn-prog li.on").count() == 1, "two steps"
            with pg.expect_navigation(timeout=25000): pg.click("#tn-done")
            pg.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=25000)
            tok3 = pg.evaluate("TribeStore.get().server.token")
            g = api(p3, "/groupstyle", tok3)
            assert g["type"] == "friends" and g["isDefault"] is True and g["style"] == "lead" and g["main"] == "everyone", (g["type"], g["isDefault"], g["style"], g["main"])
            assert g["words"]["group"] == "Company" and g["roles"] == [], "nothing changed"
            pid = pg.evaluate("TribeClient.project()")
            assert api(p3, f"/projects/{pid}/living", tok3)["rule"] == "everyone"
            dctx.close()
            b.close()
        assert not errors, errors
        print(f"e2e_tribe_type: OK (screenshots in {SHOTS})")
    finally:
        for s in srvs: s.terminate()

if __name__ == "__main__":
    main()
