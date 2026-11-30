"""Members (p16, server/team.js, app/ui/members.js): the Members page, leaving, handing over ownership, invite controls,
the plain "What roles can do" grid with presets and the activity log.

API (server-enforced):
  * builders get 403 on the Members list, removing, the grid and the activity log
  * the owner makes a friend admin; an admin takes someone out of a project and puts them back
  * removing someone from the tribe ends their key, their AI helper's key and their open connection; their invites end
  * anyone leaves a project (not their only one, not as its last lead) and the tribe (not the owner)
  * last-owner guard: the owner can't leave or be removed; only the owner hands over, with the tribe's name typed;
    the old owner becomes an admin and can't touch the new owner
  * the Company preset stops a builder inviting people or adding AI helpers (403); Studio gives it back
  * invite links: 1 day / 7 days / never, a number of uses (the 2nd use of a one-use link fails), Cancel
  * the activity log has joined, left, removed, role, owner, invite and settings entries, filters, no message text
UI: Members window (people, a person's actions, grid, invites, activity), the removed friend's page is told at once,
Leave project in the project circle menu, Settings › Account › Leave, the phone (390px) with no sideways scroll.
Usage: python app/test/e2e_members.py   (screenshots go to $SHOTS, default the scratchpad p16 folder when it exists)
"""
import json, os, signal, subprocess, sys, tempfile, time, urllib.request, urllib.error, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 5050 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = os.environ.get("SHOTS", "")
errors = []


def api(path, method="GET", body=None, token=None):
    h = {"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})}
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            try: return r.status, json.loads(raw or b"{}")
            except Exception: return r.status, {}
    except urllib.error.HTTPError as e:
        raw = e.read()
        try: return e.code, json.loads(raw or b"{}")
        except Exception: return e.code, {}


def ok(r, what=""):
    st, d = r
    assert st == 200, f"{what}: {st} {d}"
    return d


def no(r, what="", code=403):
    st, d = r
    assert st == code, f"{what}: expected {code}, got {st} {d}"
    return d


def wait_up():
    for _ in range(80):
        try:
            if api("/health")[0] == 200: return
        except Exception: pass
        time.sleep(0.25)
    raise AssertionError("server did not start")


def shot(page, name):
    if SHOTS:
        Path(SHOTS).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(SHOTS) / name))


def page_for(b, name, token, phone=False):
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2) if phone else b.new_context(viewport={"width": 1360, "height": 880})
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    pg.add_init_script(f"localStorage.setItem('tribecode.settings.v1', JSON.stringify({{name: '{name}', server: {{url: '{BASE}', token: '{token}'}}}}))")
    pg.goto(BASE + "/?skipIntro=1"); pg.wait_for_function("TribeClient.connected() && window.TribeMembers", timeout=25000)
    return pg


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-members-", dir="/tmp"))
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost"}
    log = open(tmp / "server.log", "w+")
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--name", "Camp Fire", "--ollama", "http://localhost:9"], stdout=log, stderr=subprocess.STDOUT, env=env)
    try:
        wait_up()
        host = ok(api("/bootstrap", "POST", {"name": "Orion"}), "bootstrap")["token"]
        host_id = ok(api("/me", token=host))["member"]["id"]
        tribe = ok(api("/me", token=host))["tribe"]["name"]
        pa = ok(api("/projects", "GET", token=host))["projects"][0]["id"]
        pb = ok(api("/projects", "POST", {"name": "Side Quest"}, token=host), "project B")["project"]["id"]
        inv = ok(api("/team/invites", "POST", {"expiry": "7d", "maxUses": 10}, token=host), "invite")["invite"]
        assert inv["usesLeft"] == 10 and inv["expires"] and inv["link"], inv
        code = inv["code"]
        people = {}
        for n in ["Ada", "Bo", "Cy", "Di"]:
            d = ok(api("/join", "POST", {"code": code, "name": n}), "join " + n)
            people[n] = (d["member"]["id"], d["token"])
        ada, ada_t = people["Ada"]; bo, bo_t = people["Bo"]; cy, cy_t = people["Cy"]; di, di_t = people["Di"]
        bo_ag = ok(api("/agents", "POST", {}, token=bo_t), "Bo's AI helper")
        bo_ag_t = bo_ag["token"]

        # ---- the list: leads only ----
        no(api("/team", token=bo_t), "builder reads Members")
        no(api("/team/activity", token=bo_t), "builder reads activity")
        no(api("/team/remove", "POST", {"member": cy}, token=bo_t), "builder removes")
        lst = ok(api("/team", token=host), "owner reads Members")
        byid = {m["id"]: m for m in lst["members"]}
        assert byid[host_id]["role"] == "owner" and byid[bo]["role"] == "builder", byid
        assert any(m["kind"] == "ai" and m["owner"] == bo for m in lst["members"]), "AI helpers are listed"
        assert byid[bo]["joined"] and byid[bo]["projects"] == "all", byid[bo]

        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            bo_pg = page_for(b, "Bo", bo_t)   # Bo's own page, to see the removal land at once

            # ---- change role ----
            ok(api("/team/role", "POST", {"member": ada, "role": "admin"}, token=host), "owner -> admin")
            assert ok(api("/team/me", token=ada_t))["lead"], "an admin is a lead"
            ok(api("/team", token=ada_t), "admin reads Members")

            # ---- remove from a project, put back ----
            ok(api("/team/project", "POST", {"member": cy, "project": pb, "on": False}, token=ada_t), "admin takes Cy out of B")
            assert pb not in [x["id"] for x in ok(api("/projects", token=cy_t))["projects"]], "Cy no longer sees B"
            ok(api("/team/project", "POST", {"member": cy, "project": pb, "on": True}, token=ada_t), "admin adds Cy back to B")
            assert pb in [x["id"] for x in ok(api("/projects", token=cy_t))["projects"]], "Cy sees B again"

            # ---- remove from the tribe: keys, helpers and connections end ----
            ok(api("/team/remove", "POST", {"member": bo}, token=ada_t), "admin removes Bo")
            no(api("/me", token=bo_t), "Bo's key no longer works", code=401)
            no(api("/me", token=bo_ag_t), "Bo's AI helper's key no longer works", code=401)
            assert not any(m["id"] == bo or m.get("owner") == bo for m in ok(api("/team", token=host))["members"]), "Bo and his helper are gone"
            bo_pg.wait_for_selector("#mb-gone", timeout=10000)
            assert "no longer" in bo_pg.text_content("#mb-gone").lower()
            msgs = ok(api("/chat/general", token=host))["messages"]
            assert any("no longer in the tribe" in (x.get("text") or "") for x in msgs), "a quiet line in chat"

            # ---- leave ----
            ok(api("/team/leave", "POST", {"project": pb}, token=cy_t), "Cy leaves B")
            mev = ok(api("/team/me", token=cy_t))
            assert [x["id"] for x in mev["projects"]] == [pa] and mev["projects"][0]["leave"], mev
            no(api("/team/leave", "POST", {"project": pa}, token=cy_t), "can't leave the only project", code=409)
            ok(api("/team/leave", "POST", {}, token=cy_t), "Cy leaves the tribe")
            no(api("/me", token=cy_t), "Cy's key ends", code=401)

            # ---- last-owner guard and handing over ----
            no(api("/team/leave", "POST", {}, token=host), "the owner can't leave", code=409)
            no(api("/team/remove", "POST", {"member": host_id}, token=ada_t), "nobody removes the owner")
            no(api("/team/owner", "POST", {"member": ada, "confirm": tribe}, token=ada_t), "only the owner hands over")
            no(api("/team/owner", "POST", {"member": ada, "confirm": "wrong name"}, token=host), "the tribe's name must be typed", code=400)
            ok(api("/team/owner", "POST", {"member": ada, "confirm": tribe.upper()}, token=host), "Orion hands over to Ada")
            assert ok(api("/team/me", token=ada_t))["owner"], "Ada owns it"
            hm = ok(api("/team/me", token=host))
            assert not hm["owner"] and hm["role"] == "admin" and hm["lead"], hm
            no(api("/team/leave", "POST", {}, token=ada_t), "the new owner can't leave", code=409)
            no(api("/team/role", "POST", {"member": ada, "role": "builder"}, token=host), "the old owner can't demote the new one")
            no(api("/team/remove", "POST", {"member": ada}, token=host), "…or remove her")
            assert ok(api("/perms", token=ada_t))["me"]["role"] == "host", "the owner acts at the top rank"

            # ---- the grid: presets change what a builder can do (server 403) ----
            g = ok(api("/team/perms", token=ada_t))
            assert g["preset"] == "studio" and len(g["rows"]) == 8, g
            ok(api("/team/invites", "POST", {"expiry": "1d", "maxUses": 1}, token=di_t), "a builder invites (Studio)")
            g = ok(api("/team/preset", "POST", {"preset": "company"}, token=ada_t), "Company preset")
            assert g["preset"] == "company", g
            no(api("/team/invites", "POST", {"expiry": "1d"}, token=di_t), "Company: a builder can't invite")
            no(api("/invites", "POST", {"project": "tribe"}, token=di_t), "Company: the old invite route agrees")
            no(api("/agents", "POST", {"kind": "codex", "label": "x"}, token=di_t), "Company: a builder can't add AI helpers")
            assert not ok(api("/perms", token=di_t))["me"]["caps"].get("calls.start") is None, "calls.start is a real row"
            g = ok(api("/team/perms", "PUT", {"row": "calls", "role": "builder", "on": False}, token=ada_t), "turn off Start calls for builders")
            assert g["preset"] == "custom" and not ok(api("/perms", token=di_t))["me"]["caps"].get("calls.start"), "a cell reaches the checks"
            no(api("/team/perms", "PUT", {"row": "calls", "role": "builder", "on": True}, token=di_t), "builders don't change the grid")
            ok(api("/team/preset", "POST", {"preset": "studio"}, token=ada_t), "Studio preset")
            ok(api("/team/invites", "POST", {"expiry": "1d"}, token=di_t), "Studio: a builder invites again")

            # ---- invites: expiry, uses, cancel ----
            one = ok(api("/team/invites", "POST", {"expiry": "1d", "maxUses": 1}, token=ada_t))["invite"]
            left = (time.mktime(time.strptime(one["expires"][:19], "%Y-%m-%dT%H:%M:%S")) - time.mktime(time.gmtime())) / 3600
            assert 23 <= left <= 25 and one["usesLeft"] == 1, (left, one)
            never = ok(api("/team/invites", "POST", {"expiry": "never", "maxUses": 0, "project": pb}, token=ada_t))["invite"]
            assert never["expires"] is None and never["usesLeft"] is None and never["projectName"] == "Side Quest", never
            ok(api("/join", "POST", {"code": one["code"], "name": "Eve"}), "one-use link, first use")
            st, _ = api("/join", "POST", {"code": one["code"], "name": "Fay"})
            assert st != 200, "one-use link refuses a second person"
            pend = ok(api("/team/invites", token=ada_t))["invites"]
            assert never["code"] in [i["code"] for i in pend] and one["code"] not in [i["code"] for i in pend], pend
            assert all(i["byName"] for i in pend)
            no(api(f"/team/invites/{never['code']}", "DELETE", token=di_t), "a builder can't cancel someone else's link")
            ok(api(f"/team/invites/{never['code']}", "DELETE", token=ada_t), "cancel")
            st, _ = api("/join", "POST", {"code": never["code"], "name": "Gus"})
            assert st != 200, "a cancelled link doesn't work"

            # ---- activity log ----
            act = ok(api("/team/activity", token=ada_t))["entries"]
            kinds = {e["kind"] for e in act}
            for k in ["joined", "left", "removed", "role", "owner", "invite", "settings"]:
                assert k in kinds, (k, kinds)
            assert all("excerpt" not in e and "text" not in e for e in act), "no message text"
            roles_only = ok(api("/team/activity?kind=role", token=ada_t))["entries"]
            assert roles_only and all(e["kind"] == "role" for e in roles_only), roles_only
            mine = ok(api(f"/team/activity?who={cy}", token=ada_t))["entries"]
            assert mine and all(cy in (e.get("by"), e.get("target")) for e in mine), mine

            # hand it back so the screenshots show the usual owner
            ok(api("/team/owner", "POST", {"member": host_id, "confirm": tribe}, token=ada_t), "Ada hands back to Orion")
            ok(api("/chat/general", "POST", {"text": "hi from Di"}, token=di_t))

            # ---- UI: desktop ----
            pg = page_for(b, "Orion", host)
            pg.evaluate("TribeMembers.open('people')"); pg.wait_for_selector("#mb-modal:not(.hidden) .mb-row", timeout=10000)
            assert pg.locator(".mb-row .mb-pill.r-owner").count() == 1 and pg.locator(".mb-row .mb-pill.r-admin").count() >= 1
            pg.fill("#mb-q", "di"); pg.wait_for_function("document.querySelectorAll('#mb-body .mb-row').length === 1")
            pg.fill("#mb-q", ""); pg.wait_for_function("document.querySelectorAll('#mb-body .mb-row').length > 2")
            pg.click(f".mb-row[data-id='{di}'] .mb-main"); pg.wait_for_selector(f".mb-row[data-id='{di}'] [data-mb-role]")
            assert pg.locator(f".mb-row[data-id='{di}'] [data-mb='remove']").count() == 1 and pg.locator(f".mb-row[data-id='{di}'] [data-mb='owner']").count() == 1
            shot(pg, "members-people.png")
            pg.select_option(f"[data-mb-role='{di}']", "mod")
            pg.wait_for_function(f"(document.querySelector(\".mb-row[data-id='{di}'] .mb-pill\")||{{}}).textContent === 'Mod'", timeout=8000)
            # remove from the tribe: the confirm sheet says what happens
            pg.click(f".mb-row[data-id='{di}'] [data-mb='remove']"); pg.wait_for_selector("#bk-remove")   # feat/betakit: the one remove sheet
            txt = pg.text_content("#bk-remove")
            assert "messages and work stay" in txt and "signed out" in txt and "AI helpers" in txt, txt
            shot(pg, "members-remove.png")
            pg.click("#bk-remove [data-bk='no']")
            pg.click(".mb-tab[data-mb-tab='roles']"); pg.wait_for_selector(".mb-grid .mb-cell")
            pg.click(".mb-preset[data-mb-preset='friends']"); pg.wait_for_selector(".mb-preset[data-mb-preset='friends'].on", timeout=8000)
            assert ok(api("/team/perms", token=host))["preset"] == "friends"
            shot(pg, "members-roles.png")
            pg.click(".mb-preset[data-mb-preset='studio']"); pg.wait_for_selector(".mb-preset[data-mb-preset='studio'].on", timeout=8000)
            pg.click(".mb-tab[data-mb-tab='invites']"); pg.wait_for_selector("[data-mb='make']")
            pg.click("[data-mb-exp='never']"); pg.select_option("#mb-uses", "5"); pg.click("[data-mb='make']")
            pg.wait_for_selector(".mb-newlink input", timeout=8000)
            assert pg.locator(".mb-inv").count() >= 1 and "never ends" in pg.text_content("#mb-body .mb-list")
            shot(pg, "members-invites.png")
            n0 = pg.locator(".mb-inv").count(); pg.click(".mb-inv [data-mb='cancel']")
            pg.wait_for_function(f"document.querySelectorAll('#mb-body .mb-inv').length === {n0 - 1}", timeout=8000)
            pg.click(".mb-tab[data-mb-tab='activity']"); pg.wait_for_selector(".mb-log li[data-kind]")
            assert "handed ownership" in pg.text_content(".mb-log") and "removed Bo from the tribe" in pg.text_content(".mb-log")
            pg.click("[data-mb-kind='owner']"); pg.wait_for_function("[...document.querySelectorAll('.mb-log li[data-kind]')].every(l => l.dataset.kind === 'owner')", timeout=8000)
            pg.click("[data-mb-kind='']")
            pg.wait_for_function("document.querySelectorAll('.mb-log li[data-kind]').length > 3", timeout=8000)
            shot(pg, "members-activity.png")
            pg.click("[data-mb='close']")
            # Settings › Tribe & admin › Members and Settings › Account › Leave
            pg.evaluate("TribeSettings.open('admin')"); pg.wait_for_selector("#set-members-open", timeout=8000)
            pg.click("#set-members-open"); pg.wait_for_selector("#mb-modal:not(.hidden)", timeout=8000); pg.click("[data-mb='close']")
            pg.evaluate("TribeSettings.open('account')"); pg.wait_for_selector("#set-leave-tribe", timeout=8000)
            assert pg.locator("#set-leave-t[disabled]").count() == 1 and "Hand ownership" in pg.text_content("#set-leave-tribe"), "the owner is told to hand over first"
            pg.evaluate("TribeSettings.close()")

            # Leave project from the project circle menu (Di, a mod in a tribe with two projects)
            dp = page_for(b, "Di", di_t)
            dp.wait_for_selector("#pj-rail [data-pj-open]", state="attached", timeout=15000)
            dp.evaluate(f"TribeShell.railMenu(document.querySelector('#pj-rail [data-pj-open=\"{pb}\"]') || document.querySelector('#pj-rail [data-pj-open]'), '{pb}', {{ x: 80, y: 200 }})")
            dp.wait_for_function("[...document.querySelectorAll('button, [role=menuitem]')].some(b => /Leave project/.test(b.textContent))", timeout=8000)
            dp.evaluate("[...document.querySelectorAll('button, [role=menuitem]')].find(b => /Leave project/.test(b.textContent)).click()")
            dp.wait_for_selector("#mb-confirm", timeout=8000); dp.click("#mb-confirm [data-cf='yes']")
            for _ in range(40):
                if pb not in [x["id"] for x in ok(api("/projects", token=di_t))["projects"]]: break
                time.sleep(0.25)
            else: raise AssertionError("Di left Side Quest from the menu")

            # Delete a project you own: the first one too (folded away, data kept), from the circle menu; never the last one
            assert next(x for x in ok(api("/team/me", token=host))["projects"] if x["id"] == pa)["del"], "the host may delete"
            assert not next(x for x in ok(api("/team/me", token=di_t))["projects"] if x["id"] == pa)["del"], "a mod may not"
            no(api(f"/projects/{pa}", "DELETE", {"confirm": "x"}, token=di_t), "a mod can't delete")
            pa_name = next(x for x in ok(api("/projects", token=host))["projects"] if x["id"] == pa)["name"]
            pg.evaluate("TribeProjects.refresh()"); pg.wait_for_selector(f"#pj-rail [data-pj-open='{pa}']", state="attached", timeout=10000)
            pg.evaluate(f"TribeShell.railMenu(document.querySelector('#pj-rail [data-pj-open=\"{pa}\"]'), '{pa}', {{ x: 80, y: 200 }})")
            pg.wait_for_function("[...document.querySelectorAll('button, [role=menuitem]')].some(b => /Delete project/.test(b.textContent))", timeout=8000)
            pg.evaluate("[...document.querySelectorAll('button, [role=menuitem]')].find(b => /Delete project/.test(b.textContent)).click()")
            pg.wait_for_selector("#ps-del-go:disabled", timeout=8000); pg.fill("#ps-confirm", pa_name); pg.click("#ps-del-go")
            for _ in range(40):
                if pa not in [x["id"] for x in ok(api("/projects", token=host))["projects"]]: break
                time.sleep(0.25)
            else: raise AssertionError("the first project was deleted from the menu")
            assert [x["id"] for x in ok(api("/projects", token=host))["projects"]] == [pb], "Side Quest is left"
            no(api(f"/projects/{pb}", "DELETE", {"confirm": "Side Quest"}, token=host), "never the last project", code=409)

            # ---- phone ----
            ph = page_for(b, "Orion", host, phone=True)
            ph.evaluate("TribeMembers.open('people')"); ph.wait_for_selector("#mb-modal:not(.hidden) .mb-row", timeout=10000)
            ph.click(f".mb-row[data-id='{ada}'] .mb-main"); ph.wait_for_selector(f".mb-row[data-id='{ada}'] .mb-detail")
            w = ph.evaluate("[document.documentElement.scrollWidth, innerWidth, document.querySelector('.mb-main-scroll').scrollWidth, document.querySelector('.mb-main-scroll').clientWidth]")
            assert w[0] <= w[1] + 1 and w[2] <= w[3] + 1, f"members fit 390px: {w}"
            cover = ph.evaluate("(() => { const e = document.elementFromPoint(195, 838); return e && e.closest('#mb-modal .mb-card') ? '' : (e ? e.outerHTML.slice(0, 160) + ' z=' + getComputedStyle(e.closest('[class]') || e).zIndex : 'none'); })()")
            assert not cover, f"the Members window covers the phone's bottom bar: {cover}"
            shot(ph, "members-phone.png")
            ph.click(".mb-tab[data-mb-tab='roles']"); ph.wait_for_selector(".mb-grid")
            w = ph.evaluate("[document.querySelector('.mb-scroll').scrollWidth, document.querySelector('.mb-scroll').clientWidth]")
            assert w[0] <= w[1] + 1, f"grid fits 390px: {w}"
            shot(ph, "members-phone-roles.png")
            ph.click(".mb-tab[data-mb-tab='invites']"); ph.wait_for_selector("[data-mb='make']")
            assert ph.evaluate("document.querySelector('.mb-main-scroll').scrollWidth <= document.querySelector('.mb-main-scroll').clientWidth + 1"), "invites fit"
            shot(ph, "members-phone-invites.png")
            b.close()
        assert not errors, errors
        print("e2e_members: OK")
    finally:
        try: srv.send_signal(signal.SIGTERM); srv.wait(10)
        except Exception: pass
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
