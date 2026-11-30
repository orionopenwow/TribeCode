"""The living repo (p15, server/living.js, docs/LIVING-REPO.md). A local bare repo plays GitHub (TRIBE_GITHUB_GIT).
  1. Saves by the owner and a builder become readable versions with the right authors; a burst folds into one.
  2. "Leads and admins only": a builder's save waits on people/maya (not in the working files, still theirs to see),
     one approval card for the owner (API + inbox), Approve adds it to main and backs it up to the bare remote.
  3. "Ask for changes" tells the builder; Discard puts the line aside (recoverable).
  4. An AI helper's change always needs an OK; approving from the inbox (approvals API) adds it.
  5. A clash: Approve changes nothing and says it needs a person; Keep both puts both in.
  6. History: versions with authors, one file's history, Restore makes a new version (leads only under the rule).
  7. UI: the rule picker in the Backup on GitHub card, the waiting card in History, the inbox card; phone 390.
Screenshots: <scratch>/p15/git-*.png (TRIBE_SHOTS) or docs/screenshots/living-*.png
Usage: python3 app/test/e2e_living_repo.py
"""
import json, os, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 5890 + int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or (ROOT / "docs" / "screenshots"))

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

def wait(fn, what, t=20):
    end = time.time() + t
    while time.time() < end:
        try: v = fn()
        except Exception: v = None
        if v: return v
        time.sleep(0.25)
    raise AssertionError("timed out: " + what)

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-living-", dir="/tmp")); errors = []
    home, ghroot = tmp / "home", tmp / "github"
    (ghroot / "camp").mkdir(parents=True); home.mkdir()
    bare = ghroot / "camp" / "game.git"; git("init", "-q", "--bare", "-b", "main", str(bare))
    folder = home / "Game"; folder.mkdir()
    (folder / "index.html").write_text("<h1>Game</h1>\n<p>one</p>\n")
    (folder / "style.css").write_text("h1 { color: teal }\n")
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_GH": "1", "NO_PROXY": "127.0.0.1,localhost", "HOME": str(home),
           "TRIBE_GITHUB_GIT": str(ghroot), "TRIBE_SYNC_TICK_MS": "400", "TRIBE_SYNC_SAVE_MS": "300", "TRIBE_SYNC_RETRY_MS": "200", "TRIBE_LIVING_SQUASH_MS": "60000", "TRIBE_NO_REVEAL": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        wait(lambda: api("/health")[0] == 200, "server")
        host = ok(api("/bootstrap", "POST", {"name": "Camp"}))["token"]
        pid = ok(api("/projects", "POST", {"name": "Game"}, token=host))["project"]["id"]
        ok(api(f"/projects/{pid}/folder", "PUT", {"path": "~/Game", "gitInit": True}, token=host), "folder")
        def join(role, name):
            d = ok(api("/invites", "POST", {"role": role, "maxUses": 1, "project": pid}, token=host))
            return ok(api("/join", "POST", {"code": d["invite"]["code"], "name": name}))["token"]
        maya = join("builder", "Maya")
        L, V = f"/projects/{pid}/living", f"/projects/{pid}/versions"
        def save(tok, rel, text, msg=None):
            b = {"path": rel, "text": text}
            if msg: b["message"] = msg
            return ok(api("/code/file", "PUT", b, token=tok, project=pid), "save " + rel)
        def log(n=10, ref="main"): return git("log", f"-{n}", "--format=%an|%ae|%s", ref, cwd=folder).split("\n")

        # ---------- 1. readable versions with the right authors; a burst folds into one ----------
        save(host, "index.html", "<h1>Game</h1>\n<p>two</p>\n"); save(host, "index.html", "<h1>Game</h1>\n<p>three</p>\n")
        top = log(1)[0]; assert top.startswith("Camp|") and top.endswith("Camp edited index.html · 2 changes"), log(5)
        save(maya, "style.css", "h1 { color: ember }\n")
        top = log(1)[0]; assert top == "Maya|maya@users.noreply.tribecode|Maya edited style.css · 1 change", top
        assert log(2)[1].endswith("Camp edited index.html · 2 changes"), "Maya's save is its own version"
        save(host, "notes.md", "# Notes\n", msg="Start the notes"); assert log(1)[0].endswith("|Start the notes"), "the person's own words are kept"
        assert ".tribe" not in git("ls-tree", "-r", "--name-only", "HEAD", cwd=folder)

        # Backup on GitHub on (the bare remote plays GitHub)
        ok(api(f"/projects/{pid}/sync", "PUT", {"repo": "camp/game", "branch": "main", "mode": "auto", "trigger": "save"}, token=host), "backup on")
        save(host, "readme.md", "# Game\n")
        wait(lambda: git("rev-parse", "main", cwd=bare) == git("rev-parse", "main", cwd=folder) and not git("status", "--porcelain", cwd=folder), "first backup settles")

        # ---------- 2. "Leads and admins": a builder's change waits ----------
        assert api(L, "PUT", {"rule": "leads"}, token=maya)[0] == 403, "only a lead picks the rule"
        d = ok(api(L, "PUT", {"rule": "leads"}, token=host)); assert d["rule"] == "leads" and d["can"]["edit"], d
        d = ok(api(L, token=maya)); assert d["can"]["main"] is False and d["can"]["decide"] is False, d
        before = git("rev-parse", "main", cwd=folder)
        r = save(maya, "style.css", "h1 { color: indigo }\n"); assert r.get("waiting"), r
        assert (folder / "style.css").read_text() == "h1 { color: ember }\n", "the working files keep the main version"
        assert git("rev-parse", "main", cwd=folder) == before, "main didn't move"
        assert "Maya edited style.css" in git("log", "-1", "--format=%s", "people/maya", cwd=folder)
        f = ok(api("/code/file?path=style.css", token=maya, project=pid)); assert f["text"] == "h1 { color: indigo }\n" and f.get("waiting"), f
        f = ok(api("/code/file?path=style.css", token=host, project=pid)); assert f["text"] == "h1 { color: ember }\n" and not f.get("waiting"), f
        save(maya, "about.html", "<p>About</p>\n")   # a second save: same line
        assert not [a for a in ok(api("/approvals", token=host))["approvals"] if a["kind"] == "living-merge" and a["status"] == "pending"], "feat/requests: nothing is asked until Ask to add"
        ok(api(f"{L}/send", "POST", {}, token=maya), "Ask to add")
        aps = [a for a in ok(api("/approvals", token=host))["approvals"] if a["kind"] == "living-merge" and a["status"] == "pending"]
        assert len(aps) == 1 and aps[0]["byName"] == "Maya" and "Game" in aps[0]["title"] and "2 files" in aps[0]["details"] and host_id(host) in aps[0]["to"], aps
        inbox = ok(api("/notify/inbox", token=host))["items"]; assert any(i.get("approval") == aps[0]["id"] for i in inbox), "the card is in the owner's inbox"
        d = ok(api(L, token=host)); w = d["waiting"][0]; assert w["key"] == "maya" and w["files"] == 2 and w["status"] == "waiting", d
        lv = ok(api(f"{L}/waiting/maya", token=host)); assert "+h1 { color: indigo }" in lv["diff"] and len(lv["files"]) == 2, lv
        assert api(f"{L}/waiting/maya/approve", "POST", {}, token=maya)[0] == 403, "the builder can't approve their own"
        r = ok(api(f"{L}/waiting/maya/approve", "POST", {}, token=host)); assert r["merged"], r
        assert (folder / "style.css").read_text() == "h1 { color: indigo }\n" and (folder / "about.html").exists(), "added to main"
        assert git("rev-parse", "--verify", "--quiet", "people/maya", cwd=folder) == "", "the waiting line is done"
        assert "Maya edited" in git("log", "-3", "--format=%an %s", "main", cwd=folder), "Maya stays the author"
        wait(lambda: "about.html" in git("ls-tree", "-r", "--name-only", "main", cwd=bare), "approved changes backed up to GitHub")
        assert ok(api(f"/approvals/{aps[0]['id']}", token=host))["approval"]["status"] == "approved"

        # ---------- 3. Ask for changes; Discard ----------
        save(maya, "style.css", "h1 { color: red }\n"); ok(api(f"{L}/send", "POST", {}, token=maya))
        ok(api(f"{L}/waiting/maya/changes", "POST", {"note": "Keep the brand colours"}, token=host))
        items = ok(api("/notify/inbox", token=maya))["items"]
        assert any("asked for changes" in (i.get("title") or "").lower() and "brand" in (i.get("body") or "") for i in items), [i.get("title") for i in items][:8]
        d = ok(api(L, token=maya)); assert d["waiting"][0]["status"] == "changes" and d["waiting"][0]["mine"], d
        save(maya, "style.css", "h1 { color: coral }\n"); ok(api(f"{L}/send", "POST", {}, token=maya))   # Ask to add again
        assert any(a["kind"] == "living-merge" and a["status"] == "pending" for a in ok(api("/approvals", token=host))["approvals"])
        ok(api(f"{L}/waiting/maya/discard", "POST", {}, token=host))
        assert git("rev-parse", "--verify", "--quiet", "people/maya", cwd=folder) == "" and "refs/tribe/discarded/maya-" in git("for-each-ref", "refs/tribe", cwd=folder), "put aside, not lost"
        assert (folder / "style.css").read_text() == "h1 { color: indigo }\n"

        # ---------- 4. an AI helper's change always needs an OK (approved from the inbox) ----------
        ok(api(L, "PUT", {"rule": "everyone"}, token=host))
        ag = ok(api("/agents", "POST", {}, token=maya, project=pid)); atok, aname = ag["token"], ag["agent"]["name"]
        r = save(atok, "ai.js", "export const hi = 1;\n"); assert not r.get("waiting"), "Everyone: an AI helper's save lands"
        assert log(1)[0].startswith(f"{aname.split(' · ')[0]} (Maya’s AI)|"), log(1)
        ok(api(L, "PUT", {"rule": "leads"}, token=host))
        r = save(atok, "ai.js", "export const hi = 2;\n"); assert r.get("waiting"), r
        ap = wait(lambda: [a for a in ok(api("/approvals", token=host))["approvals"] if a["kind"] == "living-merge" and a["status"] == "pending"], "AI card")[0]
        ok(api(f"/approvals/{ap['id']}/approve", "POST", {"note": ""}, token=host))
        wait(lambda: (folder / "ai.js").read_text() == "export const hi = 2;\n", "approved from the inbox: added")
        wait(lambda: not ok(api(L, token=host))["waiting"], "nothing waiting")

        # ---------- 5. a clash ----------
        save(maya, "index.html", "<h1>Maya's game</h1>\n<p>three</p>\n"); ok(api(f"{L}/send", "POST", {}, token=maya))
        save(host, "index.html", "<h1>Camp's game</h1>\n<p>three</p>\n")
        r = ok(api(f"{L}/waiting/maya/approve", "POST", {}, token=host)); assert r.get("conflict") and "index.html" in r["conflict"]["files"], r
        assert (folder / "index.html").read_text().startswith("<h1>Camp's game</h1>") and "<<<<<<<" not in (folder / "index.html").read_text(), "nothing changed"
        assert ok(api(L, token=host))["waiting"][0]["status"] == "conflict"

        # ---------- 7. UI (desktop, then phone 390), while the clash is open ----------
        SHOTS.mkdir(parents=True, exist_ok=True)
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            def page(tok, name, vp):
                pg = b.new_page(viewport=vp); pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
                pg.add_init_script("try { localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: '%s', onboarded: true, tour: {done: true}, server: {url: '%s', token: '%s'}})); localStorage.setItem('tribecode.project:%s', '%s'); localStorage.setItem('tribecode.firstrun.done', '1') } catch (e) {}" % (name, BASE, tok, BASE, pid))
                pg.goto(BASE + "/?skipIntro=1"); pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeVersions && window.TribeGitHubConnect", timeout=25000)
                return pg
            pg = page(host, "Camp", {"width": 1360, "height": 900})
            # the rule picker in the Backup on GitHub card
            pg.evaluate("""() => { const d = document.createElement('div'); d.id = 'lv-test'; d.style.cssText = 'position:fixed;inset:24px auto auto 24px;width:460px;z-index:9999;padding:16px;background:var(--surface);border:1px solid var(--edge);border-radius:12px'; document.body.appendChild(d); return TribeGitHubConnect.backup(d, { pid: '%s' }); }""" % pid)
            pg.wait_for_selector("#lv-test [data-rule='leads'][aria-checked='true']")
            assert "waiting for your OK" in pg.inner_text("#lv-test .ghb-wait")
            pg.wait_for_timeout(200); pg.screenshot(path=str(SHOTS / "git-rule.png"), clip={"x": 0, "y": 0, "width": 560, "height": 520})
            pg.click("#lv-test [data-ghb='waiting']"); pg.wait_for_selector("#vr #vr-wait [data-wait='maya']"); pg.evaluate("document.getElementById('lv-test').remove()")
            pg.wait_for_selector("#vr-clash"); assert pg.locator("#vr-detail [data-res='both']").count() == 1
            pg.wait_for_timeout(250); pg.screenshot(path=str(SHOTS / "git-clash.png"))
            pg.click("#vr-detail [data-res='both']")
            wait(lambda: not ok(api(L, token=host))["waiting"], "clash done")
            t = (folder / "index.html").read_text(); assert "Maya's game" in t and "Camp's game" in t and "<<<<<<<" not in t and "=======" not in t, t
            pg.keyboard.press("Escape"); pg.wait_for_selector("#vr", state="detached")
            # a fresh waiting change: the waiting card in History, then the inbox card
            save(maya, "style.css", "h1 { color: plum }\n"); ok(api(f"{L}/send", "POST", {}, token=maya))
            pg.evaluate(f"TribeVersions.open('{pid}', {{ waiting: 'maya' }})"); pg.wait_for_selector("#vr-detail [data-wact='approve']")
            assert pg.locator("#vr-list [data-sha] .vr-av").count() > 3, "avatars on versions"
            assert "changes waiting for your ok" in pg.inner_text("#vr-wait").lower()
            pg.wait_for_timeout(250); pg.screenshot(path=str(SHOTS / "git-waiting.png"))
            # history: filter by person
            pg.select_option("#vr-who", "Maya")
            pg.wait_for_function("[...document.querySelectorAll('#vr-list [data-sha] .vr-t small')].every(x => x.textContent.startsWith('Maya ·'))", timeout=8000)
            assert all("Maya" in t for t in pg.locator("#vr-list [data-sha] .vr-t small").all_inner_texts()), "only Maya's versions"
            pg.select_option("#vr-who", ""); pg.wait_for_timeout(150)
            pg.screenshot(path=str(SHOTS / "git-history.png"))
            pg.keyboard.press("Escape"); pg.wait_for_selector("#vr", state="detached")
            # the inbox card
            pg.evaluate("window.TribeNotify && TribeNotify.openInbox()")
            pg.wait_for_selector("#nf-requests [data-lv-see]", timeout=10000)   # feat/requests: Requests at the top of the inbox
            assert pg.locator("#nf-requests .nf-living [data-decide='deny']").inner_text().strip() == "Ask for changes"
            pg.screenshot(path=str(SHOTS / "git-inbox.png"))
            pg.close()
            # phone 390: the owner's card, then approve from it
            ph = page(host, "Camp", {"width": 390, "height": 844})
            ph.evaluate("TribeNotify.openInbox()")
            ph.wait_for_selector("#nf-requests .nf-living [data-decide='approve']", timeout=10000)
            box = ph.locator("#nf-requests .rq-item").bounding_box(); assert box and box["x"] >= 0 and box["x"] + box["width"] <= 392, box
            assert ph.evaluate("document.documentElement.scrollWidth") <= 392, "no sideways scroll"
            ph.wait_for_timeout(250); ph.screenshot(path=str(SHOTS / "git-phone-card.png"))
            ph.click("#nf-requests .nf-living [data-decide='approve']")
            wait(lambda: (folder / "style.css").read_text() == "h1 { color: plum }\n", "approved from the phone")
            # phone: History with the rule shown read-only to the builder
            ph2 = page(maya, "Maya", {"width": 390, "height": 844})
            ph2.evaluate(f"TribeVersions.open('{pid}')"); ph2.wait_for_selector("#vr [data-sha]")
            assert ph2.locator("#vr-restore").count() == 0, "a builder under 'Leads' doesn't restore"
            assert ph2.evaluate("document.documentElement.scrollWidth") <= 392
            ph2.wait_for_timeout(250); ph2.screenshot(path=str(SHOTS / "git-phone-history.png"))
            b.close()

        # ---------- 6. History ----------
        d = ok(api(V, token=host)); assert d["kind"] == "git" and any(v["author"] == "Maya" for v in d["list"]) and any(v["author"] == "Camp" for v in d["list"]), d["list"][:3]
        one = ok(api(f"{V}?path=ai.js", token=host))["list"]; assert one and all("ai.js" in v["message"] or v["merge"] or "Added" in v["message"] for v in one), one
        old = next(v["sha"] for v in d["list"] if v["message"].endswith("Camp edited index.html · 2 changes"))
        assert api(f"{V}/{old}/restore", "POST", {}, token=maya)[0] == 403, "Leads only: a builder can't restore"
        n = len(d["list"]); r = ok(api(f"{V}/{old}/restore", "POST", {}, token=host))
        lst = ok(api(V, token=host))["list"]; assert len(lst) > n and lst[0]["message"].startswith("Restore the project"), lst[0]
        assert (folder / "index.html").read_text() == "<h1>Game</h1>\n<p>three</p>\n" and any(v["sha"] == d["list"][0]["sha"] for v in lst), "a new version, nothing lost"
        # never forced, no secrets
        save(host, "config.js", "x\n"); (folder / ".env").write_text("KEY=nope\n")
        save(host, "config.js", "y\n")
        assert ".env" not in git("ls-tree", "-r", "--name-only", "HEAD", cwd=folder), "secrets never become versions"
        wait(lambda: "config.js" in git("ls-tree", "-r", "--name-only", "main", cwd=bare), "saves back up")
        assert ".env" not in git("ls-tree", "-r", "--name-only", "main", cwd=bare)
        assert not errors, errors
        print("e2e_living_repo: OK")
    except Exception:
        print(open(tmp / "log").read()[-3000:]); raise
    finally:
        srv.terminate()

_hid = {}
def host_id(tok):
    if tok not in _hid: _hid[tok] = ok(api("/me", token=tok))["member"]["id"]
    return _hid[tok]

if __name__ == "__main__":
    main()
