"""End-to-end: p16-chan (server/chan2.js, app/ui/chan2.js + chan2.css).

Sections: leads create them, move channels by drag and drop, each person collapses them (remembered), a collapsed
section with something new shows the dot on its header. Announcements: only leads post; everyone reacts and replies.
Seen by: under your latest message in a DM; "Send read receipts" off hides it both ways. Tribe emoji: upload (checked
by the server: type, signature, size, pixels), use in a message and a reaction, ":" autocomplete, the picker's tribe
section, a lead removes it. Status: do not disturb mutes a mention (server reason + no pop-up), shows the moon, and
ends by itself on a timer (test clock); a custom status; auto-away. Retention: a lead's setting deletes old messages
(test clock) but keeps pinned ones, and lands in the activity log. Phone 390x844: sections in the Talk to sheet, the
status sheet, no sideways scroll.
Usage: python app/test/e2e_channels_status.py
"""
import base64, json, os, struct, subprocess, sys, tempfile, time, urllib.request, urllib.error, zlib, shutil
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 5300 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = Path(os.environ.get('TRIBE_SHOTS', '/tmp/tribe-shots-p16'))
errors = []


def api(path, method="GET", body=None, token=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    req = urllib.request.Request(BASE + "/api" + path, method=method, data=json.dumps(body).encode() if body is not None else None, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return r.status, json.loads(r.read() or b"{}")
    except urllib.error.HTTPError as e:
        return e.code, json.loads(e.read() or b"{}")


def ok(r, what=""):
    st, d = r
    assert st == 200, f"{what}: {st} {d}"
    return d


def png(w, h, rgb):
    raw = b"".join(b"\x00" + bytes(rgb) * w for _ in range(h))
    chunk = lambda t, d: struct.pack(">I", len(d)) + t + d + struct.pack(">I", zlib.crc32(t + d) & 0xffffffff)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 2, 0, 0, 0)) + chunk(b"IDAT", zlib.compress(raw)) + chunk(b"IEND", b"")


def b64(b): return base64.b64encode(b).decode()


def watch(page, who):
    page.on("pageerror", lambda e: errors.append(f"{who} pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "ERR_" not in m.text and "Failed to load resource" not in m.text and "api.github.com" not in m.text and errors.append(f"{who} console: {m.text}"))


def login(b, viewport, name, token, mobile=False):
    ctx = b.new_context(viewport=viewport, is_mobile=mobile, has_touch=mobile, device_scale_factor=2 if mobile else 1)
    ctx.add_init_script(f"try {{ localStorage.setItem('tribecode.settings.v1', JSON.stringify({{name:'{name}', onboarded:true, theme:'dark', server:{{url:'{BASE}', token:'{token}'}}, checklist:{{setup:true}}, tour:{{done:true}}}})); }} catch (e) {{}}")
    page = ctx.new_page(); watch(page, name)
    page.goto(BASE + "/?skipIntro=1")
    page.wait_for_function("(document.querySelector('#sync-status') || {}).textContent?.includes('connected')", timeout=20000)
    page.evaluate("TribeApp.view() !== 'chat' && TribeApp.show('chat')")
    page.wait_for_function("window.TribeChan2 && TribeChan2.state().days", timeout=10000)
    return page


def until(fn, what, t=8.0):
    end = time.time() + t
    while time.time() < end:
        try:
            v = fn()
            if v: return v
        except Exception: pass
        time.sleep(0.15)
    raise AssertionError("timed out: " + what)


def main():
    tmp = tempfile.mkdtemp(prefix="tribe-chan2-", dir="/tmp")
    SHOTS.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", tmp, "--ollama", "http://localhost:9", "--name", "Pixel Crew"],
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env=env)
    try:
        for _ in range(100):
            try:
                if api("/health")[0] == 200: break
            except Exception: time.sleep(0.1)
        orion = ok(api("/bootstrap", "POST", {"name": "Orion", "color": "#F26B1D"}), "bootstrap")["token"]
        inv = ok(api("/invites", "POST", {"hours": 1, "maxUses": 3}, token=orion))["invite"]
        maya = ok(api("/join", "POST", {"code": inv["code"], "name": "Maya", "color": "#6C7CFF"}))["token"]
        jay = ok(api("/join", "POST", {"code": inv["code"], "name": "Jay", "color": "#38C6B1"}))["token"]
        mem = {m["name"]: m["id"] for m in ok(api("/members", token=orion))["members"]}
        dm = "dm-" + "-".join(sorted([mem["Orion"], mem["Maya"]]))

        # ---------- server: sections + announcements ----------
        design = ok(api("/channels", "POST", {"name": "art", "emoji": "🎨"}, token=orion))["channel"]["id"]
        build = ok(api("/channels", "POST", {"name": "builds"}, token=orion))["channel"]["id"]
        news = ok(api("/channels", "POST", {"name": "news"}, token=orion))["channel"]["id"]
        assert api("/chan2/sections", "PUT", {"sections": [{"name": "X", "chans": []}]}, token=maya)[0] == 403, "only leads arrange sections"
        s = ok(api("/chan2/sections", "PUT", {"sections": [{"name": "Design", "chans": [design]}, {"name": "Build", "chans": [build, design]}], "order": ["general", news]}, token=orion))
        assert [x["name"] for x in s["sections"]] == ["Design", "Build"] and s["sections"][1]["chans"] == [build], s["sections"]   # a channel lives in one section
        assert ok(api("/chan2", token=maya))["lead"] is False and s["lead"] is True
        ok(api("/chan2/announce", "PUT", {"ch": news, "on": True}, token=orion))
        assert api("/chan2/announce", "PUT", {"ch": news, "on": False}, token=maya)[0] == 403
        post = ok(api(f"/chat/{news}/send", "POST", {"text": "Playtest on Friday"}, token=orion))["message"]
        st_, d = api(f"/chat/{news}/send", "POST", {"text": "me too"}, token=maya); assert st_ == 403 and "Only leads post" in d.get("error", json.dumps(d)), (st_, d)
        assert api(f"/chat/{news}", "POST", {"text": "x"}, token=maya)[0] == 403
        assert api(f"/chat/{news}/image", "POST", {"data": b64(png(4, 4, (1, 2, 3))), "mime": "image/png"}, token=maya)[0] == 403
        ok(api(f"/chat/{news}/send", "POST", {"text": "Count me in", "replyTo": post["id"]}, token=maya), "replies stay open")
        ok(api(f"/chat/{news}/react", "POST", {"id": post["id"], "emoji": "🎉"}, token=maya), "reactions stay open")

        # ---------- server: seen by ----------
        mine = ok(api(f"/chat/{dm}/send", "POST", {"text": "Did you see the new tiles?"}, token=orion))["message"]
        ok(api("/chan2/read", "POST", {"ch": dm, "at": mine["at"]}, token=maya))
        assert api("/chan2/read", "POST", {"ch": dm, "at": mine["at"]}, token=jay)[0] == 403, "a third person can't mark a DM read"
        seen = ok(api(f"/chan2/seen?ch={dm}", token=orion))
        assert [x["id"] for x in seen["seen"]] == [mem["Maya"]] and seen["small"], seen
        ok(api("/chan2/prefs", "PUT", {"receipts": False}, token=maya))
        assert ok(api(f"/chan2/seen?ch={dm}", token=orion))["seen"] == [], "receipts off: others don't see yours"
        assert ok(api(f"/chan2/seen?ch={dm}", token=maya))["off"] is True, "receipts off: you don't see theirs"
        ok(api("/chan2/prefs", "PUT", {"receipts": True}, token=maya))

        # ---------- server: tribe emoji ----------
        assert api("/chan2/emoji", "POST", {"name": "Bad Name!", "data": b64(png(8, 8, (1, 1, 1))), "mime": "image/png"}, token=maya)[0] == 400
        assert api("/chan2/emoji", "POST", {"name": "big", "data": b64(png(200, 200, (1, 1, 1))), "mime": "image/png"}, token=maya)[0] == 400, "too many pixels"
        assert api("/chan2/emoji", "POST", {"name": "fake", "data": b64(b"<svg onload=alert(1)>"), "mime": "image/png"}, token=maya)[0] == 415
        assert api("/chan2/emoji", "POST", {"name": "svg", "data": b64(b"<svg/>"), "mime": "image/svg+xml"}, token=maya)[0] == 415
        assert api("/chan2/emoji", "POST", {"name": "huge", "data": b64(png(64, 64, (1, 1, 1))[:33] + os.urandom(300 * 1024)), "mime": "image/png"}, token=maya)[0] in (400, 413)
        ok(api("/chan2/emoji", "POST", {"name": "tada_cat", "data": b64(png(64, 64, (242, 107, 29))), "mime": "image/png"}, token=maya))
        assert api("/chan2/emoji", "POST", {"name": "tada_cat", "data": b64(png(64, 64, (1, 1, 1))), "mime": "image/png"}, token=jay)[0] == 409
        ok(api(f"/chat/{news}/react", "POST", {"id": post["id"], "emoji": ":tada_cat:"}, token=jay), "a tribe emoji as a reaction")
        assert api(f"/chat/{news}/react", "POST", {"id": post["id"], "emoji": ":nope_nope:"}, token=jay)[0] == 400
        assert api("/chan2/emoji/tada_cat", "DELETE", token=jay)[0] == 403, "only leads remove other people's emoji"
        f = ok(api("/chan2", token=jay))["emoji"][0]["file"]
        req = urllib.request.Request(f"{BASE}/api/chan2/emoji/{f}", headers={"Authorization": "Bearer " + jay})
        with urllib.request.urlopen(req) as r:
            assert r.headers["Content-Type"] == "image/png" and r.headers["X-Content-Type-Options"] == "nosniff" and "sandbox" in r.headers["Content-Security-Policy"]

        # ---------- server: retention (test clock) ----------
        old = [ok(api(f"/chat/{design}/send", "POST", {"text": f"old idea {i}"}, token=maya))["message"] for i in range(3)]
        ok(api(f"/chat/{design}/pin", "POST", {"id": old[1]["id"]}, token=orion))
        assert api("/chan2/retention", "PUT", {"days": 30}, token=maya)[0] == 403
        assert api("/chan2/retention", "PUT", {"days": 7}, token=orion)[0] == 400, "never / 30 / 90 / 365 only"
        ok(api("/chan2/retention", "PUT", {"ch": design, "days": 30}, token=orion))
        ok(api("/chan2/clock", "POST", {"skewMs": 40 * 86400_000}, token=orion))   # the daily job runs on the moved clock
        left = [m["text"] for m in ok(api(f"/chat/{design}?limit=50", token=orion))["messages"]]
        assert left == ["old idea 1"], f"old unpinned messages go, the pinned one stays: {left}"
        assert "Playtest on Friday" in [m["text"] for m in ok(api(f"/chat/{news}?limit=50", token=orion))["messages"]], "other channels follow the tribe (off)"
        ok(api("/chan2/clock", "POST", {"skewMs": 0}, token=orion))
        audit = (Path(tmp) / ".tribe" / "audit.jsonl").read_text()
        assert '"retention-run"' in audit and '"retention"' in audit, "recorded in the activity log"

        # ---------- browser ----------
        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            po = login(b, {"width": 1280, "height": 820}, "Orion", orion)
            pm = login(b, {"width": 1280, "height": 820}, "Maya", maya)

            # sections in the switcher: headers, megaphone, a new section, drag a channel in, collapse + remembered
            po.click("#chan-switch"); po.wait_for_selector("#dm-menu .c2-sec")
            heads = po.eval_on_selector_all("#dm-menu .c2-sec-n", "els => els.map(e => e.textContent)")
            assert heads == ["Design", "Build"], heads
            assert po.locator(f'#dm-menu [data-c2-ch="{news}"] .c2-meg svg').count() == 1, "announcements get a megaphone"
            po.click("#dm-menu [data-c2-newsec]"); po.fill("#c2-name", "Off-topic"); po.press("#c2-name", "Enter")
            po.click("#chan-switch"); po.wait_for_selector("#dm-menu .c2-sec >> text=Off-topic")
            off_id = po.evaluate("TribeChan2.state().sections.find(s => s.name === 'Off-topic').id")
            po.drag_and_drop(f'#dm-menu [data-c2-ch="{build}"]', f'#dm-menu .c2-rows[data-c2-sec="{off_id}"]')
            until(lambda: build in [s for s in ok(api("/chan2", token=orion))["sections"] if s["name"] == "Off-topic"][0]["chans"], "drag moves the channel")
            po.wait_for_selector(f'#dm-menu .c2-rows[data-c2-sec="{off_id}"] [data-c2-ch="{build}"]')
            po.screenshot(path=str(SHOTS / "chan-sections.png"))
            des_id = po.evaluate("TribeChan2.state().sections.find(s => s.name === 'Design').id")
            po.click(f'#dm-menu [data-c2-tog="{des_id}"]')
            po.wait_for_selector(f'#dm-menu .c2-sec.shut[data-c2-sec="{des_id}"]')
            assert po.locator(f'#dm-menu [data-c2-ch="{design}"]').count() == 0, "collapsed rows hide"
            until(lambda: des_id in ok(api("/chan2", token=orion))["prefs"]["collapsed"], "collapse is remembered per person")
            assert ok(api("/chan2", token=maya))["prefs"]["collapsed"] == [], "only for that person"
            po.keyboard.press("Escape"); po.mouse.click(5, 400)
            ok(api(f"/chat/{design}/send", "POST", {"text": "new sprite sheet"}, token=maya))
            time.sleep(0.6)
            po.click("#chan-switch"); po.wait_for_selector(f'#dm-menu .c2-sec[data-c2-sec="{des_id}"] .c2-roll')   # unread rolls up to the header
            po.keyboard.press("Escape"); po.mouse.click(5, 400)

            # announcements on Maya's side
            pm.evaluate(f"TribeDM.openChannel('{news}')")
            pm.wait_for_selector("#c2-lock")
            assert pm.evaluate("document.querySelector('#chat-input').disabled"), "no new posts for non-leads"
            pm.screenshot(path=str(SHOTS / "chan-announce.png"))
            po.evaluate(f"TribeDM.openChannel('{news}')"); po.wait_for_timeout(500)
            assert po.locator("#c2-lock").count() == 0 and not po.evaluate("document.querySelector('#chat-input').disabled"), "leads post"

            # seen by in a DM
            po.evaluate(f"TribeDM.open('{mem['Maya']}')"); po.wait_for_selector("#dm-list .msg.mine")
            po.fill("#chat-input", "Fresh tiles are in"); po.press("#chat-input", "Enter")
            po.wait_for_function("[...document.querySelectorAll('#dm-list .msg.mine')].some(e => e.textContent.includes('Fresh tiles'))")
            pm.evaluate(f"TribeDM.open('{mem['Orion']}')")
            pm.wait_for_function("[...document.querySelectorAll('#dm-list .msg')].some(e => e.textContent.includes('Fresh tiles'))")
            po.wait_for_selector(".c2-seen:has-text('Seen by Maya')", timeout=8000)
            po.screenshot(path=str(SHOTS / "chan-seen.png"))
            ok(api("/chan2/prefs", "PUT", {"receipts": False}, token=maya))
            po.evaluate("TribeChan2.reloadSeen()"); po.wait_for_selector(".c2-seen", state="detached")
            ok(api("/chan2/prefs", "PUT", {"receipts": True}, token=maya))

            # tribe emoji: upload from the manager, autocomplete, in a message and a reaction, the picker, a lead removes
            p2 = Path(tmp) / "wave.png"; p2.write_bytes(png(120, 90, (56, 198, 177)))
            pm.evaluate("TribeChan2.manageEmoji()")
            with pm.expect_file_chooser() as fc: pm.click("#c2-em-pick")
            fc.value.set_files(str(p2))
            pm.wait_for_function("document.querySelector('#c2-em-name').value === 'wave'")
            pm.click("#c2-em-save"); pm.wait_for_selector("#c2-em-list code:has-text(':wave:')")
            pm.screenshot(path=str(SHOTS / "chan-emoji-manage.png"))
            pm.keyboard.press("Escape")
            e = [x for x in ok(api("/chan2", token=orion))["emoji"] if x["name"] == "wave"][0]
            req = urllib.request.Request(f"{BASE}/api/chan2/emoji/{e['file']}", headers={"Authorization": "Bearer " + orion})
            with urllib.request.urlopen(req) as r: body = r.read()
            assert struct.unpack(">II", body[16:24]) == (64, 64), "the app makes it 64 px"
            pm.click("#chat-input"); pm.keyboard.type("Nice :wa")
            pm.wait_for_selector("#c2-ac .c2-ac-o:has-text(':wave:')")
            pm.keyboard.press("Enter")
            assert pm.input_value("#chat-input") == "Nice :wave: ", pm.input_value("#chat-input")
            pm.keyboard.press("Enter")
            po.wait_for_selector("#dm-list .msg img.c2-emo[alt=':wave:']", timeout=8000)
            po.wait_for_function("[...document.querySelectorAll('#dm-list img.c2-emo')].every(i => i.complete && i.naturalWidth === 64)", timeout=8000)   # the picture really loads (signed link)
            last = ok(api(f"/chat/{dm}?limit=5", token=orion))["messages"][-1]
            ok(api(f"/chat/{dm}/react", "POST", {"id": last["id"], "emoji": ":tada_cat:"}, token=orion))
            po.wait_for_selector("#dm-list .rx-e img.c2-emo[alt=':tada_cat:']", timeout=8000)
            pm.click(".cx-emo"); pm.wait_for_selector("#emoji-pick .ep-sec[data-sec='tribe'] .ep-cx img.c2-emo")
            pm.screenshot(path=str(SHOTS / "chan-emoji-picker.png"))
            pm.keyboard.press("Escape")
            po.evaluate("TribeChan2.manageEmoji()"); po.wait_for_selector("#c2-modal [data-c2-del='wave']")
            po.click("#c2-modal [data-c2-del='wave']"); po.wait_for_selector("#c2-modal [data-c2-del='wave']", state="detached")
            assert [x["name"] for x in ok(api("/chan2", token=maya))["emoji"]] == ["tada_cat"], "a lead removed it"
            po.keyboard.press("Escape")

            # do not disturb: from the user menu, a mention is muted, the moon, the timer ends it (test clock)
            pm.click("#pf-btn"); pm.click("#pf-menu [data-act='status']"); pm.wait_for_selector("#c2-modal .c2-kind")
            pm.click("#c2-modal [data-c2-kind='dnd']"); pm.click("#c2-modal [data-c2-for='1h']")
            pm.fill("#c2-st", "Heads down on levels"); pm.fill("#c2-se", "🎧")
            pm.screenshot(path=str(SHOTS / "chan-status.png"))
            pm.click("#c2-modal button[type=submit]"); pm.wait_for_selector("#c2-modal", state="detached")
            st_m = ok(api("/chan2", token=maya))["status"]
            assert st_m["presence"] == "dnd" and st_m["until"], st_m
            prof = [m for m in ok(api("/members", token=orion))["members"] if m["id"] == mem["Maya"]][0]
            assert prof.get("profile", {}).get("status", {}).get("text") == "Heads down on levels", prof
            pm.wait_for_function("document.querySelector('#pf-dot').dataset.state === 'dnd'")
            assert pm.evaluate("getComputedStyle(document.querySelector('#pf-dot')).maskImage || getComputedStyle(document.querySelector('#pf-dot')).webkitMaskImage") not in ("", "none"), "a moon"
            before = pm.evaluate("window.__c2Muted || 0")
            ok(api("/chat/general", "POST", {"text": "@Maya can you check the jump?"}, token=orion))
            pm.wait_for_function(f"(window.__c2Muted || 0) > {before}", timeout=8000)
            until(lambda: any(x.get("reason") == "dnd" for x in ok(api("/notify/state", token=maya))["recent"]), "the server held the push too")
            ok(api("/chan2/clock", "POST", {"skewMs": 2 * 3600_000}, token=orion))
            until(lambda: ok(api("/chan2", token=maya))["status"]["presence"] == "online", "the timer ends do not disturb")
            pm.wait_for_function("document.querySelector('#pf-dot').dataset.state !== 'dnd'", timeout=8000)
            ok(api("/chan2/clock", "POST", {"skewMs": 0}, token=orion))
            assert pm.evaluate("TribeStatus.setMine && TribeStatus.openMine && TribeStatus.dndOn() === false")

            # auto-away after 10 quiet minutes, back on the next click
            pm.evaluate("TribeStatus._idleFor(11 * 60000)")
            until(lambda: ok(api("/chan2", token=maya))["status"]["presence"] == "idle", "auto-away")
            assert ok(api("/chan2", token=maya))["status"]["auto"] is True
            pm.mouse.click(640, 300)
            until(lambda: ok(api("/chan2", token=maya))["status"]["presence"] == "online", "back on activity")

            # retention warning (lead)
            po.evaluate("TribeChan2.retention(null)"); po.select_option("#c2-days", "90")
            po.wait_for_selector("#c2-warn:not(.hidden):has-text('90 days')")
            assert "danger" in po.get_attribute("#c2-ret-save", "class")
            po.screenshot(path=str(SHOTS / "chan-retention.png"))
            po.keyboard.press("Escape")

            # phone: sections in the Talk to sheet, the status sheet, no sideways scroll
            ph = login(b, {"width": 390, "height": 844}, "Jay", jay, mobile=True)
            if ph.locator("#ins-later").count() and ph.locator("#ins-later").is_visible(): ph.click("#ins-later")
            ph.evaluate("TribeApp.show('chat')"); ph.wait_for_selector("#m2-talk", state="attached")
            ph.evaluate("document.querySelector('#m2-talk').click()")
            ph.wait_for_selector(".c2-m2 .c2-sec-n:has-text('Off-topic')")
            assert ph.locator(f'.c2-m2 [data-c2-ch="{news}"] .c2-meg').count() == 1
            assert ph.locator(".c2-m2 .c2-sec-n:has-text('Build')").count() == 0 and ph.locator(".c2-m2 [data-c2-newsec]").count() == 0, "empty sections and New section are for leads"
            ph.screenshot(path=str(SHOTS / "chan-phone-sections.png"))
            assert ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1"), "no sideways scroll"
            ph.evaluate("document.querySelector('.m2-scrim, .m2-sheet-scrim') && document.querySelector('.m2-scrim, .m2-sheet-scrim').click()")
            ph.evaluate("TribeStatus.openMine()"); ph.wait_for_selector("#c2-modal.sheet .c2-kind")
            ph.screenshot(path=str(SHOTS / "chan-phone-status.png"))
            assert ph.evaluate("document.documentElement.scrollWidth <= innerWidth + 1")
            b.close()

        bad = [x for x in errors if "favicon" not in x]
        assert not bad, "\n".join(bad)
        print("e2e_channels_status: OK")
    finally:
        srv.terminate()
        try: srv.wait(5)
        except Exception: srv.kill()
        shutil.rmtree(tmp, ignore_errors=True)


if __name__ == "__main__":
    main()
