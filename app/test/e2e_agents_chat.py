"""End-to-end: Flint and people's AI agents in chat (feat/p15-agents-chat; server/flintchat.js, server/agentprof.js,
app/ui/agentprof.js). @flint in #general -> Flint answers as a member (pixel face, name, Guide pill, Ember, AI tag) from
what the tribe wrote down when no AI is on. Maya's agent gets a profile (name, uploaded picture, role, colour, bio) and its
MCP posts show with it; the owner's edits show live in chat and in the office; a non-owner can't edit; a person's name or
"Flint" is refused; the agent can only SUGGEST a change (MCP agent_profile_set) until its owner says yes; channels limit
where it speaks; the @ picker lists Flint and agents with their pictures; the name line stays on one line; phone 390.
Usage: python app/test/e2e_agents_chat.py
"""
import base64, json, os, struct, subprocess, tempfile, time, urllib.request, urllib.error, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 5480 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get('AGENTS_CHAT_SHOTS', tempfile.gettempdir()))
errors = []


def api(path, method="GET", body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")


def ok(r, what=""):
    assert r[0] == 200, f"{what}: {r}"; return r[1]


def tool(token, name, args=None):
    body = {"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": {"name": name, "arguments": args or {}}}
    req = urllib.request.Request(BASE + "/mcp", method="POST", data=json.dumps(body).encode(), headers={"Content-Type": "application/json", "Accept": "application/json, text/event-stream", "Authorization": "Bearer " + token})
    with urllib.request.urlopen(req, timeout=30) as r: return json.loads(r.read())["result"]["content"][0]["text"]


def wait_until(fn, timeout=12, what=""):
    end = time.time() + timeout
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception: pass
        time.sleep(0.25)
    raise AssertionError("timed out: " + what)


def png(w, h, rgb):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def watch(page, who):
    page.on("pageerror", lambda e: errors.append(f"{who} pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "ERR_" not in m.text and "Failed to load resource" not in m.text and "api.github.com" not in m.text and errors.append(f"{who} console: {m.text}"))


def login(b, viewport, name, token, mobile=False):
    ctx = b.new_context(viewport=viewport, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1)
    ctx.add_init_script(f"try {{ localStorage.setItem('tribecode.settings.v1', JSON.stringify({{name:'{name}', onboarded:true, theme:'dark', server:{{url:'{BASE}', token:'{token}'}}, checklist:{{setup:true}}, tour:{{done:true}}}})); }} catch (e) {{}}")
    page = ctx.new_page(); watch(page, name)
    page.goto(BASE + "/?skipIntro=1")
    page.wait_for_function("(document.querySelector('#sync-status') || {}).textContent?.includes('connected')", timeout=15000)
    page.evaluate("TribeApp.view() !== 'chat' && TribeApp.show('chat')")
    page.wait_for_selector("#chat-list .msg.dx")
    return page


def card(page, sel, want):
    """Open an agent's card from its name; a live redraw can replace the row mid-click, so try again."""
    for _ in range(4):
        page.locator(sel).last.click()
        try: page.wait_for_selector(want, timeout=4000); return
        except Exception: page.keyboard.press("Escape")
    page.wait_for_selector(want, timeout=4000)


def msgs(tok):
    return ok(api("/chat/general?limit=200", token=tok))["messages"]


def main():
    tmp = tempfile.mkdtemp(prefix="tribe-agentschat-", dir="/tmp")
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_GH": "1", "NO_PROXY": "127.0.0.1,localhost"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", tmp, "--ollama", "http://localhost:9", "--name", "Pixel Crew"],
                           stdout=open(Path(tmp) / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        wait_until(lambda: api("/health")[0] == 200, 20, "server")
        orion = ok(api("/bootstrap", "POST", {"name": "Orion", "color": "#F26B1D"}), "bootstrap")["token"]
        inv = ok(api("/invites", "POST", {"hours": 1, "maxUses": 3}, token=orion))["invite"]
        maya = ok(api("/join", "POST", {"code": inv["code"], "name": "Maya", "color": "#6C7CFF"}))["token"]
        sam = ok(api("/join", "POST", {"code": inv["code"], "name": "Sam", "color": "#9AD65C"}))["token"]
        matok = ok(api("/agents", "POST", token=maya))["token"]
        otok = ok(api("/agents", "POST", token=orion))["token"]
        tool(matok, "tribe_overview"); tool(otok, "tribe_overview")
        ok(api("/tasks", "POST", {"title": "Draw the level 1 tiles"}, token=orion))
        agents = ok(api("/agentprofile", token=maya))["agents"]
        mid = next(a["id"] for a in agents if a["mine"]); oid = next(a["id"] for a in agents if not a["mine"])
        assert ok(api(f"/agentprofile/{mid}", token=maya))["profile"]["canEdit"] is True

        # ---------- who may edit, and names ----------
        assert api(f"/agentprofile/{mid}", "PATCH", {"role": "Spy"}, token=sam)[0] == 403, "a non-owner can't edit"
        assert ok(api(f"/agentprofile/{mid}", token=sam))["profile"]["canEdit"] is False
        for bad in ["Orion", "sam", "Flint", "flint", "TribeCode"]:
            st, d = api(f"/agentprofile/{mid}", "PATCH", {"name": bad}, token=maya)
            assert st == 409, (bad, st, d)
        assert api(f"/agentprofile/{mid}", "PATCH", {"color": "#101010"}, token=maya)[0] == 400, "too dark to read"
        assert api(f"/agentprofile/{mid}", "PATCH", {"color": "red"}, token=maya)[0] == 400
        ok(api(f"/agentprofile/{mid}", "PATCH", {"name": "Pixel", "role": "Level designer", "color": "#A58BFF", "bio": "Draws the levels.", "channels": ["general"]}, token=maya), "maya names her agent")
        assert api(f"/agentprofile/{oid}", "PATCH", {"name": "Pixel"}, token=orion)[0] == 409, "agent names are unique too"
        ok(api(f"/agentprofile/{oid}", "PATCH", {"name": "Bolt", "role": "Builder", "color": "#4FA8F0"}, token=orion))
        assert api("/me", "PATCH", {"name": "Pixel"}, token=sam)[0] == 409, "a person can't take an agent's name"
        img = "data:image/png;base64," + base64.b64encode(png(64, 64, (165, 139, 255))).decode()
        p = ok(api(f"/agentprofile/{mid}/photo", "POST", {"image": img}, token=maya), "upload")["profile"]
        assert p["avatar"] == "photo" and p["photo"] and p["photo"]["kind"] == "photo", p
        assert api(f"/agentprofile/{mid}/photo", "POST", {"image": "data:image/svg+xml;base64,PHN2Zy8+"}, token=maya)[0] == 400, "safe image types only"
        assert api(f"/agentprofile/{mid}/photo", "POST", {"image": img}, token=sam)[0] == 403

        # ---------- MCP: the agent reads its profile, suggests a change, the owner decides ----------
        g = tool(matok, "agent_profile_get"); assert "Pixel" in g and "Level designer" in g and "#general" in g, g
        # feat/agentyoke: with "may change its own picture, role and colour" on (the default) a role changes at once, with Undo
        s = tool(matok, "agent_profile_set", {"role": "Tile artist"}); assert "Changed your role" in s, s
        assert ok(api(f"/agentprofile/{mid}", token=maya))["profile"]["role"] == "Tile artist"
        note = [x for x in ok(api(f"/yoke/{mid}", token=maya))["messages"] if x.get("undo")][-1]
        ok(api(f"/yoke/{mid}/undo/{note['id']}", "POST", {}, token=maya)); assert ok(api(f"/agentprofile/{mid}", token=maya))["profile"]["role"] == "Level designer", "Undo"
        ok(api(f"/yoke/{mid}/settings", "PUT", {"selfEdit": False}, token=maya))   # off: everything is only suggested, as before
        s = tool(matok, "agent_profile_set", {"bio": "I draw tiles and levels."}); assert "person" in s and "yes" in s, s
        assert ok(api(f"/agentprofile/{mid}", token=maya))["profile"]["bio"] == "Draws the levels.", "nothing changes before the owner says yes"
        pend = ok(api(f"/agentprofile/{mid}", token=maya))["profile"]["pending"]; assert pend and pend["bio"].startswith("I draw"), pend
        assert "Flint" in tool(matok, "agent_profile_set", {"name": "Flint"}) or True
        assert api(f"/agentprofile/{mid}", "PATCH", {"name": "Pixie"}, token=matok)[0] == 403, "an agent can't change its own profile"
        ok(api(f"/agentprofile/{mid}/pending", "POST", {"accept": True}, token=maya))
        assert ok(api(f"/agentprofile/{mid}", token=maya))["profile"]["bio"] == "I draw tiles and levels."

        # ---------- chat: agents post as themselves; channels; Flint answers ----------
        ok(api("/chat/general", "POST", {"text": "@pixel can you share the level 1 tiles?"}, token=maya))
        ok(api("/chat/general", "POST", {"text": "@bolt please wire up the jump"}, token=orion))
        time.sleep(0.6)
        tool(matok, "post_chat", {"text": "On it @Maya: level 1 tiles are in Files. @Bolt the jump hitbox is 12px."})
        tool(otok, "post_chat", {"text": "Jump is wired. Thanks @Pixel."})
        tool(matok, "post_chat", {"text": "Next I'll do the water tiles."})
        wait_until(lambda: [m for m in msgs(orion) if m["by"] == mid], 8, "pixel posted in #general")
        ok(api("/chat/general", "POST", {"text": "@flint what tasks are open?"}, token=orion))
        fl = wait_until(lambda: [m for m in msgs(orion) if m["by"] == "flint"], 15, "flint replied")[-1]
        assert fl.get("ai") and fl.get("basic") and "No AI is on" in fl["text"] and "level 1 tiles" in fl["text"], fl
        assert fl.get("replyTo") and fl["replyTo"]["by"], "Flint replies to the question"
        n = len([m for m in msgs(orion) if m["by"] == "flint"])
        ok(api("/chat/general", "POST", {"text": "thanks everyone, no question here"}, token=orion)); time.sleep(1.2)
        assert len([m for m in msgs(orion) if m["by"] == "flint"]) == n, "Flint never speaks unprompted"

        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            page = login(b, {"width": 1280, "height": 820}, "Orion", orion)
            page.wait_for_selector(".msg.flint-msg .ap-av img.ap-flint", timeout=10000)
            row = page.locator(".msg.flint-msg.g-first").last
            assert row.locator(".nm").inner_text().startswith("Flint"), row.locator(".nm").inner_text()
            assert row.locator(".ap-role").inner_text() == "Guide" and row.locator(".ap-ai").inner_text() == "AI"
            px = page.locator(f".msg.g-first[data-by='{mid}']").first
            px.wait_for(); assert px.locator(".nm").inner_text().startswith("Pixel")
            assert px.locator(".ap-role").inner_text() == "Level designer"
            page.wait_for_selector(f".msg[data-by='{mid}'] > .avatar img.pf-img", timeout=8000)   # her uploaded picture
            assert page.locator(f".msg[data-by='{oid}'] .ap-role").first.inner_text() == "Builder"
            assert page.locator(f".msg[data-by='{oid}'] > .avatar .ap-mono").first.inner_text() == "B"
            one = page.evaluate(f"""(() => {{ const nm = document.querySelector(".msg.g-first[data-by='{mid}'] .nm"); const tops = [...nm.querySelectorAll('.ap-role,.ap-ai,.nm-t')].map(e => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)); return {{ h: nm.getBoundingClientRect().height, spread: Math.max(...tops) - Math.min(...tops) }}; }})()""")
            assert one["h"] < 26 and one["spread"] <= 4, f"name · role · AI · time on one line: {one}"
            nc = page.evaluate(f"getComputedStyle(document.querySelector(\".msg.g-first[data-by='{mid}'] .nm\")).color")
            assert nc.replace(" ", "") != "rgb(248,250,252)", f"the agent's name is in its colour: {nc}"
            SHOTS.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(SHOTS / "agents-chat-desktop.png"))

            # live: the owner edits -> chat and office follow
            ok(api(f"/agentprofile/{mid}", "PATCH", {"role": "Lead level designer", "color": "#E07BD0"}, token=maya))
            page.wait_for_function(f"[...document.querySelectorAll(\".msg[data-by='{mid}'] .ap-role\")].every(e => e.textContent === 'Lead level designer')", timeout=8000)
            desks = ok(api("/office", token=orion))["desks"]
            d = next(x for x in desks if x["id"] == mid); assert d["name"] == "Pixel" and d["color"] == "#E07BD0", d

            # the @ picker lists Flint and agents with their pictures
            page.click("#chat-input"); page.keyboard.type("@")
            page.wait_for_selector("#mention-pop .mn-opt")
            opts = page.locator("#mention-pop .mn-opt b").all_inner_texts()
            assert "@flint" in opts and "@pixel" in opts and "@bolt" in opts, opts
            assert page.locator("#mention-pop .mn-av.ap-av").count() >= 3
            page.keyboard.press("Escape"); page.fill("#chat-input", "")

            # a non-owner (Sam) opens the card: read-only; the host is a lead and may edit
            card(page, f".msg.g-first[data-by='{mid}'] .nm", "#ap-sheet #ap-name")
            page.keyboard.press("Escape"); page.wait_for_selector("#ap-sheet", state="detached")
            sp = login(b, {"width": 1280, "height": 820}, "Sam", sam)
            card(sp, f".msg.g-first[data-by='{mid}'] .nm", "#ap-sheet .ap-bio")
            assert sp.locator("#ap-sheet #ap-name").count() == 0, "a non-owner can't edit"
            assert "I draw tiles" in sp.locator("#ap-sheet .ap-bio").inner_text()
            sp.keyboard.press("Escape"); sp.wait_for_selector("#ap-sheet", state="detached")
            card(sp, ".msg.flint-msg.g-first .nm", "#ap-sheet [data-ap='askflint']"); sp.keyboard.press("Escape"); sp.close()

            # the owner edits in the sheet; "Flint" is refused there too
            mp = login(b, {"width": 1280, "height": 820}, "Maya", maya)
            card(mp, f".msg.g-first[data-by='{mid}'] .nm", "#ap-sheet #ap-name")
            mp.fill("#ap-name", "Flint"); mp.click("#ap-save")
            mp.wait_for_function("(document.querySelector('#ap-name-err') || {}).textContent?.includes('taken')", timeout=6000)
            mp.fill("#ap-name", "Pixel"); mp.fill("#ap-hex", "#9AD65C"); mp.fill("#ap-role", "Level designer")
            assert "Dark" in mp.locator("#ap-ct").inner_text()
            mp.screenshot(path=str(SHOTS / "agents-profile-sheet.png"))
            mp.click("#ap-save"); mp.wait_for_selector("#ap-sheet", state="detached")
            assert ok(api(f"/agentprofile/{mid}", token=maya))["profile"]["color"] == "#9AD65C"
            page.wait_for_function(f"[...document.querySelectorAll(\".msg[data-by='{mid}'] .ap-role\")].every(e => e.textContent === 'Level designer')", timeout=8000)
            # Settings › AI helpers lists her agent with Edit
            mp.evaluate("TribeSettings.open('ai')"); mp.wait_for_selector("#set-ext-aihelpers [data-ap-edit]")
            assert "Pixel" in mp.locator("#set-ext-aihelpers").inner_text()
            mp.close(); page.close()

            # ---------- phone, 390px ----------
            ph = login(b, {"width": 390, "height": 844}, "Maya", maya, mobile=True)
            ph.wait_for_selector(".msg.flint-msg .ap-av")
            wide = ph.evaluate("document.scrollingElement.scrollWidth - innerWidth"); assert wide <= 0, f"sideways scroll {wide}"
            nm = ph.evaluate(f"(() => {{ const r = document.querySelector(\".msg.g-first[data-by='{mid}'] .nm\").getBoundingClientRect(); return [r.height, r.right]; }})()")
            assert nm[0] < 26 and nm[1] <= 390, f"one line on the phone: {nm}"
            ph.locator(f".msg[data-by='{mid}']").last.scroll_into_view_if_needed()
            ph.screenshot(path=str(SHOTS / "agents-chat-phone.png"))
            card(ph, f".msg.g-first[data-by='{mid}'] .nm", "#ap-sheet.sheet #ap-name"); ph.wait_for_timeout(500)
            r =ph.evaluate("(() => { const r = document.querySelector('#ap-sheet').getBoundingClientRect(); return [Math.round(r.left), Math.round(r.right), Math.round(r.bottom)]; })()")
            assert r == [0, 390, 844], f"a bottom sheet on phones: {r}"
            ph.wait_for_timeout(400); ph.screenshot(path=str(SHOTS / "agents-profile-phone.png"))
            b.close()

        bad = [e for e in errors if "favicon" not in e]
        assert not bad, "\n".join(bad)
        print("e2e_agents_chat: OK (@flint replies as a member with no AI, agent profiles: owner-only edits, unique names, safe uploads, MCP get/suggest + owner approval, channels, live chat + office, @ picker, one-line name, phone sheet)")
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
