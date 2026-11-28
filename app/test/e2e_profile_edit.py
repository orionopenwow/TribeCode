"""End-to-end: the Edit profile editor redesign (fix/p15-profile, app/ui/profiles.js + profiles.css).

The live preview (in chat + on your card) follows the name, pronouns and name color as you type; the name color shows
its contrast; About uses the UI font and grows; Save stays off until something changed; closing with changes asks
first (Keep editing / Discard); the Office character is a picture choice that shows your office look, and Edit
character opens the character creator on top; saving persists and a friend sees the new name color and the
character's face in chat; on a 390px phone it is a full-screen sheet with the preview on top and the footer pinned.
API: avatar kinds "office" (people only) and "initials" picked on purpose.
Usage: python app/test/e2e_profile_edit.py   (SHOTS=dir to save screenshots)
"""
import json, os, subprocess, tempfile, time, urllib.request, urllib.error
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
PORT = 5180 + int(os.environ.get('TRIBE_PORT_OFFSET', '0'))
BASE = f"http://localhost:{PORT}"
SHOTS = os.environ.get("SHOTS")
errors = []


def api(path, method="GET", body=None, token=None, project=None):
    h = {"Content-Type": "application/json"}
    if token: h["Authorization"] = "Bearer " + token
    if project: h["X-Project"] = project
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


def watch(page, who):
    page.on("pageerror", lambda e: errors.append(f"{who} pageerror: {e}"))
    page.on("console", lambda m: m.type == "error" and "ERR_" not in m.text and "Failed to load resource" not in m.text and "api.github.com" not in m.text and errors.append(f"{who} console: {m.text}"))


def login(b, viewport, name, token, pq, mobile=False):
    ctx = b.new_context(viewport=viewport, is_mobile=mobile, has_touch=mobile)
    ctx.add_init_script(f"localStorage.setItem('tribecode.settings.v1', JSON.stringify({{name:'{name}', onboarded:true, theme:'dark', themePicked:true, server:{{url:'{BASE}', token:'{token}'}}, checklist:{{setup:true}}, tour:{{done:true}}}})); localStorage.setItem('tribecode.project:{BASE}', '{pq}');")
    page = ctx.new_page(); watch(page, name)
    page.goto(BASE + "/?skipIntro=1")
    page.wait_for_function("TribeClient.connected() && window.TribeProfiles", timeout=30000)
    return page


def chat(page):
    page.evaluate("TribeApp.view() !== 'chat' && TribeApp.show('chat')")
    return page


def main():
    tmp = tempfile.mkdtemp(prefix="tribe-pfedit-", dir="/tmp")
    srv = subprocess.Popen(["node", str(ROOT / "server" / "index.js"), "--port", str(PORT), "--dir", tmp, "--ollama", "http://localhost:9"],
                           stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={**os.environ, "TRIBE_TEST": "1", "TRIBE_NO_DOWNLOAD": "1"})
    try:
        for _ in range(100):
            try:
                if api("/health")[0] == 200: break
            except Exception: time.sleep(0.2)
        boot = ok(api("/bootstrap", "POST", {"name": "Orion"}), "bootstrap")
        orion, oid = boot["token"], boot["member"]["id"]
        pq = ok(api("/me", token=orion))["projects"][0]["id"]
        inv = ok(api("/invites", "POST", {"hours": 1, "maxUses": 3, "role": "builder"}, token=orion))["invite"]
        j = ok(api("/join", "POST", {"code": inv["code"], "name": "Maya"})); maya = j["token"]
        ok(api("/profile", "PATCH", {"bio": "Making a cozy pixel game.", "pronouns": "he/him"}, token=orion))

        # ---------------- API: the two new avatar kinds ----------------
        assert ok(api("/profile", "PATCH", {"avatar": {"kind": "office"}}, token=maya))["profile"]["avatar"]["kind"] == "office"
        assert ok(api("/profile", "PATCH", {"avatar": {"kind": "initials", "chosen": True}}, token=maya))["profile"]["avatar"]["kind"] == "initials", "initials picked on purpose"
        assert "avatar" not in ok(api("/profile", "PATCH", {"avatar": {"kind": "initials"}}, token=maya))["profile"], "plain initials stay the default"
        ag = ok(api("/agents", "POST", {}, token=maya)); atok = ag.get("token") or ag.get("key")
        assert api("/profile", "PATCH", {"avatar": {"kind": "office"}}, token=atok)[0] == 400, "agents have no office character avatar"

        with sync_playwright() as pw:
            b = pw.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-proxy-server"])
            page = login(b, {"width": 1440, "height": 900}, "Orion", orion, pq)
            # a saved office look (as the character creator saves it)
            page.wait_for_function("window.TribeOfficeLooksCore && window.TribeOfficeLooks", timeout=20000)
            page.evaluate("TribeClient.api('/office/look', { method: 'PUT', body: { look: TribeOfficeLooksCore.compact(TribeOfficeLooksCore.seed('orion-test')) } })")
            page.evaluate("TribeOffice && TribeOffice.load && TribeOffice.load(true)")

            page.evaluate("TribeProfiles.edit('name')"); page.wait_for_selector("#pf-editor #pf-ed-prev .pf-ed-chat")
            # three plain sections, calm tabs, Save off until something changed
            assert page.evaluate("[...document.querySelectorAll('#pf-editor .pf-ed-t')].map(e => e.textContent).join('|')") == "Picture|Name|About"
            assert page.is_disabled("#pf-save"), "nothing changed yet"
            on_bg = page.evaluate("getComputedStyle(document.querySelector('#pf-editor .pf-tabs button.on')).backgroundColor")
            assert on_bg != "rgb(242, 107, 29)", "the chosen tab is calm, not an Ember fill"
            # Optional sits inside the label line
            assert page.evaluate("!!document.querySelector('#pf-editor label:has(#pf-pron) .pf-lt em')"), "Optional inside the label line"

            # the live preview follows name, pronouns and color
            page.fill("#pf-name", "Orion Prime")
            page.wait_for_function("document.querySelector('#pf-prev-name').textContent === 'Orion Prime'", timeout=4000)
            assert page.evaluate("document.querySelector('#pf-editor .pf-ed-card .pf-name').textContent") == "Orion Prime", "the card follows too"
            page.fill("#pf-pron", "they/them")
            page.wait_for_function("(document.querySelector('#pf-prev-pron') || {}).textContent === 'they/them'", timeout=4000)
            assert not page.is_disabled("#pf-save"), "Save turns on after a change"
            page.click("#pf-editor [data-nc='rose']")
            page.wait_for_function("getComputedStyle(document.querySelector('#pf-prev-name')).color === 'rgb(255, 111, 142)'", timeout=4000)
            assert ":1" in page.inner_text("#pf-nc-ct"), "the contrast check shows"
            assert page.evaluate("document.querySelector('#pf-editor [data-nc=\"\"]').textContent") == "Default"

            # About: the UI font, grows, counts
            fam = page.evaluate("getComputedStyle(document.querySelector('#pf-bio')).fontFamily")
            body_fam = page.evaluate("getComputedStyle(document.body).fontFamily")
            assert "mono" not in fam.lower() and fam == body_fam, (fam, body_fam)
            h0 = page.evaluate("document.querySelector('#pf-bio').offsetHeight")
            page.fill("#pf-bio", "Line one\nLine two\nLine three\nLine four\nLine five\nLine six")
            assert page.evaluate("document.querySelector('#pf-bio').offsetHeight") > h0, "About grows with its text"
            assert page.inner_text("#pf-bio-n").startswith("57/300"), page.inner_text("#pf-bio-n")
            assert "bold" in page.inner_text("#pf-editor .pf-hint2")
            if SHOTS: page.screenshot(path=f"{SHOTS}/prof-after-desktop-typing.png")

            # unsaved guard: Cancel asks; Keep editing keeps; Esc asks; Discard closes without saving
            page.click("#pf-editor .pf-ed-foot [data-ed='cancel']")
            page.wait_for_selector("#pf-editor .pf-ed-foot.ask [data-ed='discard']")
            page.click("#pf-editor [data-ed='keep']"); page.wait_for_selector("#pf-save")
            assert page.input_value("#pf-name") == "Orion Prime", "still editing"
            page.keyboard.press("Escape"); page.wait_for_selector("#pf-editor [data-ed='discard']")
            page.click("#pf-editor [data-ed='discard']"); page.wait_for_selector("#pf-editor", state="detached")
            pr = ok(api("/profile", token=orion))["profile"]
            assert not pr.get("nameColor") and pr.get("pronouns") == "he/him", pr
            # no changes: closes at once
            page.evaluate("TribeProfiles.edit()"); page.wait_for_selector("#pf-editor #pf-save")
            page.click("#pf-editor .pf-ed-x"); page.wait_for_selector("#pf-editor", state="detached")

            # the Office character: shows the look, Edit character opens the creator on top
            page.evaluate("TribeProfiles.edit()"); page.wait_for_selector("#pf-editor [data-tab='office']")
            page.click("#pf-editor [data-tab='office']"); page.wait_for_selector("#pf-char-cv")
            page.wait_for_function("""(() => { const c = document.querySelector('#pf-char-cv'); if (!c) return false;
              const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; for (let i = 3; i < d.length; i += 4) if (d[i]) return true; return false; })()""", timeout=15000)
            page.wait_for_selector("#pf-ed-prev .pf-ed-chat .pf-av.pf-k-char img", timeout=15000)
            assert page.inner_text("#pf-char-edit") == "Edit character"
            if SHOTS: page.screenshot(path=f"{SHOTS}/prof-after-desktop-office.png")
            page.click("#pf-char-edit"); page.wait_for_selector("#olk-sheet", state="visible", timeout=10000)
            if SHOTS: page.screenshot(path=f"{SHOTS}/prof-after-desktop-creator.png")
            page.keyboard.press("Escape"); page.wait_for_selector("#olk-sheet", state="detached", timeout=5000)
            assert page.is_visible("#pf-editor"), "closing the creator keeps the editor"

            # save persists
            page.fill("#pf-name", "Orion Prime"); page.fill("#pf-pron", "they/them"); page.click("#pf-editor [data-nc='rose']")
            page.fill("#pf-bio", "Pixel art and level design.")
            page.click("#pf-save"); page.wait_for_selector("#pf-editor", state="detached")
            pr = ok(api("/profile", token=orion))["profile"]
            assert pr["avatar"]["kind"] == "office" and pr["nameColor"] == "rose" and pr["pronouns"] == "they/them" and pr["bio"] == "Pixel art and level design.", pr
            me = [m for m in ok(api("/members", token=orion))["members"] if m["id"] == oid][0]
            assert me["name"] == "Orion Prime", me

            # a friend sees it: the name color and the character's face in chat
            ok(api("/chat/general", "POST", {"text": "New look!"}, token=orion, project=pq))
            fr = login(b, {"width": 1440, "height": 900}, "Maya", maya, pq)
            chat(fr)
            nm = f"#chat-list .msg[data-by='{oid}'] .mb > .nm"
            fr.wait_for_function(f"document.querySelector(\"{nm}\") && document.querySelector(\"{nm}\").dataset.pfColor === 'rose'", timeout=15000)
            fr.wait_for_selector(f"#chat-list .msg[data-by='{oid}'] > .avatar.pf-k-char img", timeout=20000)

            # ---------------- phone 390 ----------------
            ph = login(b, {"width": 390, "height": 844}, "Maya", maya, pq, mobile=True)
            ph.evaluate("TribeProfiles.edit()"); ph.wait_for_selector("#pf-editor.sheet #pf-ed-prev")
            r = ph.evaluate("(() => { const b = document.querySelector('#pf-editor').getBoundingClientRect(); return [b.left, b.top, b.width, b.height]; })()")
            assert r[0] == 0 and r[1] == 0 and r[2] == 390 and r[3] >= 840, f"full-screen sheet {r}"
            assert ph.evaluate("document.querySelector('.pf-ed-side').getBoundingClientRect().bottom <= document.querySelector('.pf-ed-main').getBoundingClientRect().top + 1"), "preview on top"
            sw = ph.evaluate("[document.documentElement.scrollWidth, document.querySelector('#pf-editor .pf-ed-body').scrollWidth, [...document.querySelectorAll('#pf-editor *')].filter(e => e.getBoundingClientRect().right > 391 && !e.closest('.pf-tabs')).map(e => e.className).slice(0, 5)]")
            assert sw[1] <= 391 and not sw[2], f"no sideways scroll {sw}"
            ph.fill("#pf-pron", "she/her")
            ph.wait_for_function("(document.querySelector('#pf-prev-pron') || {}).textContent === 'she/her'", timeout=4000)
            if SHOTS: ph.screenshot(path=f"{SHOTS}/prof-after-phone-typing.png")
            ph.evaluate("document.querySelector('#pf-editor .pf-ed-body').scrollTop = 99999")
            fb = ph.evaluate("document.querySelector('#pf-editor .pf-ed-foot').getBoundingClientRect().bottom")
            assert 838 <= fb <= 845, f"footer pinned to the bottom {fb}"
            assert ph.is_visible("#pf-save") and not ph.is_disabled("#pf-save")
            if SHOTS: ph.screenshot(path=f"{SHOTS}/prof-after-phone-bottom.png")
            ph.click("#pf-editor [data-ed='cancel']"); ph.wait_for_selector("#pf-editor [data-ed='discard']")
            ph.click("#pf-editor [data-ed='discard']"); ph.wait_for_selector("#pf-editor", state="detached")
            b.close()
        assert not errors, errors
        print("e2e_profile_edit: OK (live preview, contrast, About font, Save gating, unsaved guard, Office character + creator, save + friend sees it, phone sheet)")
    except Exception:
        try:
            srv.terminate(); print(srv.stdout.read().decode()[-3000:])
        except Exception: pass
        if errors: print("ERRORS:", errors)
        raise
    finally:
        try: srv.terminate(); srv.wait(10)
        except Exception: pass


if __name__ == "__main__":
    main()
