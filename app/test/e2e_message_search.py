"""Message search (p16: server/msgsearch.js + app/ui/msgsearch.js).

A host (Camp), a friend (Maya) and a third member (Jo), each in their own browser. Checks:
  1. Find by a word (accents folded: "cafe" finds "café"), by an exact phrase (phrase hits rank above the same words
     in another order), from: a person, in: a channel, has: a link, and a date range.
  2. Ctrl K shows a Messages group with the hit as you type; "See all results" opens the search view with filters.
  3. Clicking a result 250 messages back opens #general, loads older history until it is there, scrolls to it and
     highlights it. The channel header's search button searches that channel.
  4. A plain DM between Camp and Maya is found by them and never by Jo.
  5. A private (encrypted) DM is not in the server's index (and its words are nowhere on disk), but Camp and Maya find
     it on their own devices, marked "Private · found on this device"; Jo doesn't.
  6. Edits and deletes update the results at once.
  7. Phones (390 x 844): the search view is full screen with no sideways scroll.
Usage: python app/test/e2e_message_search.py"""
import json, os, subprocess, sys, tempfile, time, urllib.request, urllib.error, urllib.parse, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 6910 + int(os.environ.get("TRIBE_PORT_OFFSET", "0")); BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get("TRIBE_SHOTS") or tempfile.gettempdir())   # TRIBE_SHOTS=<dir> keeps the two screenshots
errors = []

def api(path, method="GET", body=None, token=None):
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json", **({"Authorization": "Bearer " + token} if token else {})})
    try:
        with urllib.request.urlopen(req, timeout=8) as r: return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")

def ok(msg): print("ok ", msg)

def search(token, **q):
    st, r = api("/msgsearch?" + urllib.parse.urlencode(q), token=token); assert st == 200, (st, r); return r

def files_with(root, needle):
    hits = []
    for p in Path(root).rglob("*"):
        if p.is_file():
            try:
                if needle.encode() in p.read_bytes(): hits.append(str(p))
            except Exception: pass
    return hits

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-ms-", dir="/tmp"))
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"], stdout=open(tmp / "log", "a"), stderr=subprocess.STDOUT, env=env)
    for _ in range(80):
        try: urllib.request.urlopen(BASE + "/api/health", timeout=1); break
        except Exception: time.sleep(0.25)
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            def page(ctx, who):
                pg = ctx.new_page(); pg.on("pageerror", lambda e: errors.append(f"{who}: {e}")); return pg
            host = page(b.new_context(viewport={"width": 1300, "height": 820}), "host")
            host.add_init_script("if(!localStorage.getItem('tribecode.settings.v1'))localStorage.setItem('tribecode.settings.v1',JSON.stringify({name:'Camp',onboarded:true,tour:{done:true}}))")
            host.goto(BASE + "/?skipIntro=1"); host.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeMsgSearch && TribeClient.state().me", timeout=20000)
            htok = host.evaluate("TribeStore.get().server.token"); inv = api("/invites", "POST", {"maxUses": 5}, htok)[1]["invite"]["code"]
            hostId = host.evaluate("TribeClient.state().me.id")

            def join(name):
                ctx = b.new_context(viewport={"width": 1300, "height": 820}); pg = page(ctx, name)
                pg.add_init_script("try{localStorage.removeItem('tribecode.afterJoin')}catch(e){}")
                pg.goto(f"{BASE}/join/{inv}"); pg.wait_for_selector("#form:not(.hidden)"); pg.fill("#name", name); pg.click("#go")
                pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeE2E && window.TribeDM && window.TribeMsgSearch && TribeClient.state().me", timeout=20000)
                return ctx, pg
            mctx, maya = join("Maya"); mayaId = maya.evaluate("TribeClient.state().me.id"); mtok = maya.evaluate("TribeStore.get().server.token")
            jctx, jo = join("Jo"); joId = jo.evaluate("TribeClient.state().me.id"); jtok = jo.evaluate("TribeStore.get().server.token")
            for pg in (host, maya, jo): assert pg.evaluate("TribeE2E.publish()"), "device keys published"

            # ---- history: an old message 250 messages back, then today's talk
            st, r = api("/chat/general", "POST", {"text": "kickoff"}, htok); assert st == 200, r
            chf = [f for f in (tmp / "tribe" / "chat").glob("*.jsonl") if b"kickoff" in f.read_bytes()][0]
            old = [{"id": "oldtarget01", "at": "2026-01-05T10:00:00.000Z", "by": hostId, "text": "The lighthouse café plan is ready"}]
            old += [{"id": f"filler{n:04d}", "at": f"2026-01-06T{10 + n // 60:02d}:{n % 60:02d}:00.000Z", "by": mayaId, "text": f"filler number {n}"} for n in range(250)]
            body = chf.read_text(); chf.write_text("".join(json.dumps(m, separators=(",", ":"), ensure_ascii=False) + "\n" for m in old) + body)
            st, link = api("/chat/general", "POST", {"text": "Check https://example.com for the pixel quest boss"}, mtok); assert st == 200
            link = link["message"]
            api("/chat/general", "POST", {"text": "pixel quest boss music is done"}, htok)
            api("/chat/general", "POST", {"text": "boss quest pixel, in another order"}, htok)
            st, ch = api("/channels", "POST", {"name": "design"}, htok); assert st == 200, (st, ch)
            design = ch.get("channel", {}).get("id") or [c for c in ch.get("channels", []) if c.get("name") == "design"][0]["id"]
            api(f"/chat/{design}", "POST", {"text": "lighthouse sketches for the design"}, mtok)
            dm = maya.evaluate("TribeDM.channelWith(%r)" % hostId)
            assert api(f"/chat/{dm}", "POST", {"text": "plain-dm kumquat"}, mtok)[0] == 200

            # ---- 1. the server's search
            ids = lambda r: [x["id"] for x in r["results"]]
            r = search(htok, q="cafe"); assert "oldtarget01" in ids(r), r
            r = search(htok, q="lighthouse"); assert len(r["results"]) == 2 and {x["kind"] for x in r["results"]} == {"general", "channel"}, r
            ok("find by a word, accents folded (cafe finds café), across #general and a created channel")
            r = search(htok, q='"pixel quest boss"'); texts = [x["text"] for x in r["results"]]
            assert len(texts) == 2 and all("pixel quest boss" in t for t in texts), texts
            r = search(htok, q="pixel quest boss"); texts = [x["text"] for x in r["results"]]
            assert len(texts) == 3 and texts[-1].startswith("boss quest pixel"), texts
            ok("an exact phrase finds only that phrase; without quotes the phrase hits rank above the same words reordered")
            r = search(htok, q="boss", **{"from": mayaId}); assert ids(r) == [link["id"]], r
            r = search(htok, q="boss from:Maya"); assert ids(r) == [link["id"]], r
            r = search(htok, q="lighthouse", **{"in": design}); assert len(r["results"]) == 1 and r["results"][0]["ch"] == design, r
            r = search(htok, q="lighthouse in:design"); assert len(r["results"]) == 1, r
            r = search(htok, q="", has="link"); assert ids(r) == [link["id"]], r
            r = search(htok, q="lighthouse", after="2026-01-05T00:00:00Z", before="2026-01-05T23:59:59Z"); assert ids(r) == ["oldtarget01"], r
            r = search(htok, q="filler", limit=20); assert r["total"] == 250 and r["more"] and len(r["results"]) == 20, r["total"]
            r2 = search(htok, q="filler", limit=20, offset=20); assert not set(ids(r)) & set(ids(r2)), "pages don't repeat"
            ok("from:, in:, has:link, a date range and pages of 20 work (as filters and as typed words)")

            # ---- 4. a plain DM: its two members only
            assert search(htok, q="kumquat")["total"] == 1 and search(mtok, q="kumquat")["total"] == 1
            assert search(jtok, q="kumquat")["total"] == 0, "a third member never finds someone else's DM"
            assert not any(s["kind"] == "dm" and s["ch"] == dm for s in search(jtok, q="x", scopes="1")["scopes"])
            ok("a DM is found by its two members and never by a third")

            # ---- 2. Ctrl K: the Messages group, then See all results
            host.evaluate("TribeApp.show('chat')"); time.sleep(0.4)
            host.keyboard.press("Control+k"); host.wait_for_selector("#palette:not(.hidden)")
            host.keyboard.type("lighthouse", delay=30)
            host.wait_for_function("[...document.querySelectorAll('#pal-list .pal-group')].some(g => g.textContent.trim() === 'Messages') && [...document.querySelectorAll('#pal-list .pal-item')].some(b => /lighthouse café plan/.test(b.textContent))", timeout=8000)
            ok("Ctrl K shows a Messages group with the hit as you type")
            host.locator("#pal-list .pal-item", has_text="See all results").click()
            host.wait_for_selector("#ms-view .ms-row", timeout=8000)
            assert host.input_value("#ms-q") == "lighthouse" and host.locator("#ms-view .ms-row").count() == 2
            assert host.locator("#ms-view .ms-row mark").first.inner_text().lower() == "lighthouse"
            for sel in ("#ms-from", "#ms-in", "#ms-date", "#ms-has", "#ms-mine"): assert host.locator(sel).count() == 1, sel
            host.select_option("#ms-in", design); host.wait_for_function("document.querySelectorAll('#ms-view .ms-row').length === 1 && /design/.test(document.querySelector('#ms-view .ms-where').textContent)")
            host.select_option("#ms-in", ""); host.wait_for_function("document.querySelectorAll('#ms-view .ms-row').length === 2")
            host.fill("#ms-q", "lighthouse cafe"); host.wait_for_function("document.querySelectorAll('#ms-view .ms-row').length === 1")
            row = host.locator("#ms-view .ms-row").first
            assert "Camp" in row.inner_text() and "#general" in row.inner_text() and "filler number 0" in row.inner_text(), row.inner_text()
            SHOTS.mkdir(parents=True, exist_ok=True); host.fill("#ms-q", "lighthouse"); host.wait_for_function("document.querySelectorAll('#ms-view .ms-row').length === 2"); host.screenshot(path=str(SHOTS / "search-desktop.png"))
            ok("See all results opens the search view: filters, the message with a line of context, the channel")

            # ---- 3. jump to a message 250 back
            host.locator("#ms-view .ms-row", has_text="café").click()
            host.wait_for_selector("#chat-list .msg[data-id='oldtarget01'].ms-found", timeout=20000)
            vis = host.evaluate("(() => { const el = document.querySelector('#chat-list .msg[data-id=oldtarget01]'), l = document.querySelector('#chat-list'); const a = el.getBoundingClientRect(), b = l.getBoundingClientRect(); return a.top >= b.top - 2 && a.bottom <= b.bottom + 2; })()")
            assert vis, "the message is scrolled into view"
            assert host.locator("#ms-view").count() == 0
            ok("clicking a result opens #general, loads older history until the message is there, scrolls to it and highlights it")
            host.wait_for_selector("#chat-head [data-ms-chan]", timeout=5000); host.click("#chat-head [data-ms-chan]")
            host.wait_for_selector("#ms-view"); assert host.input_value("#ms-in") == "general"
            host.fill("#ms-q", "lighthouse"); host.wait_for_function("document.querySelectorAll('#ms-view .ms-row').length === 1 && /café/.test(document.querySelector('#ms-view .ms-row').textContent)")
            host.click("#ms-close"); assert host.locator("#ms-view").count() == 0
            ok("the channel header's search button searches that channel")

            # ---- 5. a private (encrypted) DM
            maya.evaluate("id => TribeDM.open(id)", hostId); maya.wait_for_selector("#dm-priv[data-pv='private']", timeout=10000)
            maya.fill("#chat-input", "secret pineapple tart"); maya.press("#chat-input", "Enter")
            maya.wait_for_function("[...document.querySelectorAll('#dm-list .msg.pv-msg')].some(x => x.textContent.includes('secret pineapple'))", timeout=10000)
            time.sleep(0.5)
            assert search(htok, q="pineapple")["total"] == 0 and search(mtok, q="pineapple")["total"] == 0, "the server's index has no private words"
            assert not files_with(tmp, "pineapple"), "the words are nowhere on the host's computer"
            for pg, who in ((host, "Camp"), (maya, "Maya")):
                pg.evaluate("TribeMsgSearch.open({ q: 'pineapple' })")
                pg.wait_for_selector("#ms-view .ms-row .ms-priv", timeout=15000)
                assert "secret pineapple tart" in pg.inner_text("#ms-view .ms-row"), who
                pg.evaluate("TribeMsgSearch.close()")
            r = host.evaluate("TribeMsgSearch.search({ q: 'pineapple' }).then(r => r.results.map(x => x.priv))"); assert r == [True], r
            jo.evaluate("TribeMsgSearch.open({ q: 'pineapple' })"); jo.wait_for_function("/0 results/.test(document.querySelector('#ms-count').textContent)", timeout=10000)
            assert jo.locator("#ms-view .ms-row").count() == 0; jo.evaluate("TribeMsgSearch.close()")
            ok("a private DM is searched only on its members' devices (lock: found on this device); the server never has the words")
            host.evaluate("TribeMsgSearch.open({ q: 'pineapple' })"); host.wait_for_selector("#ms-view .ms-row .ms-priv", timeout=8000)
            host.locator("#ms-view .ms-row").first.click()
            host.wait_for_selector("#dm-list .msg.ms-found", timeout=10000)
            ok("a private result jumps into the DM")

            # ---- 6. edits and deletes
            assert api(f"/chat/general/msg/{link['id']}", "PATCH", {"text": "renamed giraffe note"}, mtok)[0] == 200
            assert ids(search(htok, q="giraffe")) == [link["id"]] and search(htok, q="boss", **{"from": mayaId})["total"] == 0
            assert search(htok, q="", has="link")["total"] == 0
            assert api(f"/chat/general/msg/{link['id']}", "DELETE", None, mtok)[0] == 200
            assert search(htok, q="giraffe")["total"] == 0
            ok("edits and deletes update the results at once")

            # ---- 7. phones
            jo.set_viewport_size({"width": 390, "height": 844}); time.sleep(0.3)
            jo.evaluate("TribeMsgSearch.open({ q: 'lighthouse' })"); jo.wait_for_selector("#ms-view .ms-row", timeout=8000)
            jo.wait_for_function("(() => { const r = document.querySelector('#ms-view .ms-card').getBoundingClientRect(); return r.top === 0 && r.width === 390; })()", timeout=5000)   # after the short rise-in
            box = jo.evaluate("(() => { const r = document.querySelector('#ms-view .ms-card').getBoundingClientRect(); return [r.left, r.top, r.width, r.height, document.documentElement.scrollWidth, document.querySelector('#ms-body').scrollWidth <= document.querySelector('#ms-body').clientWidth]; })()")
            assert box[0] == 0 and box[1] == 0 and box[2] == 390 and box[3] == 844 and box[4] <= 390 and box[5], box
            jo.screenshot(path=str(SHOTS / "search-phone.png"))
            ok("phones: the search view is full screen with no sideways scroll")
            b.close()
        assert not errors, errors
        print("PASS e2e_message_search")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()
        shutil.rmtree(tmp, ignore_errors=True)

if __name__ == "__main__":
    main()
