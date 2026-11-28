"""QA pass (p15): calendar and meetings end to end, with three people in three time zones.

Orion (host, desktop, New York), Maya (desktop, Tokyo), Jay (phone 390, London). The server runs in New York time.
  1. Calendar: create from the editor with a reminder, live on Maya's calendar at her own local time, edit, delete.
  2. All-day events over several days: the same days for everyone (week, month, Day view on the phone), Upcoming card.
  3. Repeating events: the next weeks show it, "Delete this one" skips one week only. Day view, Today button.
  4. Reminders: in a second project too (they only ran in the first one), with the time zone in the words,
     "No reminder", and the person's per-project notification settings.
  5. Meetings: a weekly meeting rolls to the next week; saving it from its sheet is not a "move"; a real move tells
     people with the zone; per-project settings silence reminders; edit/cancel permissions; DM-only; .ics; Home Next.
Fake clocks: TRIBE_REMINDER_TICK_MS / TRIBE_MEETING_TICK_MS run the loops often and events are put minutes ahead,
so reminders are due at once (no real waits).
Usage: python app/test/e2e_qa_calendar_meetings.py
"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error, re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 4961 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or tempfile.mkdtemp(prefix="qa-cal-shots-", dir="/tmp")); SHOTS.mkdir(parents=True, exist_ok=True)
errors = []


def api(path, method="GET", body=None, token=None, project=None):
    if project: path += ("&" if "?" in path else "?") + "project=" + project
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


def wait_for(fn, timeout=15, what="condition"):
    end = time.time() + timeout
    while time.time() < end:
        v = fn()
        if v: return v
        time.sleep(0.25)
    raise AssertionError("timed out waiting for " + what)


def iso(dt): return dt.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")
def P(s): return datetime.fromisoformat(s.replace("Z", "+00:00"))


def open_as(b, name, token, tz, phone=False):
    ctx = b.new_context(viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900}, is_mobile=phone, has_touch=phone, timezone_id=tz, accept_downloads=True)
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {e} {(e.stack or '')[:300]}"))
    page.on("dialog", lambda d: d.accept())
    settings = {"onboarded": True, "name": name, "server": {"url": BASE, "token": token}, "tour": {"done": True}, "checklist": {"setup": True, "tour": True}}
    page.add_init_script(f"localStorage.setItem('tribecode.settings.v1', {json.dumps(json.dumps(settings))})")
    page.goto(BASE + "/?skipIntro=1")
    page.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribePlan && window.TribeMeetings", timeout=25000)
    ins = page.locator("#ins-later")
    if ins.count() and ins.is_visible(): ins.click()
    return page


def shot(page, name):
    page.wait_for_timeout(350)
    page.screenshot(path=str(SHOTS / f"qa-cal-{name}.png"))


def cal_at(page, when_iso, mode=None):
    """Open the calendar on the day/week/month holding when_iso, in that page's own time zone."""
    page.evaluate("TribeApp.show('calendar')")
    page.wait_for_selector("#cal-body", timeout=8000)
    page.evaluate(f"(() => {{ const c = TribePlan.state(); c.anchor = new Date('{when_iso}'); {('c.mode = ' + json.dumps(mode) + ';') if mode else ''} return TribePlan.load(); }})()")
    page.wait_for_timeout(250)


def inbox(token): return ok(api("/notify/inbox", token=token))["items"]


def main():
    tmp = tempfile.mkdtemp(prefix="tribe-qa-cal-")
    env = {**os.environ, "TZ": "America/New_York", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_MEETING_TICK_MS": "400", "TRIBE_REMINDER_TICK_MS": "400"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", tmp, "--name", "Clock Crew", "--ollama", "http://localhost:9"],
                           stdout=open(Path(tmp) / "server.log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        def up():
            try: return api("/health")[0] == 200
            except Exception: return False
        wait_for(up, 30, "server")
        hj = ok(api("/bootstrap", "POST", {"name": "Orion"})); host, orion_id = hj["token"], hj["member"]["id"]
        code = ok(api("/invites", "POST", {"maxUses": 4}, token=host))["invite"]["code"]
        mj = ok(api("/join", "POST", {"code": code, "name": "Maya"})); maya, maya_id = mj["token"], mj["member"]["id"]
        jj = ok(api("/join", "POST", {"code": code, "name": "Jay"})); jay, jay_id = jj["token"], jj["member"]["id"]
        main_pid = ok(api("/projects", token=host))["projects"][0]["id"]
        now = datetime.now(timezone.utc)

        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            o = open_as(b, "Orion", host, "America/New_York")
            m = open_as(b, "Maya", maya, "Asia/Tokyo")

            # ---------- 1. create from the editor, live for Maya at her local time, edit, delete ----------
            o.evaluate("TribeApp.show('calendar')"); o.wait_for_selector("#cal-new", timeout=8000)
            o.click("#cal-new"); o.wait_for_selector("#cal-editor")
            day = o.evaluate("(() => { const d = new Date(); d.setDate(d.getDate() + 1); return d.toISOString().slice(0, 10) && `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()")
            o.fill("#ce-title", "Art jam"); o.fill("#ce-day", day); o.fill("#ce-time", "15:00"); o.select_option("#ce-dur", "60"); o.select_option("#ce-remind", "30")
            assert o.is_hidden("#ce-last"), "Last day only shows for all-day events"
            shot(o, "editor-desktop")
            o.click("#ce-save"); o.wait_for_selector("#cal-editor", state="detached", timeout=8000)
            ev = wait_for(lambda: next((e for e in ok(api("/calendar", token=maya))["events"] if e["title"] == "Art jam"), None), 8, "event saved")
            assert ev["remind"] == 30 and not ev.get("allDay"), ev
            assert o.evaluate(f"new Date('{ev['start']}').getHours()") == 15, ev["start"]
            cal_at(m, ev["start"], "week")
            m.wait_for_selector(f".cal-ev[data-ev='{ev['id']}']", timeout=8000)
            top = m.evaluate(f"parseFloat(document.querySelector(\".cal-ev[data-ev='{ev['id']}']\").style.top)")
            tokyo_h = m.evaluate(f"(() => {{ const d = new Date('{ev['start']}'); return d.getHours() * 60 + d.getMinutes(); }})()")
            assert abs(top - tokyo_h / 60 * 48) < 1, (top, tokyo_h)   # placed at her own clock time (05:00 in Tokyo)
            assert tokyo_h != 15 * 60, tokyo_h
            ok(api(f"/calendar/{ev['id']}", "PATCH", {"title": "Art jam (moved room)"}, token=host))
            m.wait_for_function(f"(document.querySelector(\".cal-ev[data-ev='{ev['id']}'] b\") || {{}}).textContent === 'Art jam (moved room)'", timeout=8000)
            ok(api(f"/calendar/{ev['id']}", "DELETE", token=host))
            m.wait_for_selector(f".cal-ev[data-ev='{ev['id']}']", state="detached", timeout=8000)
            print("ok  1. editor with reminder, live at Maya's own time (Tokyo), edit and delete live")

            # ---------- 2. all-day over three days: the same days everywhere ----------
            d0 = o.evaluate("(() => { const d = new Date(); d.setDate(d.getDate() + 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; })()")
            plus = lambda n: (datetime.fromisoformat(d0) + timedelta(days=n)).strftime("%Y-%m-%d")
            o.click("#cal-new"); o.wait_for_selector("#cal-editor")
            o.fill("#ce-title", "Game jam weekend"); o.click("#ce-allday")
            assert o.is_visible("#ce-last") and o.is_hidden("#ce-time")
            o.fill("#ce-day", d0); o.fill("#ce-last", plus(2))
            o.click("#ce-save"); o.wait_for_selector("#cal-editor", state="detached", timeout=8000)
            ad = wait_for(lambda: next((e for e in ok(api("/calendar", token=maya))["events"] if e["title"] == "Game jam weekend"), None), 8, "all-day saved")
            assert ad["allDay"] and ad["day"] == d0 and ad["endDay"] == plus(2), ad
            for pg, who in ((o, "Orion"), (m, "Maya")):
                cal_at(pg, d0 + "T12:00:00", "week")
                pg.evaluate(f"(() => {{ const [y, mo, d] = '{d0}'.split('-').map(Number); TribePlan.state().anchor = new Date(y, mo - 1, d, 12); return TribePlan.load(); }})()")
                for n in range(3):
                    k = plus(n)
                    if pg.locator(f".cal-ad[data-day='{k}']").count():
                        pg.wait_for_selector(f".cal-ad[data-day='{k}'] .cal-adev[data-ev='{ad['id']}']", timeout=6000)
                for k in (plus(-1), plus(3)):
                    if pg.locator(f".cal-ad[data-day='{k}']").count():
                        assert pg.locator(f".cal-ad[data-day='{k}'] .cal-adev[data-ev='{ad['id']}']").count() == 0, (who, k)
                assert pg.locator(f".cal-ev[data-ev='{ad['id']}']").count() == 0, "all-day events stay out of the hour grid"
                pg.evaluate("(() => { TribePlan.state().mode = 'month'; return TribePlan.load(); })()"); pg.wait_for_timeout(250)
                for n in range(3):
                    pg.wait_for_selector(f".cal-cell[data-day='{plus(n)}'] .cal-mev[data-ev='{ad['id']}']", timeout=6000)
                assert pg.locator(f".cal-cell[data-day='{plus(3)}'] .cal-mev[data-ev='{ad['id']}']").count() == 0
            shot(m, "month-allday-tokyo")
            # a timed event over midnight shows on both days in Month (it showed on the first day only)
            late = ok(api("/calendar", "POST", {"title": "Night build", "start": iso(datetime.fromisoformat(plus(5) + "T22:00:00").replace(tzinfo=timezone(timedelta(hours=9)))), "duration": 240}, token=host))["event"]
            cal_at(m, late["start"], "month")
            m.wait_for_selector(f".cal-cell[data-day='{plus(5)}'] .cal-mev[data-ev='{late['id']}']", timeout=6000)
            m.wait_for_selector(f".cal-cell[data-day='{plus(6)}'] .cal-mev[data-ev='{late['id']}']", timeout=6000)
            # Upcoming card on Home: "All day"
            up = ok(api("/calendar/upcoming?n=5", token=host))["items"]
            assert any(i.get("allDay") and i["title"] == "Game jam weekend" for i in up), up
            o.evaluate("TribeApp.show('home')"); o.evaluate("TribePlan.loadUpcoming()")
            try:
                o.wait_for_function("(document.querySelector('#up-list') || {}).textContent && document.querySelector('#up-list').textContent.includes('All day')", timeout=6000)
            except Exception:
                assert o.locator("#up-list").count() == 0, "the Upcoming card is on Home and should say All day"
            print("ok  2. all-day over three days: same days in New York and Tokyo (week + month), late event on both days, Upcoming says All day")

            # ---------- 3. weekly repeat, Delete this one, Day view, Today ----------
            wk_start = datetime.now(timezone.utc).replace(microsecond=0) + timedelta(days=1, hours=2)
            wk = ok(api("/calendar", "POST", {"title": "Weekly playtest", "start": iso(wk_start), "duration": 60, "repeat": "weekly"}, token=host))["event"]
            nxt = iso(wk_start + timedelta(days=7)); third = iso(wk_start + timedelta(days=14))
            cal_at(o, nxt, "week")
            occ_sel = f".cal-ev[data-ev='{wk['id']}']"
            o.wait_for_selector(occ_sel, timeout=6000)
            start_attr = o.get_attribute(occ_sel, "data-start")
            o.click(occ_sel); o.wait_for_selector("#cal-editor #ce-del1", timeout=5000)
            assert "Delete all" in o.inner_text("#ce-del")
            o.click("#ce-del1"); o.wait_for_selector("#cal-editor", state="detached")
            o.wait_for_selector(occ_sel, state="detached", timeout=6000)
            occs = ok(api(f"/calendar?from={iso(wk_start - timedelta(hours=1))}&to={iso(wk_start + timedelta(days=22))}", token=maya))["occurrences"]
            starts = sorted(x["start"] for x in occs if x["id"] == wk["id"])
            assert start_attr not in starts and len(starts) == 3, (start_attr, starts)
            cal_at(o, third, "week"); o.wait_for_selector(occ_sel, timeout=6000)
            # Day view + Today
            o.click("#cal-mode [data-mode='day']"); o.wait_for_selector(".cal-week.one-day", timeout=5000)
            assert o.locator(".cal-week.one-day .cal-col").count() == 1
            o.click("[data-cal='today']"); o.wait_for_timeout(300)
            assert o.evaluate("(() => { const a = TribePlan.state().anchor, n = new Date(); return a.toDateString() === n.toDateString(); })()")
            assert o.locator(".cal-col.today").count() == 1, "Today shows today's column"
            o.click("[data-cal='next']"); o.wait_for_timeout(300)
            assert o.evaluate("(() => { const a = TribePlan.state().anchor, n = new Date(); n.setDate(n.getDate() + 1); return a.toDateString() === n.toDateString(); })()"), "Day view steps one day"
            o.click("#cal-mode [data-mode='week']")
            print("ok  3. weekly repeat: Delete this one skips one week only; Day view steps a day; Today")

            # ---------- 4. reminders: second project, the zone in the words, No reminder, per-project settings ----------
            ok(api("/projects", "POST", {"name": "Side Quest"}, token=host))
            projects = ok(api("/projects", token=maya))["projects"]
            side = next(x["id"] for x in projects if x["name"] == "Side Quest")
            soon = iso(datetime.now(timezone.utc) + timedelta(minutes=2))
            r1 = ok(api("/calendar", "POST", {"title": "Side sync", "start": soon, "duration": 15, "remind": 5, "attendees": [maya_id, jay_id]}, token=host, project=side))["event"]
            it = wait_for(lambda: next((i for i in inbox(maya) if i["title"] == "Side sync"), None), 10, "reminder from the second project")
            assert it["type"] == "reminder" and it.get("project") == side, it
            assert re.search(r"Starts in \d+ min · .*\d .*(AM|PM)? ?[A-Z]{2,5}|GMT", it["body"]), it["body"]   # the host's zone named: friends live elsewhere
            r2 = ok(api("/calendar", "POST", {"title": "Quiet focus", "start": soon, "duration": 15, "remind": -1, "attendees": [maya_id, jay_id]}, token=host, project=side))["event"]
            assert r2["remind"] == -1
            ok(api("/notify/prefs", "PUT", {"groups": {"projects": {side: {"level": "none"}}}}, token=maya))
            ok(api("/calendar", "POST", {"title": "Muted sync", "start": soon, "duration": 15, "remind": 5, "attendees": [maya_id, jay_id]}, token=host, project=side))
            jay_got = wait_for(lambda: next((i for i in inbox(jay) if i["title"] == "Muted sync"), None), 10, "Jay still hears it")
            time.sleep(1.2)
            titles = [i["title"] for i in inbox(maya)]
            assert "Quiet focus" not in titles and "Quiet focus" not in [i["title"] for i in inbox(jay)], "No reminder means none"
            assert "Muted sync" not in titles, "Maya set Side Quest to Nothing"
            ok(api("/notify/prefs", "PUT", {"groups": {"projects": {side: {"level": "all"}}}}, token=maya))
            print("ok  4. reminders: in a second project too, with the zone, No reminder, per-project Nothing respected")

            # ---------- 5. meetings ----------
            # a weekly meeting that started two weeks ago rolls to its next week
            s0 = (datetime.now(timezone.utc) - timedelta(days=7, hours=2)).replace(microsecond=0)
            wm = ok(api("/meetings", "POST", {"title": "Weekly sync", "start": iso(s0), "duration": 30, "repeat": "weekly", "tz": "America/New_York", "agenda": "Demo"}, token=host))["meeting"]
            got = next(x for x in ok(api("/meetings", token=maya))["meetings"] if x["id"] == wm["id"])
            assert abs((P(got["next"]["start"]) - (s0 + timedelta(days=14))).total_seconds()) < 2, got["next"]
            sched = wait_for(lambda: next((i for i in inbox(maya) if i["title"] == "Orion scheduled Weekly sync"), None), 6, "scheduled notice")
            assert re.search(r"\b(EST|EDT)\b", sched["body"]), sched["body"]
            # saving it from the sheet (the sheet sends the occurrence it shows as the start) is not a move
            o.evaluate(f"TribeMeetings.load().then(() => TribeMeetings.open({{ ev: TribeMeetings.all().find(x => x.id === '{wm['id']}') }}))")
            o.wait_for_selector("#mtg-sheet .mtg-sheet", timeout=6000)
            o.fill("#mtg-agenda", "Demo\nRoadmap"); o.click("#mtg-save"); o.wait_for_selector("#mtg-sheet", state="detached", timeout=6000)
            assert ok(api(f"/meetings/{wm['id']}", token=maya))["meeting"]["agenda"] == "Demo\nRoadmap"
            time.sleep(0.8)
            assert not any(i["title"] == "Weekly sync moved" for i in inbox(maya)), "saving the agenda is not a move"
            # a real move tells people, with the zone
            cur = ok(api(f"/meetings/{wm['id']}", token=host))["meeting"]
            ok(api(f"/meetings/{wm['id']}", "PATCH", {"start": iso(P(cur["start"]) + timedelta(hours=1))}, token=host))
            mv = wait_for(lambda: next((i for i in inbox(maya) if i["title"] == "Weekly sync moved"), None), 6, "moved notice")
            assert re.search(r"\b(EST|EDT)\b", mv["body"]), mv["body"]
            # .ics of a weekly meeting
            ics = m.evaluate(f"TribeMeetings.load().then(() => TribeMeetings.icsOf(TribeMeetings.all().find(x => x.id === '{wm['id']}')))")
            assert "RRULE:FREQ=WEEKLY" in ics and "DTSTART:" in ics and "SUMMARY:Weekly sync" in ics and host not in ics, ics
            # per-project settings: Maya on Nothing hears no meeting reminder, Jay does
            ok(api("/notify/prefs", "PUT", {"groups": {"projects": {main_pid: {"level": "none"}}}}, token=maya))
            st = ok(api("/meetings", "POST", {"title": "Standup now", "start": iso(datetime.now(timezone.utc) + timedelta(minutes=3)), "duration": 15}, token=host))["meeting"]
            wait_for(lambda: any(i["title"].startswith("Standup now in ") for i in inbox(jay)), 8, "Jay's reminder")
            time.sleep(0.8)
            assert not any(i["title"].startswith("Standup now in ") for i in inbox(maya)), "Maya set the project to Nothing"
            ok(api("/notify/prefs", "PUT", {"groups": {"projects": {main_pid: {"level": "all"}}}}, token=maya))
            # permissions: Maya's meeting; Jay can't change or cancel it, the host (a lead) can
            mm = ok(api("/meetings", "POST", {"title": "Maya's review", "start": iso(datetime.now(timezone.utc) + timedelta(days=2)), "duration": 30}, token=maya))["meeting"]
            assert api(f"/meetings/{mm['id']}", "PATCH", {"title": "Jay's now"}, token=jay)[0] == 403
            assert api(f"/meetings/{mm['id']}/cancel", "POST", {}, token=jay)[0] == 403
            assert api(f"/calendar/{mm['id']}", "PATCH", {"start": iso(datetime.now(timezone.utc) + timedelta(days=3))}, token=jay)[0] == 403, "dragging on the calendar has the same rule"
            assert api(f"/calendar/{mm['id']}", "DELETE", token=jay)[0] == 403
            ok(api(f"/meetings/{mm['id']}/rsvp", "POST", {"answer": "maybe"}, token=jay))
            ok(api(f"/meetings/{mm['id']}/cancel", "POST", {}, token=host))
            wait_for(lambda: any(i["title"] == "Cancelled: Maya's review" for i in inbox(jay)), 6, "cancel notice")
            assert not any(u.get("id") == mm["id"] for u in ok(api("/calendar/upcoming?n=20", token=jay))["items"]), "a cancelled meeting leaves Upcoming"
            # DM-only: a private meeting stays between the two, joins as a private call
            dm = "dm-" + "-".join(sorted([orion_id, maya_id]))
            pm = ok(api("/meetings", "POST", {"title": "One on one", "start": iso(datetime.now(timezone.utc) + timedelta(days=1)), "duration": 15, "scope": "dm", "dm": dm}, token=maya))["meeting"]
            assert api(f"/meetings/{pm['id']}", token=jay)[0] == 404
            assert not any(x["id"] == pm["id"] for x in ok(api("/calendar/upcoming?n=20", token=jay))["items"])
            assert ok(api(f"/meetings/{pm['id']}/join", "POST", {}, token=host))["how"] == "call"
            # Home: the Next line (Maya) points at the soonest meeting
            m.evaluate("TribeMeetings.load()"); m.wait_for_timeout(400)
            line = m.evaluate("TribeMeetings.nextLine()")
            assert "Standup now" in line and "data-mt-join" in line, line
            print("ok  5. meetings: weekly rolls on, saving is not a move, a move names the zone, .ics weekly, per-project Nothing, permissions, DM-only, Next line")

            # ---------- 6. phone (Jay, London): Day view by default, all-day row, the meeting sheet ----------
            j = open_as(b, "Jay", jay, "Europe/London", phone=True)
            j.evaluate("localStorage.removeItem('tribecode.calMode')")
            j.evaluate("TribeApp.show('calendar')"); j.wait_for_selector("#cal-body", timeout=8000)
            assert j.evaluate("TribePlan.state().mode") == "day", "phones start on one day"
            j.evaluate(f"(() => {{ const [y, mo, d] = '{plus(1)}'.split('-').map(Number); TribePlan.state().anchor = new Date(y, mo - 1, d, 12); return TribePlan.load(); }})()")
            j.wait_for_selector(f".cal-week.one-day .cal-adev[data-ev='{ad['id']}']", timeout=6000)
            assert j.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            shot(j, "day-phone")
            j.click(f".cal-adev[data-ev='{ad['id']}']"); j.wait_for_selector("#cal-editor", timeout=5000)
            assert j.get_attribute("#ce-allday", "aria-checked") == "true" and j.input_value("#ce-last") == plus(2)
            assert j.evaluate("document.querySelector('.cal-editor').getBoundingClientRect().right <= innerWidth + 1"), "the editor fits the phone (it was 560px wide)"
            shot(j, "editor-phone")
            j.keyboard.press("Escape")
            j.evaluate("TribeMeetings.open({ channel: 'general' })"); j.wait_for_selector("#mtg-sheet.mtg-phone .mtg-sheet", timeout=6000)
            assert j.evaluate("(() => { const s = document.querySelector('#mtg-sheet .mtg-sheet'); return s.scrollWidth <= s.clientWidth + 1; })()")
            shot(j, "meeting-sheet-phone")
            j.keyboard.press("Escape")
            print("ok  6. phone: Day view by default, all-day row, the editor and the meeting sheet fit 390px")

        assert not errors, errors
        print("e2e_qa_calendar_meetings: all ok  (shots in", SHOTS, ")")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()


if __name__ == "__main__":
    main()
