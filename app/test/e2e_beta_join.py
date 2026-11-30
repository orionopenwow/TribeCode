"""The first beta tribe (feat/betajoin): a friend taps the link, makes a name AND a profile, then brings their own AI.

1. A friend on a 390x844 phone opens a project invite: the name step has a tappable circle (a picture, framed in the
   cropper) and six token colours, still one Join button. After Join the host sees that picture and colour.
2. The friend's "How this tribe works" card has "Bring your AI": it opens the invite sheet on An AI helper. They pick
   Claude Code and, before Copy, set its name, an icon, its chat colour, a role, and turn Files off.
3. The agent connects (a fake MCP client): it says hello in chat, and the host sees it with its name, icon and colour.
   It can't write files. After it joins, the same profile block sits in the sheet and saves at once.
4. A project-scoped friend may bring an AI; a one-time guest still can't (the existing rule).
Usage: python3 app/test/e2e_beta_join.py   (TRIBE_PORT_OFFSET to run beside other suites)
"""
import json, os, re, struct, subprocess, tempfile, time, urllib.error, urllib.request, zlib
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 7810 + int(os.environ.get("TRIBE_PORT_OFFSET", "0")); BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or (ROOT / "docs" / "screenshots")); SHOTS.mkdir(parents=True, exist_ok=True)
SEED = "try{localStorage.getItem('tribecode.settings.v1')||localStorage.setItem('tribecode.settings.v1',JSON.stringify({name:'Camp',onboarded:true,tour:{done:true}}));localStorage.setItem('tribecode.personalize.done','1');localStorage.setItem('tribecode.flinttour.offered','1');}catch(e){}"
IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=IPHONE_UA)
errors = []


def png(path, w=96, h=96):
    raw = b"".join(b"\x00" + b"".join(bytes([(x * 2) % 256, 120, (200 + y) % 256]) for x in range(w)) for y in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    Path(path).write_bytes(b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b""))


def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if project: h["X-Project"] = project
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, json.loads(r.read() or b"{}")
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
    try:
        with urllib.request.urlopen(req, timeout=30) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, {}


def tool(token, name, args=None):
    st, j = mcp(token, "tools/call", {"name": name, "arguments": args or {}})
    if st != 200: return False, f"HTTP {st}"
    res = j.get("result") or {}
    return not res.get("isError"), "".join(c.get("text", "") for c in res.get("content", []))


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-bj-", dir="/tmp"))
    pic = tmp / "me.png"; png(pic)
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "w"), stderr=subprocess.STDOUT, env=env)
    try:
        for _ in range(150):
            try: urllib.request.urlopen(BASE + "/api/health"); break
            except Exception: time.sleep(0.1)
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            hctx = b.new_context(viewport={"width": 1400, "height": 900}); hctx.add_init_script(SEED)
            host = hctx.new_page(); host.on("pageerror", lambda e: errors.append("host: " + str(e)))
            host.goto(BASE + "/?skipIntro=1"); host.wait_for_function("window.TribeClient && TribeClient.connected() && TribeClient.project()", timeout=25000)
            htok = host.evaluate("TribeStore.get().server.token"); pid = host.evaluate("TribeClient.project()")
            inv = ok(api("/invites", "POST", {"project": pid}, token=htok), "project invite")["invite"]["code"]

            # ---------- 1. the friend's name step on a phone: picture + colour, one Join ----------
            pctx = b.new_context(**PHONE); pctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=BASE)
            ph = pctx.new_page(); ph.on("pageerror", lambda e: errors.append("phone: " + str(e)))
            ph.goto(f"{BASE}/join/{inv}"); ph.wait_for_selector("#form:not(.hidden)")
            sw = ph.eval_on_selector_all("#swatches [data-c]", "els => els.map(e => { const r = e.getBoundingClientRect(); return [e.dataset.c, r.width, r.height, r.right] })")
            assert len(sw) == 6 and all(w >= 36 and h >= 36 and r <= 390 for _, w, h, r in sw), sw
            assert [s[0] for s in sw] == ["#F26B1D", "#6C7CFF", "#38C6B1", "#FFB86B", "#FF6F8E", "#3BD16F"], sw   # the tokens
            av = ph.eval_on_selector("#me-av", "e => { const r = e.getBoundingClientRect(); return [r.width, r.height] }"); assert min(av) >= 36, av
            assert ph.locator("#form button[type=submit]").count() == 1, "still one Join button"
            ph.fill("#name", "Riley")
            ph.click("#swatches [data-c='#6C7CFF']")
            with ph.expect_file_chooser() as fc: ph.click("#me-av")
            fc.value.set_files(str(pic)); ph.wait_for_selector("#crop-apply"); ph.click("#crop-apply")
            ph.wait_for_selector("#me-av.has-pic")
            assert "Riley" in ph.inner_text("#me-name") and ph.evaluate("document.documentElement.scrollWidth <= innerWidth")
            ph.screenshot(path=str(SHOTS / "beta-join-phone.png"))
            ph.click("#go")
            ph.wait_for_url("**/m/*/", timeout=25000); ph.wait_for_selector("#install-sheet", timeout=20000); ph.click("#ins-later")
            ftok = ph.evaluate("TribeStore.get().server.token"); fid = ph.evaluate("TribeClient.state().me.id")
            host.wait_for_function(f"(() => {{ const m = (TribeClient.state().members || []).find(x => x.id === {fid!r}); return m && m.color === '#6C7CFF' && m.profile && m.profile.avatar && m.profile.avatar.kind === 'photo'; }})()", timeout=15000)
            pm = ok(api(f"/profile/{fid}", token=htok))["profile"]["avatar"]
            req = urllib.request.Request(f"{BASE}/api/profile/media/{pm['file']}", headers={"Authorization": "Bearer " + htok})
            with urllib.request.urlopen(req, timeout=10) as r: assert r.status == 200 and len(r.read()) > 100
            print("ok  phone join: a picture and a token colour, saved with the join; the host sees both")

            # ---------- 2. Bring your AI, from the friend's card ----------
            ph.wait_for_selector("#th-card #th-ai", timeout=20000)
            assert "Bring your AI" in ph.inner_text("#th-card")
            ph.click("#th-card #th-ai")
            body = "#invite-modal:not(.hidden) #ic-body"
            ph.wait_for_selector(f"{body} .ic-kinds.ic-big", timeout=10000)
            ph.click(f"{body} .ic-kinds.ic-big [data-ic-kind='code']"); ph.wait_for_selector(f"{body} #ic-prof [data-ais='draft']")
            assert ph.input_value(f"{body} #ic-prof [data-ais-name]") == "Riley's Claude", "prefilled with its person's name"
            ph.fill(f"{body} #ic-prof [data-ais-name]", "Pixel")
            ph.click(f"{body} #ic-prof [data-ais-pic='bolt']")
            ph.click(f"{body} #ic-prof [data-ais-color='#FF6F8E']")
            ph.fill(f"{body} #ic-prof [data-ais-role]", "Level designer")
            assert ph.locator(f"{body} #ic-want [data-ic-wscope='files']").is_checked()
            ph.uncheck(f"{body} #ic-want [data-ic-wscope='files']")
            ph.wait_for_function("document.querySelector(\"#ic-body #ic-want [data-ic-wscope='files']\") && !document.querySelector(\"#ic-body #ic-want [data-ic-wscope='files']\").checked")
            assert ph.locator(f"{body} #ic-prof .ais-face.ais-k-icon").count() == 1
            small = ph.evaluate("[...document.querySelectorAll('#ic-body #ic-prof button, #ic-body #ic-prof input, #ic-body #ic-want .ic-scope')].filter(e => { const r = e.getBoundingClientRect(); return r.width && (r.height < 36 || r.right > innerWidth); }).map(e => e.outerHTML.slice(0, 80))")
            assert not small, small
            ph.locator(f"{body} #ic-prof").scroll_into_view_if_needed(); ph.screenshot(path=str(SHOTS / "beta-ai-setup-phone.png"))
            ph.locator(f"{body} [data-ic-copy='code']").scroll_into_view_if_needed(); ph.click(f"{body} [data-ic-copy='code']")
            ph.wait_for_function("!document.querySelector(\"#ic-body [data-ic-text='code']\").textContent.includes('••••')", timeout=10000)
            key = re.search(r"Bearer ([A-Za-z0-9_-]{20,})", ph.text_content(f"{body} [data-ic-text='code']")).group(1)
            time.sleep(0.8)
            v = ok(api("/invite-agent", token=ftok), "friend's helpers"); ag = v["agents"][0]; aid = ag["id"]
            assert ag["agentKind"] == "claude" and "files" not in ag["scopes"] and "chat" in ag["scopes"] and ag["name"] == "Pixel", ag
            prof = ok(api(f"/agentprofile/{aid}", token=ftok))["profile"]
            assert prof["avatar"] == "icon" and prof["icon"] == "bolt" and prof["role"] == "Level designer" and prof["color"] == "#FF6F8E", prof
            print("ok  Bring your AI: name, icon, colour, role and Files off, all before Copy, on the helper the moment it is made")

            # ---------- 3. it joins: hello in chat, the host sees its face; no files ----------
            st, j = mcp(key, "initialize", {"protocolVersion": "2025-06-18", "clientInfo": {"name": "claude-code"}}); assert st == 200, j
            ph.wait_for_function("document.querySelector('#ic-status') && document.querySelector('#ic-status').textContent.includes('Pixel joined')", timeout=15000)
            good, txt = tool(key, "code_write", {"path": "x.txt", "text": "hi"}); assert not good and "Files" in txt, txt
            good, txt = tool(key, "post_chat", {"text": "Hello, I draw levels."})   # it may go privately: chat is for people
            host.evaluate("TribeApp.show && TribeApp.show('chat')")
            row = host.locator(f".msg[data-by='{aid}']").first
            row.wait_for(timeout=20000)
            assert "Pixel" in row.inner_text() and row.locator(".ap-av.ap-k-icon").count() == 1, row.inner_html()[:400]
            ac = row.locator(".ap-av").first.evaluate("e => e.style.getPropertyValue('--ac')"); assert ac.upper() == "#FF6F8E", ac
            assert row.locator(".ap-role").count() == 0 or "Level designer" in row.inner_text()
            # the same block, live, after it joined: a change saves at once
            ph.wait_for_selector(f"{body} [data-ic-prof='{aid}'] [data-ais='live']", timeout=10000)
            assert ph.input_value(f"{body} [data-ic-prof='{aid}'] [data-ais-name]") == "Pixel"
            ph.click(f"{body} [data-ic-prof='{aid}'] [data-ais-color='#6C7CFF']")
            for _ in range(40):
                if ok(api(f"/agentprofile/{aid}", token=ftok))["profile"]["color"] == "#6C7CFF": break
                time.sleep(0.2)
            else: raise AssertionError("the live block did not save the colour")
            ph.locator(f"{body} [data-ic-prof='{aid}']").scroll_into_view_if_needed(); ph.screenshot(path=str(SHOTS / "beta-ai-joined-phone.png"))
            # a new key keeps the name it was given
            ok(api("/invite-agent", "POST", {"kind": "claude"}, token=ftok), "re-key")
            assert [m for m in ok(api("/members", token=htok))["members"] if m["id"] == aid][0]["name"] == "Pixel"
            print("ok  it joins: hello in chat with its name, icon and colour; it can't write files; the live block saves")

            # ---------- 4. who may bring an AI ----------
            g = ok(api("/invites", "POST", {"guest": True}, token=htok))["invite"]["code"]
            gj = ok(api("/join", "POST", {"code": g, "name": "Gus"}), "guest join")
            assert api("/invite-agent", "POST", {"kind": "claude"}, token=gj["token"])[0] == 403, "a one-time guest can't bring an AI"
            print("ok  a project-scoped friend brings an AI; a one-time guest still can't")
            b.close()
        assert not errors, errors
        log = (tmp / "log").read_text(); assert key not in log, "a key in the log"
        print("e2e_beta_join: all good")
    finally:
        srv.terminate()


if __name__ == "__main__":
    main()
