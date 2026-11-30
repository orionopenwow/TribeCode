"""GitHub in one tap (feat/githubtap: server/github-auth.js, app/ui/github.js, app/ui/ghconnect.js, config/github-client-id).
GitHub is a stand-in (app/test/ghmock.py) and so is the GitHub CLI (a tiny script on PATH): nothing reaches the real GitHub.
  A. A client id from the config file (TRIBE_GITHUB_CLIENT_FILE plays config/github-client-id): Connect GitHub shows
     three short lines and one button; the button shows the code big, already copied, with Open GitHub and a waiting
     line; GitHub approves and the sheet says "Connected as @name". No developer setup anywhere.
  B. A friend opens the Backup on GitHub card of a project the owner connected: plain words on what it means for them,
     and an optional "Connect your own GitHub" that signs them in as themselves.
  C. No client id at all: no dead end and no developer page up front. The token path is the main button, with GitHub's
     prefilled token page; the owner's own app is tucked under Advanced. Once this computer's GitHub login exists,
     "Use my GitHub login on this computer" comes first and signs in with one click.
  D. Phone 390: the explain screen fits and its buttons are big enough.
Usage: python app/test/e2e_github_tap.py [--shots]   (--shots also saves the explain and code screens to docs/screenshots)"""
import json, os, stat, subprocess, sys, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import ghmock

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
PORT_A = 7640 + OFF; PORT_B = 7642 + OFF; GH_PORT = 7641 + OFF
SHOTS = "--shots" in sys.argv; SHOT_DIR = Path(os.environ.get("TRIBE_SHOT_DIR") or (ROOT / "docs" / "screenshots"))
TOKEN = "gho_" + "t4P1c0nNeCt" * 4; TOKEN_SAM = "gho_" + "s4mOwnL0g1n" * 4; TOKEN_CLI = "gho_" + "cL1L0g1nH3r" * 4
ghmock.GOOD[TOKEN] = "rae-dev"; ghmock.GOOD[TOKEN_SAM] = "sam-dev"; ghmock.GOOD[TOKEN_CLI] = "rae-dev"
seen = []


def api(base, path, method="GET", body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(base + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=30) as x: t = x.read().decode(); seen.append(t); return x.status, json.loads(t or "{}")
    except urllib.error.HTTPError as e: t = e.read().decode(); seen.append(t); return e.code, json.loads(t or "{}")


def serve(port, tmp, extra):
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "TRIBE_NO_REVEAL": "1", "NO_PROXY": "127.0.0.1,localhost",
           "TRIBE_GITHUB_API": f"http://127.0.0.1:{GH_PORT}", "TRIBE_GITHUB_WEB": f"http://127.0.0.1:{GH_PORT}", **extra}
    for k in ("TRIBE_GITHUB_CLIENT_ID",) + (() if "TRIBE_GITHUB_CLIENT_FILE" in extra else ("TRIBE_GITHUB_CLIENT_FILE",)): env.pop(k, None)
    log = tmp / f"log-{port}"
    p = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(port), "--dir", str(tmp / f"tribe-{port}"), "--ollama", "http://localhost:9"], stdout=open(log, "w"), stderr=subprocess.STDOUT, env=env)
    base = f"http://localhost:{port}"
    for _ in range(150):
        try:
            if api(base, "/health")[0] == 200: break
        except Exception: time.sleep(0.2)
    return p, base, log


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-ghtap-", dir="/tmp")); errors = []; procs = []
    gh = ghmock.start(GH_PORT); ghmock.reset()
    # config/github-client-id as Camp will fill it: comment lines, then the id
    cfile = tmp / "github-client-id"; cfile.write_text("# TribeCode's GitHub OAuth App client id (public).\n# TODO(Camp): paste it below.\n\n" + ghmock.DEVICE["client"] + "\n")
    # a stand-in GitHub CLI: signed in only once the flag file exists
    bindir = tmp / "bin"; bindir.mkdir(); flag = tmp / "gh-signed-in"
    fake = bindir / "gh"
    fake.write_text(f"""#!/bin/sh
if [ ! -f "{flag}" ]; then echo "You are not logged into any GitHub hosts. To log in, run: gh auth login" >&2; exit 1; fi
case "$2" in
  status) echo "github.com"; echo "  Logged in to github.com account rae-dev (keyring)";;
  token) echo "{TOKEN_CLI}";;
esac
""")
    fake.chmod(fake.stat().st_mode | stat.S_IEXEC)
    try:
        srvA, A, logA = serve(PORT_A, tmp, {"TRIBE_NO_GH": "1", "TRIBE_GITHUB_CLIENT_FILE": str(cfile)}); procs.append(srvA)
        camp = api(A, "/bootstrap", "POST", {"name": "Camp"})[1]["token"]
        p = api(A, "/projects", "POST", {"name": "Moon Garden"}, token=camp)[1]; pid = (p.get("project") or p)["id"]
        sam = api(A, "/join", "POST", {"code": api(A, "/invites", "POST", {"hours": 1, "maxUses": 1}, token=camp)[1]["invite"]["code"], "name": "Sam"})[1]["token"]
        g = api(A, "/github", token=camp)[1]["github"]
        assert g["configured"] and g["source"] == "tribecode", ("the id in the config file switches Connect GitHub on, with no code change", g)

        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            def page(base, tok, name, w=1280, h=860):
                ctx = b.new_context(viewport={"width": w, "height": h})
                try: ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=base)
                except Exception: pass
                ctx.add_init_script("try { localStorage.setItem('tribecode.helpers.v1', JSON.stringify({flint:1,brain:1,ai:1})); localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: '%s', onboarded: true, tour: {done: true}, server: {url: '%s', token: '%s'}})) } catch (e) {}" % (name, base, tok))
                pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(str(e)))
                def keep(r):
                    if "/api/" in r.url:
                        try: seen.append(r.text())
                        except Exception: pass
                pg.on("response", keep)
                pg.goto(base + "/?skipIntro=1", wait_until="domcontentloaded", timeout=90000)
                pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeGitHubConnect && window.TribeGitHub && window.TribeUI", timeout=30000)
                pg.evaluate(f"TribeProjects.switchTo('{pid}', 'home')"); pg.wait_for_timeout(600)
                pg.evaluate("window.open = () => null")   # no second tab in the test
                return pg
            def plain(pg, sel):
                t = pg.inner_text(sel).lower()
                for w in ("oauth", "client id", "developer", "repo", "push", "sync", "scope"): assert w not in t, f"plain words only on this screen: {w!r} in {t!r}"

            # ---------- A. explain -> code -> connected ----------
            pg = page(A, camp, "Camp")
            pg.evaluate("TribeGitHubConnect.open()"); pg.wait_for_selector("#ghc-sheet #ghc-sign [data-gh='start']", timeout=10000)
            why = pg.locator("#ghc-why li").all_inner_texts()
            assert len(why) == 3 and "private backup" in why[0] and "everyone’s name" in why[1] and "computer is off" in why[2], why
            assert pg.inner_text("#ghc-sheet [data-gh='start']").strip() == "Connect GitHub"
            assert pg.locator("#ghc-sheet [data-gh='cli']").count() == 0, "no CLI login offered when the CLI is off"
            assert pg.locator("#ghc-sheet #gh-adv, #ghc-sheet #gh-cid").count() == 0, "with a client id there is no developer setup at all"
            assert not pg.is_visible("#ghc-go") and not pg.is_visible("#ghc-lead"), "one button on the explain screen"
            assert not pg.is_visible("#gh-tok"), "the token path stays folded away"
            plain(pg, "#ghc-sheet")
            if SHOTS: pg.locator("#ghc-sheet").screenshot(path=str(SHOT_DIR / "github-tap-explain.png"))
            ghmock.DEVICE.update(approved=False, denied=False, token=TOKEN)
            pg.click("#ghc-sheet [data-gh='start']"); pg.wait_for_selector("#ghc-sheet #gh-code", timeout=10000)
            assert pg.inner_text("#gh-code") == ghmock.DEVICE["code"]
            assert not pg.is_visible("#ghc-why"), "the code screen replaces the three lines"
            pg.wait_for_function("document.querySelector('#gh-copied') && document.querySelector('#gh-copied').textContent.startsWith('Copied')", timeout=5000)
            clip = pg.evaluate("navigator.clipboard.readText().catch(() => '')")
            assert clip == ghmock.DEVICE["code"], ("the code is already copied", clip)
            assert pg.is_visible("#ghc-sheet [data-gh='open']") and "Waiting for GitHub" in pg.inner_text("#gh-waiting")
            size = pg.evaluate("parseFloat(getComputedStyle(document.querySelector('#gh-code')).fontSize)"); assert size >= 28, size
            if SHOTS: pg.locator("#ghc-sheet").screenshot(path=str(SHOT_DIR / "github-tap-code.png"))
            ghmock.DEVICE["approved"] = True
            pg.wait_for_selector("#ghc-sheet [data-ghc='pick']", timeout=20000)
            assert pg.inner_text("#ghc-login") == "Connected as @rae-dev" and pg.is_visible("#ghc-lead") and pg.is_visible("#ghc-go")
            assert api(A, "/github", token=camp)[1]["github"]["via"] == "device"
            pg.click("#ghc-go"); pg.wait_for_selector("#ghc-sheet [data-ghc='done']", timeout=15000)
            assert "rae-dev/moon-garden" in pg.inner_text("#ghc-link")
            pg.click("#ghc-close"); pg.wait_for_selector("#ghc-sheet", state="detached")
            print("ok  A. client id from the config file: explain -> code (copied) -> connected @rae-dev")

            # ---------- B. a friend's view of the Backup on GitHub card ----------
            card = "(async () => { const d = document.createElement('div'); d.id = 'tap-card'; document.body.prepend(d); d.style.cssText = 'position:fixed;top:0;left:0;width:420px;z-index:99999;background:var(--canvas);padding:12px'; await TribeGitHubConnect.backup(d, { pid: '%s' }); })()" % pid
            pg.evaluate(card); pg.wait_for_function("document.querySelector('#tap-card [data-ghb-why], #tap-card .ghb-why')", timeout=10000)
            assert pg.locator("#tap-card [data-ghb-you]").count() == 0, "the owner who set it up doesn't get the friend's note"
            ps = page(A, sam, "Sam")
            ps.evaluate(card); ps.wait_for_selector("#tap-card [data-ghb-you]", timeout=10000)
            you = ps.inner_text("#tap-card [data-ghb-you]")
            for w in ("don’t need a GitHub account", "carry your name", "nobody’s computer is on"): assert w in you, (w, you)
            plain(ps, "#tap-card [data-ghb-you]")
            assert ps.is_visible("#tap-card [data-ghb='own']") and "Optional" in you
            ps.click("#tap-card [data-ghb='own']"); ps.wait_for_selector("#ghc-sheet [data-ghc='self'] [data-gh='start']", timeout=10000)
            assert "Connect your own GitHub" in ps.inner_text("#ghc-sheet") and "rae-dev" not in ps.inner_text("#ghc-sheet")
            ghmock.DEVICE.update(approved=True, token=TOKEN_SAM)
            ps.click("#ghc-sheet [data-gh='start']")
            ps.wait_for_function("document.querySelector('#ghc-sheet #gh-login') && document.querySelector('#ghc-sheet #gh-login').textContent === '@sam-dev'", timeout=20000)
            ps.click("#ghc-close"); ps.wait_for_selector("#ghc-sheet", state="detached")
            ps.evaluate("document.querySelector('#tap-card').remove()"); ps.evaluate(card)
            ps.wait_for_selector("#tap-card [data-ghb-you-in]", timeout=10000)
            assert "@sam-dev" in ps.inner_text("#tap-card [data-ghb-you-in]") and ps.locator("#tap-card [data-ghb='own']").count() == 0
            assert api(A, "/github", token=camp)[1]["github"]["login"] == "rae-dev", "Sam's sign-in is Sam's own"
            ps.close(); pg.close()
            print("ok  B. a friend sees what the backup means for them, and can connect their own GitHub")

            # ---------- C. no client id: CLI login or a token, no developer page up front ----------
            srvB, B, logB = serve(PORT_B, tmp, {"PATH": f"{bindir}:{os.environ.get('PATH', '')}"}); procs.append(srvB)
            campB = api(B, "/bootstrap", "POST", {"name": "Camp"})[1]["token"]
            pB = api(B, "/projects", "POST", {"name": "Moon Garden"}, token=campB)[1]; pid = (pB.get("project") or pB)["id"]
            g = api(B, "/github", token=campB)[1]["github"]; assert not g["configured"] and g["canConfigure"], g
            pb = page(B, campB, "Camp")
            pb.evaluate("TribeGitHubConnect.open()"); pb.wait_for_selector("#ghc-sheet #ghc-sign .gh-box", timeout=10000)
            assert pb.locator("#ghc-sheet [data-gh='start'], #ghc-sheet [data-gh='cli']").count() == 0, "no dead Connect button, and no CLI login that isn't there"
            assert pb.is_visible("#ghc-why"), "the three lines still say what GitHub does"
            main_btn = pb.locator("#ghc-sheet .gh-paste-main summary.btn.primary"); assert main_btn.is_visible() and "Paste a token instead" in main_btn.inner_text()
            assert pb.is_visible("#gh-adv summary") and not pb.is_visible("#gh-cid"), "the owner's own app is tucked under Advanced"
            plain(pb, "#ghc-sheet")
            main_btn.click(); pb.wait_for_selector("#gh-tok", state="visible")
            href = pb.get_attribute("#gh-tokpage", "href")
            assert href.startswith("https://github.com/settings/personal-access-tokens/new?") and "contents=write" in href and "name=TribeCode" in href, href
            assert pb.get_attribute("#gh-tokpage", "target") == "_blank"
            if SHOTS: pb.locator("#ghc-sheet").screenshot(path=str(SHOT_DIR / "github-tap-token.png"))
            pb.click("#gh-adv summary"); assert pb.is_visible("#gh-cid"), "Advanced still opens the owner's own app setup"
            pb.keyboard.press("Escape"); pb.wait_for_selector("#ghc-sheet", state="detached")
            # this computer's GitHub login appears: it comes first, and one click signs in
            flag.write_text("1"); api(B, "/github/detect?force=1", token=campB)
            pb.evaluate("TribeGitHubConnect.open()"); pb.wait_for_selector("#ghc-sheet [data-gh='cli']", timeout=10000)
            first = pb.locator("#ghc-sheet .gh-acts .btn").first
            assert "Use my GitHub login on this computer" in first.inner_text() and "@rae-dev" in first.inner_text(), first.inner_text()
            assert pb.locator("#ghc-sheet [data-gh='start']").count() == 0 and not pb.is_visible("#gh-cid")
            first.click(); pb.wait_for_selector("#ghc-sheet [data-ghc='pick']", timeout=15000)
            assert pb.inner_text("#ghc-login") == "Connected as @rae-dev" and api(B, "/github", token=campB)[1]["github"]["via"] == "gh"
            pb.keyboard.press("Escape"); pb.wait_for_selector("#ghc-sheet", state="detached"); pb.close()
            print("ok  C. no client id: token path up front, Advanced tucked away, this computer's login first once it exists")

            # ---------- D. phone ----------
            api(A, "/github/signout", "POST", {}, token=camp)
            ph = page(A, camp, "Camp", 390, 844)
            ph.evaluate("TribeGitHubConnect.open({ replace: true })"); ph.wait_for_selector("#ghc-sheet [data-gh='start']", timeout=10000)
            fit = ph.evaluate("(() => { const r = document.querySelector('#ghc-sheet').getBoundingClientRect(); return [r.left >= 0, r.right <= innerWidth + 1, document.documentElement.scrollWidth <= innerWidth + 1, [...document.querySelectorAll('#ghc-sheet button, #ghc-sheet summary.btn')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 36 && !e.classList.contains('linkish') && !e.classList.contains('ui-x')).map(e => e.id || e.className)]; })()")
            assert fit[0] and fit[1] and fit[2] and not fit[3], fit
            if SHOTS: ph.screenshot(path=str(SHOT_DIR / "github-tap-phone.png"))
            ph.close(); b.close()
            print("ok  D. phone 390: fits, big enough buttons")

        blob = "\n".join(seen) + logA.read_text(errors="ignore") + logB.read_text(errors="ignore")
        for t in (TOKEN, TOKEN_SAM, TOKEN_CLI): assert t not in blob, "a token never comes back to a browser or a log"
        errs = [e for e in errors if "ResizeObserver" not in e]
        assert not errs, errs
        print("ok e2e_github_tap")
    finally:
        for p in procs: p.terminate()
        gh.shutdown()


if __name__ == "__main__":
    main()
