"""QA pass (p15): sync in all its senses, with the host, a friend on a computer and the same friend's phone.

  1. Live between people: chat both ways, tasks (new + moved), a doc typed in by two people at once (converges, on disk).
  2. Offline and back: the friend writes with the tribe unreachable; it waits in the outbox, sends once when back.
  3. One person's devices: settings sync reaches the phone that is already open (it only pulled on connect), and
     notification settings changed on the computer follow on the phone at once.
  4. The update build check: no false "TribeCode was updated" bar on any page, also after the host restarts.
The tribe folder on the Desktop, Backup on GitHub, the .tribe file and the conflict sheet have their own tests
(e2e_tribe_folder.py, e2e_copies_sync.py, e2e_tribe_copies.py); this one covers what falls between them.
Usage: python app/test/e2e_qa_sync.py
"""
import json, os, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 4961 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or tempfile.mkdtemp(prefix="qa-sync-shots-", dir="/tmp")); SHOTS.mkdir(parents=True, exist_ok=True)
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
errors = []
DOCV = "document.querySelector('#doc-body').value"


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


def wait_for(fn, timeout=15, what="condition"):
    end = time.time() + timeout
    while time.time() < end:
        try: v = fn()
        except Exception: v = None
        if v: return v
        time.sleep(0.25)
    raise AssertionError("timed out waiting for " + what)


# offline emulation does not drop an open socket: keep a handle so going offline can close it, as a lost network would
SOCKS = "(() => { const W = window.WebSocket; window.__socks = []; const F = function (u, p) { if (window.__off) u = 'ws://127.0.0.1:9/'; const s = p ? new W(u, p) : new W(u); window.__socks.push(s); return s; }; F.prototype = W.prototype; ['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(k => F[k] = W[k]); window.WebSocket = F; })()"


def open_as(b, name, token, phone=False, path="/?skipIntro=1"):
    ctx = b.new_context(**({"viewport": {"width": 390, "height": 844}, "is_mobile": True, "has_touch": True, "user_agent": UA} if phone else {"viewport": {"width": 1360, "height": 860}}))
    page = ctx.new_page()
    page.on("pageerror", lambda e: errors.append(f"{name}: {e} {(e.stack or '')[:300]}"))
    page.on("dialog", lambda d: d.accept())
    if token:
        st = {"onboarded": True, "name": name, "server": {"url": BASE, "token": token}, "tour": {"done": True}, "checklist": {"setup": True, "tour": True}}
        page.add_init_script(f"if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', {json.dumps(json.dumps(st))})")
    page.add_init_script(SOCKS)
    page.goto(BASE + path)
    page.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=25000)
    ins = page.locator("#ins-later")
    if ins.count() and ins.is_visible(): ins.click()
    return ctx, page


def shot(page, name):
    page.wait_for_timeout(300)
    page.screenshot(path=str(SHOTS / f"qa-sync-{name}.png"))


def open_doc(page, title):
    page.evaluate("TribeApp.show('docs')"); page.wait_for_timeout(400)
    if not page.locator("#doc-title").count() or page.input_value("#doc-title") != title:
        page.locator(f".fg-card[title='{title}']").first.click(timeout=10000)
    page.wait_for_function("([t]) => document.querySelector('#doc-title') && document.querySelector('#doc-title').value === t", arg=[title], timeout=10000)
    page.wait_for_function("TribeDocs.live()", timeout=10000)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-qa-sync-"))
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1"}
    def start(): return subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--name", "Sync Crew", "--ollama", "http://localhost:9"],
                                         stdout=open(tmp / "server.log", "a"), stderr=subprocess.STDOUT, env=env)
    def up():
        try: return api("/health")[0] == 200
        except Exception: return False
    srv = start(); wait_for(up, 30, "server")
    try:
        host = ok(api("/bootstrap", "POST", {"name": "Orion"}))["token"]
        code = ok(api("/invites", "POST", {"maxUses": 4}, token=host))["invite"]["code"]
        mj = ok(api("/join", "POST", {"code": code, "name": "Maya"})); maya, maya_id = mj["token"], mj["member"]["id"]
        doc = ok(api("/docs", "POST", {"title": "Plan", "body": "## Plan\nStart here.\n\nThe end."}, token=host))["doc"]

        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            _, o = open_as(b, "Orion", host)
            mctx, m = open_as(b, "Maya", maya)
            link = ok(api("/device-link", "POST", {"label": "Maya's phone"}, token=maya))
            _, ph = open_as(b, "Maya phone", None, phone=True, path=link["path"])
            assert ph.evaluate("TribeClient.state().me.id") == maya_id, "the phone is Maya's second device"

            # ---------- 1. live between people ----------
            ok(api("/chat/general", "POST", {"text": "host says hi"}, token=host))
            m.evaluate("TribeApp.show('chat')")
            m.wait_for_function("document.querySelector('#chat-list').textContent.includes('host says hi')", timeout=8000)
            m.fill("#chat-input", "maya answers"); m.keyboard.press("Enter")
            o.evaluate("TribeApp.show('chat')")
            o.wait_for_function("document.querySelector('#chat-list').textContent.includes('maya answers')", timeout=8000)
            t = ok(api("/tasks", "POST", {"title": "Boss fight"}, token=host))["task"]
            m.wait_for_function(f"TribeTasks.all().some(x => x.id === '{t['id']}')", timeout=8000)
            ok(api(f"/tasks/{t['id']}", "PATCH", {"status": "doing"}, token=host))
            m.wait_for_function(f"TribeTasks.all().some(x => x.id === '{t['id']}' && x.status === 'doing')", timeout=8000)
            for pg in (o, m): open_doc(pg, "Plan")
            o.click("#doc-body"); o.evaluate("(() => { const ta = document.querySelector('#doc-body'); ta.focus(); const i = ta.value.indexOf('Start here.') + 11; ta.setSelectionRange(i, i); })()")
            m.click("#doc-body"); m.evaluate("(() => { const ta = document.querySelector('#doc-body'); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); })()")
            A, C = " Orion adds a line.", " Maya closes it."
            for i in range(0, max(len(A), len(C)), 3):   # both type at the same time, a few letters each in turn
                if A[i:i + 3]: o.keyboard.type(A[i:i + 3], delay=8)
                if C[i:i + 3]: m.keyboard.type(C[i:i + 3], delay=8)
            want = lambda v: "Orion adds a line." in v and "Maya closes it." in v
            try: wait_for(lambda: want(o.evaluate(DOCV)) and o.evaluate(DOCV) == m.evaluate(DOCV), 12, "the doc converges")
            except AssertionError: raise AssertionError(json.dumps([o.evaluate(DOCV), m.evaluate(DOCV)]))
            final = o.evaluate(DOCV)
            disk = wait_for(lambda: next((x for x in (tmp / "tribe").rglob(f"{doc['slug']}.md") if want(x.read_text())), None), 12, "the doc on disk")
            assert "Orion adds a line." in disk.read_text() and "Maya closes it." in disk.read_text()
            print("ok  1. live: chat both ways, tasks new + moved, a doc typed by two at once converges and is on disk")

            # ---------- 2. offline and back: the outbox ----------
            m.evaluate("TribeApp.show('chat')")
            m.evaluate("window.__off = true; window.__socks.forEach(s => { try { s.close(); } catch (e) {} })"); mctx.set_offline(True)   # close first: offline emulation can hold the close handshake
            m.wait_for_function("TribeClient.state().status !== 'online'", timeout=20000)
            m.fill("#chat-input", "written on the train"); m.keyboard.press("Enter")
            m.wait_for_function("TribeClient.outbox().length >= 1", timeout=5000)
            m.wait_for_selector("#chat-offline", timeout=10000)
            shot(m, "offline-desktop")
            mctx.set_offline(False); m.evaluate("window.__off = false; dispatchEvent(new Event('online'))")
            m.wait_for_function("TribeClient.state().status === 'online' && TribeClient.outbox().length === 0", timeout=30000)
            o.wait_for_function("document.querySelector('#chat-list').textContent.includes('written on the train')", timeout=10000)
            time.sleep(0.6)
            msgs = ok(api("/chat/general", token=host))
            items = msgs.get("messages") or msgs.get("items") or []
            assert sum(1 for x in items if "written on the train" in (x.get("text") or "")) == 1, "sent exactly once"
            print("ok  2. offline: waits in the outbox with the offline line, sends once when back")

            # ---------- 3. one person's devices ----------
            m.evaluate("TribePrefs.set({ sync: true })")
            wait_for(lambda: (ok(api("/me/settings", token=maya)).get("settings") or {}).get("prefs", {}).get("sync"), 10, "sync on")
            ph.wait_for_function("TribePrefs.get().sync === true", timeout=10000)
            m.evaluate("TribeStore.set({ theme: 'nordic' })")
            wait_for(lambda: (ok(api("/me/settings", token=maya)).get("settings") or {}).get("theme") == "nordic", 10, "theme saved")
            ph.wait_for_function("TribeStore.get().theme === 'nordic'", timeout=10000)   # the open phone follows (it only pulled on connect)
            pid = o.evaluate("TribeClient.project()")
            ok(api("/notify/prefs", "PUT", {"groups": {"projects": {pid: {"level": "mentions"}}}}, token=maya))
            ph.wait_for_function(f"window.TribeNotifGroups && (TribeNotifGroups.state().groups.projects['{pid}'] || {{}}).level === 'mentions'", timeout=10000)
            shot(ph, "phone-follows")
            print("ok  3. one person's devices: settings and notification settings follow on the open phone")

            # ---------- 4. the update build check stays quiet ----------
            for pg in (o, m, ph): assert pg.locator("#sh-build").count() == 0, "no false update bar"
            assert o.evaluate("TribeSelfHeal.about().then(a => a.match)") in (True, None)
            srv.terminate(); srv.wait()
            o.wait_for_function("TribeClient.state().status !== 'online'", timeout=20000)
            srv = start(); wait_for(up, 30, "server again")
            for pg in (o, m, ph): pg.evaluate("dispatchEvent(new Event('online'))")
            for pg in (o, m, ph): pg.wait_for_function("TribeClient.state().status === 'online'", timeout=30000)
            time.sleep(1.5)
            for pg in (o, m, ph): assert pg.locator("#sh-build").count() == 0, "a restart of the same version is not an update"
            print("ok  4. update build check: quiet on every page, also after the host restarts")

        assert not errors, errors
        print("e2e_qa_sync: all ok  (shots in", SHOTS, ")")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()


if __name__ == "__main__":
    main()
