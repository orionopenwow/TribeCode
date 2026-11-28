"""Flint says hello (app/ui/flintgreet.js, p15). With ?flintgreet=1 (automated browsers see neither part without it):
  - an empty Flint panel shows Flint's face, a greeting by time of day and name, one sentence of context, and at most
    three chips; a chip sends its words to Flint and the greeting steps aside once there is a conversation
  - the startup bubble shows once, near Flint's Ask box (never over the composer), fades by itself after ~6 s, and does
    not come back on a reload the same day
  - it never shows while a screen intro is up (?screenintro=1): it waits until the intro is gone
  - Settings › Plan & AI › "Flint says hello when TribeCode opens" off: no bubble
  - dismissed twice in a row: weekly only
  - phones (390x844): the bubble is smaller and sits above the bottom bar; the full-screen thread's greeting fits
Usage: python app/test/e2e_flint_greet.py [--shots]  (--shots writes scratch screenshots to $FLINT_GREET_SHOTS)"""
import json, os, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
OFF = int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
PORT = 4983 + OFF
BASE = f"http://localhost:{PORT}"
SHOTS = os.environ.get("FLINT_GREET_SHOTS", "")
errors = []
IPHONE_UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=IPHONE_UA)
NAME = "if (!localStorage.getItem('tribecode.settings.v1')) localStorage.setItem('tribecode.settings.v1', JSON.stringify({name: 'Camp'}))"
KEY = "tribecode.flint.greet.v1"


def wait_up(base):
    for _ in range(80):
        try: urllib.request.urlopen(base + "/api/health"); return
        except Exception: time.sleep(0.15)

def watch(page, who):
    page.on("pageerror", lambda e: errors.append(f"{who}: {e}"))
    page.on("console", lambda m: m.type == "error" and "Failed to load resource" not in m.text and errors.append(f"{who} console: {m.text[:200]}"))

def shot(page, name):
    if SHOTS: os.makedirs(SHOTS, exist_ok=True); page.screenshot(path=os.path.join(SHOTS, name))

def open_app(ctx, q, who, mode="1"):
    pg = ctx.new_page(); watch(pg, who)
    pg.goto(BASE + "/?skipIntro=1&flintgreet=" + mode + q)
    pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeFlintGreet", timeout=20000)
    return pg

def overlap(a, b):
    return not (a["x"] + a["width"] <= b["x"] or b["x"] + b["width"] <= a["x"] or a["y"] + a["height"] <= b["y"] or b["y"] + b["height"] <= a["y"])

def main():
    tmp = tempfile.mkdtemp(prefix="tribe-flintgreet-")
    env = {**os.environ, "TRIBE_NO_GH": "1", "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1", "NO_PROXY": "127.0.0.1,localhost"}
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", os.path.join(tmp, "tribe"), "--name", "Camp Crew", "--ollama", "http://localhost:9"], stdout=subprocess.DEVNULL, env=env)
    try:
        wait_up(BASE)
        with sync_playwright() as p:
            b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])

            # ---- without the flag an automated browser sees neither part (the existing tests keep their empty panel)
            ctx = b.new_context(viewport={"width": 1440, "height": 900}); ctx.add_init_script(NAME)
            pg = ctx.new_page(); watch(pg, "plain"); pg.goto(BASE + "/?skipIntro=1")
            pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeFlintGreet", timeout=20000)
            time.sleep(3.5)
            assert pg.locator("#fl-greet").count() == 0 and pg.locator("#flg-bubble").count() == 0, "greeting showed without ?flintgreet=1"
            pg.close()

            # ---- desktop: the panel greeting, the bubble, once a day, a chip
            pg = open_app(ctx, "", "desk")
            pg.wait_for_selector("#fl-greet .flg", state="visible", timeout=8000)
            hi = pg.text_content("#fl-greet .flg-hi").strip()
            assert hi.startswith("Good ") and "Camp" in hi, hi
            ctx_line = pg.text_content("#fl-greet .flg-ctx").strip()
            assert len(ctx_line) > 8 and ctx_line.endswith("."), ctx_line
            n = pg.locator("#fl-greet .flg-chip").count(); assert 1 <= n <= 3, n
            labels = [x.strip() for x in pg.locator("#fl-greet .flg-chip").all_text_contents()]
            assert "Invite a friend" in labels, labels   # a solo tribe gets the invite chip
            g = pg.locator("#fl-greet").bounding_box(); panel = pg.locator("#tour-room").bounding_box()
            assert g["y"] - panel["y"] < 40, "the greeting sits at the top of the panel"
            # the open panel already greets you: no bubble saying the same thing twice (counts as today's hello)
            time.sleep(4.5); assert pg.locator("#flg-bubble").count() == 0, "bubble repeated the panel greeting"
            pg.evaluate(f"localStorage.removeItem('{KEY}')")
            pg.close(); pg = open_app(ctx, "", "deskb", "bubble")
            # the bubble (its own rules, forced with ?flintgreet=bubble): once, near the Ask box, clear of the composer, gone after ~6 s
            pg.wait_for_selector("#flg-bubble", state="visible", timeout=12000)
            bb = pg.locator("#flg-bubble").bounding_box(); bar = pg.locator("#flint .fl-bar").bounding_box()
            assert bb["y"] + bb["height"] <= bar["y"] + 1, (bb, bar)
            assert bb["x"] + bb["width"] <= 1440 and bb["x"] > 900, bb
            for sel in ["#composer-mount", ".composer"]:
                el = pg.locator(sel)
                if el.count() and el.first.is_visible(): assert not overlap(bb, el.first.bounding_box()), f"the bubble covers {sel}"
            assert pg.text_content("#flg-bubble .flg-hi").strip() == hi
            assert pg.locator("#flg-bubble [data-flg-open]").is_visible()
            time.sleep(0.4); shot(pg, "flint-desktop.png")
            pg.wait_for_selector("#flg-bubble", state="detached", timeout=9000)
            st = pg.evaluate(f"JSON.parse(localStorage.getItem('{KEY}'))"); assert st.get("last"), st
            pg.reload(); pg.wait_for_function("window.TribeClient && TribeClient.connected() && window.TribeFlintGreet", timeout=20000)
            time.sleep(4.5); assert pg.locator("#flg-bubble").count() == 0, "the bubble came back on a reload the same day"
            pg2 = open_app(ctx, "", "desk2", "bubble"); time.sleep(4.5)
            assert pg2.locator("#flg-bubble").count() == 0, "the bubble came back in a new window the same day"; pg2.close()
            # a chip sends its words to Flint; the greeting steps aside once there is a conversation
            pg.wait_for_selector("#fl-greet .flg-chip", state="visible", timeout=8000)
            pg.locator("#fl-greet .flg-chip", has_text="Plan my day").click()
            pg.wait_for_function("[...document.querySelectorAll('#flint .fl-msg.me')].some(m => /plan my day/i.test(m.textContent))", timeout=8000)
            pg.wait_for_function("document.querySelectorAll('#flint .fl-msg.fl').length > 0", timeout=10000)
            assert not pg.locator("#fl-greet").is_visible(), "the greeting stays once there is a conversation"
            pg.evaluate("TribeFlint.clear()"); pg.wait_for_selector("#fl-greet", state="visible", timeout=4000)
            # Invite a friend does the thing directly
            pg.locator("#fl-greet .flg-chip", has_text="Invite a friend").click()
            pg.wait_for_selector("#invite-modal:not(.hidden), #invite-body", state="visible", timeout=6000)
            pg.keyboard.press("Escape")
            # dismissed twice in a row: weekly only
            pg.evaluate(f"localStorage.setItem('{KEY}', JSON.stringify({{last: '2000-1-1', dismiss: 2, at: Date.now() - 2 * 864e5}}))")
            pg3 = open_app(ctx, "", "desk3", "bubble"); time.sleep(4.5)
            assert pg3.locator("#flg-bubble").count() == 0, "dismissed twice: it should wait a week"; pg3.close()
            pg.evaluate(f"localStorage.setItem('{KEY}', JSON.stringify({{last: '2000-1-1', dismiss: 2, at: Date.now() - 8 * 864e5}}))")
            pg4 = open_app(ctx, "", "desk4", "bubble"); pg4.wait_for_selector("#flg-bubble", state="visible", timeout=12000)
            pg4.click("#flg-bubble [data-flg-x]"); pg4.wait_for_selector("#flg-bubble", state="detached", timeout=3000)
            assert pg4.evaluate(f"JSON.parse(localStorage.getItem('{KEY}')).dismiss") == 3
            pg4.close()

            # ---- Settings toggle off: no bubble
            pg.evaluate(f"localStorage.removeItem('{KEY}')")
            pg.evaluate("TribeSettings.open('ai')")
            pg.wait_for_selector("#set-flint-hello", state="visible", timeout=6000)
            assert pg.get_attribute("#set-flint-hello", "aria-checked") == "true"
            pg.click("#set-flint-hello")
            assert pg.get_attribute("#set-flint-hello", "aria-checked") == "false"
            assert pg.evaluate("TribePrefs.get().flintHello") is False
            pg5 = open_app(ctx, "", "desk5", "bubble"); time.sleep(5)
            assert pg5.locator("#flg-bubble").count() == 0, "the bubble showed with the setting off"; pg5.close()
            # the next windows start from this one's sign-in (a fresh browser would be a guest), greeting state reset
            pg.evaluate(f"localStorage.removeItem('{KEY}'); TribePrefs.set({{flintHello: true}})")
            state = ctx.storage_state()
            ctx.close()

            # ---- a screen intro first: the bubble waits for it and never stacks on it
            ctx = b.new_context(viewport={"width": 1440, "height": 900}, storage_state=state)
            ctx.add_init_script("window.__both=false;new MutationObserver(()=>{if(document.querySelector('#flg-bubble')&&document.querySelector('#sci'))window.__both=true}).observe(document,{childList:true,subtree:true})")
            pg = open_app(ctx, "&screenintro=1", "intro", "bubble")
            pg.wait_for_selector("#sci.on", timeout=12000)
            time.sleep(4)
            assert pg.locator("#flg-bubble").count() == 0, "the bubble showed over a screen intro"
            pg.click("#sci [data-sci='skip']")
            pg.wait_for_function("!document.querySelector('#sci')", timeout=5000)
            pg.wait_for_selector("#flg-bubble", state="visible", timeout=12000)
            assert pg.evaluate("window.__both") is False, "the bubble and the intro were on screen together"
            ctx.close()

            # ---- phones: a smaller bubble above the bottom bar; the full-screen thread's greeting fits
            ctx = b.new_context(**PHONE, storage_state=state)
            pg = open_app(ctx, "", "phone")
            pg.wait_for_selector("#flg-bubble", state="visible", timeout=12000)
            bb = pg.locator("#flg-bubble").bounding_box()
            assert bb["width"] <= 302 and bb["x"] >= 0 and bb["x"] + bb["width"] <= 390, bb
            rack = pg.locator(".tabbar.m2-rack")
            if rack.count() and rack.first.is_visible():
                r = rack.first.bounding_box()
                if r["y"] > 600: assert bb["y"] + bb["height"] <= r["y"] + 1, (bb, r)
            assert bb["y"] + bb["height"] <= 844
            hint = pg.locator(".ios-hint")   # the Add to Home Screen banner: the bubble stacks above it
            if hint.count() and hint.first.is_visible(): assert not overlap(bb, hint.first.bounding_box()), "the bubble covers the Home Screen banner"
            time.sleep(0.4); shot(pg, "flint-phone-bubble.png")
            pg.click("#flg-bubble [data-flg-open]")
            pg.wait_for_selector("#flint-full:not(.hidden) .ff-thread .flg", state="visible", timeout=6000)
            assert pg.locator("#flint-full .flg-chip").count() <= 3
            for box in pg.locator("#flint-full .flg-chip").all():
                r = box.bounding_box(); assert r["x"] >= 0 and r["x"] + r["width"] <= 390, r
            assert pg.evaluate("document.documentElement.scrollWidth <= 390")
            shot(pg, "flint-phone.png")
            pg.locator("#flint-full .flg-chip").first.click()
            pg.wait_for_function("document.querySelectorAll('#flint-full .fl-msg.me').length > 0", timeout=8000)
            ctx.close()
            b.close()
    finally:
        srv.kill()
    errs = [e for e in errors if "favicon" not in e]
    if errs: print("page errors:\n  " + "\n  ".join(errs[:10])); sys.exit(1)
    print("flint greet: ok")

if __name__ == "__main__":
    main()
