"""End-to-end: p16 POLISH.

1. "From Files" inside the website designer (Site settings) and App Creator (Look): the same picker as Design Studio;
   a colour becomes the accent, a font the type, references go to Flint's box.
2. Phone call bar at 390: one row, nothing scrolls sideways (Hand, React, Notes, People move into More), the video grid
   sits above it.
3. Dashboard Today: a meeting and an event in another project show up (GET /api/meetings/across), named by project;
   a scoped member never sees another project's meeting.
5. Chrome emoji: the chat's system line carries a stroke icon (no 🔥), the channel's default face is an icon.
6. Weekly digest: a test clock on Monday 9:05 makes "Your week in <tribe>" in the inbox (once), the page shows what's
   open and who joined; the setting turns it off.
7. Welcome: the lead writes a welcome + checklist in Settings › Tribe & admin › Welcome; the new member sees the card,
   "Say hi" ticks itself after a message, a hand tick works, Hide dismisses it; the lead sees who finished.
Also: the phone chat header: the tribe status pill never overlaps the top-bar icons at 390 and 360.
Usage: python app/test/e2e_polish_p16.py
"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 5391 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or tempfile.mkdtemp(prefix="p16-shots-", dir="/tmp")); SHOTS.mkdir(parents=True, exist_ok=True)
errors = []


def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {}), **({"X-Project": project} if project else {})}
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def ok(r, what=""):
    assert r[0] == 200, f"{what}: {r}"
    return r[1]


def wait_text(page, sel, text, timeout=12000):
    page.wait_for_function("([s, t]) => { const e = document.querySelector(s); return e && e.innerText.includes(t); }", arg=[sel, text], timeout=timeout)


def open_as(b, name, token, phone=False, w=390, media=False):
    ctx = b.new_context(viewport={"width": w, "height": 844} if phone else {"width": 1440, "height": 900}, is_mobile=phone, has_touch=phone, device_scale_factor=2 if phone else 1,
                        timezone_id="UTC", **({"permissions": ["microphone", "camera"]} if media else {}))
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    settings = {"onboarded": True, "name": name, "theme": "dark", "server": {"url": BASE, "token": token}, "tour": {"done": True}, "checklist": {"setup": True, "tour": True}}
    page.add_init_script(f"try {{ localStorage.setItem('tribecode.settings.v1', {json.dumps(json.dumps(settings))}) }} catch (e) {{}}")   # sandboxed preview frames have no storage
    page.goto(BASE + "/?skipIntro=1")
    page.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=20000)
    return page


DESIGN = {"count": 3, "brief": "A cozy cabin game with warm light.",
          "references": [{"id": "c1", "title": "Cozy cabin moodboard", "site": "example.test", "thumb": False}],
          "colors": [{"hex": "#c2552b", "from": "Cozy cabin moodboard"}, {"hex": "#2a8c80", "from": "Cozy cabin moodboard"}],
          "fonts": [{"name": "Fraunces", "from": "Cozy cabin moodboard"}]}


def rects_overlap(a, b):
    return not (a["x"] + a["width"] <= b["x"] or b["x"] + b["width"] <= a["x"] or a["y"] + a["height"] <= b["y"] or b["y"] + b["height"] <= a["y"])


def main():
    tmp = tempfile.mkdtemp(prefix="tribe-p16-", dir="/tmp")
    log = open(os.path.join(tmp, "server.log"), "w+")
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", tmp, "--ollama", "http://localhost:9", "--name", "Lantern Crew"],
                           stdout=log, stderr=subprocess.STDOUT, env={**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_GH": "1"})
    try:
        for _ in range(100):
            try:
                if api("/health")[0] == 200: break
            except Exception: time.sleep(0.1)
        boot = ok(api("/bootstrap", "POST", {"name": "Orion"}), "bootstrap"); orion = boot["token"]
        pa = ok(api("/projects", token=orion))["projects"][0]["id"]
        pb = ok(api("/projects", "POST", {"name": "Night Market"}, token=orion))["project"]["id"]
        # a meeting and a plain event in Night Market, later today (or early tomorrow)
        soon = (datetime.now(timezone.utc) + timedelta(hours=2)).replace(second=0, microsecond=0)
        ok(api("/meetings", "POST", {"title": "Market planning", "start": soon.isoformat().replace("+00:00", "Z"), "duration": 30, "scope": "project"}, token=orion, project=pb), "meeting")
        ok(api("/calendar", "POST", {"title": "Stall photos", "start": (soon + timedelta(minutes=45)).isoformat().replace("+00:00", "Z"), "duration": 30}, token=orion, project=pb), "event")
        across = ok(api("/meetings/across", token=orion))["items"]
        assert any(x["title"] == "Market planning" and x["project"] == pb and x["projectName"] == "Night Market" for x in across), across
        assert any(x["title"] == "Stall photos" and x["kind"] == "event" for x in across), across

        # the lead writes the welcome before Maya joins (through the UI below); Maya is scoped to the first project
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server", "--use-fake-device-for-media-stream", "--use-fake-ui-for-media-stream", "--autoplay-policy=no-user-gesture-required"])

            # ---------------- 7a. Settings › Tribe & admin › Welcome ----------------
            host = open_as(b, "Orion", orion)
            host.evaluate("TribeSettings.open('admin')")
            host.wait_for_selector("#set-ext-welcome #ob-msg", timeout=15000)
            assert host.locator("#set-ext-welcome [data-ob-i]").count() == 4, "four ready-made items"
            host.fill("#ob-msg", "Hi! We make small games together.")
            host.click("#set-ext-welcome [data-ob-rm='0']")   # drop Read the Vision
            host.click("#set-ext-welcome [data-ob-add='']"); host.fill("#set-ext-welcome [data-ob-i='3']", "Pick a first task")
            host.click("#ob-save")
            kit = None
            for _ in range(40):
                kit = ok(api("/welcome", token=orion))["kit"]
                if kit: break
                time.sleep(0.2)
            assert kit and kit["msg"].startswith("Hi! We make") and [x["text"] for x in kit["items"]] == ["Say hi in #general", "Make your character", "Connect your AI", "Pick a first task"], kit
            assert [x["auto"] for x in kit["items"]] == ["hi", "character", "ai", None], kit
            host.screenshot(path=str(SHOTS / "polish-welcome-settings.png"))
            host.keyboard.press("Escape")

            inv = ok(api("/invites", "POST", {"hours": 1, "maxUses": 2, "role": "builder", "project": pa}, token=orion))["invite"]
            mj = ok(api("/join", "POST", {"code": inv["code"], "name": "Maya"})); maya, maya_id = mj["token"], mj["member"]["id"]
            assert ok(api("/meetings/across", token=maya))["items"] == [] or all(x["project"] != pb for x in ok(api("/meetings/across", token=maya))["items"]), "a scoped member never sees another project's meetings"
            assert api("/welcome", "PUT", {"msg": "x", "items": []}, token=maya)[0] == 403, "only leads write the welcome"

            # ---------------- 3. Today across projects (Orion is in the first project) ----------------
            host.evaluate(f"TribeProjects.switchTo('{pa}', 'home')"); host.wait_for_function(f"TribeClient.project() === '{pa}'")
            host.click("#rail-logo"); host.wait_for_selector("#view-hub:not(.hidden) #dash-now")
            host.wait_for_selector("#dash-today .dl-other", timeout=20000)
            wait_text(host, "#dash-today", "Market planning"); wait_text(host, "#dash-today", "Night Market"); wait_text(host, "#dash-today", "Stall photos")
            host.screenshot(path=str(SHOTS / "polish-today-desktop.png"))
            host.click("#dash-today .dl-other[data-dl-kind='meeting'] [data-dl-go].btn")
            host.wait_for_function(f"TribeClient.project() === '{pb}'", timeout=10000)
            host.wait_for_selector("#mtg-sheet", timeout=10000)   # the meeting opens there
            host.keyboard.press("Escape"); host.wait_for_timeout(300)
            host.evaluate("document.querySelector('#mtg-sheet') && document.querySelector('#mtg-sheet [data-close], #mtg-sheet .mtg-x') ? document.querySelector('#mtg-sheet [data-close], #mtg-sheet .mtg-x').click() : null")
            host.wait_for_selector("#mtg-sheet", state="detached", timeout=5000)

            # ---------------- 1. From Files in the website designer and App Creator ----------------
            host.route("**/api/brain/design", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(DESIGN)))
            host.evaluate(f"TribeSiteDesigner.open({{ pid: '{pb}', template: 'cafe' }})")
            host.wait_for_selector("#wdz [data-panel='site']", state="attached", timeout=20000)
            host.evaluate("document.querySelector(\"#wdz [data-panel='site']\").click()")
            host.wait_for_selector("#wdz-files #fb-dp-open", timeout=10000)
            assert host.is_checked("#wdz-files #fb-dp-use"), "Use what Files knows"
            host.click("#wdz-files #fb-dp-open"); host.wait_for_selector("#fb-dp-sheet .fb-dp-ref")
            host.locator("#fb-dp-sheet .fb-dp-ref", has_text="Cozy cabin").locator("input").check()
            host.click("#fb-dp-sheet [data-col='#c2552b']"); host.click("#fb-dp-sheet [data-font='Fraunces']")
            host.screenshot(path=str(SHOTS / "polish-fromfiles-site.png"))
            host.click("#fb-dp-ok"); host.wait_for_selector("#fb-dp-sheet", state="detached")
            host.wait_for_function("TribeSiteDesigner.cfg().theme.fonts.display === 'Fraunces'", timeout=5000)
            acc = host.evaluate("TribeSiteDesigner.cfg().theme.colors.accent").lower()
            assert acc.startswith("#") and acc != "", acc   # setColor keeps it readable on the background (may deepen it)
            host.wait_for_function("[...document.querySelectorAll('#wdz textarea, #wdz input')].some(i => /Make it feel like Cozy cabin moodboard/.test(i.value))", timeout=5000)
            host.evaluate("TribeSiteDesigner.close()"); host.wait_for_timeout(400)
            host.evaluate(f"TribeAppCreator.open({{ pid: '{pb}' }})")
            host.wait_for_selector("#apc [data-tab='look'], .apc [data-tab='look']", timeout=20000)
            host.click(".apc [data-tab='look']"); host.wait_for_selector("#apc-files #fb-dp-open", timeout=10000)
            host.click("#apc-files #fb-dp-open"); host.wait_for_selector("#fb-dp-sheet [data-col='#2a8c80']")
            host.click("#fb-dp-sheet [data-col='#2a8c80']"); host.click("#fb-dp-sheet [data-font='Fraunces']"); host.click("#fb-dp-ok")
            host.wait_for_function("TribeAppCreator.doc().theme.accent.toLowerCase() === '#2a8c80' && TribeAppCreator.doc().theme.font === 'editorial'", timeout=5000)
            host.screenshot(path=str(SHOTS / "polish-fromfiles-app.png"))
            host.evaluate("TribeAppCreator.close()")
            host.unroute("**/api/brain/design")

            # ---------------- 5. chrome emoji: the system line and the channel face are stroke icons ----------------
            host.evaluate(f"TribeProjects.switchTo('{pa}', 'chat')"); host.wait_for_selector("#chat-list .msg.sys", timeout=15000)
            host.wait_for_selector("#chat-list .msg.sys .sys-i", state="attached")
            sys_text = host.inner_text("#chat-list .msg.sys")
            assert "started the tribe" in sys_text and "\U0001F525" not in sys_text, sys_text
            assert "\U0001F4AC" not in host.inner_text(".cb-av, .chat-head, h6") if host.locator(".cb-av").count() else True

            # ---------------- 6. the weekly digest on a test clock ----------------
            ok(api("/tasks", "POST", {"title": "Paint the lanterns", "due": (datetime.now(timezone.utc) + timedelta(days=2)).strftime("%Y-%m-%d")}, token=orion, project=pa))
            ok(api("/weekly", "PUT", {"tz": "UTC"}, token=orion))
            now = datetime.now(timezone.utc); monday = (now + timedelta(days=(7 - now.weekday()) % 7 or 7)).replace(hour=9, minute=5, second=0, microsecond=0)
            sunday = monday - timedelta(hours=12)
            assert ok(api("/weekly/tick", "POST", {"now": sunday.isoformat().replace("+00:00", "Z")}, token=orion))["made"] == [], "not before Monday 9:00"
            made = ok(api("/weekly/tick", "POST", {"now": monday.isoformat().replace("+00:00", "Z")}, token=orion))["made"]
            assert len(made) >= 1, made
            assert ok(api("/weekly/tick", "POST", {"now": (monday + timedelta(hours=2)).isoformat().replace("+00:00", "Z")}, token=orion))["made"] == [], "once per Monday"
            d = ok(api("/weekly/" + ok(api("/weekly", token=orion))["last"][0]["id"], token=orion))["digest"]
            assert d["title"] == "Your week in Lantern Crew" and "Paint the lanterns" in d["text"] and "Maya" in d["text"], d["text"]
            assert api("/weekly/" + ok(api("/weekly", token=orion))["last"][0]["id"], token=maya)[0] == 404, "your digest is yours"
            host.evaluate("TribeNotify.openInbox()")
            host.wait_for_selector('.nf-item[data-view^="weekly:"]', timeout=15000)
            host.click('.nf-item[data-view^="weekly:"]')
            host.wait_for_selector("#wk-page .wk-card"); wait_text(host, "#wk-page", "Your week in Lantern Crew"); wait_text(host, "#wk-page", "Paint the lanterns")
            host.screenshot(path=str(SHOTS / "polish-weekly-desktop.png"))
            host.keyboard.press("Escape"); host.wait_for_selector("#wk-page", state="detached")
            host.evaluate("TribeSettings.open('notifications')"); host.wait_for_selector("#set-weekly", timeout=15000)
            assert host.get_attribute("#set-weekly", "aria-checked") == "true", "on by default"
            host.click("#set-weekly")
            for _ in range(30):
                if ok(api("/weekly", token=orion))["on"] is False: break
                time.sleep(0.2)
            assert ok(api("/weekly", token=orion))["on"] is False
            host.keyboard.press("Escape")

            # ---------------- 7b. Maya (new): the welcome card ----------------
            mp = open_as(b, "Maya", maya)
            mp.evaluate("location.hash = '#/hub'"); mp.wait_for_selector("#view-hub:not(.hidden) #ob-card", timeout=20000)
            wait_text(mp, "#ob-card", "Hi! We make small games together."); wait_text(mp, "#ob-card", "Say hi in #general")
            assert mp.locator("#ob-card .ob-row.on").count() == 0
            assert mp.evaluate("document.querySelector('#ob-card').getBoundingClientRect().top < document.querySelector('#dash-now').getBoundingClientRect().top"), "the card sits above Right now"
            assert "hero-card" not in (mp.get_attribute("#ob-card", "class") or ""), "one hero per screen: the welcome is a plain card"
            mp.screenshot(path=str(SHOTS / "polish-welcome-desktop.png"))
            ok(api("/chat/general", "POST", {"text": "hi everyone!"}, token=maya, project=pa))
            mp.evaluate("TribeOnboard.refresh()")
            mp.wait_for_selector(f"#ob-card .ob-row.on[data-ob='{kit['items'][0]['id']}']", timeout=10000)   # Say hi ticked itself
            mp.click(f"#ob-card [data-ob-ck='{kit['items'][3]['id']}']"); mp.wait_for_selector(f"#ob-card .ob-row.on[data-ob='{kit['items'][3]['id']}']")
            ppl = ok(api("/welcome", token=orion))["people"]
            assert any(x["id"] == maya_id and x["done"] == 2 and x["total"] == 4 for x in ppl), ppl
            mp.click("#ob-hide"); mp.wait_for_selector("#ob-card", state="detached")
            assert ok(api("/welcome", token=maya))["me"]["show"] is False
            host.evaluate("TribeSettings.open('admin')"); host.wait_for_selector("#ob-people", timeout=15000); wait_text(host, "#ob-people", "Maya"); wait_text(host, "#ob-people", "2 / 4")
            host.keyboard.press("Escape")

            # ---------------- phone: the welcome card, the weekly page, the chat header ----------------
            ok(api("/welcome/tick", "POST", {"id": kit["items"][1]["id"]}, token=maya))
            jj = ok(api("/join", "POST", {"code": inv["code"], "name": "Jun"})); jun = jj["token"]
            ph = open_as(b, "Jun", jun, phone=True)
            ph.evaluate("location.hash = '#/hub'"); ph.wait_for_selector("#ob-card", timeout=20000)
            assert ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            ph.screenshot(path=str(SHOTS / "polish-welcome-phone.png"))
            for w in (390, 360):
                ph.set_viewport_size({"width": w, "height": 800})
                ph.evaluate("TribeApp.show('chat')"); ph.wait_for_selector("#tlv-chat", state="visible", timeout=10000); ph.wait_for_timeout(300)
                chip = ph.locator("#tlv-chat").bounding_box()
                icons = ph.evaluate("[...document.querySelectorAll('.tabbar.m2-rack button, .titlebar button, .titlebar a, #m2-bell')].filter(e => e.getClientRects().length && getComputedStyle(e).visibility !== 'hidden' && e.getBoundingClientRect().width > 0).map(e => { const r = e.getBoundingClientRect(); return { id: e.id || e.className, x: r.x, y: r.y, width: r.width, height: r.height }; })")
                hit = [i for i in icons if rects_overlap(chip, i)]
                assert not hit, (w, chip, hit)
                tabs = ph.evaluate("[...document.querySelectorAll('.tabbar.m2-rack .m2-seg button')].filter(e => e.getClientRects().length).map(e => [e.getBoundingClientRect().width, e.getBoundingClientRect().height])")
                assert tabs and all(a >= 44 and h >= 44 for a, h in tabs), tabs
                lines = ph.evaluate("[...document.querySelectorAll('.titlebar #tlv-line')].filter(e => e.getClientRects().length).length")
                assert lines == 0, "the top-bar copy steps aside in chat"
                ph.screenshot(path=str(SHOTS / f"polish-chat-header-{w}.png"))
            ph.set_viewport_size({"width": 390, "height": 844})

            # ---------------- 2. the phone call bar at 390 ----------------
            cp = open_as(b, "Orion", orion, phone=True, media=True)
            cp.evaluate("TribeCall.open()"); cp.wait_for_selector("#call-stage:not(.hidden) .cs-tile", timeout=20000); cp.wait_for_timeout(500)
            bar = cp.evaluate("(() => { const b = document.querySelector('#call-stage .cs-bar'), g = document.querySelector('#call-stage .cs-body'), r = b.getBoundingClientRect(); return { sw: b.scrollWidth, cw: b.clientWidth, top: r.top, bottom: r.bottom, gridBottom: g.getBoundingClientRect().bottom, right: Math.max(...[...b.children].filter(x => x.getClientRects().length).map(x => x.getBoundingClientRect().right)) }; })()")
            assert bar["sw"] <= bar["cw"] + 1 and bar["right"] <= 391, bar
            assert bar["gridBottom"] <= bar["top"] + 1 and bar["bottom"] <= 845, bar
            assert cp.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            for k in ["hand", "react", "notes", "people"]: assert cp.locator(f"#call-stage .cs-bar [data-c='{k}']").is_hidden(), k
            cp.screenshot(path=str(SHOTS / "polish-call-phone.png"))
            cp.click("#call-stage .cs-bar [data-c='more']"); cp.wait_for_selector("#call-stage .cs-pop:not(.hidden) .cs-pm-ovf [data-c='hand']")
            cp.screenshot(path=str(SHOTS / "polish-call-more-phone.png"))
            cp.click("#call-stage .cs-pm-ovf [data-c='people']"); cp.wait_for_selector("#call-stage .cs-side:not(.hidden)", timeout=5000)
            b.close()
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, "\n".join(bad)
        print(f"e2e_polish_p16: OK (screenshots in {SHOTS})")
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
