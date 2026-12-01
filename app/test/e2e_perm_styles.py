"""Who decides here: the one ladder (feat/permstyles: app/ui/decideladder-core.js, app/ui/decideladder.js,
server/groupstyle.js, server/living.js, server/approvals.js).
One tribe, four people (Camp, Maya, Bo, Kit) and one AI helper (Maya's), walking the five steps:
  1 One leader       Maya's change becomes "Ask to add"; Camp approves it; only Camp invites.
  2 Leader + helpers Maya (a helper) adds directly; Bo's change waits.
  3 Approval group   Camp, Maya and Kit approve, 2 needed: Bo's change shows "1 of 2 approvals", the second passes.
  4 Team vote        Bo has no vote: his answer doesn't count; Kit asks, Camp's yes makes 2 of 3 and it passes.
  5 Everyone         Bo adds directly, and Undo (History) puts the earlier version back.
The AI helper never counts as an approver or a voter. Tribe types pick the right step. The ladder in "How we decide"
and Settings on desktop, and on a 390x844 phone. Screenshots (TRIBE_SHOTS or docs/screenshots): perm-styles-*.png.
Usage: TRIBE_PORT_OFFSET=71 python3 app/test/e2e_perm_styles.py
"""
import json, os, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 6400 + int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or (ROOT / "docs" / "screenshots"))


def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if project: h["X-Project"] = project
    r = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=30) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")


def ok(r, what=""): assert r[0] == 200, f"{what}: {r}"; return r[1]


def git(*a, cwd=None):
    return subprocess.run(["git", *a], cwd=cwd, capture_output=True, text=True).stdout.strip()


def wait(fn, what, t=25):
    end = time.time() + t
    while time.time() < end:
        try:
            if fn(): return
        except Exception: pass
        time.sleep(0.2)
    raise AssertionError("timed out: " + what)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-ps-", dir="/tmp")); home = tmp / "home"; home.mkdir(); errors = []
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_GH": "1", "NO_PROXY": "127.0.0.1,localhost", "HOME": str(home), "TRIBE_LIVING_SQUASH_MS": "1", "TRIBE_NO_REVEAL": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        wait(lambda: api("/health")[0] == 200, "server")
        host = ok(api("/bootstrap", "POST", {"name": "Camp"}))["token"]
        pid = ok(api("/projects", "POST", {"name": "Game"}, token=host))["project"]["id"]
        (home / "Game").mkdir(); (home / "Game" / "index.html").write_text("<h1>Game</h1>\n")
        ok(api(f"/projects/{pid}/folder", "PUT", {"path": "~/Game", "gitInit": True}, token=host), "folder")
        folder = home / "Game"
        def join(name):
            d = ok(api("/invites", "POST", {"role": "builder", "maxUses": 1, "project": pid}, token=host))
            j = ok(api("/join", "POST", {"code": d["invite"]["code"], "name": name})); return j["token"], j["member"]["id"]
        (maya, maya_id), (bo, bo_id), (kit, kit_id) = join("Maya"), join("Bo"), join("Kit")
        camp_id = ok(api("/me", token=host))["member"]["id"]
        ag = ok(api("/agents", "POST", {}, token=maya, project=pid)); ai, ai_id = ag["token"], ag["agent"]["id"]
        L = f"/projects/{pid}/living"
        def save(tok, rel, text): return ok(api("/code/file", "PUT", {"path": rel, "text": text}, token=tok, project=pid), "save " + rel)
        def send(tok, msg): return ok(api(f"{L}/send", "POST", {"message": msg}, token=tok, project=pid), "send")
        def step(ladder): return ok(api("/groupstyle", "PUT", {"ladder": ladder}, token=host, project=pid), f"step {ladder}")
        def ap_of(key): return next(a for a in ok(api("/approvals", token=host))["approvals"] if a["kind"] == "living-merge" and a["status"] == "pending" and a["req"]["key"] == key)
        def counting_ids(): return ok(api("/groupstyle", token=host, project=pid))["decide"]["count"]

        # ---------- 1. One leader ----------
        v = step({"step": "one"})
        assert v["decide"]["step"] == "one" and v["decide"]["line"] == "Camp decides. Anyone can suggest.", v["decide"]
        r = save(maya, "style.css", "h1 { color: indigo }\n"); assert r.get("waiting"), ("one leader: Maya's change waits", r)
        send(maya, "Indigo title")
        a = ap_of("maya"); assert a["to"] == [camp_id], a
        assert api(f"{L}/waiting/maya/approve", "POST", {}, token=bo, project=pid)[0] == 403, "Bo can't approve"
        r = ok(api(f"{L}/waiting/maya/approve", "POST", {}, token=host, project=pid)); assert r.get("merged"), r
        assert (folder / "style.css").read_text() == "h1 { color: indigo }\n"
        assert api("/invites", "POST", {"role": "builder", "project": pid}, token=maya, project=pid)[0] == 403, "only the leader invites"
        assert ai_id not in counting_ids()["ids"], "the AI is never an approver"

        # ---------- 2. Leader + helpers ----------
        v = step({"step": "helpers", "helpers": [maya_id]})
        assert "Camp and Maya can add and approve" in v["decide"]["line"], v["decide"]["line"]
        r = save(maya, "style.css", "h1 { color: teal }\n"); assert not r.get("waiting"), ("a helper adds directly", r)
        assert (folder / "style.css").read_text() == "h1 { color: teal }\n"
        assert api("/invites", "POST", {"role": "builder", "project": pid}, token=maya, project=pid)[0] == 200, "a helper invites"
        r = save(bo, "bo.md", "# Bo\n"); assert r.get("waiting"), ("Bo's change waits", r)
        r = save(ai, "ai.md", "# from the AI\n"); assert r.get("waiting"), ("the AI suggests", r)

        # ---------- 3. Approval group, 2 of Camp, Maya and Kit ----------
        v = step({"step": "group", "approvers": [camp_id, maya_id, kit_id], "need": 2})
        assert v["decide"]["line"] == "Camp, Maya and Kit can approve. A change needs 2 of them. Anyone can suggest.", v["decide"]["line"]
        assert "council" not in v["decide"]["line"].lower()
        r = save(maya, "style.css", "h1 { color: ember }\n"); assert r.get("waiting"), "approval group: even an approver's change waits"
        send(bo, "Bo's notes")
        a = ap_of("bo"); assert sorted(a["to"]) == sorted([camp_id, maya_id, kit_id]) and a["progress"] == "0 of 2 approvals", a
        assert api(f"/approvals/{a['id']}/approve", "POST", {}, token=ai)[0] == 403, "the AI never approves"
        r = ok(api(f"{L}/waiting/bo/approve", "POST", {}, token=maya, project=pid)); assert r.get("counted") and r["progress"] == "1 of 2 approvals", r
        assert not (folder / "bo.md").exists(), "one approval is not enough"
        a = ap_of("bo"); assert a["progress"] == "1 of 2 approvals", a
        w = next(x for x in ok(api(L, token=maya, project=pid))["waiting"] if x["key"] == "bo"); assert w["answered"] and w["progress"] == "1 of 2 approvals", w

        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            def page(token, name, w=1400, h=900, phone=False):
                init = ("try { localStorage.setItem('tribecode.helpers.v1', JSON.stringify({flint:1,brain:1,ai:1}));"
                        " localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: '%s', onboarded: true, tour: {done: true}, server: {url: '%s', token: '%s'}})); } catch (e) {}") % (name, BASE, token)
                c = b.new_context(viewport={"width": w, "height": h}, is_mobile=phone, has_touch=phone)
                c.add_init_script(init); pg = c.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
                pg.goto(BASE + "/?skipIntro=1", wait_until="domcontentloaded", timeout=90000)
                pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeGroupStyle && window.TribeLadder && window.TribeRequests && window.TribeUI", timeout=45000)
                pg.evaluate(f"TribeProjects.switchTo('{pid}', 'home')"); pg.wait_for_timeout(700)
                return pg

            # the approval card with progress (Kit, an approver who hasn't answered)
            kp = page(kit, "Kit")
            kp.evaluate("""() => { const d = document.createElement('div'); d.id = 'ps-card'; d.style.cssText = 'position:fixed;left:24px;top:24px;width:560px;z-index:99999;background:var(--canvas);padding:12px'; document.body.appendChild(d); return TribeRequests.mount(d, { project: TribeClient.project(), bare: true }); }""")
            kp.wait_for_selector("#ps-card [data-rq='bo'] [data-rq-prog]", timeout=15000)
            assert "1 of 2 approvals" in kp.inner_text("#ps-card [data-rq='bo'] [data-rq-prog]")
            assert kp.locator("#ps-card [data-rq='bo'] [data-rq-act='approve']").count() == 1, ("Kit can still approve", kp.inner_text("#ps-card"))
            kp.locator("#ps-card [data-rq='bo']").screenshot(path=str(SHOTS / "perm-styles-progress.png"))
            kp.click("#ps-card [data-rq='bo'] [data-rq-act='approve']")
            wait(lambda: (folder / "bo.md").exists(), "the second approval adds Bo's change")
            kp.close()
            assert api(f"{L}/waiting/maya/approve", "POST", {}, token=bo, project=pid)[0] == 403, "Bo is not an approver"

            # ---------- 4. Team vote, Bo has no vote ----------
            for w in ok(api(L, token=host, project=pid))["waiting"]:
                api(f"{L}/waiting/{w['key']}/discard", "POST", {}, token=host, project=pid)
            v = step({"step": "vote", "novote": [bo_id], "pass": "majority"})
            c = counting_ids(); assert sorted(c["ids"]) == sorted([camp_id, maya_id, kit_id]) and c["kind"] == "vote", c
            assert ai_id not in c["ids"] and bo_id not in c["ids"]
            assert "Others can suggest, comment and react" in v["decide"]["line"], v["decide"]["line"]
            r = save(kit, "kit.md", "# Kit\n"); assert r.get("waiting"), r
            send(kit, "Kit's page")
            a = ap_of("kit"); assert a["progress"] == "1 of 3 votes · passes at 2", a
            assert api(f"/approvals/{a['id']}/approve", "POST", {}, token=bo)[0] == 403, "Bo's vote doesn't count"
            assert api(f"{L}/waiting/kit/approve", "POST", {}, token=bo, project=pid)[0] == 403
            assert ap_of("kit")["tally"]["yes"] == 1
            r = ok(api(f"{L}/waiting/kit/approve", "POST", {}, token=host, project=pid)); assert r.get("merged"), ("2 of 3: the vote passes", r)
            assert (folder / "kit.md").exists()

            # ---------- 5. Everyone ----------
            v = step({"step": "everyone"}); assert "Undo" in v["decide"]["line"]
            assert ok(api("/groupstyle", token=host, project=pid))["decide"]["count"] is None
            before = (folder / "index.html").read_text()
            r = save(bo, "index.html", "<h1>Bo was here</h1>\n"); assert not r.get("waiting"), ("everyone adds directly", r)
            assert (folder / "index.html").read_text() == "<h1>Bo was here</h1>\n"
            vers = ok(api(f"/projects/{pid}/versions", token=bo, project=pid))
            vl = vers.get("versions") or vers.get("list") or []
            prev = vl[1]["sha"] if len(vl) > 1 else None; assert prev, vers
            ok(api(f"/projects/{pid}/versions/{prev}/restore-file", "POST", {"path": "index.html"}, token=bo, project=pid), "Undo")
            assert (folder / "index.html").read_text() == before, "Undo put the earlier version back"
            r = save(ai, "ai2.md", "x\n"); assert not r.get("waiting"), ("Everyone: an AI helper follows its person", r, api(L, token=ai, project=pid)[1].get("can"), ok(api("/groupstyle", token=host, project=pid))["decide"]["people"])

            # ---------- tribe types pick the right step ----------
            for t, want in (("class", "one"), ("studio", "helpers"), ("company", "helpers"), ("open", "group"), ("friends", "everyone")):
                ok(api("/groupstyle/type", "POST", {"type": t}, token=host))
                tribe = ok(api("/groupstyle", token=host))["decide"]
                assert tribe["ladder"]["step"] == want, (t, tribe["ladder"])
                if t == "open": assert tribe["ladder"]["need"] == 2, tribe["ladder"]

            # ---------- the ladder in How we decide (desktop) ----------
            step({"step": "group", "approvers": [camp_id, maya_id, kit_id], "need": 2})
            pg = page(host, "Camp")
            pg.evaluate("TribeGroupStyle.open()"); pg.wait_for_selector("#gs-sheet #gs-dl .dl-card", timeout=15000)
            names = pg.eval_on_selector_all("#gs-dl [data-dl-step] .dl-t b", "l => l.map(e => e.textContent)")
            assert names == ["One leader", "Leader + helpers", "Approval group", "Team vote", "Everyone"], names
            assert pg.get_attribute("#gs-dl [data-dl-step='group']", "aria-checked") == "true"
            assert pg.locator("#gs-dl [data-dl-need]").count() == 3 and pg.locator("#gs-dl [data-dl-appr]").count() >= 4
            means = pg.inner_text("#gs-dl-means"); assert "can approve" in means and "2 of them" in means, means
            for bad in ("permission", "capability", "council"):
                assert bad not in pg.inner_text("#gs-dl").lower(), bad
            # pick Team vote, turn Bo's vote off, see the line change, save
            pg.click("#gs-dl [data-dl-step='vote']"); pg.wait_for_selector("#gs-dl [data-dl-vote]")
            pg.click(f"#gs-dl [data-dl-vote='{bo_id}']")
            assert pg.get_attribute(f"#gs-dl [data-dl-vote='{bo_id}']", "aria-pressed") == "false"
            assert "Others can suggest" in pg.inner_text("#gs-dl-means")
            pg.click("#gs-dl [data-dl-pass='two-thirds']")
            pg.click("#gs-dl-fine summary"); pg.wait_for_selector("#gs-dl-fine [data-dl-fine]")
            assert pg.locator(f"#gs-dl-fine [data-dl-row='p:{ai_id}']").count() == 0, "an AI helper has no row: it always suggests"
            pg.screenshot(path=str(SHOTS / "perm-styles-ladder-1400.png"))
            pg.click("#gs-sheet #gs-save"); pg.wait_for_function("(TribeGroupStyle.view() || {}).decide && TribeGroupStyle.view().decide.ladder && TribeGroupStyle.view().decide.ladder.step === 'vote'", timeout=10000)
            g = ok(api("/groupstyle", token=host, project=pid))["decide"]["ladder"]; assert g["pass"] == "two-thirds" and bo_id in g["novote"], g
            pg.click("#gs-sheet #gs-close"); pg.wait_for_selector("#gs-sheet", state="detached", timeout=8000)
            # the same ladder in Settings
            pg.evaluate("TribeSettings.open('admin')"); pg.wait_for_selector("#set-ladder .dl-card", timeout=15000)
            assert pg.get_attribute("#set-ladder [data-dl-step='vote']", "aria-checked") == "true"
            pg.close()

            # ---------- a 390x844 phone ----------
            ph = page(host, "Camp", 390, 844, phone=True)
            ph.evaluate("TribeGroupStyle.open()"); ph.wait_for_selector("#gs-sheet #gs-dl .dl-card", timeout=15000)
            assert ph.evaluate("[...document.querySelectorAll('#gs-sheet #gs-dl *')].every(e => e.getBoundingClientRect().right <= window.innerWidth + 1)"), "the ladder sticks out at 390px"
            ph.click("#gs-dl-fine summary"); ph.wait_for_timeout(200)
            small = ph.evaluate("[...document.querySelectorAll('#gs-dl button')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 36).map(e => e.className + ' ' + e.textContent).slice(0, 5)")
            assert not small, ("phone tap targets under 36px", small)
            ph.evaluate("document.querySelector('#gs-dl').scrollIntoView()"); ph.wait_for_timeout(200)
            ph.screenshot(path=str(SHOTS / "perm-styles-ladder-390.png"))
            ph.close()
            b.close()
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print("perm styles e2e: ok")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()


if __name__ == "__main__":
    main()
