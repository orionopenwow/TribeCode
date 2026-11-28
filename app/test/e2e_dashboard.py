"""Your dashboard (p15: app/ui/digest.js, app/ui/dashboard.js, homehub.js, the flame).

A host (Camp) with two projects and a friend (Maya). Maya asks Camp for an OK, a meeting starts in 9 minutes, Maya
@mentions Camp, and a task assigned to Camp is overdue. Then on Camp's dashboard:
  - "Right now" ranks them: approval, meeting, mention first (the overdue task is "1 more" and sits in Today), each with
    its one action; TribeDigest.facts() gives the same order (Flint's greeting reuses it).
  - Approve approves it on the server; Join calls the meeting's join; Open on the mention opens that chat; the task's
    Open in Today opens the task board. With everything handled: "You're all caught up" and one suggestion.
  - The flame (#rail-logo) says "Your dashboard" (aria + the hover label), shows a badge while something is urgent,
    and opens the dashboard from a project view. A one-time coach mark, never over an intro.
  - Maya (friend) sees the meeting in her Right now and Camp under Friends with Message.
  - 390px: Right now comes first, no sideways scroll; in a project the rack's flame opens the dashboard, badge shown.
Usage: python app/test/e2e_dashboard.py [--shots DIR]"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 5660 + int(os.environ.get("TRIBE_PORT_OFFSET", "0")); BASE = f"http://localhost:{PORT}"
SHOTS = Path(sys.argv[sys.argv.index('--shots') + 1]) if '--shots' in sys.argv else None
errors = []
def shot(pg, name, full=False):
    if not SHOTS: return
    SHOTS.mkdir(parents=True, exist_ok=True); vp = pg.viewport_size
    if full:   # the page scrolls inside the window: grow the window to the dashboard's height for one picture
        h = pg.evaluate("(() => { const v = document.querySelector('#view-hub'); return v ? v.scrollHeight + 120 : innerHeight; })()")
        pg.set_viewport_size({"width": vp["width"], "height": min(4000, max(vp["height"], h))}); pg.wait_for_timeout(400)
    pg.screenshot(path=str(SHOTS / (f'dash2-{name[2:]}.png' if name.startswith('2-') else f'dash-{name}.png')))
    if full: pg.set_viewport_size(vp); pg.wait_for_timeout(200)

def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {}), **({"X-Project": project} if project else {})}
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=5) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
def ok(r, what=""):
    assert r[0] == 200, (what, r); return r[1]

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-dash-", dir="/tmp"))
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "a"), stderr=subprocess.STDOUT, env=env)
    for _ in range(80):
        try: urllib.request.urlopen(BASE + "/api/health", timeout=1); break
        except Exception: time.sleep(0.25)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            ctx = b.new_context(viewport={"width": 1440, "height": 900})
            ctx.add_init_script("if(!localStorage.getItem('tribecode.settings.v1'))localStorage.setItem('tribecode.settings.v1',JSON.stringify({name:'Camp',onboarded:true,tour:{done:true}}))")
            host = ctx.new_page(); host.on("pageerror", lambda e: errors.append(str(e)))
            host.goto(BASE + "/?skipIntro=1"); host.wait_for_function("window.TribeClient && TribeClient.connected() && TribeClient.state().me && TribeClient.state().me.id && window.TribeDigest && window.TribeDashboard", timeout=20000)
            htok = host.evaluate("TribeStore.get().server.token"); hid = host.evaluate("TribeClient.state().me.id")
            main_pid = host.evaluate("TribeClient.project()")
            ga = ok(api("/projects", "POST", {"name": "Garden"}, htok))["project"]["id"]
            ok(api("/projects", "POST", {"name": "Arcade"}, htok))
            code = ok(api("/invites", "POST", {"maxUses": 5}, htok))["invite"]["code"]
            maya = ok(api("/join", "POST", {"code": code, "name": "Maya"})); mtok, mid = maya["token"], maya["member"]["id"]
            for pid in (main_pid, ga): api(f"/projects/{pid}/members", "POST", {"member": mid, "role": "builder"}, htok)

            # the four things that need Camp
            ap = ok(api("/approvals", "POST", {"title": "Publish the bakery website", "risk": "medium", "to": [hid]}, mtok, main_pid))["approval"]
            start = (datetime.now(timezone.utc) + timedelta(minutes=9)).isoformat()
            mt = ok(api("/meetings", "POST", {"title": "Design review", "start": start, "duration": 30, "scope": "project"}, htok, main_pid))["meeting"]
            ok(api("/chat/general", "POST", {"text": "@Camp can you check the menu page?"}, mtok, ga))
            task = ok(api("/tasks", "POST", {"title": "Write the about page", "assignee": hid}, htok, main_pid))["task"]
            yday = (datetime.now() - timedelta(days=2)).strftime("%Y-%m-%d")
            ok(api(f"/tasks/{task['id']}", "PATCH", {"due": yday, "status": "doing"}, htok, main_pid))

            host.evaluate("TribeProjects.refresh()"); host.evaluate("TribeApp.show('hub')")
            host.wait_for_selector("#dash-now", timeout=15000)
            host.evaluate("TribeMeetings.load(); TribeDigest.refresh(true)")
            host.wait_for_function("TribeDigest.facts().filter(f => ['approval','meeting','mention','task'].includes(f.kind)).length >= 4", timeout=15000)
            kinds = host.evaluate("TribeDigest.facts().map(f => f.kind)")
            want = [k for k in kinds if k in ("approval", "meeting", "mention", "task")]
            assert want[:4] == ["approval", "meeting", "mention", "task"], kinds
            assert host.evaluate("TribeDigest.top().kind") == "approval"
            host.wait_for_function("document.querySelectorAll('#dash-now .dn-item').length === 3", timeout=8000)
            dom = host.evaluate("[...document.querySelectorAll('#dash-now .dn-item')].map(li => li.className.match(/k-(\\w+)/)[1])")
            assert dom == ["approval", "meeting", "mention"], dom
            assert "more waiting" in host.inner_text("#dash-now"), host.inner_text("#dash-now")
            assert "Publish the bakery website" in host.inner_text("#dash-now") and "Design review" in host.inner_text("#dash-now")
            host.wait_for_selector("#dash-today .dl-row.k-task", timeout=8000)
            assert "Design review" in host.inner_text("#dash-today"), "today shows the meeting"
            # sections in order: Right now, Today, Messages, Your projects
            ys = host.evaluate("['#dash-now', '#dash-today', '#hh-msgs', '#hh-prev'].map(s => { const e = document.querySelector(s); return e ? Math.round(e.getBoundingClientRect().top + scrollY) : -1; })")
            assert -1 not in ys and ys == sorted(ys), ys
            # messages: the mention first
            host.wait_for_selector("#hh-msgs .hh-row", timeout=8000)
            assert "check the menu page" in host.inner_text("#hh-msgs .hh-row >> nth=0"), host.inner_text("#hh-msgs")
            print("ok  Right now ranks approval > meeting > mention, the overdue task is in Today; same order in TribeDigest.facts()")

            # the flame: label, badge
            assert host.get_attribute("#rail-logo", "aria-label") == "Your dashboard"
            host.wait_for_function("(() => { const b = document.querySelector('#rail-logo .dash-bd'); return b && !b.hidden && +b.textContent >= 3; })()", timeout=8000)
            assert "Your dashboard" in host.evaluate("document.querySelector('.hub-id .hid-eb').textContent") and host.locator(".hub-id .hid-eb svg").count() == 1, "the eyebrow says Your dashboard, with the flame"
            host.hover("#rail-logo"); host.wait_for_timeout(300)
            assert host.evaluate("getComputedStyle(document.querySelector('#dash-tip')).opacity") == "1" and "Your dashboard" in host.inner_text("#dash-tip")
            shot(host, "flame-hover")
            host.mouse.move(700, 500); host.wait_for_timeout(250)
            # p15 follow-up: nothing below repeats what's above; the right panel doesn't repeat Right now; no emoji in chrome
            for gone in ["#hub-flint-slot", "#hub-notes", "#hub-stream", "#hub-note-new"]: assert host.locator(f"#view-hub {gone}").count() == 0, f"{gone} is not on the dashboard"
            host.wait_for_function("!!document.querySelector('#home-ai-cards')", timeout=8000); host.wait_for_timeout(600)
            ins = host.inner_text("#home-ai-cards")
            for dup in ["Publish the bakery website", "Write the about page", "check the menu page"]: assert dup not in ins, f"insights repeat Right now: {dup}"
            assert host.locator("#home-ai-cards > .ai-card").count() <= 3, "three insights at most, the rest behind More"
            fc = host.evaluate("(document.querySelector('#room-focus') || {}).innerText || ''")
            assert not any(e in fc for e in "🎯🤖📤🗳🚀✅⚡"), fc
            shot(host, "desktop-busy", full=True)
            shot(host, "2-desktop-busy", full=True)
            print("ok  the flame says Your dashboard (aria + hover label) and shows a badge with the urgent count")

            # actions: Approve
            host.click("#dash-now .dn-item.k-approval [data-dn-go]")
            for _ in range(40):
                a = [x for x in ok(api("/approvals", token=htok))["approvals"] if x["id"] == ap["id"]][0]
                if a["status"] == "approved": break
                time.sleep(0.25)
            else: raise AssertionError("Approve did not approve")
            host.wait_for_function("!TribeDigest.facts().some(f => f.kind === 'approval')", timeout=8000)
            # Join
            host.evaluate("window.__joined = null; TribeMeetings.join = id => { window.__joined = id; }")
            host.wait_for_selector("#dash-now .dn-item.k-meeting [data-dn-go]", timeout=8000)
            host.click("#dash-now .dn-item.k-meeting [data-dn-go]")
            host.wait_for_function(f"window.__joined === '{mt['id']}'", timeout=5000)
            # Open the mention: Garden's chat
            host.click("#dash-now .dn-item.k-mention [data-dn-go]")
            host.wait_for_function(f"TribeClient.project() === '{ga}' && document.body.dataset.view === 'chat'", timeout=10000)
            print("ok  Approve approves, Join joins, Open opens the mention's chat")

            # the flame opens the dashboard from a project view
            host.evaluate("TribeApp.show('tasks')"); host.wait_for_function("document.body.dataset.view === 'tasks'")
            host.click("#rail-logo")
            host.wait_for_function("document.body.dataset.view === 'hub' && !!document.querySelector('#dash-now')", timeout=8000)
            print("ok  the flame opens the dashboard from a project view")
            # the task's Open in Today
            host.wait_for_selector("#dash-today [data-dl-task] >> nth=0", timeout=8000)
            host.click("#dash-today .dl-acts [data-dl-task]")
            host.wait_for_function(f"TribeClient.project() === '{main_pid}' && document.body.dataset.view === 'tasks'", timeout=10000)
            print("ok  Today: the overdue task opens the task board")

            # caught up: the meeting declined, the task done
            ok(api(f"/meetings/{mt['id']}/rsvp", "POST", {"answer": "no"}, htok, main_pid))
            ok(api(f"/tasks/{task['id']}", "PATCH", {"status": "done"}, htok, main_pid))
            host.click("#rail-logo"); host.wait_for_selector("#dash-now")
            host.evaluate("TribeMeetings.load(); TribeDigest.refresh(true)")
            host.wait_for_function("document.querySelector('#dash-now') && document.querySelector('#dash-now').innerText.includes('all caught up')", timeout=15000)
            assert host.locator("#dash-now #dn-sug").count() == 1, "one gentle suggestion"
            assert host.locator("#dash-now #dn-note").count() == 1, "Start a note, folded into the caught-up state"
            host.wait_for_function("document.querySelector('#rail-logo .dash-bd').hidden", timeout=8000)
            shot(host, "desktop-caught-up", full=True); shot(host, "2-desktop-caught-up", full=True)
            print("ok  caught up: You're all caught up + one suggestion; the badge is gone")

            # the coach mark: once per device, never over an intro
            host.evaluate("localStorage.removeItem('tribecode.dashCoach.v1'); localStorage.setItem('tribecode.coach.allow', 'true'); window.__io = TribeIntro && TribeIntro.isOpen; TribeIntro.isOpen = () => true")
            host.evaluate("TribeApp.show('tasks')"); host.wait_for_timeout(300)
            assert host.evaluate("TribeDashboard.coach()") is False and host.locator("#dash-coach").count() == 0, "no coach mark over an intro"
            host.evaluate("TribeIntro.isOpen = window.__io || (() => false); localStorage.removeItem('tribecode.dashCoach.v1')")
            host.evaluate("TribeApp.show('hub')"); host.evaluate("TribeApp.show('chat')")
            host.wait_for_selector("#dash-coach", timeout=10000)
            assert "flame" in host.inner_text("#dash-coach") and "dashboard" in host.inner_text("#dash-coach")
            shot(host, "coach")
            host.click("#dash-coach-ok"); host.wait_for_selector("#dash-coach", state="detached", timeout=3000)
            host.evaluate("TribeApp.show('hub')"); host.evaluate("TribeApp.show('tasks')"); host.wait_for_timeout(4000)
            assert host.locator("#dash-coach").count() == 0 and host.evaluate("TribeDashboard.coach()") is False, "the coach mark shows once"
            print("ok  coach mark: once per device, never over an intro")

            # the friend: Maya sees the meeting and Camp online
            ok(api(f"/meetings/{mt['id']}", "PATCH", {"start": (datetime.now(timezone.utc) + timedelta(minutes=8)).isoformat()}, htok, main_pid))
            fctx = b.new_context(viewport={"width": 1280, "height": 860})
            settings = {"onboarded": True, "name": "Maya", "server": {"url": BASE, "token": mtok}, "tour": {"done": True}, "checklist": {"setup": True, "tour": True}}
            fctx.add_init_script(f"localStorage.setItem('tribecode.settings.v1', {json.dumps(json.dumps(settings))})")
            fr = fctx.new_page(); fr.on("pageerror", lambda e: errors.append("friend: " + str(e)))
            fr.goto(BASE + "/?skipIntro=1"); fr.wait_for_function("window.TribeClient && TribeClient.connected() && TribeClient.state().me && TribeClient.state().me.name === 'Maya'", timeout=20000)
            fr.evaluate(f"TribeProjects.refresh().then(() => TribeProjects.switchTo('{main_pid}', 'tasks'))"); fr.wait_for_timeout(800)
            fr.evaluate("TribeApp.show('hub')")
            fr.wait_for_selector("#dash-now", timeout=15000)
            fr.evaluate("TribeMeetings.load(); TribeDigest.refresh(true)")
            fr.wait_for_function("document.querySelector('#dash-now .dn-item.k-meeting')", timeout=15000)
            fr.wait_for_selector("#dash-friends [data-df-msg]", timeout=15000)
            assert "Camp" in fr.inner_text("#dash-friends")
            print("ok  friend: the meeting in Right now, Camp under Friends with Message")
            fctx.close()

            # phone
            host.set_viewport_size({"width": 390, "height": 844})
            host.evaluate("TribeApp.show('hub')"); host.wait_for_timeout(1200)
            host.wait_for_selector("#dash-now", timeout=10000)
            ys = host.evaluate("['#dash-now', '#hh-msgs'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().top + scrollY))")
            assert ys[0] < ys[1], ys
            sw = host.evaluate("document.documentElement.scrollWidth"); assert sw <= 390, f"sideways scroll at 390: {sw}"
            shot(host, "phone"); shot(host, "2-phone", full=True)
            # an urgent thing again: a new approval, then the rack's flame in a project
            ok(api("/approvals", "POST", {"title": "Add Zoe to Garden", "risk": "medium", "to": [hid]}, mtok, main_pid))
            host.evaluate("TribeApp.show('tasks')"); host.wait_for_timeout(800)
            host.wait_for_selector("#tabbar .dash-rack", state="visible", timeout=8000)
            assert host.get_attribute("#tabbar .dash-rack", "aria-label") == "Your dashboard"
            host.evaluate("TribeDigest.refresh(true)")
            host.wait_for_function("(() => { const b = document.querySelector('#tabbar .dash-rack .dash-bd'); return b && !b.hidden; })()", timeout=10000)
            shot(host, "phone-rack")
            host.click("#tabbar .dash-rack")
            host.wait_for_function("document.body.dataset.view === 'hub'", timeout=8000)
            host.wait_for_function("!!document.querySelector('#dash-now .dn-item.k-approval')", timeout=10000)
            shot(host, "phone-busy")
            print("ok  390px: Right now first, no sideways scroll; the rack's flame (badge) opens the dashboard")
            b.close()
        assert not errors, errors
        print("e2e_dashboard: all ok")
    finally:
        try: srv.terminate()
        except Exception: pass

if __name__ == "__main__":
    main()
