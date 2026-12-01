"""Design Studio's side panel (feat/studioai: app/ui/studioai.js, server/studioai.js).

Two people (Camp, the host; Maya, a builder) and Camp's own AI helper Pixel (simulated over MCP, HTTP) in one App
Creator design:
 1 who is here: Camp's panel shows Maya and Pixel (with an AI tag) beside himself; Maya's pointer lands on Camp's screen;
 2 the Talk to switch: Flint · Pixel · Group, remembered per person; Flint's header says "Flint" with his state;
 3 My AI: Camp sends "make the header bigger" to Pixel; wait_for_owner returns it with the design context (the app,
   the screen, the outline); the panel says Pixel is looking at the screen; Pixel proposes with app_propose; the card
   says "Pixel" + "Camp’s AI" with Apply; Camp applies it (one step), the version is by "Pixel (Camp’s AI)", the
   history strip says what Pixel changed, and Undo takes it back;
 4 the main-version rule "Leads and admins": Maya's Flint edit stays a draft; her card says Ask to add; it goes to Camp,
   whose panel shows Approve; approved, it is in;
 5 Group: #design is a normal channel: a message sent in Messages (the chat API) shows in the panel, the panel's own
   message is in the channel, and @flint gets Flint's answer in the panel;
 6 a phone: the panel is the bottom sheet with the same switch; tap targets are at least 36px; no sideways scroll.
Screenshots: $STUDIO_SHOTS (default docs/screenshots): studioai-desktop.png, studioai-group.png, studioai-phone.png.
Usage: TRIBE_PORT_OFFSET=67 python3 app/test/e2e_studio_ai.py
"""
import json, os, subprocess, tempfile, threading, time, urllib.error, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 8100 + int(os.environ.get("TRIBE_PORT_OFFSET", "0")); BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("STUDIO_SHOTS", str(ROOT / "docs" / "screenshots")))
errors = []


def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if project: h["X-Project"] = project
    r = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=70) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e:
        b = e.read()
        try: return e.code, json.loads(b or b"{}")
        except Exception: return e.code, {}


def ok(r, what=""): assert r[0] in (200, 202), f"{what}: {r}"; return r[1]


_rid = [0]
def mcp(token, method, params=None):
    _rid[0] += 1
    req = urllib.request.Request(BASE + "/mcp", method="POST", data=json.dumps({"jsonrpc": "2.0", "id": _rid[0], "method": method, "params": params or {}}).encode(),
                                 headers={"Content-Type": "application/json", "Authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=70) as r: return json.loads(r.read() or b"{}")


def tool(token, name, args=None):
    j = mcp(token, "tools/call", {"name": name, "arguments": args or {}})
    res = j.get("result") or {}
    return not res.get("isError"), "".join(c.get("text", "") for c in res.get("content", []))


def wait(fn, what, t=15):
    end = time.time() + t
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception: pass
        time.sleep(0.2)
    raise AssertionError("timed out: " + what)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-sai-", dir="/tmp"))
    SHOTS.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        wait(lambda: api("/health")[0] == 200, "server", 30)
        host = ok(api("/bootstrap", "POST", {"name": "Camp"}))["token"]
        camp_id = ok(api("/me", token=host))["member"]["id"]
        inv = ok(api("/invites", "POST", {}, token=host))["invite"]; j = ok(api("/join", "POST", {"code": inv["code"], "name": "Maya"})); maya, maya_id = j["token"], j["member"]["id"]
        p = ok(api("/projects", "POST", {"name": "Lantern Run"}, token=host)); pid = (p.get("project") or p)["id"]
        # Camp's own AI helper, named Pixel
        key = ok(api("/invite-agent", "POST", {"kind": "claude", "preset": "own"}, token=host))["token"]
        mcp(key, "initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "claude-code"}})
        aid = [m for m in ok(api("/members", token=host))["members"] if m["role"] == "agent"][0]["id"]
        ok(api(f"/agentprofile/{aid}", "PATCH", {"name": "Pixel"}, token=host), "name it Pixel")

        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            def page(token, name, w=1400, h=900, phone=False):
                init = ("try { localStorage.setItem('tribecode.helpers.v1', JSON.stringify({flint:1,brain:1,ai:1}));"
                        " localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: '%s', onboarded: true, tour: {done: true}, server: {url: '%s', token: '%s'}})); } catch (e) {}") % (name, BASE, token)
                c = b.new_context(viewport={"width": w, "height": h}, is_mobile=phone, has_touch=phone, device_scale_factor=1)
                c.add_init_script(init); pg = c.new_page(); pg.on("pageerror", lambda e: errors.append(f"{name}: {e} {(e.stack or '')[:300]}"))
                pg.goto(BASE + "/?skipIntro=1", wait_until="domcontentloaded", timeout=90000)
                pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeStudioAI && window.TribeAppCreator && window.TribeCowork", timeout=45000)
                pg.evaluate(f"TribeProjects.switchTo('{pid}', 'home')"); pg.wait_for_timeout(600)
                return pg

            cp = page(host, "Camp", 1480, 900)
            cp.evaluate(f"TribeAppCreator.open({{ template: 'habits', pid: '{pid}' }})"); cp.wait_for_selector("#apc #apc-stage [data-b]", timeout=20000)
            cp.wait_for_function("(() => { const s = TribeAppCreator.state(); return s && !s.dirty && s.rev > 0; })()", timeout=15000)
            cp.wait_for_selector("#apc .sai .sai-switch [data-talk='flint']", timeout=10000)
            mp = page(maya, "Maya", 1600, 1000)
            mp.evaluate(f"TribeAppCreator.open({{ pid: '{pid}' }})"); mp.wait_for_selector("#apc #apc-stage [data-b]", timeout=20000)

            # ---------- 1: who is here: Camp, Maya and Pixel ----------
            good, t = tool(key, "app_read", {"project": pid, "detail": "summary"}); assert good, t
            try:
                cp.wait_for_function(f"document.querySelector('#apc .sai-here [data-sai-here=\"{maya_id}\"]') && document.querySelector('#apc .sai-here [data-sai-here=\"{aid}\"][data-ai]') && document.querySelector('#apc .sai-here [data-sai-here=\"{camp_id}\"]')", timeout=15000)
            except Exception:
                cp.screenshot(path="/tmp/claude-0/-home-claude/b43b5d32-29af-5d3d-9a1e-d65b58a7dc31/scratchpad/dbg.png")
                print("ERRORS", errors); raise AssertionError(cp.evaluate("JSON.stringify({ sai: [...document.querySelectorAll('.sai')].map(e => e.outerHTML.slice(0, 600) + ' IN ' + (e.closest('[id]') || {}).id), st: TribeStudioAI.state(), peers: TribeCowork._peers() })"))
            assert "AI" in cp.inner_text(f"#apc .sai-here [data-sai-here='{aid}'] .sai-ai-tag")
            blk = mp.eval_on_selector("#apc-stage [data-b]", "e => e.dataset.b")
            mbox = mp.locator(f'#apc-stage [data-b="{blk}"]').first.bounding_box()
            mp.mouse.move(mbox["x"] + mbox["width"] * 0.3, mbox["y"] + mbox["height"] * 0.5); mp.mouse.move(mbox["x"] + mbox["width"] * 0.31, mbox["y"] + mbox["height"] * 0.5)
            cp.wait_for_selector(f".cw-layer [data-cwp='{maya_id}']", timeout=10000)

            # ---------- 2: the switch ----------
            assert cp.locator("#apc .sai-switch [role=tab]").count() == 3
            assert cp.inner_text("#apc .sai-switch [data-talk='ai']").strip() == "Pixel", cp.inner_text("#apc .sai-switch")
            assert cp.inner_text("#apc .sai-who-n").strip() == "Flint" and cp.is_visible("#apc .flint-mount")

            # ---------- 3: My AI: Pixel gets the ask with the design context and proposes ----------
            cp.click("#apc .sai-switch [data-talk='ai']")
            cp.wait_for_selector("#sai-ai-in", state="visible", timeout=5000)
            assert not cp.is_visible("#apc .flint-mount"), "one pane at a time"
            assert "Pixel" in cp.inner_text("#apc .sai-who-n") and "AI" in cp.inner_text("#apc .sai-who-n")
            got = {}
            th = threading.Thread(target=lambda: got.update(r=tool(key, "wait_for_owner", {"seconds": 30}))); th.start(); time.sleep(0.8)
            cp.fill("#sai-ai-in", "make the header bigger"); cp.press("#sai-ai-in", "Enter")
            th.join(35); assert got.get("r") and got["r"][0], got
            msg = json.loads(got["r"][1])["messages"][0]
            assert msg["text"] == "make the header bigger" and msg["design"]["tool"] == "app" and msg["design"]["project"] == pid, msg
            assert msg["design"]["where"].endswith("screen") and msg["design"]["summary"] and msg["design"]["name"], msg["design"]
            cp.wait_for_function("(() => { const s = document.querySelector('#apc .sai-say'), w = document.querySelector('#apc .sai-working'); return (s && !s.hidden && /Pixel is looking at/.test(s.textContent)) || (w && !w.hidden && /Pixel is looking at/.test(w.textContent)); })()", timeout=10000)
            assert "working" in cp.inner_text("#apc .sai-who-s"), cp.inner_text("#apc .sai-who-s")
            good, t = tool(key, "app_propose", {"project": pid, "ops": [{"op": "theme", "set": {"accent": "#2A8C80"}}], "note": "A stronger header colour so the title stands out."}); assert good and "Proposed" in t, t
            cp.wait_for_selector("#apc .sai-props .sai-card.is-ai [data-sai='approve']", timeout=15000)
            card = cp.inner_text("#apc .sai-props .sai-card.is-ai")
            assert "Pixel" in card and "Camp’s AI" in card and cp.inner_text("#apc .sai-props .sai-card.is-ai [data-sai='approve']") == "Apply", card
            cp.wait_for_function("!document.querySelector('#apc .sai-working') || document.querySelector('#apc .sai-working').hidden || !/looking/.test(document.querySelector('#apc .sai-say').textContent)", timeout=10000)
            SHOTS.mkdir(parents=True, exist_ok=True); cp.screenshot(path=str(SHOTS / "studioai-desktop.png"))
            cp.click("#apc .sai-props .sai-card.is-ai [data-sai='approve']")
            wait(lambda: ok(api(f"/projects/{pid}/app-config", token=host))["config"]["theme"]["accent"].upper() == "#2A8C80", "Apply puts it in")
            hist = ok(api(f"/projects/{pid}/app-config/history", token=host))["versions"]
            assert hist[0]["by"] == "Pixel (Camp’s AI)" and hist[0].get("ai"), hist[0]
            cp.wait_for_function("/Pixel/.test((document.querySelector('#apc .sai-hist') || {}).textContent || '')", timeout=10000)
            cp.wait_for_selector("#apc .sai-props .sai-card.is-ai[data-status='applied'] [data-sai='undo']", timeout=10000)
            cp.click("#apc .sai-props .sai-card.is-ai [data-sai='undo']")
            wait(lambda: ok(api(f"/projects/{pid}/app-config", token=host))["config"]["theme"]["accent"].upper() != "#2A8C80", "Undo takes it back")
            # nobody uses another person's AI
            assert api(f"/studio/{pid}/app/ask", "POST", {"agent": aid, "text": "hi"}, token=maya)[0] == 404

            # ---------- 4: "Leads and admins": Maya's change asks to be added; Camp approves it in the panel ----------
            ok(api(f"/projects/{pid}/living", "PUT", {"rule": "leads"}, token=host), "rule: leads and admins")
            assert ok(api(f"/projects/{pid}/app-config", token=maya))["canEdit"] is False
            mp.evaluate("TribeAppCreator.close()"); mp.wait_for_timeout(300)
            mp.evaluate(f"TribeAppCreator.open({{ pid: '{pid}' }})"); mp.wait_for_selector("#apc .sai-switch", timeout=20000)
            mp.wait_for_function("window.TribeChanges.can('app') === false", timeout=10000)
            mp.click("#apc .sai-switch [data-talk='flint']")
            mp.fill("#apc .flint-mount .fl-in", "make it dark"); mp.press("#apc .flint-mount .fl-in", "Enter")
            mp.wait_for_selector("#apc .sai-props [data-sai='ask-add']", timeout=10000)
            mp.click("#apc .sai-props [data-sai='ask-add']")
            mp.wait_for_selector("#cr-sheet #cr-send", timeout=10000); mp.click("#cr-sheet #cr-send")
            mp.wait_for_selector("#cr-sheet", state="detached", timeout=10000)
            cp.wait_for_selector("#apc .sai-props .sai-card:not(.is-ai) [data-sai='approve']", timeout=15000)
            assert "Maya" in cp.inner_text("#apc .sai-props .sai-card:not(.is-ai)") and cp.inner_text("#apc .sai-props .sai-card:not(.is-ai) [data-sai='approve']") == "Approve"
            mp.wait_for_selector("#apc .sai-props .sai-card [data-sai='withdraw']", timeout=10000)
            assert "Asked to add" in mp.inner_text("#apc .sai-props .sai-card")
            cp.click("#apc .sai-props .sai-card:not(.is-ai) [data-sai='approve']")
            wait(lambda: ok(api(f"/projects/{pid}/app-config", token=host))["config"]["theme"]["mode"] == "dark", "approved, it is in")
            ok(api(f"/projects/{pid}/living", "PUT", {"rule": "everyone"}, token=host))

            # ---------- 5: Group: #design, the same messages as in Messages; @flint answers ----------
            cp.click("#apc .sai-switch [data-talk='group']")
            cp.wait_for_selector("#sai-group-in", state="visible", timeout=10000)
            ch = wait(lambda: cp.evaluate("TribeStudioAI.state().group"), "the #design channel", 10)
            assert any(c["id"] == ch["id"] and c["name"] == "design" for c in ok(api("/channels", token=maya, project=pid))["channels"]), "a normal channel in Messages"
            ok(api(f"/chat/{ch['id']}", "POST", {"text": "Can we make the buttons rounder?"}, token=maya, project=pid))
            cp.wait_for_function("[...document.querySelectorAll('#apc .sai-group .sai-msg p')].some(p => /buttons rounder/.test(p.textContent))", timeout=10000)
            assert cp.locator("#apc .sai-group .sai-msg [data-sai='suggest']").count() >= 1, "a design change gets Suggest this change"
            cp.fill("#sai-group-in", "Love the new colour"); cp.press("#sai-group-in", "Enter")
            wait(lambda: any(m["text"] == "Love the new colour" for m in ok(api(f"/chat/{ch['id']}", token=maya, project=pid))["messages"]), "the panel's message is in the channel")
            cp.fill("#sai-group-in", "@flint what tasks are open?"); cp.press("#sai-group-in", "Enter")
            cp.wait_for_function("[...document.querySelectorAll('#apc .sai-group .sai-msg .sai-mh b')].some(b => b.textContent === 'Flint')", timeout=30000)
            assert cp.inner_text("#apc .sai-who-n") == "Group" and "here" in cp.inner_text("#apc .sai-who-s")
            cp.screenshot(path=str(SHOTS / "studioai-group.png"))
            # the choice is remembered per person
            cp.evaluate("TribeAppCreator.close()"); cp.wait_for_timeout(300)
            cp.evaluate(f"TribeAppCreator.open({{ pid: '{pid}' }})"); cp.wait_for_selector("#apc .sai-switch", timeout=20000)
            assert cp.evaluate("TribeStudioAI.state().talk") == "group"
            cp.click("#apc .sai-switch [data-talk='flint']")
            cp.evaluate("TribeAppCreator.close()"); mp.evaluate("TribeAppCreator.close()")
            # the website designer has the same panel
            cp.evaluate(f"TribeSiteDesigner.open({{ pid: '{pid}', template: 'cafe' }})"); cp.wait_for_selector("#wdz:not([hidden])", timeout=20000)
            try: cp.wait_for_selector("#wdz .sai .sai-switch [data-talk='group']", state="visible", timeout=15000)
            except Exception: raise AssertionError(cp.evaluate("JSON.stringify({ sai: document.querySelectorAll('.sai').length, fm: [...document.querySelectorAll('.flint-mount')].map(e => e.dataset.flctx + ':' + (e.closest('[id]')||{}).id + ':' + !!e.offsetParent), wdz: document.querySelector('#wdz').className, st: TribeStudioAI.state() })"))
            assert cp.evaluate("TribeStudioAI.state().tool") == "site"
            cp.evaluate("TribeSiteDesigner.close()")

            # ---------- 6: a phone: the bottom sheet with the same switch ----------
            php = page(host, "Camp", 390, 844, phone=True)
            php.evaluate(f"TribeAppCreator.open({{ pid: '{pid}' }})"); php.wait_for_selector("#apc #apc-stage [data-b]", timeout=20000)
            php.evaluate("(() => { const f = document.querySelector('#apc .cs-flame'); if (f) f.click(); })()")
            php.wait_for_selector("#apc .sai .sai-switch", state="visible", timeout=10000)
            for sel in ["#apc .sai-switch [data-talk='flint']", "#apc .sai-switch [data-talk='ai']", "#apc .sai-switch [data-talk='group']"]:
                bb = php.locator(sel).first.bounding_box(); assert bb and bb["height"] >= 36, (sel, bb)
            php.click("#apc .sai-switch [data-talk='ai']"); php.wait_for_selector("#sai-ai-in", state="visible", timeout=5000)
            bb = php.locator("#apc .sai-ai .sai-send").bounding_box(); assert bb and bb["height"] >= 36, bb
            assert php.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll on a phone"
            php.screenshot(path=str(SHOTS / "studioai-phone.png"))
            php.click("#apc .sai-switch [data-talk='flint']")
            b.close()
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print("e2e_studio_ai: OK")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()


if __name__ == "__main__":
    main()
