"""Requests (feat/requests: server/living.js, server/requests.js, app/ui/requests.js, docs/LIVING-REPO.md §5).
A local bare repo plays GitHub's git (TRIBE_GITHUB_GIT) and a tiny stand-in plays GitHub's API (pull requests).
  1. Rule "Leads and admins": a builder's save shows "Ask to add · 1" in Files › Code with a note prefilled; nothing is
     asked until she presses it. Then her bar says "waiting for Camp".
  2. With Backup on GitHub, the request is pushed as people/maya and opened as a pull request titled in plain words.
  3. The lead sees "Maya asks to add 1 change to Game" in the inbox's Requests and on the dashboard card, opens the
     diff, approves: main has the change with Maya as author, and the pull request is closed with a note.
  4. Phone 390: the lead's Requests in the inbox; Ask for changes notifies Maya (and comments on GitHub).
  5. Merged on GitHub: Get the latest brings the change in and closes the TribeCode request.
  6. A lead sees "Add to main" for files an AI helper wrote in the folder, and they go straight in.
  7. "Ask Maya to change this" from a file makes Maya's task, with the file linked, waiting for her Accept.
  8. A GitHub sign-in that can't open pull requests: one line on the request, everything else keeps working.
Screenshots: TRIBE_SHOTS or docs/screenshots (requests-*.png).
Usage: python3 app/test/e2e_requests.py
"""
import json, os, subprocess, tempfile, threading, time, urllib.request, urllib.error
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
PORT, GH_PORT = 6120 + OFF, 6121 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or (ROOT / "docs" / "screenshots"))
TOKEN = "gho_" + "R3qu3stsM0ck" * 3

# ---------- GitHub's API, the parts a request uses ----------
GH = {"pulls": {}, "comments": [], "no_pr": False}
class Mock(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def _send(self, code, obj):
        b = json.dumps(obj).encode(); self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(b))); self.end_headers(); self.wfile.write(b)
    def _go(self, method):
        n = int(self.headers.get("Content-Length") or 0); body = json.loads(self.rfile.read(n) or b"{}") if n else {}
        if (self.headers.get("Authorization") or "") != "Bearer " + TOKEN: return self._send(401, {"message": "Bad credentials"})
        p = self.path.split("?")[0]
        if p == "/user": return self._send(200, {"login": "camp-dev", "id": 1, "name": "Camp"})
        if p == "/repos/camp/game/pulls" and method == "POST":
            if GH["no_pr"]: return self._send(403, {"message": "Resource not accessible by personal access token"})
            num = len(GH["pulls"]) + 1
            GH["pulls"][num] = {"number": num, "title": body["title"], "head": body["head"], "base": body["base"], "body": body.get("body", ""), "state": "open", "merged": False, "html_url": f"https://github.com/camp/game/pull/{num}"}
            return self._send(201, GH["pulls"][num])
        if p.startswith("/repos/camp/game/pulls/"):
            pr = GH["pulls"].get(int(p.rsplit("/", 1)[1]))
            if not pr: return self._send(404, {"message": "Not Found"})
            if method == "PATCH": pr.update({k: v for k, v in body.items() if k == "state"})
            return self._send(200, pr)
        if p.startswith("/repos/camp/game/issues/") and p.endswith("/comments"):
            GH["comments"].append((int(p.split("/")[5]), body.get("body", ""))); return self._send(201, {"id": len(GH["comments"])})
        return self._send(404, {"message": "Not Found"})
    def do_GET(self): self._go("GET")
    def do_POST(self): self._go("POST")
    def do_PATCH(self): self._go("PATCH")

def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if project: h["X-Project"] = project
    r = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")

def ok(r, what=""):
    assert r[0] == 200, (what, r); return r[1]

def git(*a, cwd=None):
    env = {**os.environ, "GIT_AUTHOR_NAME": "t", "GIT_AUTHOR_EMAIL": "t@t", "GIT_COMMITTER_NAME": "t", "GIT_COMMITTER_EMAIL": "t@t"}
    return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True, env=env).stdout.strip()

def wait(fn, what, t=25):
    end = time.time() + t
    while time.time() < end:
        try: v = fn()
        except Exception: v = None
        if v: return v
        time.sleep(0.25)
    raise AssertionError("timed out: " + what)

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-requests-", dir="/tmp")); errors = []
    home, ghroot = tmp / "home", tmp / "github"
    (ghroot / "camp").mkdir(parents=True); home.mkdir()
    bare = ghroot / "camp" / "game.git"; git("init", "-q", "--bare", "-b", "main", str(bare))
    folder = home / "Game"; folder.mkdir()
    (folder / "index.html").write_text("<h1>Game</h1>\n")
    (folder / "style.css").write_text("h1 { color: teal }\n")
    mock = ThreadingHTTPServer(("127.0.0.1", GH_PORT), Mock); threading.Thread(target=mock.serve_forever, daemon=True).start()
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_GH": "1", "NO_PROXY": "127.0.0.1,localhost", "HOME": str(home),
           "TRIBE_GITHUB_GIT": str(ghroot), "TRIBE_GITHUB_API": f"http://127.0.0.1:{GH_PORT}", "TRIBE_SYNC_TICK_MS": "400", "TRIBE_SYNC_SAVE_MS": "300",
           "TRIBE_SYNC_RETRY_MS": "200", "TRIBE_LIVING_SQUASH_MS": "60000", "TRIBE_REQUESTS_CHECK_MS": "200", "TRIBE_NO_REVEAL": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        wait(lambda: api("/health")[0] == 200, "server")
        host = ok(api("/bootstrap", "POST", {"name": "Camp"}))["token"]
        pid = ok(api("/projects", "POST", {"name": "Game"}, token=host))["project"]["id"]
        ok(api(f"/projects/{pid}/folder", "PUT", {"path": "~/Game", "gitInit": True}, token=host), "folder")
        d = ok(api("/invites", "POST", {"role": "builder", "maxUses": 1, "project": pid}, token=host))
        maya = ok(api("/join", "POST", {"code": d["invite"]["code"], "name": "Maya"}))["token"]
        maya_id = ok(api("/me", token=maya))["member"]["id"]
        L = f"/projects/{pid}/living"
        def save(tok, rel, text): return ok(api("/code/file", "PUT", {"path": rel, "text": text}, token=tok, project=pid), "save " + rel)
        def pending(): return [a for a in ok(api("/approvals", token=host))["approvals"] if a["kind"] == "living-merge" and a["status"] == "pending"]
        save(host, "readme.md", "# Game\n")
        # Backup on GitHub, with the owner's GitHub sign-in (the stand-in API)
        ok(api("/github/token", "POST", {"token": TOKEN}, token=host), "GitHub sign-in")
        ok(api(f"/projects/{pid}/sync", "PUT", {"repo": "camp/game", "branch": "main", "mode": "auto", "trigger": "save"}, token=host), "backup on")
        save(host, "readme.md", "# Game\n\nA game.\n")
        wait(lambda: git("rev-parse", "main", cwd=bare) == git("rev-parse", "main", cwd=folder) and not git("status", "--porcelain", cwd=folder), "first backup settles")
        ok(api(L, "PUT", {"rule": "leads"}, token=host))

        # ---------- 1. a builder's save: "Ask to add", nothing asked yet ----------
        r = save(maya, "style.css", "h1 { color: indigo }\n"); assert r.get("waiting"), r
        m = ok(api(L, token=maya))["mine"]; assert m["mode"] == "ask" and m["unsent"] == 1 and m["suggestion"] == "Changed style.css", m
        assert not pending(), "nothing is asked until Ask to add"
        assert not ok(api(L, token=host))["waiting"], "a draft is private"
        m = ok(api(L, token=host))["mine"]; assert m["mode"] == "add" and m["unsent"] == 0, m
        SHOTS.mkdir(parents=True, exist_ok=True)
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            def page(tok, name, vp):
                pg = b.new_page(viewport=vp); pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
                pg.add_init_script("try { localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: '%s', onboarded: true, tour: {done: true}, server: {url: '%s', token: '%s'}})); localStorage.setItem('tribecode.project:%s', '%s'); localStorage.setItem('tribecode.firstrun.done', '1') } catch (e) {}" % (name, BASE, tok, BASE, pid))
                pg.goto(BASE + "/?skipIntro=1"); pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeRequests && window.TribeCodeFiles", timeout=25000)
                return pg
            def code(pg): pg.evaluate("TribeApp.show('docs'); TribeCodeFiles.set('code')"); pg.wait_for_selector("#cf-code")

            mp = page(maya, "Maya", {"width": 1400, "height": 900}); code(mp)
            mp.wait_for_selector("#cf-rq [data-rq-go]", timeout=15000)
            go = mp.locator("#cf-rq [data-rq-go]"); assert go.inner_text().replace("\n", " ").strip() == "Ask to add 1", go.inner_text()
            assert mp.input_value("#cf-rq .rq-msg") == "Changed style.css"
            assert "1 change" in mp.inner_text("#cf-rq .rq-sum") and "+1" in mp.inner_text("#cf-rq .rq-sum")
            mp.wait_for_timeout(250); mp.locator("#cf-code").screenshot(path=str(SHOTS / "requests-ask.png"))
            mp.fill("#cf-rq .rq-msg", "Brighter title"); go.click()
            ap = wait(lambda: pending(), "the request card")[0]
            assert ap["title"] == "Maya asks to add 1 change to Game" and ap["req"]["message"] == "Brighter title" and ap["req"]["files"] == ["style.css"], ap
            mp.wait_for_selector("#cf-rq [data-rq-status='waiting']", timeout=10000)
            assert "waiting for Camp" in mp.inner_text("#cf-rq"), mp.inner_text("#cf-rq")
            mp.wait_for_timeout(200); mp.locator("#cf-rq").screenshot(path=str(SHOTS / "requests-waiting.png"))

            # ---------- 2. GitHub: pushed as people/maya, a pull request in plain words ----------
            pr = wait(lambda: GH["pulls"].get(1), "the pull request")
            assert pr["title"] == "Maya asks to add 1 change to Game" and pr["head"] == "people/maya" and pr["base"] == "main" and "Brighter title" in pr["body"], pr
            assert git("rev-parse", "people/maya", cwd=bare) == git("rev-parse", "people/maya", cwd=folder), "the line is on GitHub"
            wait(lambda: (ok(api(L, token=host))["waiting"] or [{}])[0].get("pr"), "the request knows its pull request")

            # ---------- 3. the lead: Requests in the inbox and on the dashboard; Open; Approve ----------
            hp = page(host, "Camp", {"width": 1400, "height": 900})
            hp.evaluate("TribeNotify.openInbox()"); hp.wait_for_selector("#nf-requests .rq-item", timeout=10000)
            t = hp.inner_text("#nf-requests"); assert "requests" in t.lower() and "Maya asks to add 1 change to Game" in t and "Brighter title" in t and "style.css" in t, t
            assert hp.locator("#nf-requests [data-decide='approve']").count() == 1 and hp.locator("#nf-requests [data-decide='deny']").inner_text().strip() == "Ask for changes"
            assert hp.locator("#nf-list .nf-item .nf-living").count() == 0, "the card shows once, in Requests"
            hp.wait_for_timeout(250); hp.screenshot(path=str(SHOTS / "requests-inbox.png"))
            hp.keyboard.press("Escape"); hp.wait_for_timeout(300)
            hp.evaluate("TribeApp.show('home')"); hp.wait_for_selector("#pj-req-slot .rq-item", timeout=15000)
            def shot(sel, name):
                for _ in range(6):
                    try: hp.locator(sel).scroll_into_view_if_needed(); hp.wait_for_timeout(250); hp.locator(sel).screenshot(path=str(SHOTS / name)); return
                    except Exception: hp.wait_for_timeout(500)   # the dashboard may redraw under it
                raise AssertionError("no screenshot of " + sel)
            shot("#pj-req-slot .rq-card", "requests-card.png")
            # the component API (a lane of a bigger board can mount it): count, list, a bare mount
            assert hp.evaluate("TribeRequests.count()") == 1 and hp.evaluate("TribeRequests.list().then(l => l.map(r => r.key))") == ["maya"]
            hp.evaluate("() => { const d = document.createElement('div'); d.id = 'rq-lane'; document.body.appendChild(d); return TribeRequests.mount(d, { bare: true }); }")
            assert hp.locator("#rq-lane .rq-item").count() == 1 and hp.locator("#rq-lane .rq-bar").count() == 0; hp.evaluate("document.getElementById('rq-lane').remove()")
            hp.click("#pj-req-slot [data-rq-open]"); hp.wait_for_selector("#vr #vr-detail .vr-diff", timeout=10000)
            assert "+h1 { color: indigo }" in hp.inner_text("#vr-detail .vr-diff")
            hp.keyboard.press("Escape"); hp.wait_for_selector("#vr", state="detached")
            hp.click("#pj-req-slot [data-rq-act='approve']")
            wait(lambda: (folder / "style.css").read_text() == "h1 { color: indigo }\n", "approved: in the main version")
            assert "Maya|Maya edited style.css" in git("log", "-40", "--format=%an|%s", "main", cwd=folder), "Maya stays the author"
            wait(lambda: GH["pulls"][1]["state"] == "closed", "the pull request closes")
            assert any(n == 1 and "Added to the main version" in c for n, c in GH["comments"]), GH["comments"]
            hp.wait_for_selector("#pj-req-slot .rq-item", state="detached", timeout=10000)
            mp.wait_for_selector("#cf-rq [data-rq-status]", state="detached", timeout=10000)

            # ---------- 4. phone 390: Requests in the inbox, Ask for changes ----------
            save(maya, "about.html", "<p>About</p>\n"); ok(api(f"{L}/send", "POST", {"message": "An about page"}, token=maya))
            wait(lambda: GH["pulls"].get(2), "a second pull request")
            ph = page(host, "Camp", {"width": 390, "height": 844})
            ph.evaluate("TribeNotify.openInbox()"); ph.wait_for_selector("#nf-requests .rq-item [data-decide='deny']", timeout=10000)
            box = ph.locator("#nf-requests .rq-item").bounding_box(); assert box and box["x"] >= 0 and box["x"] + box["width"] <= 392, box
            assert ph.evaluate("document.documentElement.scrollWidth") <= 392, "no sideways scroll"
            for sel in ("[data-decide='approve']", "[data-decide='deny']", "[data-lv-discard]"):
                assert ph.locator(f"#nf-requests {sel}").bounding_box()["height"] >= 36, sel
            ph.wait_for_timeout(250); ph.screenshot(path=str(SHOTS / "requests-phone.png"))
            ph.fill("#nf-requests .rq-note", "Add a back link")
            ph.click("#nf-requests [data-decide='deny']")
            wait(lambda: ok(api(L, token=maya))["mine"]["status"] == "changes", "asked for changes")
            items = ok(api("/notify/inbox", token=maya))["items"]
            assert any("asked for changes" in (i.get("title") or "").lower() and "back link" in (i.get("body") or "") for i in items), [i.get("title") for i in items][:6]
            wait(lambda: any(n == 2 and "asked for changes" in c and "back link" in c for n, c in GH["comments"]), "a comment on GitHub")
            m = ok(api(L, token=maya))["mine"]; assert m["mode"] == "ask" and m["unsent"] == 1 and m["note"].endswith("back link"), m
            ph.close()

            # ---------- 5. merged on GitHub: Get the latest closes the request ----------
            save(maya, "about.html", "<p>About</p>\n<a href='/'>Back</a>\n"); ok(api(f"{L}/send", "POST", {}, token=maya))
            wait(lambda: git("rev-parse", "people/maya", cwd=bare) == git("rev-parse", "people/maya", cwd=folder), "the line updated on GitHub")
            assert len(GH["pulls"]) == 2 and GH["pulls"][2]["state"] == "open", "the same pull request"
            wait(lambda: git("rev-parse", "main", cwd=bare) == git("rev-parse", "main", cwd=folder), "main backed up")
            work = tmp / "gh-merge"; git("clone", "-q", str(bare), str(work))
            git("merge", "-q", "--no-ff", "-m", "Merge pull request #2", "origin/people/maya", cwd=work); git("push", "-q", "origin", "main", cwd=work)
            GH["pulls"][2].update({"state": "closed", "merged": True})
            wait(lambda: api(f"/projects/{pid}/sync/pull", "POST", {}, token=host)[0] == 200, "Get the latest")   # an automatic backup may be running
            wait(lambda: not ok(api(L, token=host))["waiting"], "the request closes")
            assert "Back" in (folder / "about.html").read_text(), "the change came in"
            assert git("rev-parse", "--verify", "--quiet", "people/maya", cwd=folder) == ""
            assert ok(api(f"/approvals/{pending_id(host, 'An about page')}", token=host))["approval"]["status"] == "closed"

            # ---------- 6. a lead: "Add to main" goes straight in ----------
            ok(api(f"/projects/{pid}/sync", "PUT", {"mode": "manual"}, token=host), "backup by hand for a moment")   # an automatic backup takes loose files with it
            time.sleep(1)
            (folder / "game.js").write_text("export const speed = 3;\n")   # an AI helper wrote it in the folder
            m = ok(api(L, token=host))["mine"]; assert m["mode"] == "add" and m["unsent"] == 1, m
            code(hp); hp.wait_for_selector("#cf-rq [data-rq-go]", timeout=15000)
            assert hp.locator("#cf-rq [data-rq-go]").inner_text().replace("\n", " ").strip() == "Add to main 1"
            hp.wait_for_timeout(200); hp.locator("#cf-rq").screenshot(path=str(SHOTS / "requests-add.png"))
            hp.fill("#cf-rq .rq-msg", "Faster player"); hp.click("#cf-rq [data-rq-go]")
            wait(lambda: git("log", "-1", "--format=%an|%s", "main", cwd=folder) == "Camp|Faster player", "added to main")
            assert "game.js" not in git("status", "--porcelain", cwd=folder) and not pending()   # TribeCode keeps TRIBE_CONTEXT.md up to date by itself
            hp.wait_for_selector("#cf-rq [data-rq-go]", state="detached", timeout=10000)

            # ---------- 7. "Ask Maya to change this" from a file ----------
            hp.evaluate("TribeCodeFiles.set('code')"); hp.wait_for_selector("#cf-tree [data-path='index.html']", timeout=15000)
            hp.click("#cf-tree [data-path='index.html']"); hp.wait_for_selector("#cf-askchg")
            hp.click("#cf-askchg"); hp.wait_for_selector("#rq-ask [data-to]")
            hp.click(f"#rq-ask [data-to='{maya_id}']"); hp.fill("#rq-ask-note", "Make the title bigger")
            assert hp.inner_text("#rq-ask-go") == "Ask Maya to change this"
            hp.wait_for_timeout(200); hp.locator("#rq-ask").screenshot(path=str(SHOTS / "requests-askchange.png"))
            hp.click("#rq-ask-go"); hp.wait_for_selector("#rq-ask", state="detached")
            tk = wait(lambda: [t for t in ok(api("/tasks", token=maya, project=pid))["tasks"] if (t.get("link") or {}).get("path") == "index.html"], "Maya's task")[0]
            assert tk["assignee"] == maya_id and tk["accept"] == "pending" and "Make the title bigger" in tk["title"] and "index.html" in tk["body"], tk
            assert any(i.get("type") == "task-assigned" and i.get("ref") == tk["id"] for i in ok(api("/notify/inbox", token=maya))["items"]), "Maya is asked to accept"
            assert api("/requests/change", "POST", {"project": pid, "to": "nobody"}, token=maya)[0] == 400
            b.close()

        # ---------- 8. a sign-in that can't open pull requests: one line, still works here ----------
        ok(api(f"/projects/{pid}/sync", "PUT", {"mode": "auto"}, token=host), "backup on again")
        GH["no_pr"] = True
        save(maya, "index.html", "<h1>Game!</h1>\n"); ok(api(f"{L}/send", "POST", {}, token=maya))
        w = wait(lambda: [x for x in ok(api(L, token=host))["waiting"] if x.get("gh")], "the one line")[0]
        assert "can’t put requests on GitHub" in w["gh"] and "stays a request here" in w["gh"] and not w.get("pr"), w
        ok(api(f"{L}/waiting/maya/approve", "POST", {}, token=host)); assert (folder / "index.html").read_text() == "<h1>Game!</h1>\n"
        assert TOKEN not in open(tmp / "log").read(), "the token is never logged"
        assert not errors, errors
        print("e2e_requests: OK")
    except Exception:
        print(open(tmp / "log").read()[-3000:]); raise
    finally:
        srv.terminate(); mock.shutdown()

def pending_id(tok, message):
    return next(a["id"] for a in ok(api("/approvals", token=tok))["approvals"] if a["kind"] == "living-merge" and (a.get("req") or {}).get("message") == message)

if __name__ == "__main__":
    main()
