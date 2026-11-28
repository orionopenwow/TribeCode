// Office Space art (pass 11b): loads the pixel art in app/ui/officespace/ and turns it into ready-to-draw canvases.
// The art is Pixel Agents' (MIT, (c) 2026 Pablo De Lucca); the character parts are based on JIK-A-4's Metro City pack
// (CC0). Ideas ported to plain JavaScript from Pixel Agents: 16 px tiles; character sheets of 128x96 (rows down, up,
// right; columns walk1-3, type1-2, read1-2, seated) built from layered parts; exact colour swaps and Photoshop-style
// colourise; walls autotiled by their N/E/S/W neighbours; carpets by marching squares; furniture views per turn.
// Everything is cached: a tinted floor tile, wall piece, carpet piece, furniture view or character sheet is made once.
//   window.TribeOfficeArt = { ready() -> Promise, T, cat(), floor(), wall(), carpet(), furn(), sheet(), pet(), bubble(),
//     flint(), defaultLayout(n), parseType(), dress(look), partFiles(look), lookKey(look), wardrobe() }
(function () {
  'use strict';
  const T = 16, BASE = 'officespace/';
  let CAT = null, WARD = null, REF = null, BUB = {}, readyP = null;
  const IMG = new Map(), DATA = new Map(), CACHE = new Map();

  // ---------- loading ----------
  function load(path) {
    if (IMG.has(path)) return IMG.get(path);
    const p = new Promise(res => { const im = new Image(); im.decoding = 'async'; im.onload = () => res(im); im.onerror = () => res(null); im.src = BASE + path; });
    IMG.set(path, p); p.then(im => { if (im) { IMG.set(path, im); LOADED.add(path); } });
    return p;
  }
  const LOADED = new Set();   // every art file that arrived (tests and the about box)
  const got = path => { const v = IMG.get(path); return v && !(v instanceof Promise) ? v : null; };
  const json = path => fetch(BASE + path).then(r => { if (!r.ok) throw new Error(path + ' ' + r.status); return r.json(); }).then(j => { LOADED.add(path); return j; });
  function pixels(path) {
    if (DATA.has(path)) return DATA.get(path);
    const im = got(path); if (!im) return null;
    const c = canvas(im.naturalWidth, im.naturalHeight), x = c.getContext('2d'); x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, c.width, c.height); DATA.set(path, d); return d;
  }
  function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; }
  function fromData(data, w, h) { const c = canvas(w, h); c.getContext('2d').putImageData(new ImageData(data, w, h), 0, 0); return c; }
  function flipped(src) { const c = canvas(src.width, src.height), x = c.getContext('2d'); x.translate(src.width, 0); x.scale(-1, 1); x.drawImage(src, 0, 0); return c; }
  const memo = (k, f) => { if (CACHE.has(k)) return CACHE.get(k); const v = f(); if (v) CACHE.set(k, v); return v; };

  function ready() {
    if (readyP) return readyP;
    readyP = (async () => {
      [CAT, WARD, REF] = await Promise.all([json('catalog.json'), json('characters/wardrobe.json'), json('default-layout-1.json')]);
      const b = await Promise.all(['permission', 'waiting', 'pet'].map(n => json('bubbles/' + n + '.json').catch(() => null)));
      BUB = { ask: b[0], done: b[1], heart: b[2] };
      const files = ['walls/wall_0.png', 'pets/claudio/pet.png', 'pets/gitcat/pet.png'];
      for (let i = 0; i < 9; i++) files.push(`floors/floor_${i}.png`);
      for (let i = 0; i < 3; i++) files.push(`carpets/carpet_${i}.png`);
      for (const it of Object.values(CAT.items)) for (const v of Object.values(it.views)) { files.push('furniture/' + v.f); for (const f of v.on || []) files.push('furniture/' + f); }
      await Promise.all(files.map(load));
      return api;
    })();
    readyP.catch(() => { readyP = null; });
    return readyP;
  }

  // ---------- colour (ported from Pixel Agents: colour swaps, then adjust or colourise) ----------
  const lum = (r, g, b) => (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  const hex2 = v => v.toString(16).padStart(2, '0');
  const hexOf = (r, g, b) => '#' + hex2(r) + hex2(g) + hex2(b);
  const rgbOf = h => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  function hsl2rgb(h, s, l) {   // each 0-1
    if (s === 0) { const v = Math.round(l * 255); return [v, v, v]; }
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
    const f = t => { t = (t + 1) % 1; if (t < 1 / 6) return p + (q - p) * 6 * t; if (t < 1 / 2) return q; if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6; return p; };
    return [Math.round(f(h + 1 / 3) * 255), Math.round(f(h) * 255), Math.round(f(h - 1 / 3) * 255)];
  }
  function rgb2hsl(r, g, b) {
    r /= 255; g /= 255; b /= 255;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2;
    if (mx === mn) return [0, 0, l];
    const d = mx - mn, s = l > 0.5 ? d / (2 - mx - mn) : d / (mx + mn);
    const h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4;
    return [h * 60, s, l];
  }
  // cv: { h, s, b, c, colorize?, palette? } as in wardrobe.json; swaps: { name: { '#from': '#to' } }
  function tint(src, cv, swaps) {
    const sw = cv && cv.palette && swaps ? swaps[cv.palette] : null;
    const map = sw ? new Map(Object.entries(sw).map(([a, z]) => [a.toLowerCase(), rgbOf(z)])) : null;
    const shift = cv && (cv.colorize || cv.h || cv.s || cv.b || cv.c);
    const out = new Uint8ClampedArray(src.length), k = cv ? (100 + (cv.c || 0)) / 100 : 1;
    for (let i = 0; i < src.length; i += 4) {
      if (src[i + 3] < 2) continue;
      let r = src[i], g = src[i + 1], b = src[i + 2];
      const m = map && map.get(hexOf(r, g, b)); if (m) [r, g, b] = m;
      if (shift) {
        let h, s, l;
        if (cv.colorize) { h = cv.h / 360; s = cv.s / 100; l = lum(r, g, b); }
        else { const [oh, os, ol] = rgb2hsl(r, g, b); h = (((oh + cv.h) % 360) + 360) % 360 / 360; s = Math.max(0, Math.min(1, os + cv.s / 100)); l = ol; }
        if (cv.c) l = 0.5 + (l - 0.5) * k;
        l = Math.max(0, Math.min(1, l + (cv.b || 0) / 200));
        [r, g, b] = hsl2rgb(h, s, l);
      }
      out[i] = r; out[i + 1] = g; out[i + 2] = b; out[i + 3] = src[i + 3];
    }
    return out;
  }
  const ck = cv => cv ? `${cv.h | 0},${cv.s | 0},${cv.b | 0},${cv.c | 0},${cv.colorize ? 1 : 0},${cv.palette || ''}` : '-';
  // A hex from a set's palette as a colourise value, so a set can stay a list of colours.
  function cvOf(v) {
    if (v && typeof v === 'object') return { h: +v.h || 0, s: +v.s || 0, b: +v.b || 0, c: +v.c || 0, colorize: true };
    if (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v)) { const [h, s, l] = rgb2hsl(...rgbOf(v)); return { h: Math.round(h), s: Math.round(s * 100), b: Math.round((l - 0.5) * 200), c: -60, colorize: true }; }
    return null;
  }
  function region(path, sx, sy, w, h) {
    const d = pixels(path); if (!d) return null;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) out.set(d.data.subarray(((sy + y) * d.width + sx) * 4, ((sy + y) * d.width + sx + w) * 4), y * w * 4);
    return out;
  }

  // ---------- floors, walls, carpets ----------
  function floor(i, cv) { return memo(`fl${i}|${ck(cv)}`, () => { const d = region(`floors/floor_${i}.png`, 0, 0, T, T); return d && fromData(cv ? tint(d, { ...cv, colorize: true }) : d, T, T); }); }
  // mask: N1 E2 S4 W8 (walls next to this one); 16x32, drawn with its bottom on the tile
  function wall(mask, cv) { return memo(`wa${mask}|${ck(cv)}`, () => { const d = region('walls/wall_0.png', (mask % 4) * T, Math.floor(mask / 4) * 32, T, 32); return d && fromData(cv ? tint(d, { ...cv, colorize: true }) : d, T, 32); }); }
  // case: marching squares over the four tiles around a corner (NW1 NE2 SE4 SW8); drawn centred on the corner
  function carpet(v, c, cv) { return memo(`ca${v}.${c}|${ck(cv)}`, () => { const d = region(`carpets/carpet_${v}.png`, (c % 4) * T, Math.floor(c / 4) * T, T, T); return d && fromData(cv ? tint(d, { ...cv, colorize: true }) : d, T, T); }); }

  // ---------- furniture ----------
  const cat = () => (CAT ? CAT.items : {});
  // r: 0 front, 1 side (facing right), 2 back, 3 side facing left (mirrored when the art allows)
  function viewOf(id, r) {
    const it = cat()[id]; if (!it) return null;
    const V = it.views, want = [V.front, V.side, V.back, V.side][r | 0] || V.front || V.side || V.back;
    return want;
  }
  function furn(id, r, opt) {
    const v = viewOf(id, r); if (!v) return null;
    const flip = (r | 0) === 3 && v.mirror;
    const file = opt && opt.on && v.on ? v.on[(opt.frame | 0) % v.on.length] || v.f : v.f;
    return memo(`fu${file}|${flip ? 1 : 0}|${ck(opt && opt.cv)}`, () => {
      const im = got('furniture/' + file); if (!im) return null;
      let c = canvas(im.naturalWidth, im.naturalHeight); c.getContext('2d').drawImage(im, 0, 0);
      if (opt && opt.cv) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height); c = fromData(tint(d.data, opt.cv), c.width, c.height); }
      return flip ? flipped(c) : c;
    });
  }
  // Size in tiles of an item at a turn: { fw, fh, w, h, bg }
  function size(id, r) { const it = cat()[id], v = viewOf(id, r); if (!it || !v) return null; return { fw: v.fw, fh: v.fh, w: v.w, h: v.h, bg: it.bg | 0, cat: it.cat, wall: !!it.wall, surface: !!it.surface, on: !!v.on }; }

  // ---------- characters (layered parts, Pixel Agents' order; officelooks-core.js) ----------
  // A look's parts and colours come from TribeOfficeLooksCore: every part palette-swapped once per look (the recolour
  // maps are cached per part and colour), composed once into a 128x96 sheet, mirrored once for facing left. A floor of
  // 20 people draws 20 cached canvases a frame. Old looks (v1 numbers) read as before.
  const LK = () => window.TribeOfficeLooksCore;
  const MAPS = new Map(), SHEETS = new Map(), SHEET_MAX = 240;
  const lookKey = look => { const K = LK(); return K ? JSON.stringify(K.compact(look)) : JSON.stringify(look || {}); };
  const dress = look => (LK() ? LK().layers(look) : []);
  const partFiles = look => (LK() ? LK().files(look).map(f => 'characters/' + f) : []);
  // The look's sheet (128x96), or null until its parts have loaded (onload runs then).
  function sheet(look, onload) {
    const K = LK(); if (!K) return null;
    const key = lookKey(look);
    if (SHEETS.has(key)) { const sh = SHEETS.get(key); SHEETS.delete(key); SHEETS.set(key, sh); return sh; }
    const files = partFiles(look), missing = files.filter(f => !got(f));
    if (missing.length) { Promise.all(missing.map(load)).then(() => onload && onload()); return null; }
    const out = K.composite(look, f => pixels('characters/' + f), MAPS);
    const sh = { c: fromData(out.data, out.width, out.height), left: null, key };
    SHEETS.set(key, sh);
    if (SHEETS.size > SHEET_MAX) SHEETS.delete(SHEETS.keys().next().value);
    return sh;
  }
  // dir: 0 down, 1 up, 2 right, 3 left; col: 0-2 walk, 3-4 type, 5-6 read, 7 seated. Anchored bottom-centre at (x, y).
  function drawSheet(ctx, sh, dir, col, x, y) {
    if (!sh) return;
    if (dir === 3) { if (!sh.left) sh.left = flipped(sh.c); ctx.drawImage(sh.left, (7 - col) * 16, 64, 16, 32, x - 8, y - 32, 16, 32); return; }
    ctx.drawImage(sh.c, col * 16, [0, 32, 64][dir] || 0, 16, 32, x - 8, y - 32, 16, 32);
  }

  // ---------- pets: 6 columns (walk 0-2, rest 3-5) by 3 rows (down, up, right), 16x32 ----------
  function pet(name) { return memo('pet' + name, () => { const im = got(`pets/${name}/pet.png`); if (!im) return null; const c = canvas(96, 96); c.getContext('2d').drawImage(im, 0, 0); return { c, left: flipped(c) }; }); }
  // the pet sheet: rows 0-1 (down, up) are 6 frames 16 wide (3 walking, 3 sitting); row 2 (side) is 3 frames 32 wide.
  // Side frames used to be cut at 16 px, so half the cat vanished whenever it walked left or right.
  function drawPet(ctx, p, dir, col, x, y) {
    if (!p) return;
    if (dir === 2 || dir === 3) {
      const c = Math.max(0, Math.min(2, col | 0));   // the side row has only walking frames
      if (dir === 3) ctx.drawImage(p.left, (2 - c) * 32, 64, 32, 32, x - 16, y - 32, 32, 32);
      else ctx.drawImage(p.c, c * 32, 64, 32, 32, x - 16, y - 32, 32, 32);
      return;
    }
    ctx.drawImage(p.c, Math.max(0, Math.min(5, col | 0)) * 16, dir === 1 ? 32 : 0, 16, 32, x - 8, y - 32, 16, 32);
  }

  // ---------- bubbles (Pixel Agents' 11x13 speech bubbles) and Flint (ours, redrawn at this scale) ----------
  function fromRows(rows, pal) {
    const h = rows.length, w = rows[0].length, d = new Uint8ClampedArray(w * h * 4);
    rows.forEach((row, y) => [...row].forEach((k, x) => { const col = pal[k]; if (!col) return; const [r, g, b] = rgbOf(col), i = (y * w + x) * 4; d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255; }));
    return fromData(d, w, h);
  }
  function bubble(kind) { const b = BUB[kind]; return b ? memo('bu' + kind, () => fromRows(b.rows, b.palette)) : null; }
  // Flint: a small flame in Ember, two flicker frames, 11x15, drawn bottom-centre like a character.
  const FLINT = [
    ['....a......', '...ab...a..', '...abb..ab.', '..abbb.abb.', '..abbbbabb.', '.abbcbbbbba', '.abbccbbbba', 'abbcccccbba', 'abccdddccba', 'abcckdkccba', 'abccdddccba', '.abcccccba.', '..abbbbba..', '...aaaaa...', '...........'],
    ['.....a.....', '....ab..a..', '...abb.ab..', '...abbbabb.', '..abbbbbbb.', '.abbcbbbbba', '.abbccbbbba', 'abbcccccbba', 'abccdddccba', 'abcckdkccba', 'abccdddccba', '.abcccccba.', '..abbbbba..', '...aaaaa...', '...........'],
  ];
  const FLINT_PAL = { a: '#A8400F', b: '#F26B1D', c: '#FFA040', d: '#FFE2A8', k: '#12151A' };
  function flint(frame) { const i = (frame | 0) % 2; return memo('flint' + i, () => fromRows(FLINT[i], FLINT_PAL)); }

  // ---------- the default office: Pixel Agents' default-layout-1.json, cropped, with desks added for bigger tribes ----------
  const TILE_OF = { 255: 'void', 0: 'wall', 1: 'floor', 7: 'wood', 9: 'tile' };
  // 'SOFA_SIDE:left' -> { t: 'SOFA', r: 3 }; 'PC_FRONT_OFF' -> { t: 'PC', r: 0 }
  function parseType(s) {
    s = String(s || ''); const left = /:left$/.test(s); s = s.replace(/:left$/, '');
    if (cat()[s]) return { t: s, r: 0 };
    const ids = Object.keys(cat()).sort((a, b) => b.length - a.length);
    for (const id of ids) if (s.startsWith(id + '_')) { const rest = s.slice(id.length + 1); const r = /^BACK/.test(rest) ? 2 : /^SIDE/.test(rest) ? (left ? 3 : 1) : 0; return { t: id, r }; }
    return null;
  }
  // ofx (p15): the office is a whole place. Under Pixel Agents' work room and lounge, a wall with two doorways and three
  // more rooms in the same art: the meeting room (the call table), the lobby with the mailroom shelf and the
  // front door (a mat where people come and go), and the kitchen (coffee). Each room is a zone (areas[].k) with a quiet
  // label on the floor; walking into one offers its thing (officespace.js ZONES). The lobby grows wider with the tribe.
  const BOTTOM = [   // rows 12..23, columns 0..19: # wall, . void, w wood, f floor, t checker tile, s stone, c rug (the mat)
    '........ww.....tt...',
    '########ss#####tt###',
    '#ffffff#sssss#ttttt#',
    '#ffffff#sssss#ttttt#',
    '#ffffff#sssss#ttttt#',
    '#ffffffsssssstttttt#',
    '#ffffffsssssstttttt#',
    '#ffffffsssssstttttt#',
    '#ffffff#sssss#ttttt#',
    '#ffffff#sssss#ttttt#',
    '#ffffff#scccs#ttttt#',
    '#ffffff#scccs#ttttt#',
  ];
  const KIND = { '#': 'wall', '.': 'void', w: 'wood', f: 'floor', t: 'tile', s: 'stone', c: 'carpet' };
  function defaultLayout(n) {
    const R = REF; if (!R) return null;
    const top = 9, bottom = 20, cols = 20;
    let w = cols;
    let tiles = [];
    for (let y = top; y <= bottom; y++) for (let x = 0; x < cols; x++) tiles.push(TILE_OF[R.tiles[y * R.cols + x]] || 'floor');
    for (const row of BOTTOM) for (let x = 0; x < cols; x++) tiles.push(KIND[row[x]] || 'void');
    const h = tiles.length / w;
    let items = [];
    for (const f of R.furniture) { const p = parseType(f.type); if (p && f.row >= top) items.push({ t: p.t, x: f.col, y: f.row - top, r: p.r }); }
    // a whiteboard for "handed work in" (the task board), where the small painting was
    items = items.filter(i => !(i.t === 'SMALL_PAINTING' && i.x === 12)); items.push({ t: 'WHITEBOARD', x: 12, y: 0, r: 0 });
    items.push(
      // the meeting room: a table for calls, chairs on both sides, a painting and a clock
      { t: 'LARGE_PAINTING', x: 2, y: 13, r: 0 }, { t: 'CLOCK', x: 5, y: 13, r: 0 },
      { t: 'TABLE_FRONT', x: 2, y: 16, r: 0 },
      { t: 'WOODEN_CHAIR', x: 1, y: 16, r: 1 }, { t: 'WOODEN_CHAIR', x: 1, y: 18, r: 1 }, { t: 'WOODEN_CHAIR', x: 5, y: 16, r: 3 }, { t: 'WOODEN_CHAIR', x: 5, y: 18, r: 3 },
      { t: 'PLANT', x: 6, y: 14, r: 0 }, { t: 'LARGE_PLANT', x: 5, y: 21, r: 0 },
      // the lobby: the mailroom shelf, a bench to wait on, plants by the front door
      { t: 'DOUBLE_BOOKSHELF', x: 10, y: 13, r: 0 }, { t: 'SMALL_PAINTING', x: 12, y: 13, r: 0 },
      { t: 'WOODEN_BENCH', x: 12, y: 15, r: 0 }, { t: 'WOODEN_BENCH', x: 12, y: 16, r: 0 },
      { t: 'PLANT_2', x: 8, y: 20, r: 0 }, { t: 'PLANT', x: 12, y: 20, r: 0 },
      // the kitchen: coffee on a small table, two benches, a bin and plants
      { t: 'HANGING_PLANT', x: 14, y: 13, r: 0 }, { t: 'SMALL_PAINTING_2', x: 17, y: 13, r: 0 },
      { t: 'SMALL_TABLE', x: 15, y: 16, r: 0 }, { t: 'COFFEE', x: 16, y: 16, r: 0 },
      { t: 'WOODEN_BENCH', x: 15, y: 18, r: 0 }, { t: 'WOODEN_BENCH', x: 16, y: 18, r: 0 },
      { t: 'BIN', x: 18, y: 14, r: 0 }, { t: 'CACTUS', x: 14, y: 21, r: 0 }, { t: 'PLANT_2', x: 18, y: 21, r: 0 },
    );
    const areas = [
      { k: 'work', name: 'Work room', x: 1, y: 1, w: 9, h: 11 }, { k: 'lounge', name: 'Lounge', x: 11, y: 1, w: 8, h: 11 },
      { k: 'meet', name: 'Meeting room', x: 1, y: 14, w: 6, h: 10 }, { k: 'files', name: 'Mailroom', x: 10, y: 14, w: 3, h: 3 },
      { k: 'door', name: 'Front door', x: 9, y: 21, w: 3, h: 3 }, { k: 'kitchen', name: 'Kitchen', x: 14, y: 14, w: 5, h: 10 },
    ];
    // bigger tribes: widen the work room (and the lobby under it) by 4 columns per two extra desks (up to 40 columns)
    const extra = Math.max(0, Math.min(5, Math.ceil(((n | 0) - 6) / 2)));
    if (extra) {
      const at = 10, add = extra * 4, nt = [];
      for (let y = 0; y < h; y++) { const row = tiles.slice(y * w, y * w + w), f = y === 12 || y === 13 ? row[at] : row[at - 1]; nt.push(...row.slice(0, at), ...Array(add).fill(f), ...row.slice(at)); }
      tiles = nt; w += add;
      items.forEach(i => { if (i.x >= at) i.x += add; });
      areas.forEach(a => { if (a.x >= at) a.x += add; else if (a.x + a.w > at) a.w += add; });
      for (let k = 0; k < extra; k++) {
        const x = at + k * 4;
        items.push({ t: 'DESK', x, y: 3, r: 0 }, { t: 'PC', x: x + 1, y: 3, r: 0 }, { t: 'CUSHIONED_BENCH', x: x + 1, y: 5, r: 0 });
        items.push({ t: 'DESK', x, y: 8, r: 0 }, { t: 'PC', x: x + 1, y: 8, r: 0 }, { t: 'CUSHIONED_BENCH', x: x + 1, y: 10, r: 0 });
        items.push(k % 2 ? { t: 'HANGING_PLANT', x: x + 1, y: 0, r: 0 } : { t: 'DOUBLE_BOOKSHELF', x: x + 1, y: 0, r: 0 });
      }
    }
    return { v: 2, w, h, tiles, items, areas };
  }

  const api = {
    T, ready, cat, size, viewOf, floor, wall, carpet, furn, sheet, drawSheet, pet, drawPet, bubble, flint, cvOf, parseType, defaultLayout,
    dress, partFiles, lookKey, wardrobe: () => WARD,
    loaded: () => !!CAT,
    files: () => [...LOADED],
  };
  window.TribeOfficeArt = api;
})();
