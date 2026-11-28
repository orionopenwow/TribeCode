"""Local first: a tribe on this computer is a real tribe, the office works regardless, and one place says whether your
tribe is online (p15).

  1. A tribe kept in this browser (offline.js solo): Flint, tasks, a doc, a design, the invite sheet and starting a call
     never raise a floating "needs online" pop-up (#od-needs, #nx-nudge). The call says "It's just you here for now"
     inline, in the call bar and the call stage, with the one action "Share this tribe"; the invite sheet says the same.
  2. The status words and the dot on the tribe's circle: "Just you · on this computer" with a grey dot. Clicking either
     opens "Where your tribe lives": four steps, the current one highlighted ("On this computer").
  3. The office with no tribe: your character; hovering it rings it with a soft halo; clicking it opens the card as a
     speech bubble anchored to it (Esc closes); clicking the floor walks you there; the arrow keys step; walking up to
     the "Invite a friend" desk opens the invite.
  4. Local operations show in the office: a saved doc puffs paper at your desk, a done task ticks.
  5. A tribe this computer runs: "Just you · on this computer" until a friend joins ("Online · friends can join"), "1
     friend here" with a teal count while she is connected, "Offline · saved here" with a hollow ring when the tribe's
     computer stops.
  6. Phones (390px): the dot and the same words in the header; the ladder sheet with no sideways scroll.
Screenshots: $TRIBE_SHOTS_DIR or /tmp: local-office-walk.png, local-office-bubble.png, local-status.png,
local-ladder-desktop.png, local-ladder-phone.png, local-call-line.png.
Usage: python app/test/e2e_local_first.py"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
PORT = 7130 + OFF; BASE = f"http://localhost:{PORT}"
SHOTS = os.environ.get("TRIBE_SHOTS_DIR") or "/tmp"
errors = []
OS = "(document.querySelector('#ad-office .os') || {}).__os"
POPS = """(() => { window.__pops = []; setInterval(() => { for (const id of ['od-needs', 'nx-nudge']) { const n = document.getElementById(id); if (n && !window.__pops.includes(id + ': ' + n.innerText)) window.__pops.push(id + ': ' + n.innerText); } }, 100); })();"""


def api(path, method="GET", body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")


def ok(r, what=""):
    st, d = r; assert st == 200, f"{what}: {st} {d}"; return d


def start(tmp):
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "a"), stderr=subprocess.STDOUT, env=env)
    for _ in range(150):
        try:
            if api("/health")[0] == 200: break
        except Exception: pass
        time.sleep(0.2)
    return srv


def stop(srv):
    srv.terminate()
    try: srv.wait(timeout=10)
    except Exception: srv.kill()


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-local-", dir="/tmp"))
    srv = start(tmp)
    host = ok(api("/bootstrap", "POST", {"name": "Camp"}))["token"]   # before any page: a page this server serves would host by itself
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server", "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"])

            def ctx(w=1440, h=900, phone=False, token=None, name="Robin"):
                kw = {"viewport": {"width": w, "height": h}}
                if phone: kw.update(is_mobile=True, has_touch=True, device_scale_factor=2)
                c = b.new_context(**kw)
                settings = {"name": name, "color": "#38C6B1", "onboarded": True, "tour": {"done": True}}
                settings["server"] = {"url": BASE, "token": token} if token else {"url": "", "token": ""}
                c.add_init_script("try { if (!sessionStorage.getItem('lf-seeded')) { sessionStorage.setItem('lf-seeded', '1'); localStorage.setItem('tribecode.helpers.v1', JSON.stringify({flint:1,brain:1,ai:1})); localStorage.setItem('tribecode.settings.v1', JSON.stringify(%s)); localStorage.setItem('tribecode.personalize.done', '1'); localStorage.setItem('tribecode.office.intro', '1'); localStorage.setItem('tribecode.office.look', JSON.stringify({ v: 2, hair: 5, hairColor: 13, topColor: 18 })); } } catch (e) {}" % json.dumps(settings))
                c.add_init_script(POPS)
                return c

            def open_page(c, query=""):
                pg = c.new_page(); pg.on("pageerror", lambda e: errors.append(f"pageerror: {e}"))
                pg.goto(BASE + "/?skipIntro=1" + query, wait_until="domcontentloaded", timeout=90000)
                pg.wait_for_function("window.TribeOffice && window.TribeOfficeSpace && window.TribeAgentsOffice && window.TribeShell && window.TribeLadder && window.TribeOfficeOps", timeout=45000)
                return pg

            def floor(pg):
                pg.wait_for_selector("#ad-office .os-stage", timeout=20000)
                pg.wait_for_function(OS + " && " + OS + ".art() && " + OS + ".me() && !" + OS + ".me().moving", timeout=20000)

            def no_pops(pg, where):
                pops = pg.evaluate("window.__pops || []")
                assert not pops, f"a 'needs online' pop-up showed {where}: {pops}"

            # ---------- 1. a tribe kept in this browser: everything local, no pop-ups ----------
            sc = ctx()
            sp = open_page(sc)
            sp.evaluate("TribeOffline.start('solo')")
            sp.wait_for_function("window.TribeOffline && TribeOffline.solo() && window.TribeClient && TribeClient.connected() && window.TribeLadder", timeout=20000)
            pid = sp.evaluate("TribeOffline.state().projects[0].id")
            sp.evaluate("TribeFlint.ask('add a task: sketch the map')")
            sp.wait_for_function("p => (TribeOffline.state().tasks[p] || []).some(t => /sketch the map/i.test(t.title))", arg=pid, timeout=12000)
            t = sp.evaluate("TribeClient.api('/tasks', { method: 'POST', body: { title: 'Paint the title screen' } })")["task"]
            sp.evaluate("id => TribeClient.api('/tasks/' + id, { method: 'PATCH', body: { status: 'done' } })", t["id"])
            sp.evaluate("TribeClient.api('/docs', { method: 'POST', body: { title: 'Ideas', body: '# Ideas' } })")
            r = sp.evaluate("p => TribeClient.api('/projects/' + p + '/site-config', { method: 'PUT', body: { config: { pages: [{ title: 'Home', blocks: [] }] } } }).then(() => 'ok', e => e.message)", pid)
            assert r == "ok", r
            sp.evaluate("TribeAgentsHub.open({ global: true })"); sp.wait_for_timeout(800)   # the AI helper part says it calmly, inline
            # the invite sheet: the calm line, Share this tribe
            sp.evaluate("TribeInvite.open({})")
            sp.wait_for_selector("#io-where", state="visible", timeout=10000)
            assert sp.inner_text("#io-where") == "Share this tribe" and "just you here" in sp.evaluate("document.querySelector('#io-where').parentElement.innerText").lower()
            sp.evaluate("TribeInvite.close()")
            r = sp.evaluate("TribeClient.api('/invites', { method: 'POST', body: {} }).then(() => 'ok', e => e.message)")
            assert "share this tribe" in r.lower(), r
            # a call with nobody else: inline, in the call bar and the call stage
            sp.evaluate("TribeHuddle.join()")
            sp.wait_for_function("TribeHuddle.inCall()", timeout=10000)
            sp.wait_for_function("!!document.querySelector('#huddle-box .tlv-share [data-tlv-share]')", timeout=8000)
            assert "just you here" in sp.inner_text("#huddle-box .tlv-share").lower()
            sp.evaluate("TribeCall.open()")
            sp.wait_for_selector("#call-stage .cs-alone:not(.hidden) .tlv-share [data-tlv-share]", state="visible", timeout=8000)
            assert sp.inner_text("#call-stage .cs-alone [data-tlv-share]") == "Share this tribe"
            sp.wait_for_timeout(1200)   # the old nudges fired 600 ms after joining
            sp.screenshot(path=f"{SHOTS}/local-call-line.png")
            sp.evaluate("TribeHuddle.leave()"); sp.evaluate("TribeCall.close && TribeCall.close()")
            no_pops(sp, "in the browser tribe")
            print("ok  1. browser tribe: Flint, tasks, a doc, a design, invite and a call: no pop-ups; the call and invite say 'Share this tribe' inline")

            # ---------- 2. status words + the dot, and the ladder ----------
            sp.evaluate("TribeApp.show('home')"); sp.wait_for_timeout(400)
            sp.wait_for_function("(document.querySelector('#ub-st') || {}).textContent === 'Just you · on this computer'", timeout=10000)
            assert sp.get_attribute("#tlv-dot", "data-ring") == "local" and sp.is_visible("#tlv-dot")
            assert sp.evaluate("document.body.dataset.tribeRing") == "local"
            sp.click("#ub-st"); sp.wait_for_selector("#tlv-sheet .tlv-step", state="visible", timeout=8000)
            assert sp.locator("#tlv-sheet .tlv-step").count() == 4, "four steps"
            assert sp.get_attribute("#tlv-sheet .tlv-step.on", "data-tlv-step") == "a", "on this computer is where you are"
            txt = sp.inner_text("#tlv-sheet")
            for w in ["On this computer", "With friends", "GitHub", "In the cloud", "Coming later", "Just you · on this computer"]: assert w in txt, (w, txt[:400])
            assert "$" not in txt and "price" not in txt.lower(), "no prices"
            sp.wait_for_timeout(300); sp.screenshot(path=f"{SHOTS}/local-ladder-desktop.png")
            sp.keyboard.press("Escape"); sp.wait_for_selector("#tlv-sheet", state="detached", timeout=5000)
            sp.click("#tlv-dot"); sp.wait_for_selector("#tlv-sheet .tlv-step.on", state="visible", timeout=8000)
            sp.keyboard.press("Escape"); sp.wait_for_selector("#tlv-sheet", state="detached", timeout=5000)
            sp.evaluate("TribeStatus.open()"); sp.wait_for_selector("#tlv-sheet", timeout=5000); sp.keyboard.press("Escape")
            print("ok  2. 'Just you · on this computer' + grey dot; the status line, the dot and TribeStatus open the ladder (4 steps, current highlighted)")

            # ---------- 4. local operations in the office (the browser tribe) ----------
            sp.evaluate("TribeAgentsHub.open({ global: true })")
            floor(sp)
            sp.evaluate("TribeClient.api('/docs', { method: 'POST', body: { title: 'Map notes', body: 'the cave' } })")
            sp.wait_for_selector("#ad-office .os-fx[data-fx='save']", timeout=6000)
            t2 = sp.evaluate("TribeClient.api('/tasks', { method: 'POST', body: { title: 'Name the hero' } })")["task"]
            sp.evaluate("id => TribeClient.api('/tasks/' + id, { method: 'PATCH', body: { status: 'done' } })", t2["id"])
            sp.wait_for_selector("#ad-office .os-fx[data-fx='task']", timeout=6000)
            sp.evaluate("TribeOfficeOps.emit('flint', 'Thinking', { phase: 'start' })")
            sp.wait_for_function(OS + ".flint() && " + OS + ".flint().errand === 'desk'", timeout=6000)
            sp.evaluate("TribeOfficeOps.emit('flint', '', { phase: 'end' })")
            no_pops(sp, "in the office")
            sc.close()
            print("ok  4. a saved doc puffs paper and a done task ticks at your desk; Flint walks over to work while he answers")

            # ---------- 3. the office with no tribe: walk, keys, hover halo, bubble card, the invite desk ----------
            oc = ctx()
            op = open_page(oc)
            assert not op.evaluate("TribeClient.hasToken()")
            op.evaluate("TribeAgentsHub.open({ global: true })")
            floor(op)
            me = op.evaluate(OS + ".me()")
            xy = op.evaluate(f"(() => {{ const m = {OS}.me(); return {OS}.tileXY(Math.round(m.x), Math.round(m.y)); }})()")
            op.mouse.move(xy["x"], xy["y"] - 10)
            op.wait_for_function("(document.querySelector('#ad-office .os') || {}).dataset.hover === 'me'", timeout=4000)
            op.mouse.click(xy["x"], xy["y"] - 10)
            op.wait_for_selector("#ad-office .os-card.os-flyout:not([hidden])", timeout=5000)
            side = op.get_attribute("#ad-office .os-card", "data-side"); assert side in ("above", "below", "left", "right"), side
            cr = op.evaluate("(() => { const c = document.querySelector('#ad-office .os-card').getBoundingClientRect(); return { l: c.left, r: c.right, t: c.top, b: c.bottom, tail: parseFloat(getComputedStyle(document.querySelector('#ad-office .os-card')).getPropertyValue('--tail')) }; })()")
            if side in ("above", "below"):
                assert abs(cr["l"] + cr["tail"] - xy["x"]) < 24, ("the tail points at the character", cr, xy)
                assert (cr["b"] <= xy["y"] + 4) if side == "above" else (cr["t"] >= xy["y"] - 4), ("the bubble sits by the character", cr, xy)
            assert op.locator("#ad-office .os-card .os-role").count() == 1, "a role pill"
            op.wait_for_timeout(300); op.screenshot(path=f"{SHOTS}/local-office-bubble.png")
            op.keyboard.press("Escape"); op.wait_for_function("document.querySelector('#ad-office .os-card').hidden", timeout=4000)
            # click the floor: walk there (around the desks)
            goal = op.evaluate(f"""(() => {{ const os = {OS}, m = os.me(), L = os.layout(); let best = null;
              for (let y = 1; y < L.h - 1; y++) for (let x = 1; x < L.w - 1; x++) if (os.walkable(x, y) && Math.abs(x - m.x) + Math.abs(y - m.y) >= 5 && !os.spares().some(s => Math.abs(s.x - x) + Math.abs(s.y - y) <= 2) && !os.chars().some(c => Math.abs(c.x - x) + Math.abs(c.y - y) <= 2) && !os.pets().some(c => Math.abs(c.x - x) + Math.abs(c.y - y) <= 1) && (() => {{ const p = os.tileXY(x, y), e = document.elementFromPoint(p.x, p.y); return e && e.matches('.os-canvas'); }})()) {{ best = {{ x, y }}; break; }}   // ofx: a spot you can click (not under the toolbar or a room's name)
              return best; }})()""")
            assert goal, "a free spot to walk to"
            gx = op.evaluate(f"([x, y]) => {OS}.tileXY(x, y)", [goal["x"], goal["y"]])
            op.mouse.click(gx["x"], gx["y"])
            op.wait_for_function(f"([x, y]) => {{ const m = {OS}.me(); return m.manual && !m.moving && Math.round(m.x) === x && Math.round(m.y) === y; }}", arg=[goal["x"], goal["y"]], timeout=15000)
            op.wait_for_timeout(200); op.screenshot(path=f"{SHOTS}/local-office-walk.png")
            # arrow keys when the floor has focus
            before = op.evaluate(OS + ".me()")
            for k in ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]:
                op.keyboard.press(k); op.wait_for_timeout(450)
                now = op.evaluate(OS + ".me()")
                if (round(now["x"]), round(now["y"])) != (round(before["x"]), round(before["y"])): break
            assert (round(now["x"]), round(now["y"])) != (round(before["x"]), round(before["y"])), ("an arrow key moves you", before, now)
            # walk up to the "Invite a friend" desk: its sheet opens
            sp_ = [s for s in op.evaluate(OS + ".spares()") if s["k"] == "invite"]
            assert sp_, "an invite desk in an empty office"
            ix = op.evaluate(f"([x, y]) => {OS}.tileXY(x, y)", [sp_[0]["x"], sp_[0]["y"]])
            op.mouse.click(ix["x"], ix["y"] + 4)
            op.wait_for_function("(document.querySelector('#ad-office .os') || {}).dataset.deskOpened === 'invite'", timeout=15000)
            op.wait_for_function("(window.TribeInvite && TribeInvite.isOpen()) || /Join a tribe/.test((document.querySelector('#invite-modal:not(.hidden)') || {}).innerText || '')", timeout=5000)   # no tribe yet: the invite offers to join one
            no_pops(op, "in the office with no tribe")
            oc.close()
            print("ok  3. no tribe: hover halo, the card as a bubble by the character, click to walk, arrow keys, the Invite desk opens the invite")

            # ---------- 5. a tribe this computer runs: the words follow friends and the computer ----------
            hc = ctx(token=host, name="Camp")
            hp = open_page(hc)
            hp.wait_for_function("TribeClient.connected()", timeout=30000)
            hp.wait_for_function("(document.querySelector('#ub-st') || {}).textContent === 'Just you · on this computer'", timeout=15000)
            assert hp.get_attribute("#tlv-dot", "data-ring") == "local"
            inv = ok(api("/invites", "POST", {}, token=host))["invite"]
            j = ok(api("/join", "POST", {"code": inv["code"], "name": "Maya"}))
            hp.evaluate("TribeClient.connect && TribeClient.connect()")
            hp.wait_for_function("(document.querySelector('#ub-st') || {}).textContent === 'Online · friends can join'", timeout=20000)
            assert hp.get_attribute("#tlv-dot", "data-ring") == "online"
            mc = ctx(token=j["token"], name="Maya")
            mp = open_page(mc); mp.wait_for_function("TribeClient.connected()", timeout=30000)
            hp.wait_for_function("(document.querySelector('#ub-st') || {}).textContent === '1 friend here'", timeout=20000)
            assert hp.get_attribute("#tlv-dot", "data-ring") == "friends" and hp.inner_text("#tlv-dot .tlv-n") == "1"
            hp.evaluate("TribeLadder.open()"); hp.wait_for_selector("#tlv-sheet .tlv-step.on")
            assert hp.get_attribute("#tlv-sheet .tlv-step.on", "data-tlv-step") == "b", "shared: with friends is where you are"
            hp.keyboard.press("Escape")
            hp.mouse.move(30, 30); hp.wait_for_timeout(300)
            box = hp.evaluate("(() => { const a = document.querySelector('#tour-rail').getBoundingClientRect(), u = document.querySelector('#userbar').getBoundingClientRect(); return { x: 0, y: 0, width: Math.max(a.right, u.right) + 40, height: a.height }; })()")
            hp.screenshot(path=f"{SHOTS}/local-status.png", clip={"x": 0, "y": 0, "width": min(1440, box["width"] + 200), "height": 900})
            mc.close()
            stop(srv); srv = None
            hp.wait_for_function("/^Offline · /.test((document.querySelector('#ub-st') || {}).textContent)", timeout=40000)
            assert hp.inner_text("#ub-st") == "Offline · saved here" and hp.get_attribute("#tlv-dot", "data-ring") == "off"
            hc.close()
            print("ok  5. this computer's tribe: Just you -> Online · friends can join -> 1 friend here (teal count) -> Offline · saved here (hollow)")

            # ---------- 6. phones: the dot and the words in the header, the ladder ----------
            srv = start(tmp)
            pc = ctx(390, 844, phone=True, name="Rae")
            pp = open_page(pc)
            pp.evaluate("TribeOffline.start('solo')")
            pp.wait_for_function("window.TribeOffline && TribeOffline.solo() && window.TribeClient && TribeClient.connected() && window.TribeLadder", timeout=20000)
            pp.wait_for_selector("#tlv-line", state="visible", timeout=10000)
            assert pp.inner_text("#tlv-line .tlv-w") == "Just you" and pp.get_attribute("#tlv-line", "aria-label").startswith("Just you · on this phone"), pp.get_attribute("#tlv-line", "aria-label")
            assert pp.get_attribute("#tlv-line", "data-ring") == "local"
            pp.click("#tlv-line"); pp.wait_for_selector("#tlv-sheet .tlv-step.on", state="visible", timeout=8000)
            assert pp.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            pp.wait_for_timeout(300); pp.screenshot(path=f"{SHOTS}/local-ladder-phone.png")
            pp.keyboard.press("Escape")
            no_pops(pp, "on the phone")
            pc.close()
            print("ok  6. phones: the words and the ring in the header open the same ladder, no sideways scroll")
            b.close()
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print(f"e2e_local_first: OK  shots: {SHOTS}")
    finally:
        if srv: stop(srv)


if __name__ == "__main__":
    main()
