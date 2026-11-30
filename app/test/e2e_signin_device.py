"""Sign in on another device (feat/devicelink, docs/SIGN-IN-ANOTHER-DEVICE.md).

A  the profile menu opens the sheet: QR, a K7FM-2QDA code with a countdown, "Moves all your tribes" on (this device is in
   two tribes), the devices list.
B  scan: a second browser opens the QR's link and is signed in as the same member, with BOTH tribes (the encrypted bundle;
   localhost counts as secure); the first device shows "Signed in on Linux · Chrome" and Undo signs that device out.
C  code: a third browser types the code, the first device asks "Sign in on Chrome on Windows?", Approve signs it in.
D  Not me refuses; E  5 wrong codes lock it; F  an expired code is refused.
G  no code, key, token or secret ever shows up in either server's output.
Screenshots: the sheet (desktop + phone) and the approve prompt, in the scratchpad (DL_SHOTS) or docs/screenshots.
Usage: python3 app/test/e2e_signin_device.py   (TRIBE_PORT_OFFSET to run beside other suites)
"""
import json, os, re, subprocess, tempfile, time, urllib.error, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
PA, PB = 7410 + OFF, 7510 + OFF
A, B = f"http://localhost:{PA}", f"http://localhost:{PB}"
SHOTS = Path(os.environ.get("DL_SHOTS") or (ROOT / "docs" / "screenshots"))
WIN_UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36"
errors, secrets_seen = [], set()


def http(base, path, method="GET", body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(base + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=20) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")


def start(port, tmp, name, extra=()):
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_FIND": "1", "NO_PROXY": "127.0.0.1,localhost"}
    log = tmp / f"{name}.log"
    p = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(port), "--dir", str(tmp / name), "--name", name, "--ollama", "http://localhost:9", *extra],
                         stdout=open(log, "w"), stderr=subprocess.STDOUT, env=env)
    return p, log


def wait_up(base):
    for _ in range(80):
        try:
            if http(base, "/health")[0] == 200: return
        except Exception: pass
        time.sleep(0.25)
    raise SystemExit(f"{base} did not start")


def page_in(b, base, ua=None, vp=(1400, 900), name=None, who=""):
    ctx = b.new_context(viewport={"width": vp[0], "height": vp[1]}, **({"user_agent": ua} if ua else {}))
    if name: ctx.add_init_script("if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: %r, onboarded: true, tour: {done: true}}))" % name)
    pg = ctx.new_page()
    pg.on("pageerror", lambda e: errors.append(f"{who}: {e}"))
    return ctx, pg


def sheet_code(pg, old=None):
    pg.wait_for_function("([o]) => { const c = document.querySelector('#sgn-code'); return c && /^[0-9A-Z]{4}-[0-9A-Z]{4}$/.test(c.textContent) && c.textContent !== o && document.querySelector('#sgn-qr').dataset.link; }", arg=[old], timeout=20000)
    code = pg.text_content("#sgn-code"); link = pg.get_attribute("#sgn-qr", "data-link")
    secrets_seen.add(code); secrets_seen.add(code.replace("-", ""))
    secrets_seen.update(x for x in re.split(r"[#=.]", link.split("#si=")[1]) if len(x) > 20)
    return code, link


def signed_in(pg, base):
    for i in range(4):   # the page reloads once it has its key
        try:
            pg.wait_for_function("() => window.TribeClient && TribeClient.connected() && TribeClient.state().me && !document.getElementById('sgn-cover')", timeout=25000)
            tok = pg.evaluate("TribeStore.get().server.token"); break
        except Exception as e:
            if "context was destroyed" not in str(e) or i == 3: raise
            time.sleep(0.5)
    secrets_seen.add(tok)
    st, me = http(base, "/me", token=tok)
    return tok, me.get("member", {})


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-dl-", dir="/tmp"))
    SHOTS.mkdir(parents=True, exist_ok=True)
    sa, la = start(PA, tmp, "Pixel Quest", ["--public-url", A])   # the QR's best address: this computer, for the test
    sb, lb = start(PB, tmp, "Bake Sale")
    try:
        wait_up(A); wait_up(B)
        st, hb = http(B, "/bootstrap", "POST", {"name": "Camp", "color": "#F26B1D"}); assert st == 200, hb
        tok_b = hb["token"]; secrets_seen.add(tok_b)
        tribe_b = http(B, "/health")[1]["tribeId"]
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            ctx1, p1 = page_in(b, A, name="Camp", who="first")
            # this device is also in Bake Sale (accounts.js keeps each tribe's address and key)
            ctx1.add_init_script("""if (!localStorage.getItem('tribecode.accounts.v1')) localStorage.setItem('tribecode.accounts.v1', JSON.stringify({mode: 'signedin', accounts: [
              {id: 'dev:%s:camp', kind: 'device', name: 'Camp', color: '#F26B1D', member: 'camp', server: {url: '%s', token: '%s'}, tribes: ['Bake Sale']}]}))""" % (B, B, tok_b))
            p1.goto(A + "/?skipIntro=1")
            tok_a, me_a = signed_in(p1, A)
            # ---- A: the profile menu opens the sheet ----
            p1.click("#pf-btn"); p1.click("[data-act='signin-dev']")
            p1.wait_for_selector("#sgn-sheet")
            code1, link1 = sheet_code(p1)
            assert p1.get_attribute("#sgn-allsw", "aria-checked") == "true", "Moves all your tribes is on with two tribes"
            assert re.match(rf"^{re.escape(A)}/#si=[A-Za-z0-9_-]{{32}}\.[A-Za-z0-9_-]{{43}}$", link1), link1
            p1.wait_for_function("/Works for \\d:\\d\\d/.test(document.querySelector('#sgn-left').textContent)")
            t0 = p1.text_content("#sgn-left"); time.sleep(1.3); assert p1.text_content("#sgn-left") != t0, "live countdown"
            assert p1.locator("#sgn-sheet svg").count() > 0 and "Scan with your phone's camera" in p1.text_content("#sgn-sheet")
            assert "Or type this code" in p1.text_content("#sgn-sheet")
            body = p1.text_content("#sgn-sheet").lower()
            for w in ("pair", "token", "device link", "oauth"): assert w not in body, w
            p1.screenshot(path=str(SHOTS / "signin-device-sheet.png"))
            # ---- B: scan → signed in as Camp, in both tribes; the first device's toast + Undo ----
            ctx2, p2 = page_in(b, A, who="scan")
            p2.goto(link1)
            tok2, me2 = signed_in(p2, A)
            assert me2.get("id") == me_a["id"], (me2, me_a)
            assert "#si=" not in p2.url, "the key left the address bar"
            accts = p2.evaluate("JSON.parse(localStorage.getItem('tribecode.accounts.v1')).accounts")
            bake = [a for a in accts if a["server"]["url"] == B]
            assert bake and bake[0]["server"]["token"], accts
            tok2b = bake[0]["server"]["token"]; secrets_seen.add(tok2b)
            st, meb = http(B, "/me", token=tok2b); assert st == 200 and meb["member"]["name"] == "Camp", (st, meb)
            assert p2.evaluate("!!JSON.parse(localStorage.getItem('tribecode.addrbook.v1')).tribes[%r]" % tribe_b), "the address book knows Bake Sale"
            devs_b = http(B, "/devices", token=tok_b)[1]["devices"]
            assert any(d["redeemed"] and d["browser"] == "Chrome" for d in devs_b), devs_b
            p1.wait_for_function("document.querySelector('.toast') && document.querySelector('.toast').textContent.includes('Signed in on Linux · Chrome')", timeout=10000)
            code2, _ = sheet_code(p1, code1)   # a fresh code right away
            p1.click(".toast .toast-act")
            p1.wait_for_function("document.querySelector('.toast').textContent.includes('Signed out of')", timeout=10000)
            assert http(A, "/me", token=tok2)[0] == 401, "Undo signed that device out"
            assert http(A, "/signin/link", "POST", {"key": link1.split("#si=")[1].split(".")[0]})[0] == 410, "the QR works once"
            # ---- C: typed code → approve on the first device ----
            ctx3, p3 = page_in(b, A, ua=WIN_UA, who="code")
            p3.goto(A + "/?skipIntro=1#code")
            p3.wait_for_selector("#sgn-in")
            p3.type("#sgn-in", code2.replace("-", "").lower())
            assert p3.input_value("#sgn-in") == code2, p3.input_value("#sgn-in")
            p3.click("#sgn-go")
            p3.wait_for_function("document.body.textContent.includes('Check your other device')")
            p1.wait_for_selector("#sgn-ask", timeout=10000)
            assert "Sign in on Chrome on Windows?" in p1.text_content("#sgn-ask"), p1.text_content("#sgn-ask")
            p1.screenshot(path=str(SHOTS / "signin-device-approve.png"))
            p1.click("#sgn-yes")
            tok3, me3 = signed_in(p3, A)
            assert me3["id"] == me_a["id"]
            p1.wait_for_function("document.querySelector('.toast').textContent.includes('Signed in on Windows · Chrome')", timeout=10000)
            p1.wait_for_function("document.querySelector('#sgn-devs').textContent.includes('Chrome on Windows')", timeout=10000)
            # ---- D: Not me ----
            code3, _ = sheet_code(p1, code2)
            ctx4, p4 = page_in(b, A, who="notme")
            p4.goto(A + "/?skipIntro=1#code"); p4.wait_for_selector("#sgn-in"); p4.fill("#sgn-in", code3); p4.click("#sgn-go")
            p1.wait_for_selector("#sgn-ask", timeout=10000); p1.click("#sgn-no")
            p4.wait_for_function("document.body.textContent.includes('said no')", timeout=10000)
            assert not p4.evaluate("TribeStore.get().server.token"), "refused: not signed in"
            # ---- E: 5 wrong tries lock the code ----
            code4, _ = sheet_code(p1, code3)
            n4 = code4.replace("-", ""); wrong = "ZZZZZZZZ" if n4 != "ZZZZZZZZ" else "YYYYYYYY"
            for _ in range(5): assert http(A, "/signin/code", "POST", {"code": wrong})[0] == 404
            st, j = http(A, "/signin/code", "POST", {"code": code4}); assert st == 423, (st, j)
            p1.wait_for_function("document.querySelector('#sgn-state') && document.querySelector('#sgn-state').textContent.includes('Too many wrong tries')", timeout=10000)
            # ---- F: an expired code ----
            p1.click("#sgn-new"); code5, _ = sheet_code(p1, code4)
            r = p1.evaluate("(async () => { const r = await TribeClient.api('/signin', {method: 'POST'}); return r; })()")
            secrets_seen.add(r["code"]); secrets_seen.add(r["code"].replace("-", "")); secrets_seen.add(r["key"])
            assert http(A, f"/signin/{r['id']}/test-expire", "POST", {})[1]["ok"]
            assert http(A, "/signin/code", "POST", {"code": r["code"]})[0] == 410, "expired code refused"
            assert http(A, "/signin/link", "POST", {"key": r["key"]})[0] == 410, "expired link refused"
            # ---- phone: the sheet at 390px (signed in through the code above) ----
            p3.set_viewport_size({"width": 390, "height": 844})
            p3.evaluate("TribeDevLink.open()"); p3.wait_for_selector("#sgn-sheet"); sheet_code(p3)
            w = p3.evaluate("document.querySelector('#sgn-sheet .sgn-card').getBoundingClientRect().width")
            assert w <= 390, w
            assert p3.evaluate("document.documentElement.scrollWidth") <= 390, "no sideways scroll"
            small = p3.evaluate("[...document.querySelectorAll('#sgn-sheet button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 36).map(b => b.id || b.textContent.trim())")
            assert not small, f"tap targets under 36px: {small}"
            p3.screenshot(path=str(SHOTS / "signin-device-phone.png"))
            # ---- Ctrl K has it too ----
            assert p1.evaluate("(window.TribePaletteActions || []).flatMap(f => f()).some(a => a.label === 'Sign in on another device')")
            b.close()
        # ---- G: logs never carry a code, key, token or secret ----
        time.sleep(0.5)
        for log in (la, lb):
            text = log.read_text(errors="replace")
            leaks = [s for s in secrets_seen if s and len(s) >= 8 and s in text]
            assert not leaks, f"{log.name} has {len(leaks)} secret(s)"
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print("ok e2e_signin_device")
    finally:
        sa.terminate(); sb.terminate()


if __name__ == "__main__":
    main()
