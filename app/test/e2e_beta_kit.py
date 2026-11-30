"""Beta kit (feat/betakit, server/betakit.js, app/ui/betakit.js): what a small first beta needs.

  * the owner removes a member from their profile card: one confirm sheet naming them, "Also remove their messages"
    with the name typed; their open page is signed out, their key and their AI helper's key fail, their messages are
    blanked, a quiet line lands in chat
  * Active links (invite sheet): the tribe link and one-time links with uses; "Turn off this link" on the tribe link
    stops joins through the old code and the old /t/<name> at once, and the new link works
  * Send feedback (the ? menu) with a short log: the stored report never has the sender's key; the owner sees it,
    others don't, and the owner gets a notification; offline it waits in the outbox and arrives later
  * the testers note shows once at the end of "How this tribe works", with the owner's edited text (phone)
  * Start fresh clears this device and lands on the first screen; the server still has the member; ?fresh=1 asks
  * Leave tribe is in the profile menu
Usage: TRIBE_PORT_OFFSET=71 python3 app/test/e2e_beta_kit.py   (screenshots: $SHOTS)
"""
import glob, json, os, subprocess, tempfile, time, urllib.request, urllib.error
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


def status_of(url):
    class NoRedir(urllib.request.HTTPRedirectHandler):
        def redirect_request(self, *a, **k): return None
    try:
        return urllib.request.build_opener(NoRedir).open(url, timeout=10).status
    except urllib.error.HTTPError as e:
        return e.code


def shot(page, name):
    if SHOTS:
        Path(SHOTS).mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(Path(SHOTS) / name))


def page_for(b, name, token, phone=False, init=""):
    ctx = b.new_context(viewport={"width": 390, "height": 844}, is_mobile=True, has_touch=True, device_scale_factor=2) if phone else b.new_context(viewport={"width": 1400, "height": 900})
    pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"{name}: {e}"))
    pg.add_init_script(f"if (location.search.includes('skipIntro') && !sessionStorage.getItem('bk-set')) {{ sessionStorage.setItem('bk-set', '1'); localStorage.setItem('tribecode.settings.v1', JSON.stringify({{name: '{name}', server: {{url: '{BASE}', token: '{token}'}}}})); {init} }}")
    pg.goto(BASE + "/?skipIntro=1"); pg.wait_for_function("TribeClient.connected() && window.TribeBeta && window.TribeMembers", timeout=30000)
    return pg


def no_sideways(pg, what):
    w = pg.evaluate("document.documentElement.scrollWidth - innerWidth")
    assert w <= 1, f"{what}: sideways scroll {w}px"


def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-betakit-", dir="/tmp"))
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost"}
    log = open(tmp / "server.log", "w+")
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--name", "Camp Fire", "--ollama", "http://localhost:9"], stdout=log, stderr=subprocess.STDOUT, env=env)
    try:
        for _ in range(80):
            try:
                if api("/health")[0] == 200: break
            except Exception: pass
            time.sleep(0.25)
        host = ok(api("/bootstrap", "POST", {"name": "Camp"}), "bootstrap")["token"]
        host_id = ok(api("/me", token=host))["member"]["id"]
        tl = ok(api("/tribe-link", token=host), "tribe link")
        tl_code, tl_slug = tl["code"], tl["slug"]
        bo_j = ok(api("/join", "POST", {"code": tl_code, "name": "Bo"}), "Bo joins with the tribe link")
        bo, bo_t = bo_j["member"]["id"], bo_j["token"]
        bo_ag_t = ok(api("/agents", "POST", {}, token=bo_t), "Bo's AI")["token"]
        once = ok(api("/team/invites", "POST", {"expiry": "1d", "maxUses": 5}, token=host), "one-time link")["invite"]
        di_j = ok(api("/join", "POST", {"code": once["code"], "name": "Di"}), "Di joins with the one-time link")
        di, di_t = di_j["member"]["id"], di_j["token"]
        ok(api("/chat/general/send", "POST", {"text": "bo says something secret-ish"}, token=bo_t), "Bo writes")

        # ---- links: uses ----
        L = ok(api("/beta/links", token=host), "links")
        assert L["tribe"] and L["tribe"]["uses"] >= 1 and L["tribe"]["byName"], L
        one = [x for x in L["links"] if x["code"] == once["code"]][0]
        assert one["uses"] == 1 and one["maxUses"] == 5 and one["byName"] == "Camp", one
        assert api("/beta/links/off", "POST", {"tribe": True}, token=di_t)[0] == 403, "a builder can't turn off the tribe link"

        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            hp = page_for(b, "Camp", host)
            bo_pg = page_for(b, "Bo", bo_t)

            # ---- remove from the profile card, with their messages ----
            hp.evaluate(f"TribeProfiles.open('{bo}')")
            hp.wait_for_selector("#pf-pop [data-pop='more']", timeout=10000)
            hp.click("#pf-pop [data-pop='more']")
            hp.click("[data-bkx='remove']")
            hp.wait_for_selector("#bk-remove", timeout=5000)
            assert "Remove Bo from Camp Fire?" in hp.text_content("#bk-remove h3")
            assert hp.get_attribute("#bk-msgs", "aria-checked") == "false", "messages stay by default"
            hp.click("#bk-msgs")
            assert hp.is_disabled("#bk-remove-go"), "typed name needed"
            hp.fill("#bk-type-in", "bo")
            assert not hp.is_disabled("#bk-remove-go")
            shot(hp, "betakit-remove-confirm.png")
            hp.click("#bk-remove-go")
            bo_pg.wait_for_selector("#mb-gone", timeout=10000)
            assert api("/me", token=bo_t)[0] == 401, "Bo's key fails"
            assert api("/me", token=bo_ag_t)[0] == 401, "Bo's AI key fails"
            msgs = ok(api("/chat/general", token=host))["messages"]
            assert not any("secret-ish" in (x.get("text") or "") for x in msgs), "Bo's message is blanked"
            assert any("no longer in the tribe" in (x.get("text") or "") for x in msgs), "a quiet line"

            # ---- active links in the invite sheet, turn off the tribe link ----
            hp.evaluate("TribeInvite.open({ who: 'friend' })")
            hp.wait_for_selector("#bk-io-links", timeout=10000)
            hp.click("#bk-io-links summary")
            hp.wait_for_selector("#bk-io-links [data-link='tribe']", timeout=10000)
            assert "1 use of 5" in hp.text_content(f"#bk-io-links [data-link='{once['code']}']")
            hp.eval_on_selector("#bk-io-links", "e => e.scrollIntoView()")
            shot(hp, "betakit-active-links.png")
            hp.click("#bk-io-links [data-bk-off='tribe']")
            hp.wait_for_function(f"(() => {{ const c = document.querySelector('#tl-link'); return c && c.textContent && !c.textContent.endsWith('/t/{tl_slug}') && c.textContent.includes('/t/'); }})()", timeout=10000)
            assert api("/join", "POST", {"code": tl_code, "name": "Late"})[0] != 200, "the old tribe link no longer joins"
            assert status_of(f"{BASE}/t/{tl_slug}") == 404, "the old short link is off"
            tl2 = ok(api("/tribe-link", token=host))
            assert tl2["code"] != tl_code and tl2["slug"] != tl_slug, tl2
            assert status_of(f"{BASE}/t/{tl2['slug']}") == 302, "the new short link works"
            eve_j = ok(api("/join", "POST", {"code": tl2["code"], "name": "Eve"}), "Eve joins with the new link")
            eve, eve_t = eve_j["member"]["id"], eve_j["token"]
            hp.evaluate("TribeInvite.close()")
            # a one-time link turned off stops at once
            ok(api("/beta/links/off", "POST", {"code": once["code"]}, token=host), "turn off the one-time link")
            assert api("/join", "POST", {"code": once["code"], "name": "Nope"})[0] != 200

            # ---- Send feedback with a log: never the key ----
            dp = page_for(b, "Di", di_t, phone=True)
            dp.evaluate(f"console.error('boom while loading Bearer {di_t} and token={di_t} raw {di_t}')")
            dp.evaluate("TribeHelp.open()")   # on a phone the ? sits in the More sheet; the same menu
            dp.click("[data-help='feedback']")
            dp.wait_for_selector("#bk-fb", timeout=5000)
            dp.fill("#bk-fb-text", "The chat jumped to the top after I sent a picture.")
            assert dp.get_attribute("#bk-fb-log", "aria-checked") == "true"
            dp.click("#bk-fb-see")
            pre = dp.text_content("#bk-fb-pre")
            assert di_t not in pre and "Device:" in pre and "View:" in pre and "boom while loading" in pre, pre
            dp.click("#bk-fb-shot")
            dp.wait_for_selector("#bk-fb-pic img, #bk-fb-pick", timeout=20000)
            captured = dp.query_selector("#bk-fb-pic img") is not None
            no_sideways(dp, "feedback sheet on a phone")
            shot(dp, "betakit-feedback-sheet.png")
            dp.click("#bk-fb-go")
            fb = None
            for _ in range(40):
                fb = [x for x in ok(api("/bugs", token=host))["bugs"] if x.get("kind") == "feedback"]
                if fb: break
                time.sleep(0.25)
            assert fb and "chat jumped" in fb[0]["body"] and fb[0]["by"] == di, fb
            if captured: assert fb[0].get("attachments"), "the picture rode along"
            stored = "".join(open(f, encoding="utf-8", errors="ignore").read() for f in glob.glob(str(tmp / "tribe" / "**" / "bugs" / "*.md"), recursive=True))
            assert "chat jumped" in stored and di_t not in stored and host not in stored, "no key in the stored report"
            assert not [x for x in ok(api("/bugs", token=eve_t))["bugs"] if x.get("kind") == "feedback"], "others don't see feedback"
            assert [x for x in ok(api("/bugs", token=di_t))["bugs"] if x.get("kind") == "feedback"], "the sender sees their own"
            inbox = "".join(open(f, encoding="utf-8").read() for f in glob.glob(str(tmp / "tribe" / "**" / ".tribe" / "inbox" / "*.jsonl"), recursive=True))
            assert "Feedback from Di" in inbox, "the owner is notified"

            # ---- offline: it waits in the outbox, then arrives ----
            dp.route("**/api/beta/feedback", lambda r: r.abort())
            dp.evaluate("TribeBeta.feedback()")
            dp.wait_for_selector("#bk-fb", timeout=5000)
            dp.fill("#bk-fb-text", "Offline note: the voice button was grey.")
            dp.click("#bk-fb-go")
            dp.wait_for_function("TribeClient.outbox().some(x => x.kind === 'feedback')", timeout=5000)
            assert not [x for x in ok(api("/bugs", token=host))["bugs"] if "voice button" in x.get("body", "")]
            dp.unroute("**/api/beta/feedback")
            dp.evaluate("TribeClient.flush()")
            dp.wait_for_function("!TribeClient.outbox().some(x => x.kind === 'feedback')", timeout=15000)
            assert [x for x in ok(api("/bugs", token=host))["bugs"] if "voice button" in x.get("body", "")], "offline feedback arrived"

            # ---- Leave tribe is in the profile menu ----
            dp.set_viewport_size({"width": 1400, "height": 900})
            dp.click("#pf-btn")
            assert dp.is_visible("#pf-menu [data-act='leave']"), "Leave tribe in the profile menu"
            dp.keyboard.press("Escape")

            # ---- the testers note, once, with the owner's text (phone) ----
            assert api("/beta/note", "PUT", {"text": "x"}, token=di_t)[0] == 403
            NOTE = "Camp's test week: your work lives on Camp's computer. Send feedback from the ? menu."
            ok(api("/beta/note", "PUT", {"text": NOTE}, token=host), "owner edits the note")
            ep = page_for(b, "Eve", eve_t, phone=True, init="localStorage.setItem('tribecode.tribehow.joined', JSON.stringify({ at: Date.now(), tribe: 'Camp Fire' }));")
            ep.wait_for_selector("#th-card #bk-tester", timeout=20000)
            assert NOTE in ep.text_content("#bk-tester")
            ep.eval_on_selector("#bk-tester", "e => e.scrollIntoView({ block: 'center' })")
            no_sideways(ep, "testers card on a phone")
            shot(ep, "betakit-testers-card.png")
            ep.reload(); ep.wait_for_function("TribeClient.connected() && window.TribeBeta", timeout=30000); time.sleep(1.5)
            assert not ep.query_selector("#th-card"), "shown once"

            # ---- Start fresh: this device only ----
            ep.evaluate("TribeBeta.startFresh()")
            ep.wait_for_selector("#bk-fresh-go", timeout=5000)
            with ep.expect_navigation(timeout=20000):
                ep.click("#bk-fresh-go")
            ep.wait_for_load_state("load"); time.sleep(1.5)
            assert "skipIntro" not in ep.url, ep.url
            left = ep.evaluate("Object.keys(localStorage).filter(k => /^tribecode\\.(settings|outbox|tribehow|addrbook)/.test(k) && (localStorage.getItem(k) || '').includes(" + json.dumps(eve_t) + "))")
            assert not left, left
            assert not ep.evaluate("TribeClient.hasToken()"), "signed out on this device"
            assert ep.evaluate("localStorage.getItem('tribecode.tribehow.seen:' + location.origin)") is None
            assert any(m["id"] == eve for m in ok(api("/team", token=host))["members"]), "the server still has Eve"
            assert api("/me", token=eve_t)[0] == 200, "Eve's key still works elsewhere"
            # ?fresh=1 asks first
            hp.goto(BASE + "/?skipIntro=1&fresh=1"); hp.wait_for_selector("#bk-fresh", timeout=15000)
            hp.click("#bk-fresh [data-bk='no']")
            assert ok(api("/me", token=host))["member"]["id"] == host_id
            b.close()
        bad = [e for e in errors if "ResizeObserver" not in e]
        assert not bad, bad
        print("e2e_beta_kit: OK")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()


if __name__ == "__main__":
    main()
