"""Chat sensing (docs/CHAT-SENSING.md, app/ui/chatsense.js, server/chatsense.js): one quiet row of suggestion chips
under a chat message, tuned to the reader's role. Host Camp, builders Jo and Maya, guest Gia (phone, 390px).
- "the jump is broken": Jo sees Report a bug, Gia sees only Make a task, Camp (the author) sees nothing.
- the per-channel limit: a second message right away gets no row.
- Report a bug makes a bug. "Maya can you change the colors" shows Request this from Maya to Jo and sends Maya a note.
- "let's finish by Friday": Add to calendar makes the event. Your own date shows Add to calendar; your own plain message shows nothing.
- Not like this hides that chip type next time. Gia's Make a task waits for a lead; Camp's yes makes the task.
- A lead sees Approve and add to main when a request waits, and the tap approves it. AI helpers get no chips.
Usage: python app/test/e2e_chatsense.py   (screenshots: docs/screenshots/chatsense-desktop.png, chatsense-phone.png)
"""
import json, os, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 6377 + int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
BASE = f"http://localhost:{PORT}"
SHOTS = ROOT / "docs" / "screenshots"
errors = []

def api(path, method="GET", body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=30) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")

def ok(r, what=""): assert r[0] == 200, f"{what}: {r}"; return r[1]

def wait(fn, t=10, what=""):
    end = time.time() + t
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception: pass
        time.sleep(0.25)
    raise AssertionError("timed out: " + what)

def named(page, name):
    page.add_init_script("if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: %r}))" % name)

def chat(page):
    page.evaluate("TribeApp.view() !== 'chat' && TribeApp.show('chat')")
    return page

def login(b, name, token, phone=False):
    vp = {"width": 390, "height": 844} if phone else {"width": 1400, "height": 900}
    ctx = b.new_context(viewport=vp, is_mobile=phone, has_touch=phone, device_scale_factor=2 if phone else 1)
    ctx.add_init_script(f"try {{ localStorage.setItem('tribecode.settings.v1', JSON.stringify({{name:'{name}', onboarded:true, theme:'dark', server:{{url:'{BASE}', token:'{token}'}}, checklist:{{setup:true}}, tour:{{done:true}}}})); }} catch (e) {{}}")
    pg = ctx.new_page(); named(pg, name)
    pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    pg.goto(BASE + "/?skipIntro=1", wait_until="domcontentloaded", timeout=90000)
    pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeChatSense && window.TribeApp", timeout=30000)
    chat(pg)
    pg.wait_for_function("window.TribeChatSense.state()", timeout=15000)
    if phone:
        try: pg.click("#ins-later", timeout=1500)
        except Exception: pass
    return pg

def say(token, text):
    return ok(api("/chat/general", "POST", {"text": text}, token=token), "send")["message"] if True else None

def row_labels(pg, mid, t=8):
    sel = f'.chat:not(.hidden) .msg[data-id="{mid}"] .cs-row, #chat-list .msg[data-id="{mid}"] .cs-row'
    pg.wait_for_selector(sel, timeout=t * 1000)
    return pg.eval_on_selector(sel, "r => [...r.querySelectorAll('.cs-chip')].map(b => b.innerText.trim())")

def no_row(pg, mid, ms=1800):
    pg.wait_for_timeout(ms)
    return pg.evaluate("id => !document.querySelector(`.msg[data-id='${id}'] .cs-row`)", mid)

def tap(pg, mid, label):
    pg.locator(f'.msg[data-id="{mid}"] .cs-row .cs-chip', has_text=label).first.click()
    pg.wait_for_selector(f'.msg[data-id="{mid}"] .cs-row.is-done', timeout=8000)
    return pg.inner_text(f'.msg[data-id="{mid}"] .cs-row .cs-done')

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-chatsense-", dir="/tmp"))
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        wait(lambda: api("/health")[0] == 200, 30, "server")
        camp = ok(api("/bootstrap", "POST", {"name": "Camp"}))["token"]
        def join(name, **kw):
            inv = ok(api("/invites", "POST", kw, token=camp))["invite"]
            j = ok(api("/join", "POST", {"code": inv["code"], "name": name})); return j["token"], j["member"]["id"]
        jo, joid = join("Jo"); maya, mayaid = join("Maya"); gia, giaid = join("Gia", guest=True)

        # --- API: tiers, the default group, AI helpers never get chips
        assert ok(api("/chatsense", token=camp))["tier"] == "lead"
        sj = ok(api("/chatsense", token=jo)); assert sj["tier"] == "builder" and sj["group"] == "friends", sj
        assert ok(api("/chatsense", token=gia))["tier"] == "guest"
        ag = ok(api("/agents", "POST", {}, token=maya)); agt = ag["token"]
        assert api("/chatsense/act", "POST", {"chip": "task", "channel": "general", "msgId": "x"}, token=agt)[0] == 403, "AI helpers get no chips"

        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            pj = login(b, "Jo", jo)
            pg = login(b, "Gia", gia, phone=True)
            pc = login(b, "Camp", camp)

            # 1. a bug: builder vs guest vs author
            m1 = say(camp, "the jump is broken")
            lj = row_labels(pj, m1["id"]); assert "Report a bug" in lj and len(lj) <= 2, lj
            lg = row_labels(pg, m1["id"]); assert lg == ["Make a task"], lg
            assert no_row(pc, m1["id"]), "the author's plain message shows no chips"

            # 2. quiet: a second message in the same channel right away gets no row
            m2 = say(camp, "can someone fix the menu?")
            assert no_row(pj, m2["id"], 1500), "the per-channel limit holds"
            for x in (pj, pg, pc): x.evaluate("TribeChatSense.tune({ gap: 0, max: 99 })")

            # 3. Report a bug makes a bug
            got = tap(pj, m1["id"], "Report a bug"); assert "Bug reported" in got, got
            bugs = ok(api("/bugs", token=camp)); bl = bugs.get("bugs", bugs if isinstance(bugs, list) else [])
            assert any("jump is broken" in (x.get("title") or "").lower() for x in bl), bl

            # 4. a request to a named person
            m3 = say(camp, "Maya can you change the colors")
            lj = row_labels(pj, m3["id"]); assert "Request this from Maya" in lj, lj
            got = tap(pj, m3["id"], "Request this from Maya"); assert "Maya" in got, got
            ts = ok(api("/tasks", token=camp))["tasks"]; t = [x for x in ts if x["title"] == "Change the colors"]
            assert t and t[0].get("requestedOf") == mayaid, t
            inbox = ok(api("/notify/inbox", token=maya))["items"]; assert any(i["type"] in ("task-request", "task-assigned") for i in inbox), inbox   # feat/board: asked through server/requests.js (a task she accepts)

            # 5. a date: Add to calendar makes the event
            m4 = say(camp, "let's finish by Friday")
            lj = row_labels(pj, m4["id"]); assert "Add to calendar" in lj, lj
            got = tap(pj, m4["id"], "Add to calendar"); assert "calendar" in got.lower(), got
            import datetime as _d; _n = _d.datetime.now(_d.timezone.utc)
            ev = ok(api(f"/calendar?from={(_n - _d.timedelta(days=2)).strftime('%Y-%m-%dT00:00:00Z')}&to={(_n + _d.timedelta(days=30)).strftime('%Y-%m-%dT00:00:00Z')}", token=camp))
            assert any(e["title"] == "Finish" for e in ev["events"]), ev["events"]

            # 6. your own message: a plain one shows nothing, a date you wrote shows Add to calendar
            m5 = say(jo, "the menu is broken again")
            assert no_row(pj, m5["id"]), "no chips on your own plain message"
            m6 = say(jo, "let's playtest on Saturday at 7pm")
            assert row_labels(pj, m6["id"])[0] == "Add to calendar"

            # 7. Not like this hides that chip type next time
            m7 = say(camp, "the save button throws an error")
            row_labels(pj, m7["id"])
            pj.click(f'.msg[data-id="{m7["id"]}"] .cs-row .cs-more')
            pj.locator(f'.msg[data-id="{m7["id"]}"] .cs-menu button', has_text="Not like this: Report a bug").click()
            pj.wait_for_function("id => !document.querySelector(`.msg[data-id='${id}'] .cs-row`)", arg=m7["id"], timeout=4000)
            wait(lambda: "bug" in ok(api("/chatsense", token=jo))["prefs"]["off"], 6, "off saved")
            m8 = say(camp, "the login is broken on my laptop")
            lj = row_labels(pj, m8["id"]); assert "Report a bug" not in lj and lj, lj
            # the guest still sees only Make a task; it waits for a lead
            lg = row_labels(pg, m8["id"]); assert lg == ["Make a task"], lg
            pg.wait_for_timeout(300)
            if take():
                pg.screenshot(path=str(SHOTS / "chatsense-phone.png"))
            got = tap(pg, m8["id"], "Make a task"); assert "lead" in got.lower(), got
            ap = [a for a in ok(api("/approvals", token=camp))["approvals"] if a["kind"] == "chat-task" and a["status"] == "pending"]
            assert ap, "a lead confirms the guest's task"
            ok(api(f"/approvals/{ap[0]['id']}/approve", "POST", {}, token=camp), "approve")
            wait(lambda: any(x["title"] == "The login is broken on my laptop" for x in ok(api("/tasks", token=camp))["tasks"]), 6, "task made after the OK")

            # 8. a lead approves a waiting request from chat
            ok(api("/approvals", "POST", {"title": "Add the new colors to main", "risk": "high"}, token=maya), "request")
            pc.wait_for_function("(TribeChatSense.state().waiting || []).length > 0", timeout=8000)
            m9 = say(maya, "looks good, put it in")
            lc = row_labels(pc, m9["id"]); assert lc == ["Approve and add to main"], lc
            assert no_row(pj, m9["id"], 600), "builders never get Approve"
            if take():
                pc.wait_for_timeout(250); pc.screenshot(path=str(SHOTS / "chatsense-desktop.png"))
            got = tap(pc, m9["id"], "Approve and add to main"); assert "Approved" in got, got

            # 9. keyboard reachable, phone tap targets
            m10 = say(camp, "can someone add a jump sound?")
            row_labels(pg, m10["id"])
            h = pg.eval_on_selector(f'.msg[data-id="{m10["id"]}"] .cs-chip', "b => b.getBoundingClientRect().height")
            assert h >= 36, f"phone tap target {h}"
            sw = pg.evaluate("[document.documentElement.scrollWidth, innerWidth]"); assert sw[0] <= sw[1] + 1, f"no sideways scroll {sw}"
            lj = row_labels(pj, m10["id"])
            # one dispatcher, and each chip carries its intent kind (a later "Save to board" chip registers here)
            assert pj.eval_on_selector(f'.msg[data-id="{m10["id"]}"] .cs-chip', "b => b.dataset.csKind") == "task"
            r = pj.evaluate("async id => { TribeChatSense.register('board-test', { run: async m => ({ say: 'saved ' + m.intent }) }); return (await TribeChatSense.act('board-test', { id, channel: 'general', intent: 'task' })).say }", m10["id"])
            assert r == "saved task", r
            pj.focus(f'.msg[data-id="{m10["id"]}"] .cs-chip'); pj.keyboard.press("Enter")
            pj.wait_for_selector(f'.msg[data-id="{m10["id"]}"] .cs-row.is-done', timeout=8000)

            # 10. Turn off chat suggestions (your own switch)
            ok(api("/chatsense/prefs", "PUT", {"muted": True}, token=jo)); pj.evaluate("TribeChatSense.refresh()"); pj.wait_for_timeout(400)
            m11 = say(camp, "the map is broken")
            assert no_row(pj, m11["id"]), "muted: nothing"
            b.close()
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print("e2e_chatsense: OK")
    finally:
        srv.terminate()

def take(): return True

if __name__ == "__main__":
    main()
