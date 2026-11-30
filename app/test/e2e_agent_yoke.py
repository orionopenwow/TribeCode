"""Your AI and you (feat/agentyoke: server/agentyoke.js, server/mcpbridge.js, app/ui/agentyoke.js).

An invited AI helper ("Pixel") joins over MCP, learns TribeCode (learn_tribecode), sets its own picture (the owner sees
"Pixel changed its picture" with Undo), picks up a waiting request and submits a change that needs an OK, posts a
suggestion. The owner writes in "You and Pixel" (from the DM list); the agent's wait_for_owner returns it and its
reply_owner shows in the thread. Another member and another member's AI can't see the thread. The stdio bridge
tribecode-mcp.js (spawned, JSON-RPC on stdin) lists the tools and never takes the key from argv. The invite sheet's
"Any other MCP app" shows the bridge and the intro prompt.
Screenshots (scratchpad): yoke-desktop.png, yoke-phone.png, yoke-anymcp.png.
Usage: python3 app/test/e2e_agent_yoke.py   (TRIBE_PORT_OFFSET to run beside other suites)
"""
import base64, json, os, struct, subprocess, tempfile, threading, time, urllib.error, urllib.request, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 7110 + int(os.environ.get("TRIBE_PORT_OFFSET", "0")); BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("YOKE_SHOTS", str(ROOT / "docs" / "screenshots")))
errors = []


def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if project: h["X-Project"] = project
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=70) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        b = e.read()
        try: return e.code, json.loads(b or b"{}")
        except Exception: return e.code, {}


def ok(r, what=""):
    assert r[0] == 200, f"{what}: {r[0]} {r[1]}"
    return r[1]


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


def png(w, h, rgb=(56, 198, 177)):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def wait(fn, what, t=15):
    end = time.time() + t
    while time.time() < end:
        try:
            if fn(): return
        except Exception: pass
        time.sleep(0.2)
    raise AssertionError("timed out: " + what)


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-yoke-", dir="/tmp")); home = tmp / "home"; (home / "Game").mkdir(parents=True)
    SHOTS.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "HOME": str(home), "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_REVEAL": "1", "NO_PROXY": "127.0.0.1,localhost"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "server.log", "w"), stderr=subprocess.STDOUT, env=env)
    key = None
    try:
        wait(lambda: api("/health")[0] == 200, "server")
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            pg = b.new_page(viewport={"width": 1400, "height": 900}); pg.on("pageerror", lambda e: errors.append(str(e)))
            pg.add_init_script("try { if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: 'Camp', onboarded: true, tour: {done: true}})) } catch (e) {}")
            pg.goto(BASE + "/?skipIntro=1"); pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeYoke && window.TribeInviteAgent", timeout=20000)
            htok = pg.evaluate("TribeStore.get().server.token")
            pid = ok(api("/projects", "POST", {"name": "Game"}, token=htok))["project"]["id"]
            ok(api(f"/projects/{pid}/folder", "PUT", {"path": "~/Game", "gitInit": True}, token=htok), "folder")
            inv = ok(api("/invites", "POST", {"role": "builder", "maxUses": 1, "project": pid}, token=htok))
            maya = ok(api("/join", "POST", {"code": inv["invite"]["code"], "name": "Maya"}))["token"]

            # ---------- Pixel joins: Camp's own AI, named Pixel ----------
            r = ok(api("/invite-agent", "POST", {"kind": "claude", "preset": "own"}, token=htok)); key = r["token"]
            st, init = 200, mcp(key, "initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "claude-code"}})
            assert "private thread" in init["result"]["instructions"] and "learn_tribecode" in init["result"]["instructions"], init["result"]["instructions"][-400:]
            aid = [m for m in ok(api("/members", token=htok))["members"] if m["role"] == "agent"][0]["id"]
            ok(api(f"/agentprofile/{aid}", "PATCH", {"name": "Pixel"}, token=htok), "name it Pixel")
            names = [t["name"] for t in mcp(key, "tools/list")["result"]["tools"]]
            for n in ["my_inbox", "wait_for_owner", "reply_owner", "learn_tribecode", "requests_list", "request_pick_up", "submit_for_ok", "suggest_change", "calendar_add", "my_profile_photo_set"]:
                assert n in names, n
            res = [x["uri"] for x in mcp(key, "resources/list")["result"]["resources"]]; assert "tribecode://learn/etiquette" in res and "tribecode://guide/index" in res, res
            pr = mcp(key, "prompts/get", {"name": "get_to_know_tribe"})["result"]["messages"][0]["content"]["text"]; assert "learn_tribecode" in pr and "reply_owner" in pr, pr

            # ---------- it learns TribeCode ----------
            good, ov = tool(key, "tribe_overview", {"project": pid}); assert good and 'learn_tribecode(\\"start\\")' in ov, ov[-300:]
            good, l = tool(key, "learn_tribecode", {"topic": "start"}); assert good and "TribeCode for AI helpers" in l and "You work for Camp" in l and "learning pack" in l, l[:300]
            good, l = tool(key, "learn_tribecode", {"topic": "etiquette"}); assert good and "Never act for other people" in l, l

            # ---------- its own profile: role at once, the picture with a quiet note + Undo ----------
            good, t = tool(key, "agent_profile_set", {"role": "Level designer"}); assert good and "Changed your role" in t, t
            pic = "data:image/png;base64," + base64.b64encode(png(128, 128)).decode()
            good, t = tool(key, "my_profile_photo_set", {"image": "data:image/png;base64," + base64.b64encode(png(200, 120)).decode()}); assert not good and "square" in t, t
            good, t = tool(key, "my_profile_photo_set", {"url": "https://127.0.0.1/x.png"}); assert not good and "private network" in t, t
            pg.wait_for_timeout(500)
            good, t = tool(key, "my_profile_photo_set", {"image": pic}); assert good and "128×128" in t, t
            pg.wait_for_function("document.querySelector('.toast:not(.hidden)') && /Pixel changed its picture/.test(document.querySelector('.toast').textContent)", timeout=10000)
            assert pg.locator(".toast .toast-act").text_content() == "Undo"
            prof = ok(api(f"/agentprofile/{aid}", token=htok))["profile"]; assert prof["avatar"] == "photo" and prof["photo"], prof
            pg.click(".toast .toast-act")
            wait(lambda: ok(api(f"/agentprofile/{aid}", token=htok))["profile"]["avatar"] != "photo", "Undo puts the picture back")
            assert tool(key, "my_profile_photo_set", {"image": pic})[0]   # keep one for the screenshots

            # ---------- a waiting request: Maya asks the tribe's agents; Pixel picks it up and asks for an OK ----------
            ask = ok(api("/coord/asks", "POST", {"text": "Make the title say Pixel Farm"}, token=maya, project=pid))["ask"]
            good, rl = tool(key, "requests_list", {"project": pid}); assert good and ask["id"] in rl, rl
            good, t = tool(key, "request_pick_up", {"id": ask["id"], "project": pid}); assert good and "Picked up" in t, t
            good, t = tool(key, "submit_for_ok", {"project": pid, "files": [{"path": "index.html", "text": "<h1>Pixel Farm</h1>\n"}], "note": "Title says Pixel Farm"}); assert good and "Sent for an OK" in t and "1 file waits" in t, t
            assert not (home / "Game" / "index.html").exists(), "nothing reaches the main version before an OK"
            lv = ok(api(f"/projects/{pid}/living", token=htok)); w = [x for x in lv["waiting"] if x["agent"]]; assert w and w[0]["key"].endswith("-camp-ai") and w[0]["status"] == "waiting", lv
            aps = [a for a in ok(api("/approvals", token=htok))["approvals"] if a["kind"] == "living-merge" and a["status"] == "pending"]; assert aps, "a Needs an OK card"
            good, rl = tool(key, "requests_list", {"project": pid}); assert "waiting for an OK" in rl, rl
            # a chat-only helper can't submit code: its scope is off
            ok(api("/invite-agent", "PUT", {"id": aid, "preset": "answer"}, token=htok))
            good, t = tool(key, "submit_for_ok", {"project": pid, "files": [{"path": "a.txt", "text": "x"}]}); assert not good and "turned off" in t, t
            good, t = tool(key, "my_inbox"); assert good, "the private thread stays on"
            ok(api("/invite-agent", "PUT", {"id": aid, "preset": "own"}, token=htok))

            # ---------- its own suggestion ----------
            good, t = tool(key, "suggest_change", {"project": pid, "title": "Add a pause menu", "why": "Playtesters asked twice", "files": ["game.js"]}); assert good and "Apply" in t, t
            sg = ok(api(f"/projects/{pid}/suggest", token=htok)); assert any(x["title"] == "Add a pause menu" for x in sg["proposed"]), sg["proposed"]
            good, t = tool(key, "calendar_add", {"project": pid, "title": "Playtest", "start": "2026-12-02T15:00:00Z"}); assert good, t

            # ---------- "You and Pixel": from the DM list; wait_for_owner returns the message; reply_owner shows ----------
            thread = ok(api(f"/yoke/{aid}", token=htok)); texts = [m["text"] for m in thread["messages"]]
            assert any("asked to add 1 change to Game" in x for x in texts) and any("suggested “Add a pause menu”" in x for x in texts), texts
            pg.evaluate("TribeApp.show && TribeApp.show('chat')"); pg.wait_for_selector("#chan-switch", timeout=10000)
            pg.click("#chan-switch"); pg.wait_for_selector("#dm-menu [data-yoke]", timeout=5000)
            assert pg.text_content("#dm-menu [data-yoke]").strip().startswith("You and Pixel")
            pg.click("#dm-menu [data-yoke]"); pg.wait_for_selector("#yk-sheet .yk-title", timeout=10000)
            assert pg.text_content("#yk-sheet .yk-title") == "You and Pixel" and "Your AI" in pg.text_content("#yk-sheet .eyebrow")
            assert pg.locator("#yk-sheet [data-quick]").count() == 3 and "Pick up a request" in pg.text_content("#yk-sheet .yk-quick")
            assert pg.locator("#yk-sheet .yk-note").count() >= 1 and pg.locator("#yk-sheet .yk-act").count() >= 2
            got = {}
            th = threading.Thread(target=lambda: got.update(r=tool(key, "wait_for_owner", {"seconds": 30}))); th.start(); time.sleep(0.8)
            pg.fill("#yk-input", "Can you check the title on phones?"); pg.click("#yk-form .yk-send")
            th.join(35); assert got.get("r") and got["r"][0] and "Can you check the title on phones?" in got["r"][1], got
            mid = json.loads(got["r"][1])["messages"][0]["id"]
            good, t = tool(key, "reply_owner", {"text": "Yes. On a 390 px phone the title fits on one line.", "replyTo": mid}); assert good, t
            pg.wait_for_function("[...document.querySelectorAll('#yk-sheet .yk-msg.ai p')].some(p => p.textContent.includes('fits on one line'))", timeout=10000)
            assert "is here now" in pg.text_content("#yk-status")
            good, t = tool(key, "my_inbox"); assert "No new messages" in t, "already read"
            pg.screenshot(path=str(SHOTS / "yoke-desktop.png"))
            # a quick ask lands as the owner's message with its kind
            pg.click("#yk-sheet [data-quick='today']"); wait(lambda: '"quick": "today"' in tool(key, "my_inbox")[1], "quick ask reaches the AI")

            # ---------- nobody else sees it ----------
            assert api(f"/yoke/{aid}", token=maya)[0] == 404, "another member can't read it"
            assert ok(api("/yoke", token=maya))["helpers"] == [], "and it isn't in their list"
            assert api(f"/yoke/{aid}", "POST", {"text": "hi"}, token=maya)[0] == 404
            mkey = ok(api("/invite-agent", "POST", {"kind": "cursor", "preset": "own"}, token=maya))["token"]; mcp(mkey, "initialize", {"protocolVersion": "2025-06-18"})
            good, t = tool(mkey, "tribe_api", {"method": "GET", "path": f"yoke/{aid}"}); assert not good and "404" in t, t
            good, t = tool(mkey, "my_inbox"); assert good and "Maya" in t and "Can you check" not in t, t
            assert not list((tmp / "tribe" / "chat").glob("*")) or not any("Can you check the title" in f.read_text() for f in (tmp / "tribe" / "chat").glob("*.jsonl")), "the thread is not in chat files"

            # ---------- phone ----------
            pg.set_viewport_size({"width": 390, "height": 844}); pg.evaluate("TribeYoke.close(); TribeYoke.open(%s)" % json.dumps(aid)); pg.wait_for_selector("#yk-sheet.phone .yk-title", timeout=10000)
            pg.wait_for_timeout(400)
            for sel in ["#yk-close", "#yk-form .yk-send", "#yk-sheet [data-quick]"]:
                bb = pg.locator(sel).first.bounding_box(); assert bb and bb["height"] >= 36, (sel, bb)
            assert pg.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll on a phone"
            pg.screenshot(path=str(SHOTS / "yoke-phone.png"))
            pg.evaluate("TribeYoke.close()"); pg.set_viewport_size({"width": 1400, "height": 900})

            # ---------- "Any other MCP app" in the invite sheet ----------
            pg.evaluate("TribeInviteAgent.open({ kind: 'other' })"); pg.wait_for_selector("#ic-anymcp", timeout=10000)
            assert "Any other MCP app" in pg.text_content("#ic-anymcp") and pg.locator("#ic-bridge-dl").count() == 1
            assert "tribe_overview" in pg.text_content("#ic-intro") and "learn_tribecode" in pg.text_content("#ic-intro")
            pre = "\n".join(pg.eval_on_selector_all("#ic-body .cai-pre", "els => els.map(e => e.textContent)"))
            assert "tribecode-mcp.js" in pre and "TRIBECODE_KEY" in pre and "token=" not in pre, pre
            with pg.expect_download() as dl: pg.click("#ic-bridge-dl")
            assert dl.value.suggested_filename == "tribecode-mcp.js" and "proofFor" in Path(dl.value.path()).read_text()
            pg.locator("#ic-anymcp").scroll_into_view_if_needed(); pg.wait_for_timeout(300)
            pg.screenshot(path=str(SHOTS / "yoke-anymcp.png"))
            b.close()

        # ---------- the stdio bridge: spawn it, speak JSON-RPC on stdin ----------
        bdir = tmp / "bridge"; bdir.mkdir()
        with urllib.request.urlopen(BASE + "/api/agents/tribecode-mcp.js") as r: (bdir / "tribecode-mcp.js").write_bytes(r.read())
        benv = {**env, "HOME": str(bdir), "TRIBECODE_KEY": key, "TRIBECODE_FILE": str(bdir / "tribe.json")}
        msgs = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "clientInfo": {"name": "stdio-app"}}},
                {"jsonrpc": "2.0", "method": "notifications/initialized"}, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"}]
        pr = subprocess.run(["node", str(bdir / "tribecode-mcp.js"), BASE], input="\n".join(json.dumps(m) for m in msgs) + "\n", capture_output=True, text=True, timeout=40, env=benv)
        outs = [json.loads(l) for l in pr.stdout.strip().split("\n") if l.strip()]
        lst = [o for o in outs if o.get("id") == 2][0]["result"]["tools"]
        assert any(t["name"] == "my_inbox" for t in lst) and any(t["name"] == "learn_tribecode" for t in lst), [t["name"] for t in lst][:20]
        assert key not in pr.stderr and key not in pr.stdout
        time.sleep(0.5); saved = json.loads((bdir / "tribe.json").read_text())
        assert saved.get("tribeId") and any(a["url"].endswith(f":{PORT}") for a in saved["addresses"]) and "key" not in saved, saved
        pr = subprocess.run(["node", str(bdir / "tribecode-mcp.js"), BASE, key], input="", capture_output=True, text=True, timeout=20, env=benv)
        assert pr.returncode == 2 and "Only an address" in pr.stderr, (pr.returncode, pr.stderr)

        logtxt = (tmp / "server.log").read_text(); assert key not in logtxt, "no key in the server log"
        assert not errors, errors
        print("e2e_agent_yoke: OK")
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
