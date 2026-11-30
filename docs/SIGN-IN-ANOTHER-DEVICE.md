# Sign in on another device

Move your sign-in to your phone or a second computer the way you link WhatsApp or Signal: one screen, one scan or one code, done. There are no accounts, passwords or OAuth.

Code: `server/signin.js` (the flow), `server/lanfind.js` (finding a tribe on the same Wi-Fi), `server/devices.js` (device records), `app/ui/devlink.js` + `devlink.css` (the sheet, "Have a code?", the landing). Tests: `app/test/signin_test.js`, `app/test/e2e_signin_device.py`.

## What people see

- **On the signed-in device:** the profile menu, Settings › Devices and Ctrl K all open the same sheet, **Sign in on another device**. It has:
  - a QR code,
  - an 8-character code shown as `K7FM-2QDA`, with a live countdown and **New code**,
  - a **Moves all your tribes** switch, on by default when this device is in more than one tribe,
  - the list of your devices (browser, system, last used), each with **Remove**.
- **Scan:** the phone's camera opens the link and the phone is signed in as you, already in the tribe. The first device shows "Signed in on iPhone · Safari" with **Undo**, which removes that device.
- **Type the code:** on the new device, **Have a code?** lives on the join page, the friend landing page (`go.html`), the welcome and empty states, and the Log in sheet. Typing the code makes the first device ask "Sign in on Chrome on Windows?" with **Approve** and **Not me**. Only Approve signs the new device in.

## Security choices

- **Each sign-in is its own device.** A scan or an approved code makes a new device record with its own key (`devices.create` + `redeem`). Remove or Undo signs out only that device. Phones also get their `/m/<key>/` address, so Add to Home Screen stays signed in.
- **The QR needs no yes; the code does.** The QR's link carries a long random key (192 bits) in its `#fragment`, which browsers never send to a server, so it never lands in a log or a Referer. The page reads the key and removes it from the address bar at once. The 8-character code is short (40 bits), so it only asks the first device. Someone who guesses it still can't get in without that Approve.
- **One use, 10 minutes.** A code and its QR belong to one sign-in. Using either one closes both. Making a new code replaces the old one.
- **Wrong guesses lock the code.** Code attempts are rate-limited per address (10 a minute). A wrong code counts against every open code, and 5 wrong tries lock them; the first device then says so and offers New code. Someone on the network can make you press New code, but they can't get in.
- **Hashes only, compared in constant time.** Codes, link keys and the new device's wait ticket are kept only as SHA-256 hashes and compared with `crypto.timingSafeEqual`. Everything lives in memory and is gone after 10 minutes or a restart. Nothing logs a code, a key or a token, and the end-to-end test reads both servers' output to check.
- **Codes use Crockford base32.** There is no I, L, O or U, and typing O counts as 0, I or L as 1, so look-alikes can't cause a wrong try.

## Moves all your tribes

A device can be in several tribes; `accounts.js` keeps each one's address and key. With the switch on:

1. The first device asks each of its other tribes for a **one-time device key** (`POST /api/device-link` with `once: true`). An unused one turns off after 15 minutes, and works once. It is named after the device that uses it.
2. It bundles `{tribeId, name, addresses[], key}` for each tribe and **encrypts the bundle in the browser** with AES-GCM (WebCrypto) and a random 256-bit secret.
3. Only the ciphertext goes to the current tribe (`PUT /api/signin/:id/bundle`). The secret goes only in the QR link's `#fragment`, so no server ever sees it. The tribe can't read the bundle. It deletes the bundle on its first read or after 10 minutes.
4. The new device decrypts the bundle. Before it sends a key anywhere, it checks that the address answers with that tribe's id. After redeeming, it checks the id again. It saves each tribe in its accounts and address book, then lands in the first tribe.

WebCrypto exists only on secure pages: https, localhost and the desktop app. When either side would be a plain http page (a same-Wi-Fi address), only the current tribe moves. The sheet then says "Other tribes: open this on a secure link to move them too."

A typed code moves only the current tribe. A secret sent over the approve step would pass through the server, which would defeat the encryption.

## Finding the tribe from a typed code

The new device sends the code only to a tribe it can name:

1. **The page is already on a tribe's address** (it opened a link, the join page, or `go.html` with an address): the code goes there.
2. **The desktop app**, which may know no address yet: its own server asks the home network once over UDP (port 47474). The question carries a slow hash of the code (PBKDF2, 60,000 rounds) and a random nonce; it never carries the code or its quick hash. A tribe answers only if it holds an open code with that hash. Its answer carries its addresses and a proof, `sha256(sha256('code:'+code) + ':' + nonce + ':' + tribeId)`. Only the asker, who knows the code, can check the proof, so a fake answer is dropped before any code is sent to it.
   - A tribe listens only when it is on a home network (a private IPv4 address), never in the cloud, and answers only private senders, at most 30 times a minute.
   - `TRIBE_NO_FIND=1` turns discovery off.
3. **Otherwise** the device shows one line: "Open your tribe's link on this device first, or scan the QR."

## API

| Route | Who | What |
| --- | --- | --- |
| `POST /api/signin` | member | A new code: `{id, code, key, base, left}`. `base` is the best https address, else the best reachable one. |
| `GET /api/signin/:id` | owner | `waiting`, `asking` (+ who), `used` (+ device), `locked`, `expired` or `replaced`. |
| `POST /api/signin/:id/answer` | owner | `{approve, ask}`: Approve or Not me. |
| `PUT /api/signin/:id/bundle` | owner | The encrypted bundle `{data, iv}` (base64url, at most 24 KB). |
| `DELETE /api/signin/:id` | owner | Cancel. |
| `POST /api/signin/link` | anyone | `{key}` from the QR → `{token, member, tribe, addresses, path?, bundle?}`. |
| `POST /api/signin/code` | anyone | `{code}` → `{wait}` (202); the first device is asked. |
| `POST /api/signin/wait` | anyone | `{wait}` → `waiting`, `refused`, or `approved` + the key (handed over once). |
| `POST /api/signin/find` | this computer | `{code}` → tribes on this Wi-Fi that hold it. |
