"""Stable links (feat/stablelinks): invite links and saved connections keep working when the tribe's computer restarts at a
new address.
  1. The tribe id is made once and stays the same across restarts.
  2. A friend's device keeps the tribe's addresses. The server tells connected friends about a new address right away;
     when the old address dies, the friend's app quietly moves to the new one (same tribe id, proven) and keeps working.
  3. When every known address is dead and the last one was a quick link, the words say the computer moved.
  4. An invite link with two addresses, the first dead, still joins; a link whose tribe id doesn't match doesn't.
  5. The tribe's computer on a quick link gets a quiet note, and the 3-step permanent-link guide's Check detects Tailscale.
Fake cloudflared and tailscale programs stand in for the real ones."""
import json, os, signal, stat, subprocess, tempfile, time, urllib.request, urllib.parse
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get("TRIBE_PORT_OFFSET", "0"))
PA, PB, DEAD = 7100 + OFF, 7200 + OFF, 7300 + OFF
SHOTS = Path(os.environ.get("TRIBE_SHOTS", ROOT / "docs" / "screenshots"))
errors = []

def api(port, path, method="GET", body=None, token=None, host="localhost"):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    r = urllib.request.Request(f"http://{host}:{port}/api{path}", method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(r, timeout=30) as x: return x.status, json.loads(x.read() or b"{}")
    except urllib.error.HTTPError as e: return e.code, json.loads(e.read() or b"{}")

def write_exe(p, text):
    p.write_text(text); p.chmod(p.stat().st_mode | stat.S_IEXEC | stat.S_IXGRP | stat.S_IXOTH)

def main():
    tmp = Path(tempfile.mkdtemp(prefix="tribe-sl-", dir="/tmp")); bindir = tmp / "bin"; bindir.mkdir()
    write_exe(bindir / "cloudflared", '#!/bin/sh\nif [ "$1" = "--version" ]; then echo "cloudflared 2025.1.0"; exit 0; fi\necho "INF |  https://quiet-fox-1234.trycloudflare.com  |" >&2\nexec sleep 3600\n')
    ts_state = tmp / "ts_state"
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost",
           "PATH": f"{bindir}:{os.environ.get('PATH', '')}", "TS_STATE": str(ts_state)}
    procs = {}
    def start(port):
        p = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(port), "--dir", str(tmp / "tribe"), "--ollama", "http://localhost:9"],
                             stdout=open(tmp / f"log{port}", "a"), stderr=subprocess.STDOUT, env=env, start_new_session=True)
        procs[port] = p
        for _ in range(120):
            try:
                if api(port, "/health")[0] == 200: return p
            except Exception: pass
            time.sleep(0.25)
        raise AssertionError(f"server on {port} did not start: " + (tmp / f"log{port}").read_text()[-2000:])
    def stop(port):
        p = procs.pop(port, None)
        if p:
            try: os.killpg(p.pid, signal.SIGTERM)
            except Exception: p.terminate()
            p.wait(timeout=10)
    try:
        # 1. the tribe id is stable across restarts
        start(PA); tid = api(PA, "/health")[1]["tribeId"]; assert len(tid) >= 8, tid
        stop(PA); start(PA); assert api(PA, "/health")[1]["tribeId"] == tid, "the tribe id changed on restart"
        assert json.loads((tmp / "tribe" / ".tribe" / "tribe.json").read_text())["id"] == tid

        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            hc = b.new_context(viewport={"width": 1400, "height": 900}); host = hc.new_page(); host.on("pageerror", lambda e: errors.append("host " + str(e)))
            host.add_init_script("try { if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: 'Camp', onboarded: true, tour: {done: true}})) } catch (e) {}")
            host.goto(f"http://localhost:{PA}/?skipIntro=1")
            host.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=20000)
            htok = host.evaluate("TribeStore.get().server.token")
            # the proof endpoint answers only for a key it knows, and never echoes the key
            st, pr = api(PA, "/tribe/proof?n=00112233445566778899aabbccddeeff&k=0011223344556677")
            assert st == 200 and pr["tribeId"] == tid and pr["proof"] is None, pr
            code = api(PA, "/invites", "POST", {}, token=htok)[1]["invite"]["code"]
            st, j = api(PA, "/join", "POST", {"code": code, "name": "Robin", "color": "#6C7CFF"}); assert st == 200, j
            ftok = j["token"]

            # 2. the friend (at the 127.0.0.1 address) learns the addresses, hears a new one, then moves when the old one dies
            fc = b.new_context(viewport={"width": 390, "height": 844}); friend = fc.new_page(); friend.on("pageerror", lambda e: errors.append("friend " + str(e)))
            friend.add_init_script("try { if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: 'Robin', color: '#6C7CFF', onboarded: true, tour: {done: true}, server: {url: location.origin, token: %s}})); localStorage.setItem('tribecode.intro.v1', 'seen') } catch (e) {}" % json.dumps(ftok))
            friend.goto(f"http://127.0.0.1:{PA}/?skipIntro=1")
            friend.wait_for_function("window.TribeClient && TribeClient.connected() && TribeClient.state().tribeId", timeout=20000)
            assert friend.evaluate("TribeClient.state().tribeId") == tid
            assert friend.evaluate(f"TribeAddr.entry('{tid}').lastGood") == f"http://127.0.0.1:{PA}"
            st, j = api(PA, "/tribe/test-address", "POST", {"url": f"http://127.0.0.1:{PB}"}); assert st == 200, j
            friend.wait_for_function(f"TribeAddr.entry('{tid}').addresses.some(a => a.url === 'http://127.0.0.1:{PB}')", timeout=8000)
            friend.wait_for_function("navigator.serviceWorker && navigator.serviceWorker.controller", timeout=90000)   # the installed app opens with its old address gone
            stop(PA); start(PB)
            friend.wait_for_function(f"TribeClient.connected() && TribeClient.base() === 'http://127.0.0.1:{PB}'", timeout=40000)
            assert friend.evaluate("TribeStore.get().server.token") == ftok
            friend.evaluate("TribeClient.api('/chat/general', { method: 'POST', body: { text: 'still here after the move' } })")
            time.sleep(0.8)
            msgs = api(PB, "/chat/general?limit=50", token=ftok)[1]["messages"]
            assert any(m.get("text") == "still here after the move" for m in msgs), "the friend's message did not reach the new address"
            friend.reload(); friend.wait_for_function(f"window.TribeClient && TribeClient.connected() && TribeClient.state().me && TribeClient.base() === 'http://127.0.0.1:{PB}'", timeout=20000)   # the switch is remembered (and its hello is in)

            # 3. every address dead, the last one a quick link: "moved to a new address"
            friend.evaluate(f"TribeAddr.learn('{tid}', {{ addresses: [{{ url: 'http://127.0.0.1:{PB}', kind: 'public', changes: true }}] }})")
            stop(PB)
            try: friend.wait_for_function("TribeStatus.now().key === 'offline' && /moved to a new address/.test(TribeStatus.now().sub)", timeout=40000)
            except Exception: raise AssertionError(friend.evaluate(f"JSON.stringify([TribeStatus.now(), TribeClient.state().status, TribeClient.base(), TribeAddr.entry('{tid}')])"))
            sub = friend.evaluate("TribeStatus.now().sub")
            assert "Ask Camp for a new link" in sub, sub

            # 4. an invite link with two addresses, the first dead, still joins (go.html)
            start(PB)
            friend.wait_for_function("TribeClient.connected()", timeout=40000)   # and it reconnects by itself when the computer is back
            assert not friend.evaluate("TribeClient.moved()")
            code2 = api(PB, "/invites", "POST", {}, token=htok)[1]["invite"]["code"]
            q = urllib.parse.quote
            gc = b.new_context(viewport={"width": 1400, "height": 900}); g = gc.new_page(); g.on("pageerror", lambda e: errors.append("go " + str(e)))
            g.goto(f"http://127.0.0.1:{PB}/go.html#s={q(f'http://127.0.0.1:{DEAD}', safe='')}&s={q(f'http://127.0.0.1:{PB}', safe='')}&t={tid}&c={code2}")
            g.wait_for_selector("#go", timeout=15000)
            assert g.get_attribute("#go", "href") == f"http://127.0.0.1:{PB}/join/{code2}"
            g.click("#go"); g.wait_for_url(f"**/join/{code2}", timeout=10000)
            g.wait_for_selector("input", timeout=10000)
            # a link whose tribe id doesn't match is treated as not answering
            g2 = gc.new_page(); g2.goto(f"http://127.0.0.1:{PB}/go.html#s={q(f'http://127.0.0.1:{PB}', safe='')}&t=ffffffffffffffff&c={code2}")
            g2.wait_for_function("/computer is off/.test(document.body.innerText)", timeout=15000)
            # an old-style link (one address, no id) still works
            g3 = gc.new_page(); g3.goto(f"http://127.0.0.1:{PB}/go.html#s={q(f'http://127.0.0.1:{PB}', safe='')}&c={code2}")
            g3.wait_for_selector("#go", timeout=15000)
            # the invite link the tribe makes carries the id (site links: server/site.js; checked by the pure test too)
            gc.close()

            # 5. the host on a quick link: the quiet note and the permanent-link guide
            hc2 = b.new_context(viewport={"width": 1400, "height": 900}); h2 = hc2.new_page(); h2.on("pageerror", lambda e: errors.append("host2 " + str(e)))
            h2.add_init_script("try { localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: 'Camp', onboarded: true, tour: {done: true}, server: {url: location.origin, token: %s}})); localStorage.setItem('tribecode.intro.v1', 'seen') } catch (e) {}" % json.dumps(htok))
            h2.goto(f"http://localhost:{PB}/?skipIntro=1"); h2.wait_for_function("window.TribeClient && TribeClient.connected()", timeout=20000)
            st, j = api(PB, "/share/public", "POST", {"provider": "cloudflare"}, token=htok)
            assert st == 200 and j.get("status") == "on" and "trycloudflare" in (j.get("url") or ""), j
            h = api(PB, "/health", token=htok)[1]
            assert any(a.get("changes") and a["kind"] == "public" for a in h["addresses"]), h["addresses"]
            friend.wait_for_function(f"TribeAddr.entry('{tid}').addresses.some(a => a.changes)", timeout=30000)   # friends hear it right away
            # the "On this computer" card
            h2.evaluate("TribeHostPill.open()"); h2.wait_for_selector("#host-pop #pl-nudge", timeout=8000)
            assert "Your link changes when this computer restarts" in h2.inner_text("#pl-nudge")
            assert "tunnel" not in h2.inner_text("#host-pop").lower()
            h2.evaluate("TribeHostPill.close()")
            # Your network
            h2.evaluate("TribeNetMap.open()"); h2.wait_for_selector("#nm-sheet #pl-nudge", timeout=10000)
            SHOTS.mkdir(parents=True, exist_ok=True); h2.screenshot(path=str(SHOTS / "stable-links-nudge.png"))
            h2.click("#nm-sheet #pl-nudge [data-pl='open']"); h2.wait_for_selector("#pl-sheet .pl-step[data-step='1'][data-state='now']", timeout=8000)
            h2.click("#pl-check"); h2.wait_for_function("/isn.t on this computer yet/.test((document.querySelector('#pl-msg') || {}).innerText)", timeout=15000)
            write_exe(bindir / "tailscale", '#!/bin/sh\nst=$(cat "$TS_STATE" 2>/dev/null)\ncase "$1" in\n --version) echo 1.80.0;;\n status) if [ "$st" = running ]; then echo \'{"BackendState":"Running","Self":{"DNSName":"camp.tail1234.ts.net."}}\'; else echo \'{"BackendState":"NeedsLogin"}\'; fi;;\n funnel) if [ "$2" = status ]; then echo \'{"AllowFunnel":{"camp.tail1234.ts.net:443":true}}\'; fi;;\nesac\nexit 0\n')
            h2.click("#pl-check"); h2.wait_for_selector("#pl-sheet .pl-step[data-step='2'][data-state='now']", timeout=15000)
            h2.screenshot(path=str(SHOTS / "stable-links-guide.png"))
            ts_state.write_text("running")
            h2.click("#pl-check"); h2.wait_for_selector("#pl-guide[data-done='1']", timeout=30000)
            assert "camp.tail1234.ts.net" in h2.inner_text("#pl-guide")
            assert "tunnel" not in h2.inner_text("#pl-guide").lower()
            h2.screenshot(path=str(SHOTS / "stable-links-done.png"))
            # the friend hears the permanent link and keeps it
            friend.wait_for_function(f"TribeAddr.entry('{tid}').addresses.some(a => a.url === 'https://camp.tail1234.ts.net' && !a.changes)", timeout=30000)
            assert not friend.evaluate(f"TribeAddr.entry('{tid}').addresses.some(a => a.changes)"), "the old quick link should be forgotten"
            # phone check of the guide
            h2.set_viewport_size({"width": 390, "height": 844}); h2.wait_for_timeout(300)
            assert h2.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            b.close()
        if errors: raise AssertionError("errors:\n" + "\n".join(errors))
        print("e2e_stable_links: OK")
    finally:
        for port in list(procs): stop(port)

if __name__ == "__main__":
    main()
