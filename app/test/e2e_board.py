"""The Board (feat/board: server/lanes.js, app/ui/lanes.js, app/ui/lanes-core.js, docs/BOARD-RESEARCH.md).
Host Camp (a lead), builder Maya, in the project "Game" (a folder, rule "Leads and admins").
  1. "let's go with the blue theme": Maya taps Save to board under it, the sheet guesses Decisions, and it lands in the
     Decisions lane with "See in chat", which goes back to the message.
  2. "what if the hero could double jump": Save to board from the message's ••• menu lands in Ideas.
  3. A prompt saved from chat into Prompts, then Use copies its text and counts the use.
  4. A Plan update proposed by Maya; Camp accepts it: VISION.md and TRIBE_CONTEXT.md include it.
  5. Requests lane: Maya's waiting request shows, and Camp's Approve there adds it to the main version.
  6. Our principles: Camp edits them (TRIBE_CONTEXT.md follows); read-only for Maya; Maya flags an item, Camp resolves it.
  7. Phone 390: one list with lane chips and counts, no sideways scroll.
  8. Maya's AI helper adds an idea with the MCP tool board_add; with its Tasks switch off it is refused.
  9. Board nav pass (docs/BOARD-NAV-PASS.md): no tab row on the Board, one header (Board · count · New ▾ · •••), Our
     principles as one line that opens in place, one lane row (counts only when >0, the last lanes fold into More on a
     narrow column), no counts strip (group headers count, Overdue is a red count that filters, ••• › Show stats),
     New ▾ opens any lane's add line, every other view two taps away in •••, and the same order on a phone.
Screenshots: docs/screenshots/board-desktop.png, board-phone.png, board-save.png (or TRIBE_SHOTS).
Usage: python3 app/test/e2e_board.py
"""
import json, os, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 6460 + int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or (ROOT / "docs" / "screenshots"))
errors = []

def api(path, method="GET", body=None, token=None, project=None, raw=False):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if project: h["X-Project"] = project
    r = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=60) as x:
            b = x.read(); return x.status, (b.decode() if raw else json.loads(b or b"{}"))
    except urllib.error.HTTPError as e:
        b = e.read(); return e.code, (b.decode() if raw else json.loads(b or b"{}"))

def ok(r, what=""): assert r[0] == 200, (what, r); return r[1]

def wait(fn, what, t=20):
    end = time.time() + t
    while time.time() < end:
        try: v = fn()
        except Exception: v = None
        if v: return v
        time.sleep(0.25)
    raise AssertionError("timed out: " + what)

def named(page, name):
    page.add_init_script("if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: %r}))" % name)

def chat(page):
    page.evaluate("TribeApp.view() !== 'chat' && TribeApp.show('chat')")
    return page

def tabs_text(page):
    return page.evaluate("[...document.querySelectorAll('#view-tabs [data-tab]')].map(b => [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim())")

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-board-", dir="/tmp")); home = tmp / "home"; home.mkdir()
    folder = home / "Game"; folder.mkdir()
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_GH": "1", "NO_PROXY": "127.0.0.1,localhost", "HOME": str(home),
           "TRIBE_CONTEXT_DEBOUNCE_MS": "200", "TRIBE_LIVING_SQUASH_MS": "60000", "TRIBE_NO_REVEAL": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        wait(lambda: api("/health")[0] == 200, "server", 40)
        camp = ok(api("/bootstrap", "POST", {"name": "Camp"}))["token"]
        pid = ok(api("/projects", "POST", {"name": "Game"}, token=camp))["project"]["id"]
        ok(api(f"/projects/{pid}/folder", "PUT", {"path": "~/Game", "gitInit": True}, token=camp), "folder")
        inv = ok(api("/invites", "POST", {"role": "builder", "maxUses": 1, "project": pid}, token=camp))["invite"]
        maya = ok(api("/join", "POST", {"code": inv["code"], "name": "Maya"}))["token"]
        A = lambda path, method="GET", body=None, token=camp, raw=False: api(path, method, body, token, pid, raw)
        L = f"/projects/{pid}/living"
        ok(A("/code/file", "PUT", {"path": "readme.md", "text": "# Game\n"}), "first save"); ok(A("/code/file", "PUT", {"path": "style.css", "text": "h1 { color: teal }\n"}), "style")
        ok(A(L, "PUT", {"rule": "leads"}))
        ok(A("/code/file", "PUT", {"path": "style.css", "text": "h1 { color: indigo }\n"}, token=maya), "maya saves")
        ok(A(f"{L}/send", "POST", {"message": "Brighter title"}, token=maya), "maya asks to add")
        say = lambda tok, text: ok(A("/chat/general", "POST", {"text": text}, token=tok), "say")["message"]

        # ---------- the API basics ----------
        v = ok(A("/lanes", token=maya)); assert v["canLead"] is False and "plain words" in v["principles"]["text"], v["principles"]
        assert ok(A("/lanes"))["canLead"] is True
        assert A("/lanes/principles", "PUT", {"text": "x"}, token=maya)[0] == 403, "a builder can't edit the principles"

        SHOTS.mkdir(parents=True, exist_ok=True)
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            def page(tok, name, phone=False):
                vp = {"width": 390, "height": 844} if phone else {"width": 1400, "height": 900}
                ctx = b.new_context(viewport=vp, is_mobile=phone, has_touch=phone, device_scale_factor=2 if phone else 1)
                ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
                ctx.add_init_script("try { localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: '%s', onboarded: true, theme: 'dark', tour: {done: true}, checklist: {setup: true}, server: {url: '%s', token: '%s'}})); localStorage.setItem('tribecode.project:%s', '%s'); localStorage.setItem('tribecode.firstrun.done', '1') } catch (e) {}" % (name, BASE, tok, BASE, pid))
                pg = ctx.new_page(); named(pg, name); pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
                pg.goto(BASE + "/?skipIntro=1", wait_until="domcontentloaded", timeout=90000)
                pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeLanes && window.TribeChatSense && TribeClient.project && TribeClient.project() === %r" % pid, timeout=30000)
                if phone:
                    try: pg.click("#ins-later", timeout=1500)
                    except Exception: pass
                return pg
            def board(pg, lane):
                pg.evaluate("TribeShell.go('ws-tasks')"); pg.wait_for_selector("#view-tasks:not(.hidden) #ln-chips", timeout=15000)
                pg.evaluate("TribeShell.go('tasks')"); pg.wait_for_selector("#ln-chips")
                pg.click(f"#ln-chips [data-lane='{lane}']"); pg.wait_for_selector(f"#view-tasks[data-lane='{lane}']")
                if lane != "task": pg.wait_for_selector("#lanes-list:not([hidden])")
            def row(pg, text, t=10000):
                sel = f"#lanes-list .ln-row:has-text({json.dumps(text)})"; pg.wait_for_selector(sel, timeout=t); return sel

            mp = page(maya, "Maya"); cp = page(camp, "Camp")
            for x in (mp, cp): chat(x); x.evaluate("TribeChatSense.tune({ gap: 0, max: 99 })")

            # 1. a decision from the chip under the message
            print("step 1", flush=True)
            m1 = say(camp, "let's go with the blue theme")
            chip = f'.msg[data-id="{m1["id"]}"] .cs-row .cs-chip[data-cs-kind="decision"][data-cs="board"]'
            mp.wait_for_selector(chip, timeout=10000)
            assert "Save to board" in mp.inner_text(chip)
            mp.click(chip); mp.wait_for_selector("#ln-save")
            assert "Save to Decisions" in mp.inner_text("#ln-save-go") and mp.input_value("#ln-save-t") == "Go with the blue theme"
            assert mp.locator("#ln-save .ln-save-chips [data-save='idea']").count() == 1, "the other lanes are one tap away"
            mp.wait_for_timeout(250); mp.locator("#ln-save").screenshot(path=str(SHOTS / "board-save.png"))
            mp.click("#ln-save-go"); mp.wait_for_selector(f'.msg[data-id="{m1["id"]}"] .cs-row.is-done', timeout=8000)
            d = ok(A("/lanes"))["lanes"]["decisions"]; dec = [x for x in d if x["title"] == "Go with the blue theme"]
            assert dec and dec[0]["link"]["msgId"] == m1["id"], d
            board(mp, "decision"); r = row(mp, "Go with the blue theme")
            mp.click(f"{r} [data-see]"); mp.wait_for_selector("#view-chat:not(.hidden)")
            mp.wait_for_function("id => { const e = document.querySelector(`.msg[data-id='${id}']`); if (!e) return false; const r = e.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }", arg=m1["id"], timeout=8000)

            # 2. an idea from the ••• menu
            print("step 2", flush=True)
            m2 = say(camp, "what if the hero could double jump")
            sel = f'#chat-list .msg[data-id="{m2["id"]}"]'
            mp.wait_for_selector(sel, timeout=10000)
            loc = mp.locator(sel); loc.hover(); loc.locator(".msg-more").click(force=True)
            mp.wait_for_selector("#msg-menu [data-act='lane-save']"); mp.click("#msg-menu [data-act='lane-save']")
            mp.wait_for_selector("#ln-save"); assert "Save to Ideas" in mp.inner_text("#ln-save-go"), mp.inner_text("#ln-save-go")
            mp.click("#ln-save-go"); mp.wait_for_selector("#ln-save", state="detached")
            ideas = ok(A("/lanes"))["lanes"]["ideas"]; assert any("double jump" in x["title"] and x.get("link", {}).get("msgId") == m2["id"] for x in ideas), ideas

            # 3. a prompt: saved from chat (one tap to change the lane), then Use copies it
            print("step 3", flush=True)
            ptxt = "You are a level designer. Write a short brief for a {{theme}} level with three secrets."
            m3 = say(maya, ptxt)
            mp.evaluate("m => { TribeLanes.saveFrom({ id: m.id, channel: 'general', text: m.text }); }", m3); mp.wait_for_selector("#ln-save")
            assert "Save to Prompts" in mp.inner_text("#ln-save-go"); mp.click("#ln-save-go"); mp.wait_for_selector("#ln-save", state="detached")
            board(mp, "prompt"); r = row(mp, "level designer")
            mp.click(f"{r} [data-act='use']"); mp.wait_for_function("() => /used 1 time/.test(document.querySelector('#lanes-list').innerText)", timeout=8000)
            assert mp.evaluate("window.__lnCopied") == ptxt
            pr = ok(A("/lanes"))["lanes"]["prompts"][0]; assert pr["used"] == 1 and pr["link"]["msgId"] == m3["id"], pr

            # 4. a plan update: Maya proposes, Camp accepts, VISION.md and TRIBE_CONTEXT.md follow
            print("step 4", flush=True)
            board(mp, "plan"); mp.fill("#ln-add-t", "Co-op first, single player later"); mp.fill("#ln-add-x", "Two friends on one screen is the heart of it")
            mp.click("#ln-add .ln-add-go"); r = row(mp, "Co-op first"); assert "Waiting for a lead" in mp.inner_text(r)
            board(cp, "plan"); r = row(cp, "Co-op first"); cp.click(f"{r} [data-act='accept']")
            cp.wait_for_function("() => /Accepted by Camp/.test(document.querySelector('#lanes-list').innerText)", timeout=8000)
            vision = next((tmp / "tribe").rglob("VISION.md")).read_text(); assert "Co-op first, single player later" in vision and "## Plan updates" in vision, vision
            ctx = ok(A("/context", raw=True)); assert "Co-op first, single player later" in ctx and "## Plan updates (accepted on the Board)" in ctx, ctx[-1500:]
            assert A(f"/lanes/items/{ok(A('/lanes'))['lanes']['plan'][0]['id']}/decline", "POST", {}, token=maya)[0] == 403

            # 5. Requests: Maya's waiting request, approved from the lane
            print("step 5", flush=True)
            board(cp, "request"); cp.wait_for_selector("#ln-req .rq-item", timeout=10000)
            assert "Maya asks to add 1 change" in cp.inner_text("#ln-req"), cp.inner_text("#ln-req")
            n = cp.inner_text("#ln-chips [data-lane='request'] .ln-n"); assert n == "1", n
            cp.click("#ln-req [data-rq-act='approve']")
            try: wait(lambda: (folder / "style.css").read_text() == "h1 { color: indigo }\n", "the request is added")
            except AssertionError: print(json.dumps(ok(A(L)))[:1500], cp.inner_text("#lanes-list")[:600]); raise

            # 6. principles: Camp edits, Maya reads; flag + resolve
            print("step 6", flush=True)
            board(cp, "all")
            if cp.get_attribute("#ln-pr-toggle", "aria-expanded") != "true": cp.click("#ln-pr-toggle")   # board nav pass: one quiet line that opens in place
            cp.click("#ln-pr-edit"); cp.fill("#ln-pr-in", "Two friends, one screen.\nPlain words.\nOne way to do each thing.")
            cp.click("#ln-pr-save"); cp.wait_for_function("() => /Two friends, one screen/.test(document.querySelector('#ln-principles').innerText)", timeout=8000)
            assert "Two friends, one screen." in ok(A("/context", raw=True))
            board(mp, "idea"); mp.wait_for_function("() => /Two friends, one screen/.test(document.querySelector('#ln-principles').innerText)", timeout=8000)
            assert mp.locator("#ln-pr-edit").count() == 0, "read-only for a builder"
            r = row(mp, "double jump"); mp.click(f"{r} [data-more]"); mp.click("#ln-pop [data-m='flag']")
            mp.fill("#ln-flag-in", "Adds a second way to move"); mp.click("#ln-flag-go")
            mp.wait_for_selector(f"{r} .ln-flag[data-flag]", timeout=8000); assert mp.locator(f"{r} [data-resolve]").count() == 0
            board(cp, "idea"); r = row(cp, "double jump"); cp.wait_for_selector(f"{r} [data-resolve]", timeout=8000)
            cp.wait_for_timeout(300); cp.screenshot(path=str(SHOTS / "board-desktop.png"))
            cp.click(f"{r} [data-resolve]"); cp.fill("#ln-res-in", "It fits: it is the same jump, twice"); cp.click("#ln-res-go")
            cp.wait_for_selector(f"{r} .ln-flag.is-done", timeout=8000)
            fl = list(ok(A("/lanes"))["flags"].values())[0]; assert fl["resolved"] and fl["resolvedByName"] == "Camp", fl

            # 7. phone: one list with lane chips and counts
            print("step 7", flush=True)
            ph = page(maya, "Maya", phone=True)
            board(ph, "all"); ph.wait_for_selector("#lanes-list .ln-row")
            assert ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            chips = ph.eval_on_selector_all("#ln-chips .ln-chip", "bs => bs.map(b => [b.innerText.replace(/\\s+/g, ' ').trim(), b.getBoundingClientRect().height])")
            assert [c[0].split(" ")[0] for c in chips] == ["All", "Tasks", "Requests", "Ideas", "Prompts", "Plan", "Bugs", "Decisions"], chips
            assert all(h >= 36 for _, h in chips), chips
            assert any(c[0].startswith("Decisions") and c[0].endswith("1") for c in chips), chips
            lanes = ph.eval_on_selector_all("#lanes-list .ln-row .ln-lane", "e => e.map(x => x.innerText)")
            assert {"Decisions", "Ideas", "Prompts", "Plan"} <= set(lanes), lanes
            ph.wait_for_timeout(300); ph.screenshot(path=str(SHOTS / "board-phone.png"))

            # 8. an AI helper adds an idea over MCP, within its owner's switches
            print("step 8", flush=True)
            inv_ag = ok(api("/invite-agent", "POST", {"kind": "claude", "scopes": ["chat", "docs", "tasks"]}, token=maya, project=pid)); ag = inv_ag["token"]
            def tool(name, args):
                rq = urllib.request.Request(BASE + "/mcp", method="POST", data=json.dumps({"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": {**args, "project": pid}}}).encode(), headers={"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "Authorization": "Bearer " + ag, "X-Project": pid})
                with urllib.request.urlopen(rq, timeout=30) as x: st, j = x.status, json.loads(x.read() or b"{}")
                assert st == 200, (st, j); res = j["result"]; return res.get("isError", False), res["content"][0]["text"]
            err, t = tool("board_add", {"lane": "idea", "title": "A boss that copies your moves", "why": "Maya liked mirror fights"}); assert not err and "Saved to Ideas" in t, t
            assert any(x["title"] == "A boss that copies your moves" for x in ok(A("/lanes"))["lanes"]["ideas"])
            err, t = tool("board_list", {"lane": "ideas"}); assert not err and "Two friends, one screen." in t and "A boss that copies your moves" in t, t
            ok(api("/invite-agent", "PUT", {"kind": "claude", "scopes": ["chat", "docs"]}, token=maya, project=pid), "Tasks switch off")
            err, t = tool("board_add", {"lane": "idea", "title": "Another idea"}); assert err and "Tasks" in t, t
            # 9. board nav pass: the calm layout
            print("step 9", flush=True)
            yday = time.strftime("%Y-%m-%d", time.localtime(time.time() - 86400))
            ok(A("/tasks", "POST", {"title": "Draw the title screen", "due": yday}), "late task")
            ok(A("/tasks", "POST", {"title": "Fix the jump on slopes"}), "task")
            cp.evaluate("TribeTasks.load()"); board(cp, "task"); cp.evaluate("TribeLanes.load()"); cp.wait_for_selector("#ln-pr-toggle", timeout=8000)
            if cp.get_attribute("#ln-pr-toggle", "aria-expanded") == "true": cp.click("#ln-pr-toggle")   # open since step 6 (remembered on this device)
            cp.wait_for_selector("#ln-pr-toggle[aria-expanded='false']", timeout=8000)
            cp.wait_for_function("document.querySelector('#view-tabs').classList.contains('hidden')", timeout=6000)
            assert cp.locator("#view-tasks .view-head h1").is_visible(), "the title is the header"
            for sel in ["#task-new", "#tk-new-kind", "#view-tasks #wt-more"]: assert cp.locator(sel).is_visible(), sel
            hb = cp.evaluate("[...document.querySelectorAll('#view-tasks .view-head h1, #task-new, #wt-more')].map(e => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2))")
            assert max(hb) - min(hb) <= 4, ("one header line", hb)
            pr = cp.locator("#ln-principles").bounding_box(); assert pr["height"] <= 44, ("principles: one line", pr)
            assert "Show 3" in cp.inner_text("#ln-principles") and cp.locator("#ln-pr-text").is_hidden()
            cp.click("#ln-pr-toggle"); cp.wait_for_selector("#ln-pr-text:not([hidden]) li"); assert cp.locator("#ln-pr-edit").is_visible(), "leads edit once open"
            cp.click("#ln-pr-toggle"); cp.wait_for_selector("#ln-pr-text[hidden]", state="attached")
            # one lane row; a count only when the lane holds something
            assert cp.locator("#ln-chips [data-lane='prompt'] .ln-n").is_visible() and cp.locator("#ln-chips [data-lane='plan'] .ln-n").is_hidden(), ("zero counts hide", cp.inner_text("#ln-chips"))
            # no counts strip: the group headers count, Overdue is a red count that filters
            assert cp.locator("#tk-seg").is_hidden(), "the counts strip is off by default"
            cp.wait_for_selector("#board [data-sec='needs'] h5 .tk-late", timeout=8000)
            assert cp.inner_text("#board [data-sec='needs'] h5 .n") == "2" and "1 late" in cp.inner_text("#board [data-sec='needs'] h5")
            cp.click("#board [data-sec='needs'] h5 .tk-late"); cp.wait_for_function("document.querySelector('#board').dataset.filter === 'overdue'")
            assert cp.locator("#board .task").count() == 1; cp.click("#board [data-sec='needs'] h5 .tk-late"); cp.wait_for_function("document.querySelector('#board').dataset.filter === ''")
            # rows: one 36-40px line, no outlined button per row
            hs = cp.evaluate("[...document.querySelectorAll('#board .task')].map(r => r.getBoundingClientRect().height)")
            assert hs and all(36 <= h <= 41 for h in hs), hs
            assert cp.evaluate("[...document.querySelectorAll('#board .tk-acts .tk-btn')].every(b => getComputedStyle(b).borderTopColor === 'rgba(0, 0, 0, 0)' || getComputedStyle(b).borderTopStyle === 'none' || getComputedStyle(b).borderTopColor === getComputedStyle(b).backgroundColor)"), "no outlined pills"
            # the kind / For me / Due chips only while typing
            assert cp.locator("#board .tk-top__more").is_hidden(); cp.click("#tk-add"); cp.wait_for_selector("#board .tk-top__more [data-forme]", state="visible"); cp.keyboard.press("Escape")
            # ••• : List | Columns, Plan this week, Show stats, then every other view
            cp.click("#wt-more"); cp.wait_for_selector("#wt-more-pop #tkm-board")
            for i in ["tkm-list", "tkm-board", "tkm-plan", "tkm-stats", "wm-calendar", "wm-milestones", "wm-board", "wm-bugs", "wm-repo", "wm-visuals"]:
                assert cp.locator(f"#wt-more-pop #{i}").count() == 1, i
            cp.click("#wt-more-pop #tkm-stats"); cp.wait_for_selector("#tk-seg:not([hidden])")
            assert cp.inner_text("#tk-seg [data-segn='overdue']") == "1"
            cp.click("#wt-more"); cp.click("#wt-more-pop #tkm-stats"); cp.wait_for_selector("#tk-seg[hidden]", state="attached")
            cp.click("#wt-more"); cp.click("#wt-more-pop #tkm-board"); cp.wait_for_function("document.querySelector('#board').dataset.view === 'board'")
            cp.click("#wt-more"); cp.click("#wt-more-pop #tkm-list"); cp.wait_for_function("document.querySelector('#board').dataset.view === 'list'")
            cp.click("#wt-more"); cp.click("#wt-more-pop #wm-calendar"); cp.wait_for_selector("#view-calendar:not(.hidden)")
            assert tabs_text(cp)[:2] == ["Board", "Calendar"], tabs_text(cp)
            cp.click("#wt-tasks"); cp.wait_for_selector("#view-tasks:not(.hidden)")
            # New ▾ opens any lane's add line
            cp.click("#tk-new-kind"); cp.wait_for_selector("#ln-pop #ln-new-idea")
            assert [x.strip() for x in cp.locator("#ln-pop button").all_inner_texts()] == ["Task", "Idea", "Prompt", "Bug", "Decision", "Plan update"]
            cp.click("#ln-pop #ln-new-idea"); cp.wait_for_selector("#view-tasks[data-lane='idea']")
            cp.wait_for_function("document.activeElement && document.activeElement.id === 'ln-add-t'", timeout=4000)
            assert cp.locator("#ln-new").is_visible() and cp.locator("#task-new").is_hidden(), "New adds to the lane on screen"
            cp.wait_for_timeout(250); cp.screenshot(path=str(SHOTS / "board-nav-desktop.png"))
            # a narrow column: the last lanes fold into More, nothing is clipped
            cp.set_viewport_size({"width": 1000, "height": 800}); cp.wait_for_timeout(500)
            cp.wait_for_selector("#ln-more:not([hidden])", timeout=4000)
            assert cp.evaluate("(() => { const r = document.querySelector('#ln-chips'); return r.scrollWidth <= r.clientWidth + 1; })()"), "no clipping"
            cp.click("#ln-more"); cp.wait_for_selector("#ln-pop [data-pick]"); pick = cp.get_attribute("#ln-pop [data-pick]", "data-pick")
            cp.click("#ln-pop [data-pick]"); cp.wait_for_selector(f"#view-tasks[data-lane='{pick}']")
            cp.set_viewport_size({"width": 1400, "height": 900}); board(cp, "task")
            # phone: header + lane row + list, the same order, every tap 36px or more
            ph.evaluate("TribeTasks.load()"); board(ph, "task"); ph.wait_for_selector("#board .task", timeout=8000)
            order = ph.evaluate("['#view-tasks .view-head', '#ln-chips', '#board .tk-add', '#board .col'].map(s => Math.round(document.querySelector(s).getBoundingClientRect().top))")
            assert order == sorted(order), order
            small = ph.evaluate("[...document.querySelectorAll('#view-tasks .view-head button, #ln-chips .ln-chip, #board .tk-acts button, #ln-pr-toggle')].filter(b => b.offsetParent).map(b => [b.id || b.className, Math.round(b.getBoundingClientRect().height)]).filter(x => x[1] < 36)")
            assert not small, small
            assert ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            ph.click("#wt-more"); ph.wait_for_selector("#wt-more-pop #wm-calendar"); ph.keyboard.press("Escape")
            ph.wait_for_timeout(300); ph.screenshot(path=str(SHOTS / "board-nav-phone.png"))
            b.close()
        assert not errors, errors
        print("e2e_board: OK (decision from the chip with a link back, idea from the menu, prompt saved + used, plan update accepted into VISION.md and TRIBE_CONTEXT.md, Requests approve, principles edit/read-only/flag/resolve, phone list with lane chips, MCP board_add, board nav pass: one header, principles line, lane row with More, counts in group headers, New ▾ and ••• two taps to every view, phone order)")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()

if __name__ == "__main__":
    main()
