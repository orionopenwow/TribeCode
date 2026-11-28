"""Send later, Remind me and slash commands (p16: app/ui/sched.js + server/sched.js).

The test clock: TRIBE_SCHED_TICK_MS is long, so nothing goes out by itself; POST /api/debug/sched-tick { now } runs one
pass "at" a chosen time (TRIBE_TEST=1 only).
  1. "+" > Send later > Tomorrow 9:00 schedules the words in the box; "1 scheduled" sits above the box.
  2. The list: edit the words, cancel one. 3. The sender closes the app; at the time the tribe posts it as them.
  4. A private DM scheduled from the box is locked on the device: the tribe stores only ciphertext and posts it sealed;
     the friend's device opens it. 5. Remind me (message menu) -> at the time an inbox item that opens the message;
     "/remind me to ..." and "/remind @Maya ..." (she gets it from Orion). 6. The slash list: arrows, Tab, Enter;
     /task with @person and a day; /poll opens the poll; an unknown command offers "send as text"; /shrug; /away, /back.
  7. Phone (390x844): the slash list above the box, hold the send arrow for Send later, the chip.
Usage: python app/test/e2e_sched_slash.py
"""
import json, os, shutil, subprocess, sys, tempfile, time, urllib.request, urllib.error
from datetime import datetime, timedelta
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 4991 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or tempfile.mkdtemp(prefix="sched-shots-", dir="/tmp")); SHOTS.mkdir(parents=True, exist_ok=True)
errors = []


def api(path, method="GET", body=None, token=None):
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=20) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def ok(r, what=""):
    assert r[0] == 200, f"{what}: {r}"
    return r[1]


def open_as(b, name, token, phone=False):
    ctx = b.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1360, "height": 860}, is_mobile=phone, has_touch=phone)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    page.on("dialog", lambda d: d.accept())
    settings = {"onboarded": True, "name": name, "server": {"url": BASE, "token": token}, "tour": {"done": True}, "checklist": {"setup": True, "tour": True}}
    page.add_init_script(f"localStorage.setItem('tribecode.settings.v1', {json.dumps(json.dumps(settings))})")
    page.add_init_script("window.__toasts=[];document.addEventListener('DOMContentLoaded',()=>{const t=window.TribeApp&&TribeApp.toast;})")
    page.goto(BASE + "/?skipIntro=1")
    page.wait_for_function("window.TribeClient && TribeClient.connected() && TribeClient.state().me && window.TribeSched && window.TribeApp", timeout=25000)
    ins = page.locator("#ins-later")
    if ins.count() and ins.is_visible(): ins.click()
    page.evaluate("""() => { const t = TribeApp.toast; TribeApp.toast = (m, k) => { (window.__toasts = window.__toasts || []).push(String(m)); return t(m, k); }; }""")
    page.evaluate("TribeApp.show('chat')")
    page.wait_for_selector("#chat-input", state="visible", timeout=10000)
    return page


def shot(page, name):
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / f"sched-{name}.png"))


def tick(token, when):
    return ok(api("/debug/sched-tick", "POST", {"now": int(when.timestamp() * 1000)}, token), "tick")["fired"]


def type_box(page, text):
    page.click("#chat-input"); page.fill("#chat-input", ""); page.type("#chat-input", text, delay=8)


def msgs(ch, token, n=60): return ok(api(f"/chat/{ch}?limit={n}", token=token))["messages"]


def main():
    tmp = tempfile.mkdtemp(prefix="tribe-sched-")
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", tmp, "--name", "Sched Crew", "--ollama", "http://localhost:9"],
                           stdout=subprocess.DEVNULL, env={**os.environ, "TRIBE_TEST": "1", "TRIBE_SCHED_TICK_MS": "3600000", "TRIBE_NO_DOWNLOAD": "1"})
    try:
        for _ in range(150):
            try:
                if api("/health")[0] == 200: break
            except Exception: time.sleep(0.1)
        hj = ok(api("/bootstrap", "POST", {"name": "Orion"})); host, orion_id = hj["token"], hj["member"]["id"]
        code = ok(api("/invites", "POST", {"maxUses": 4}, token=host))["invite"]["code"]
        mj = ok(api("/join", "POST", {"code": code, "name": "Maya"})); maya, maya_id = mj["token"], mj["member"]["id"]
        jj = ok(api("/join", "POST", {"code": code, "name": "Jay"})); jay, jay_id = jj["token"], jj["member"]["id"]
        dm = "dm-" + "-".join(sorted([orion_id, maya_id]))

        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            o = open_as(b, "Orion", host)

            # ---- 1. "+" > Send later > Tomorrow 9:00 ----
            type_box(o, "Playtest at 7, bring snacks")
            o.click(".cx-plus"); o.wait_for_selector(".pl-item[data-pl='later']")
            o.click(".pl-item[data-pl='later']")
            o.wait_for_selector("#sch-pop [data-pick='tom']")
            assert o.locator("#sch-pop [data-pick]").count() == 4, "three quick picks + pick a day and time"
            shot(o, "desktop-picker")
            o.click("#sch-pop [data-pick='tom']")
            o.wait_for_function("document.querySelector('#sch-chip') && !document.querySelector('#sch-chip').classList.contains('hidden')", timeout=8000)
            assert o.input_value("#chat-input") == "", "the box is cleared"
            assert "1 scheduled" in o.inner_text("#sch-chip")
            items = ok(api("/sched?ch=general", token=host))["items"]
            assert len(items) == 1 and items[0]["text"] == "Playtest at 7, bring snacks", items
            at = datetime.fromisoformat(items[0]["at"].replace("Z", "+00:00")).astimezone()
            assert at.hour == 9 and at.minute == 0 and at.date() == (datetime.now() + timedelta(days=1)).date(), at
            assert not any(m["text"] == "Playtest at 7, bring snacks" for m in msgs("general", host)), "not sent yet"

            # ---- 2. the list: a second one, edit, cancel ----
            ok(api("/sched", "POST", {"ch": "general", "at": (datetime.now() + timedelta(hours=5)).astimezone().isoformat(), "text": "Second thought"}, host))
            o.evaluate("TribeSched.reload()")
            o.wait_for_function("document.querySelector('#sch-chip').textContent.includes('2 scheduled')", timeout=5000)
            o.click("#sch-chip"); o.wait_for_selector("#sch-pop .sch-row")
            assert o.locator("#sch-pop .sch-row").count() == 2
            shot(o, "desktop-list")
            o.locator("#sch-pop .sch-row").nth(0).locator("[data-a='edit']").click()
            o.fill("#sch-pop .sch-edit textarea", "Playtest at 7, bring snacks and the gamepad")
            o.click("#sch-pop .sch-edit [type='submit']")
            o.wait_for_function("[...document.querySelectorAll('#sch-pop .sch-text')].some(x => x.textContent.includes('gamepad'))", timeout=6000)
            o.locator("#sch-pop .sch-row").nth(1).locator("[data-a='cancel']").click()
            o.wait_for_function("document.querySelectorAll('#sch-pop .sch-row').length === 1", timeout=6000)
            items = ok(api("/sched?ch=general", token=host))["items"]
            assert len(items) == 1 and items[0]["text"].endswith("gamepad"), items
            o.keyboard.press("Escape")
            # someone else can't touch it
            assert api(f"/sched/{items[0]['id']}", "DELETE", None, maya)[0] == 404

            # ---- 3. Orion goes offline; at the time the tribe sends it as Orion ----
            o.context.close()
            assert tick(maya, datetime.now() + timedelta(hours=1)) == 0, "nothing due yet"
            assert tick(maya, at + timedelta(minutes=1)) == 1
            sent = [m for m in msgs("general", maya) if m["text"].endswith("gamepad")]
            assert len(sent) == 1 and sent[0]["by"] == orion_id, sent
            assert ok(api("/sched?ch=general", token=host))["items"] == []

            # ---- 4. a private DM scheduled: only ciphertext at the tribe ----
            o = open_as(b, "Orion", host); m = open_as(b, "Maya", maya)
            for pg in (o, m): assert pg.evaluate("TribeE2E.publish()"), "device key"
            o.evaluate("id => TribeDM.open(id)", maya_id)
            o.wait_for_function("TribeDM.current() && TribeDM.current().startsWith('dm-')", timeout=8000)
            type_box(o, "secret-sched 77")
            o.click(".cx-plus"); o.click(".pl-item[data-pl='later']")
            o.click("#sch-pop [data-pick='custom']")
            when = (datetime.now() + timedelta(days=2)).replace(hour=18, minute=30, second=0, microsecond=0)
            o.fill("#sch-dt", when.strftime("%Y-%m-%dT%H:%M"))
            o.click("#sch-go")
            o.wait_for_function("document.querySelector('#sch-chip').textContent.includes('1 scheduled')", timeout=8000)
            it = ok(api(f"/sched?ch={dm}", token=host))["items"]
            assert len(it) == 1 and it[0]["text"] == "" and it[0]["enc"]["ct"], it
            hits = [str(f) for f in Path(tmp).rglob("*") if f.is_file() and b"secret-sched" in f.read_bytes()]
            assert not hits, ("the words are not stored at the tribe", hits)
            o.click("#sch-chip"); o.wait_for_function("[...document.querySelectorAll('#sch-pop .sch-text')].some(x => x.textContent.includes('secret-sched 77'))", timeout=8000)
            assert o.locator("#sch-pop .sch-lock").count() == 1, "marked private"
            shot(o, "desktop-private")
            o.keyboard.press("Escape")
            assert tick(maya, when + timedelta(minutes=2)) == 1
            dmm = [x for x in msgs(dm, maya) if x.get("enc")]
            assert len(dmm) == 1 and dmm[0]["by"] == orion_id and dmm[0]["text"] == "", dmm
            m.evaluate("id => TribeDM.open(id)", orion_id)
            m.wait_for_function("[...document.querySelectorAll('#dm-list .msg')].some(x => x.textContent.includes('secret-sched 77'))", timeout=10000)

            # ---- 5. remind me ----
            m.evaluate("TribeDM.back()"); m.wait_for_timeout(400)
            target = sent[0]["id"]
            sel = f".chat:not(.hidden) .msg[data-id='{target}']"
            m.wait_for_selector(sel, timeout=8000)
            m.hover(sel); m.click(sel + " .msg-more")
            m.wait_for_selector("#msg-menu [data-act='sch-remind']")
            m.click("#msg-menu [data-act='sch-remind']")
            m.wait_for_selector("#sch-pop [data-pick='m20']")
            assert m.locator("#sch-pop [data-pick]").count() == 5
            shot(m, "desktop-remind")
            m.click("#sch-pop [data-pick='m20']")
            m.wait_for_function("window.__toasts.some(t => t.includes('remind you'))", timeout=6000)
            rem = ok(api("/sched", token=maya))["reminders"]
            assert len(rem) == 1 and rem[0]["msg"]["id"] == target, rem
            tick(maya, datetime.now() + timedelta(minutes=21))
            inbox = ok(api("/notify/inbox", token=maya))["items"]
            ri = [x for x in inbox if x["type"] == "reminder" and str(x.get("view", "")).startswith("msg:") and str(x.get("view", "")).endswith(":" + target)]
            assert ri and "gamepad" in ri[0]["body"], inbox[:3]
            m.evaluate("v => TribeSched.openMsg(v.split(':')[1], v.split(':').slice(2).join(':'))", ri[0]["view"])
            m.wait_for_selector(sel + ".flash", timeout=6000)
            # "/remind me ..." from the box, and "/remind @Maya ..." from Orion (she gets it from him)
            o.evaluate("TribeDM.back()")
            m.evaluate("window.__toasts = []")
            type_box(m, "/remind me to stretch in 20 min"); m.keyboard.press("Enter")
            m.wait_for_function("window.__toasts.some(t => t.includes('remind you'))", timeout=6000)
            type_box(o, "/remind @Maya to send the tiles tomorrow"); o.keyboard.press("Enter")
            o.wait_for_function("window.__toasts.some(t => t.includes('Maya gets a reminder'))", timeout=6000)
            rem = ok(api("/sched", token=maya))["reminders"]
            assert any(r["by"] == orion_id and r["for"] == maya_id and r["text"] == "" for r in rem), ("hers, words hidden until then", rem)
            assert any(r["by"] == maya_id and r["text"] == "stretch" for r in rem), rem
            tick(maya, datetime.now() + timedelta(days=1, hours=3))
            inbox = ok(api("/notify/inbox", token=maya))["items"]
            assert any(x["title"] == "Reminder from Orion" and "send the tiles" in x["body"] for x in inbox), [(x["title"], x["body"]) for x in inbox[:5]]
            assert any(x["title"] == "Reminder" and x["body"] == "stretch" for x in inbox)
            assert all(x["kind"] != "remind" for x in ok(api("/sched", token=maya))["reminders"]) or ok(api("/sched", token=maya))["reminders"] == []

            # ---- 6. the slash list ----
            o.click("#chat-input"); o.fill("#chat-input", ""); o.type("#chat-input", "/")
            o.wait_for_selector("#sch-slash:not(.hidden) .sch-opt")
            assert o.locator("#sch-slash .sch-opt").count() == 10
            o.keyboard.press("ArrowDown"); o.keyboard.press("ArrowDown")
            assert o.locator("#sch-slash .sch-opt.on b").inner_text() == "/task"
            assert o.get_attribute("#chat-input", "aria-activedescendant") == "sch-o-task"
            shot(o, "desktop-slash")
            o.keyboard.press("ArrowUp"); assert o.locator("#sch-slash .sch-opt.on b").inner_text() == "/poll"
            o.type("#chat-input", "ta"); assert o.locator("#sch-slash .sch-opt").count() == 1
            o.keyboard.press("Tab"); assert o.input_value("#chat-input") == "/task "
            assert o.locator("#sch-slash.hidden").count() == 1
            o.type("#chat-input", "Draw tiles @Maya friday"); o.keyboard.press("Enter")
            o.wait_for_function("window.__toasts.some(t => t.includes('Task added'))", timeout=6000)
            tasks = [t for t in ok(api("/tasks", token=host))["tasks"] if t["title"] == "Draw tiles"]
            assert len(tasks) == 1 and tasks[0]["assignee"] == maya_id, tasks
            now = datetime.now(); fri = now + timedelta(days=(4 - now.weekday()) % 7 or 7)
            assert tasks[0]["due"] == fri.strftime("%Y-%m-%d"), (tasks[0]["due"], fri)
            assert not any(x["text"].startswith("/task") for x in msgs("general", host)), "the command is not posted"
            # /poll opens the poll composer
            type_box(o, "/poll Best boss?"); o.keyboard.press("Enter")
            o.wait_for_selector("#vt-sheet", timeout=6000)
            assert o.input_value("#vt-q") == "Best boss?"
            o.keyboard.press("Escape"); o.evaluate("document.querySelectorAll('.vt-layer').forEach(x => x.remove())")
            # Escape closes the list; Enter on an exact no-argument command runs it
            type_box(o, "/sh"); o.wait_for_selector("#sch-slash:not(.hidden)"); o.keyboard.press("Escape")
            assert o.locator("#sch-slash.hidden").count() == 1
            type_box(o, "/xyz hello there"); o.keyboard.press("Enter")
            o.wait_for_selector("#sch-unknown:not(.hidden)")
            assert "No command /xyz" in o.inner_text("#sch-unknown")
            shot(o, "desktop-unknown")
            o.click("#sch-astext")
            o.wait_for_function("[...document.querySelectorAll('#chat-list .msg')].some(x => x.textContent.includes('/xyz hello there'))", timeout=6000)
            type_box(o, "/shrug ok"); o.keyboard.press("Enter")
            o.wait_for_function("[...document.querySelectorAll('#chat-list .msg')].some(x => x.textContent.includes('ok ¯\\\\_(ツ)_/¯'))", timeout=6000)
            type_box(o, "/me waves"); o.keyboard.press("Enter")
            o.wait_for_function("[...document.querySelectorAll('#chat-list .msg em')].some(x => x.textContent.includes('Orion waves'))", timeout=6000)
            type_box(o, "/away lunch"); o.keyboard.press("Enter")
            o.wait_for_function("window.__toasts.some(t => t.includes('You are away'))", timeout=6000)
            prof = ok(api("/profile", token=host)); pj = json.dumps(prof)
            assert "lunch" in pj and "idle" in pj, pj[:400]
            type_box(o, "/back"); o.keyboard.press("Enter")
            o.wait_for_function("window.__toasts.some(t => t.includes('Welcome back'))", timeout=6000)
            assert "lunch" not in json.dumps(ok(api("/profile", token=host)))
            # /vote still goes to the tribe as typed
            type_box(o, "/vote Pizza or tacos? | Pizza | Tacos"); o.keyboard.press("Enter")
            o.wait_for_function("[...document.querySelectorAll('#chat-list .msg')].some(x => x.textContent.includes('Pizza or tacos'))", timeout=6000)

            # ---- 7. phone ----
            j = open_as(b, "Jay", jay, phone=True)
            j.wait_for_selector("#m2-send", state="attached", timeout=8000)
            j.click("#chat-input"); j.type("#chat-input", "/")
            j.wait_for_selector("#sch-slash:not(.hidden) .sch-opt")
            bx, cb = j.locator("#sch-slash").bounding_box(), j.locator("#composer-mount").bounding_box()
            assert bx["y"] + bx["height"] <= cb["y"] + 1, ("the list sits above the box", bx, cb)
            assert bx["x"] >= 0 and bx["x"] + bx["width"] <= 390, bx
            assert j.evaluate("document.documentElement.scrollWidth") <= 390, "no sideways scroll"
            shot(j, "phone-slash")
            j.fill("#chat-input", ""); j.type("#chat-input", "Ping me when you're up")
            j.wait_for_selector("#m2-send", state="visible")
            sb = j.locator("#m2-send").bounding_box()
            j.dispatch_event("#m2-send", "touchstart"); j.wait_for_timeout(700); j.dispatch_event("#m2-send", "touchend")
            j.wait_for_selector("#sch-pop.sheet [data-pick='h1']", timeout=5000)
            shot(j, "phone-sendlater")
            assert j.input_value("#chat-input") == "Ping me when you're up", "holding did not send it"
            j.click("#sch-pop [data-pick='h1']")
            j.wait_for_function("document.querySelector('#sch-chip') && document.querySelector('#sch-chip').textContent.includes('1 scheduled')", timeout=8000)
            shot(j, "phone-chip")
            j.click("#sch-chip"); j.wait_for_selector("#sch-pop.sheet .sch-row")
            pb = j.locator("#sch-pop").bounding_box(); assert pb["width"] <= 390 and pb["x"] >= 0, pb
            shot(j, "phone-list")
            assert not any(x["text"] == "Ping me when you're up" for x in msgs("general", jay)), "not sent yet"

            assert not errors, errors
            b.close()
        print("e2e_sched_slash: ok")
    finally:
        srv.terminate()
        try: srv.wait(timeout=5)
        except Exception: srv.kill()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
