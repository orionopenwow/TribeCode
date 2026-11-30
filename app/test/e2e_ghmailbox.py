"""Keep the tribe going on GitHub when everyone's offline + Publish to GitHub Pages (server/ghmailbox.js,
app/ui/ghmailbox.js, docs/GITHUB-MAILBOX.md). A local fake stands in for api.github.com (app/test/fakegithub.js);
GitHub is never called.
  1. host on + switch on (from the Backup on GitHub card, with its three lines) -> messages and tasks mirrored to the
     tribe-data line; a DM is never there;
  2. a friend connects their own GitHub on their device (the token never reaches the tribe's computer);
  3. host off -> the friend's status says "Through GitHub", they post a message and add a task through the fake;
  4. an outsider's event is injected into the fake repo;
  5. host back -> it folds the friend's message and task in (once), refuses the outsider, and everyone sees them;
  6. Publish puts the app on a gh-pages line and turns Pages on, with the address and Copy.
Usage: python app/test/e2e_ghmailbox.py [--shots DIR]"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
PORT = 6100 + OFF; BASE = f"http://localhost:{PORT}"
GHP = 6300 + OFF; GH = f"http://127.0.0.1:{GHP}"
SHOTS = Path(sys.argv[sys.argv.index('--shots') + 1]) if '--shots' in sys.argv else None
errors = []
def shot(pg, name, sel=None):
    if not SHOTS: return
    SHOTS.mkdir(parents=True, exist_ok=True)
    (pg.locator(sel) if sel else pg).screenshot(path=str(SHOTS / f'ghmailbox-{name}.png'))

def api(path, method="GET", body=None, token=None, base=BASE + "/api"):
    req = urllib.request.Request(base + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=8) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")
def fake(): return api("/_fake/state", base=GH)[1]

def wait(fn, msg, secs=20):
    end = time.time() + secs
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception: pass
        time.sleep(0.3)
    raise AssertionError(msg)

CAMP_TOK = "ghp_camp_0123456789abcdefghij"
MAYA_TOK = "ghp_maya_9876543210zyxwvutsrq"

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-ghmb-", dir="/tmp"))
    (tmp / "remotes").mkdir()
    ghs = subprocess.Popen(["node", str(ROOT / "app" / "test" / "fakegithub.js"), str(GHP)], stdout=open(tmp / "gh.log", "a"), stderr=subprocess.STDOUT)
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_GITHUB_API": GH, "TRIBE_GITHUB_GIT": str(tmp / "remotes"),
           "TRIBE_GHMB_TICK_MS": "1500", "TRIBE_SYNC_SAVE_MS": "60000",
           "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    def start(): return subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "a"), stderr=subprocess.STDOUT, env=env)
    def up():
        for _ in range(80):
            try: urllib.request.urlopen(BASE + "/api/health", timeout=1); return
            except Exception: time.sleep(0.25)
        raise AssertionError("server did not start")
    wait(lambda: api("/_fake/state", base=GH)[0] == 200, "fake GitHub starts", 10)
    srv = start(); up()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            host = b.new_page(viewport={"width": 1400, "height": 900}); host.on("pageerror", lambda e: errors.append(f"host: {e}"))
            host.add_init_script("if(!localStorage.getItem('tribecode.settings.v1'))localStorage.setItem('tribecode.settings.v1',JSON.stringify({name:'Camp',onboarded:true,tour:{done:true}}))")
            host.goto(BASE + "/?skipIntro=1"); host.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeGhMailbox", timeout=20000)
            htok = host.evaluate("TribeStore.get().server.token"); pid = host.evaluate("TribeClient.project()"); camp = host.evaluate("TribeClient.state().me.id")
            st, r = api("/github/token", "POST", {"token": CAMP_TOK}, htok); assert st == 200, (st, r)
            st, r = api(f"/projects/{pid}/sync", "PUT", {"kind": "github", "repo": "camp/pixel", "branch": "main"}, htok); assert st == 200, (st, r)

            # the friend joins (an offline switch: closing the socket as a lost network would)
            inv = api("/invites", "POST", {"maxUses": 5}, htok)[1]["invite"]["code"]
            fctx = b.new_context(viewport={"width": 390, "height": 844}); fr = fctx.new_page(); fr.on("pageerror", lambda e: errors.append(f"friend: {e}"))
            fr.add_init_script(f"window.TRIBE_GITHUB_API = '{GH}'; window.TRIBE_GHMB_POLL_MS = 1500; try{{localStorage.removeItem('tribecode.afterJoin')}}catch(e){{}}")
            fr.add_init_script("(() => { const W = window.WebSocket; window.__socks = []; const F = function (u, p) { if (window.__off) u = 'ws://127.0.0.1:9/'; const s = p ? new W(u, p) : new W(u); window.__socks.push(s); return s; }; F.prototype = W.prototype; ['CONNECTING','OPEN','CLOSING','CLOSED'].forEach(k => F[k] = W[k]); window.WebSocket = F; })()")
            fr.goto(f"{BASE}/join/{inv}"); fr.wait_for_selector("#form:not(.hidden)"); fr.fill("#name", "Maya"); fr.click("#go")
            fr.wait_for_function(f"window.TribeClient && TribeClient.connected() && window.TribeGhMailbox && TribeClient.project() === '{pid}'", timeout=20000)
            ftok = fr.evaluate("TribeStore.get().server.token"); maya = fr.evaluate("TribeClient.state().me.id")
            fr.evaluate("document.querySelector('#ins-later') && document.querySelector('#ins-later').click()")

            # ---------- 1. the switch, on, from the card ----------
            host.evaluate(f"TribeWhere.open('{pid}', 'app')"); host.wait_for_selector("#whl-backup [data-ghmb='on']", timeout=15000)
            card = host.inner_text("#whl-backup .ghmb")
            for line in ["Keep the tribe going on GitHub when everyone’s offline", "Updates about every minute, not live.",
                         "GitHub stores these messages. The copy is private, but GitHub can read it.", "Each friend needs a GitHub account to write."]:
                assert line in card, (line, card)
            assert api(f"/ghmailbox?project={pid}", "PUT", {"project": pid, "on": True}, ftok)[0] == 403, "a friend can't turn it on"
            host.click("#whl-backup [data-ghmb='on']"); host.wait_for_selector("#whl-backup .ghmb[data-on='1']", timeout=10000)
            assert api(f"/ghmailbox?project={pid}", token=htok)[1]["on"] is True
            shot(host, "switch", "#whl-backup")
            st, r = api("/chat/general", "POST", {"text": "hello from camp"}, htok); assert st == 200, r
            st, r = api("/tasks", "POST", {"title": "Camp’s first task"}, htok); assert st == 200, r
            dm = "dm-" + "-".join(sorted([camp, maya]))
            st, r = api(f"/chat/{dm}", "POST", {"text": "a private hello only for maya"}, htok); assert st == 200, (st, r)
            def mirrored():
                f = fake()["files"].get("tribe-data", {})
                return "hello from camp" in f.get(f"{pid}/chat/general/_tribe.jsonl", "") and "Camp’s first task" in f.get(f"{pid}/tasks/_tribe.json", "")
            wait(mirrored, f"mirrored to tribe-data: {list(fake()['files'].get('tribe-data', {}).keys())}", 25)
            print("ok  1. switch on from the card (three lines); chat and tasks mirrored to the tribe-data line")

            # ---------- 2. the friend connects their own GitHub on this device ----------
            fr.evaluate("TribeGhMailbox.learn()"); fr.wait_for_function("TribeGhMailbox.info().on === true && TribeGhMailbox.info().repo === 'camp/pixel'", timeout=10000)
            fr.evaluate("(() => { const d = document.createElement('div'); d.id = 't-bk'; d.style.cssText = 'position:fixed;top:60px;left:8px;right:8px;z-index:9000;background:var(--surface);padding:12px;border:1px solid var(--edge);max-height:80vh;overflow:auto'; document.body.appendChild(d); TribeGitHubConnect.backup(d); })()")
            fr.wait_for_selector("#t-bk [data-ghmb='device']", timeout=10000)
            assert fr.is_disabled("#t-bk [data-ghmb='on']"), "only the owner or a lead switches"
            assert host.query_selector("#whl-backup [data-ghmb='device']") is None, "the tribe's computer needs no token of its own"
            fr.click("#t-bk [data-ghmb='device']"); fr.wait_for_selector("#ghc-sheet #ghmb-tok")
            assert "Your token stays on this device. It never goes to the tribe’s computer." in fr.inner_text("#ghc-sheet")
            fr.fill("#ghmb-tok", MAYA_TOK); fr.click("#ghmb-go")
            fr.wait_for_selector("#t-bk .ghmb-ok", timeout=10000)
            fr.evaluate("document.getElementById('t-bk').remove()")
            print("ok  2. the friend connected GitHub on this device")

            # ---------- 3. host off: the friend works through GitHub ----------
            srv.terminate(); srv.wait()
            fr.evaluate("window.__off = true; window.__socks.forEach(s => { try { s.close(); } catch (e) {} })")
            fr.wait_for_function("TribeGhMailbox.mode() === 'github'", timeout=30000)
            fr.wait_for_function("TribeStatus.now().label === 'Through GitHub · updates every minute'", timeout=15000)
            fr.evaluate("TribeStatus.refresh()")
            fr.evaluate("TribeClient.queue('/chat/general', { text: 'from maya through github', cid: TribeClient.newId() }, { kind: 'chat', ch: 'general' })")
            fr.evaluate("TribeGhMailbox.addTask({ title: 'Maya’s task through GitHub', status: 'todo' })")
            def friend_wrote():
                f = fake()["files"].get("tribe-data", {})
                return "from maya through github" in f.get(f"{pid}/chat/general/{maya}.jsonl", "") and "Maya’s task through GitHub" in f.get(f"{pid}/tasks/{maya}.jsonl", "")
            wait(friend_wrote, "the friend's message and task reach GitHub", 25)
            assert any(w["login"] == "maya" for w in fake()["writes"]), "written with Maya's own token"
            fr.wait_for_function("TribeClient.outbox().length === 0", timeout=10000)
            fr.wait_for_function("TribeStatus.now().key === 'github'", timeout=5000)
            if SHOTS:   # the status words where the friend sees them: the line under their name, and its card
                fr.set_viewport_size({"width": 1400, "height": 900}); fr.wait_for_timeout(600)
                fr.evaluate("document.querySelectorAll('.sheet-scrim, .tribehow, #tribe-how').forEach(x => x.remove())")
                fr.wait_for_function("/Through GitHub/.test((document.querySelector('#ub-st') || {}).textContent || '')", timeout=10000)
                fr.click("#ub-st"); fr.wait_for_timeout(500)
                shot(fr, "friend-status"); fr.keyboard.press("Escape"); fr.set_viewport_size({"width": 390, "height": 844})
            print("ok  3. host off: status 'Through GitHub · updates every minute'; message and task written through GitHub")

            # ---------- 4. an outsider writes into the repo ----------
            ev = {"t": "chat", "id": "gmallory0001", "by": "mallory", "at": "2026-11-30T12:00:00Z", "text": "from an outsider"}
            api("/_fake/inject", "POST", {"path": f"{pid}/chat/general/mallory.jsonl", "text": json.dumps(ev) + "\n", "login": "mallory"}, base=GH)
            forged = {"t": "chat", "id": "gforged00001", "by": camp, "at": "2026-11-30T12:00:01Z", "text": "forged as camp"}
            api("/_fake/inject", "POST", {"path": f"{pid}/chat/general/{maya}.jsonl", "text": open_file(pid, maya) + json.dumps(forged) + "\n", "login": "maya"}, base=GH)

            # ---------- 5. host back: folds them in ----------
            srv = start(); up()
            def folded():
                msgs = api("/chat/general?limit=200", token=htok)[1].get("messages", [])
                tasks = api("/tasks", token=htok)[1].get("tasks", [])
                return [m for m in msgs if m.get("text") == "from maya through github"] and any(t.get("title") == "Maya’s task through GitHub" for t in tasks) and msgs
            msgs = wait(folded, "the tribe's computer caught up from GitHub", 30)
            assert len([m for m in msgs if m.get("text") == "from maya through github"]) == 1, "once"
            assert not any(m.get("text") in ("from an outsider", "forged as camp") for m in msgs), "outsider and forgery refused"
            assert api(f"/ghmailbox?project={pid}", token=htok)[1]["rejected"] >= 2
            fctx.set_offline(False); fr.evaluate("window.__off = false; dispatchEvent(new Event('online'))")
            fr.wait_for_function("TribeClient.state().status === 'online'", timeout=30000)
            fr.wait_for_timeout(2500)
            assert fr.evaluate("TribeClient.outbox().length") == 0
            n = fr.evaluate("[...document.querySelectorAll('#chat-list .msg')].filter(x => /from maya through github/.test(x.textContent)).length")
            assert n <= 1, f"the friend sees it once ({n})"
            ftasks = api("/tasks", token=ftok)[1]["tasks"]; assert any(t["title"] == "Maya’s task through GitHub" for t in ftasks)
            allf = json.dumps(fake()["files"])
            assert "a private hello only for maya" not in allf, "DMs never reach GitHub"
            assert MAYA_TOK not in allf and CAMP_TOK not in allf and htok not in allf, "no token in the repo"
            tribe_files = subprocess.run(["grep", "-rl", MAYA_TOK, str(tmp / "tribe")], capture_output=True, text=True).stdout.strip()
            assert not tribe_files and MAYA_TOK not in (tmp / "log").read_text(), "the friend's token never reached the tribe's computer"
            print("ok  4-5. host back: friend's message and task folded in once; outsider and forgery refused; no DMs or tokens on GitHub")

            # ---------- 6. Publish to GitHub Pages ----------
            host.reload(); host.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeAppCore", timeout=20000)
            st, r = api(f"/projects/{pid}/app-config", "PUT", {"config": host.evaluate("TribeAppCore.normalize(TribeAppCore.template('habits'))"), "base": 0}, htok); assert st == 200, (st, r)
            api(f"/projects/{pid}/design-files/write", "POST", {"kind": "app"}, htok)
            host.evaluate(f"TribeWhere.open('{pid}', 'app')"); host.wait_for_selector("#whl-backup [data-ghmb='publish']", timeout=15000)
            host.click("#whl-backup [data-ghmb='publish']"); host.wait_for_selector("#whl-backup [data-ghmb-url]", timeout=20000)
            assert host.get_attribute("#whl-backup [data-ghmb-url]", "href") == "https://camp.github.io/pixel/"
            assert host.is_visible("#whl-backup [data-ghmb='copy']")
            s = fake(); assert "gh-pages" in s["refs"] and "index.html" in s["files"]["gh-pages"], list(s["files"].get("gh-pages", {}).keys())[:5]
            assert s["pages"].get("camp/pixel", {}).get("source", {}).get("branch") == "gh-pages"
            assert not any(k.startswith(".tribe") or k.endswith(".env") for k in s["files"]["gh-pages"])
            shot(host, "published", "#whl-backup")
            print("ok  6. Publish: gh-pages line, Pages on, the live address with Copy")
            b.close()
        bad = [e for e in errors if "Failed to fetch" not in e and "WebSocket" not in e and "NetworkError" not in e]
        assert not bad, bad
        print("e2e_ghmailbox: all ok")
    finally:
        srv.terminate(); ghs.terminate()

def open_file(pid, who):
    return fake()["files"].get("tribe-data", {}).get(f"{pid}/chat/general/{who}.jsonl", "")

if __name__ == "__main__":
    main()
