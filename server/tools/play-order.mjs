// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-2208: THE HOSTED ARCHIVES IN THE ORDER A PLAYER MEETS THEIR FILES. The browser reads an archive in pieces of
// 2 MB; as shipped the files inside lie in the order of their names' hash, so the 8 MB the prison ship needs are
// spread over 58 pieces. The same files, byte for byte, are written in another order: what every start reads, the
// prison ship, Seyda Neen, the menus of character creation, Balmora, the other towns, the land between, the rest.
// Only each file's offset in the directory changes; names, sizes, hashes and the directory's own order stay.
//
//   node tools/play-order.mjs report <Data Files> [--pack BSA]             pieces a place needs, before and after
//   node tools/play-order.mjs build  <Data Files> <out> [--pack BSA]       writes <out>, then checks it
//   node tools/play-order.mjs check  <Data Files> <out> [--pack BSA]       every file in <out> against the original
//   ... --boot FILE    the files a real start read, one name a line (s1683 prints them; default play-order-boot.txt)
//
// <out>/playorder.json and <out>/Morrowind.<version>.bsa ...: the gateway's <data dir>/playorder (net/play-order.ts).
// <out>/pack/openmw-web-assets.json and .<version>.bsa: beside the pack the page is served today.
// The originals are only read. They stay where they are: the sim peer, the upload check and every page opened before
// the swap go on with them. The version is taken from the new file's own hash, so other bytes never share a name.
import { createHash } from 'node:crypto';
import { closeSync, existsSync, fstatSync, mkdirSync, openSync, readFileSync, readSync, renameSync, writeFileSync, writeSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const PIECE = 2 << 20;
const text = (b) => { const e = b.indexOf(0); return b.toString('latin1', 0, e < 0 ? b.length : e).toLowerCase(); };

export function readBsa(path) {
  const fd = openSync(path, 'r'), head = Buffer.alloc(12);
  readSync(fd, head, 0, 12, 0);
  if (head.readUInt32LE(0) !== 0x100) throw new Error(path + ': not a Morrowind archive');
  const dirsize = head.readUInt32LE(4), n = head.readUInt32LE(8), dir = Buffer.alloc(12 + dirsize + 8 * n);
  readSync(fd, dir, 0, dir.length, 0);
  const files = [];
  for (let i = 0; i < n; i++) {
    const name = text(dir.subarray(12 + 12 * n + dir.readUInt32LE(12 + 8 * n + 4 * i)));
    files.push({ i, name: name.replace(/\\/g, '/'), size: dir.readUInt32LE(12 + 8 * i), at: dir.readUInt32LE(16 + 8 * i) });
  }
  return { path, fd, dir, start: dir.length, files, by: new Map(files.map((f) => [f.name, f])) };
}

function* records(b) { for (let p = 0; p < b.length;) { const n = b.readUInt32LE(p + 4); yield [b.toString('latin1', p, p + 4), b.subarray(p + 16, p + 16 + n)]; p += 16 + n; } }
function* fields(r) { for (let p = 0; p < r.length;) { const n = r.readUInt32LE(p + 4); yield [r.toString('latin1', p, p + 4), r.subarray(p + 8, p + 8 + n)]; p += 8 + n; } }

// What each cell shows: files by cell ('x,y' or a room's name), and where its doors lead.
export function readCells(esms, has, nifBytes) {
  const drawn = new Map(), creature = new Set(), model = new Map(), gear = new Map(), body = new Map(), skin = new Map(), npc = new Map(), ltex = new Map(), land = new Map(), refs = new Map(), doors = new Map(), paged = new Set();
  const WITH_MODEL = new Set(['STAT', 'ACTI', 'DOOR', 'CONT', 'LIGH', 'MISC', 'WEAP', 'ALCH', 'APPA', 'BOOK', 'INGR', 'LOCK', 'PROB', 'REPA', 'CREA', 'CLOT', 'ARMO']);
  const push = (m, k, ...v) => { const a = m.get(k); if (a) a.push(...v); else m.set(k, v); };
  esms.forEach((b, plugin) => {
    for (const [t, r] of records(b)) {
      if (WITH_MODEL.has(t)) {
        let id, m; const parts = [];
        for (const [a, s] of fields(r)) {
          if (a === 'NAME' && id === undefined) id = text(s);
          else if (a === 'MODL' && m === undefined) m = text(s);
          else if (t === 'CLOT' || t === 'ARMO') { if (a === 'BNAM') parts.push([text(s), '']); else if (a === 'CNAM') parts.push(['', text(s)]); }
        }
        if (m) model.set(id, m);
        if (t === 'CREA') creature.add(id);
        if (t === 'STAT' || t === 'ACTI' || t === 'DOOR' || t === 'CONT') paged.add(id);
        if (t === 'CLOT' || t === 'ARMO') gear.set(id, parts);
      } else if (t === 'LEVC') {
        let id; const who = [];
        for (const [a, s] of fields(r)) { if (a === 'NAME') id = text(s); else if (a === 'CNAM') who.push(text(s)); }
        drawn.set(id, who);
      } else if (t === 'BODY') {
        let id, m, race = '', d;
        for (const [a, s] of fields(r)) { if (a === 'NAME') id = text(s); else if (a === 'MODL') m = text(s); else if (a === 'FNAM') race = text(s); else if (a === 'BYDT') d = s; }
        if (m) { body.set(id, m); if (d && d[0] > 1 && !(d[2] & 2) && d[3] === 0) push(skin, race + '|' + (d[2] & 1), m); }
      } else if (t === 'NPC_') {
        const n = { race: '', female: 0, own: [], inv: [] };
        let id;
        for (const [a, s] of fields(r)) {
          if (a === 'NAME') id = text(s); else if (a === 'RNAM') n.race = text(s); else if (a === 'BNAM' || a === 'KNAM') n.own.push(text(s));
          else if (a === 'FLAG') n.female = s.readUInt32LE(0) & 1; else if (a === 'NPCO') n.inv.push(text(s.subarray(4)));
        }
        npc.set(id, n);
      } else if (t === 'LTEX' && plugin === 0) {
        let i, x; for (const [a, s] of fields(r)) { if (a === 'INTV') i = s.readUInt32LE(0); else if (a === 'DATA') x = text(s); }
        ltex.set(i, x);
      } else if (t === 'LAND' && plugin === 0) {
        let c, v; for (const [a, s] of fields(r)) { if (a === 'INTV') c = s.readInt32LE(0) + ',' + s.readInt32LE(4); else if (a === 'VTEX') v = s; }
        if (v) { const ids = new Set(); for (let i = 0; i < 512; i += 2) ids.add(v.readUInt16LE(i)); land.set(c, [...ids].sort((x, y) => x - y)); }
      } else if (t === 'CELL') {
        let name = '', flags = 0, at = '', inRef = false; const rs = [], ds = [];
        for (const [a, s] of fields(r)) {
          if (a === 'FRMR') inRef = true;
          else if (a === 'NAME') { if (inRef) rs.push(text(s)); else name = text(s); }
          else if (a === 'DNAM' && inRef) ds.push(text(s));
          else if (a === 'DATA' && !inRef && s.length === 12) { flags = s.readUInt32LE(0); at = s.readInt32LE(4) + ',' + s.readInt32LE(8); }
        }
        const k = flags & 1 ? name : at;
        push(refs, k, ...rs); push(doors, k, ...ds);
      }
    }
  });
  const tex = (t) => {
    let p = t.toLowerCase().replace(/\\/g, '/').replace(/^data files\//, '');
    if (!p.startsWith('textures/')) p = 'textures/' + p;
    const dds = p.replace(/\.[^./]+$/, '.dds');
    return has(dds) ? dds : p;
  };
  const memo = new Map();
  const texturesOf = (m) => {
    if (!memo.has(m)) memo.set(m, has(m) ? [...new Set([...nifBytes(m).toString('latin1').matchAll(/[\x20-\x7e]{1,199}\.(?:dds|tga|bmp)/gi)].map((x) => tex(x[0])).filter(has))] : []);
    return memo.get(m);
  };
  const person = (n) => {
    const beast = /^(argonian|khajiit)$/.test(n.race);
    const out = beast ? ['base_animkna.nif', 'xbase_animkna.nif', 'xbase_animkna.kf'] : ['xbase_anim.nif', 'xbase_anim.kf', ...(n.female ? ['xbase_anim_female.nif', 'xbase_anim_female.kf'] : [])];
    for (const b of n.own) if (body.has(b)) out.push(body.get(b));
    for (const g of n.inv) {
      for (const [m, f] of gear.get(g) || []) { const b = n.female ? f || m : m || f; if (body.has(b)) out.push(body.get(b)); }
      if (!gear.has(g) && model.has(g)) out.push(model.get(g));
    }
    return out.concat(skin.get(n.race + '|' + n.female) || []);
  };
  // An animated body is read as x<name>.nif with x<name>.kf where they exist (mwrender/animation, correctActorModelPath).
  const beast = (m) => { const x = m.replace(/([^\\/]*)\.nif$/, 'x$1'); return [m, x + '.nif', x + '.kf']; };
  const modelsOf = (id) => (npc.has(id) ? person(npc.get(id)) : creature.has(id) && model.has(id) ? beast(model.get(id)) : model.has(id) ? [model.get(id)] : []);
  const everyone = (id, seen = new Set()) => { if (seen.has(id)) return []; seen.add(id); return drawn.has(id) ? drawn.get(id).flatMap((w) => everyone(w, seen)) : modelsOf(id); };
  const files = new Map(), far = new Map(), perhaps = new Map(); // far: what is drawn of a cell past the nearest nine; perhaps: the creatures its lists may draw
  for (const [k, rs] of refs) {
    const out = new Set(), off = new Set(), may = new Set(), add = (p, o = out) => { if (has(p)) o.add(p); };
    for (const x of land.get(k) || []) if (x && ltex.has(x - 1)) { add(tex(ltex.get(x - 1))); add(tex(ltex.get(x - 1)), off); }
    for (const id of rs) for (const m of drawn.has(id) ? everyone(id) : modelsOf(id)) {
      const p = 'meshes/' + m.replace(/\\/g, '/'); for (const t of [p, ...texturesOf(p)]) { add(t, drawn.has(id) ? may : out); if (paged.has(id)) add(t, off); }
    }
    files.set(k, [...out]); far.set(k, [...off]); perhaps.set(k, [...may]);
  }
  return { files, far, perhaps, doors, texturesOf };
}

/** What every start reads and no cell names: the menus, the sky, the water, the weather, the body's skeleton. By rule, so
 *  a file nobody has recorded yet is in it too; the recording (--boot) adds what the rules miss. Held against the 77 pieces a
 *  real new game read (Jenkins #245, the page's old list): each holds a file of this rule or of the ship, and what the rule
 *  first named outside them (the plain base_anim, the skies of bad weather) is in SOON_RULE or out (playorder.test.ts). */
export const BOOT_RULE = new RegExp('^(' + [
  'textures/(menu_|scroll|compass|door_icon|target|cursor|tx_cursor|tx_menubook|tx_sun|tx_sky_(?!overcast|stormy|rainy)|tx_stars|tx_masser|tx_secunda|tx_rain|tx_snow|player_hit|bm_player_hit|water/|bm_water|vfx_)[^/]*(/[^/]*)?\\.(dds|tga|bmp)$',
  'meshes/(sky_|raindrop|snow|ashcloud|blightcloud|blizzard|marker_|editormarker)[^/]*\\.nif$',
  'meshes/(xbase_anim(_female|\\.1st|_female\\.1st)?|base_anim_female(\\.1st)?)\\.(nif|kf)$',
  'icons/k/[^/]*\\.(dds|tga)$',
].join('|') + ')');
/** The menus of character creation: every head, hair and body a player can try, the class and birthsign pictures. */
export const CREATION_RULE = /^(meshes\/(x?base_animkna\.(nif|kf)|b\/b_[nv]_[^/]*\.nif)|textures\/(levelup|birthsigns)\/[^/]*\.dds)$/;
/** What no cell names and a new player meets in the first hour: bad weather, the moons, spell effects, item pictures. */
export const SOON_RULE = /^(textures\/(tx_(bm_)?sky_|tx_mooncircle)[^/]*\.dds|meshes\/e\/[^/]*\.nif|icons\/.*\.(dds|tga))$/;
export const SHIP = 'imperial prison ship', ROOM = 'unknown shipwreck, cabin'; // the second: mwmp/bootroom.hpp kBootRoom

// The towns a player travels between, nearest use first: Seyda Neen, then the strider and boat network.
const TOWNS = [[-2, -9], [-3, -2], [3, -9], [-2, 6], [0, -7], [6, -7], [-2, 2], [-11, 11], [-3, 12], [-8, 16], [13, -8], [1, -13], [17, 4], [14, -13], [15, 5], [11, 14], [7, 22]];
const FAR = 4; // cells drawn round the player on the high tier (viewing distance 16384, finding 661)
export const around = (x, y, r) => { const o = []; for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) o.push((x + i) + ',' + (y + j)); return o; };

/** Every name once, in play order: the start, the waiting room of a returning player, the prison ship; Seyda Neen with its
 *  rooms and the view from it; creation; Balmora and the other towns the same way; then the land between, walking outwards from
 *  Seyda Neen, each cell with its rooms; then rooms no door on the way led to and the creatures a cell may draw; last what no cell holds, by name. */
export function playOrder({ files, far, perhaps, doors, texturesOf }, allNames, boot = []) {
  const names = [...allNames].sort(), known = new Set(names), order = new Set(), done = new Set();
  const place = (k) => { if (done.has(k) || !files.has(k)) return; done.add(k); for (const p of files.get(k)) order.add(p); };
  const rooms = (k) => { for (const d of doors.get(k) || []) if (files.has(d) && !done.has(d)) { place(d); rooms(d); } };
  const withTextures = (p) => { if (!known.has(p)) return; order.add(p); for (const t of texturesOf(p)) order.add(t); };
  for (const p of names) if (BOOT_RULE.test(p)) withTextures(p);
  boot.forEach(withTextures);
  place(ROOM);
  place(SHIP);
  TOWNS.forEach(([x, y], i) => {
    const near = around(x, y, 1);
    near.forEach(place); near.forEach(rooms);
    for (const k of around(x, y, FAR)) for (const p of far.get(k) || []) order.add(p);
    if (i === 0) for (const p of names) if (CREATION_RULE.test(p) || SOON_RULE.test(p)) withTextures(p);
    for (const k of near) for (const p of perhaps.get(k) || []) order.add(p);
  });
  const left = [...files.keys()].filter((k) => /^-?\d+,-?\d+$/.test(k)).map((k) => k.split(',').map(Number)), home = TOWNS[0];
  const apart = (a, b) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));
  for (let cur = home; left.length;) {
    let best = 0;
    for (let i = 1; i < left.length; i++) {
      const d = apart(left[i], cur) - apart(left[best], cur) || apart(left[i], home) - apart(left[best], home) || left[i][0] - left[best][0] || left[i][1] - left[best][1];
      if (d < 0) best = i;
    }
    [cur] = left.splice(best, 1);
    place(cur.join(',')); rooms(cur.join(','));
  }
  for (const k of [...files.keys()].sort()) { place(k); for (const p of perhaps.get(k) || []) order.add(p); }
  for (const p of names) order.add(p);
  return [...order];
}

/** The pieces of one archive that hold any of `names` (as this archive's own files), and its directory. */
export function piecesOf(bsa, names) {
  const s = new Set([...Array(Math.ceil(bsa.start / PIECE)).keys()]);
  for (const p of names) {
    const f = bsa.by.get(p);
    if (f && f.size) for (let q = Math.floor((bsa.start + f.at) / PIECE); q <= Math.floor((bsa.start + f.at + f.size - 1) / PIECE); q++) s.add(q);
  }
  return [...s].sort((a, b) => a - b);
}

/** The ten letters in a re-ordered file's name, from its hash: other bytes, another name, so another address and another
 *  place in the player's browser. The gateway, the page and dropOld in play/streamfs.js look for exactly ten. */
export const versionOf = (sha256) => (BigInt('0x' + sha256.slice(0, 16)) % 36n ** 10n).toString(36).padStart(10, '0');

function sha(fd) {
  const h = createHash('sha256'), b = Buffer.allocUnsafe(8 << 20);
  for (let at = 0, n; (n = readSync(fd, b, 0, b.length, at)); at += n) h.update(b.subarray(0, n));
  return h.digest('hex');
}
export const dirHash = (bsa) => createHash('sha256').update(bsa.dir).digest('hex').slice(0, 16);

/** Writes `bsa` with its files in `order` to `out`. A file another archive overrides is never read: it goes to the end. */
export function writeBsa(bsa, order, out, wins = () => true) {
  const dir = Buffer.from(bsa.dir), last = (p) => (wins(p) ? 0 : 1);
  const todo = order.filter((p) => bsa.by.has(p)).sort((p, q) => last(p) - last(q)).map((p) => bsa.by.get(p));
  if (todo.length !== bsa.files.length || new Set(todo).size !== todo.length) throw new Error('the order does not hold every file once');
  const fd = openSync(out, 'w');
  try {
    let at = 0;
    for (const f of todo) {
      const b = Buffer.allocUnsafe(f.size);
      if (f.size && readSync(bsa.fd, b, 0, f.size, bsa.start + f.at) !== f.size) throw new Error('short read: ' + f.name);
      writeSync(fd, b, 0, f.size, bsa.start + at);
      dir.writeUInt32LE(at, 16 + 8 * f.i); at += f.size;
    }
    writeSync(fd, dir, 0, dir.length, 0);
  } finally { closeSync(fd); }
}

/** THE PROOF THAT NOTHING INSIDE CHANGED. Throws unless `copy` has the same directory as `bsa` but for the offsets, no two of
 *  its files share a byte, every byte after the directory belongs to a file, and each file's bytes are the original's. */
export function sameFiles(bsa, copy) {
  const n = bsa.files.length;
  if (copy.dir.length !== bsa.dir.length) throw new Error('another directory');
  for (let i = 0; i < bsa.dir.length; i += 4) {
    const offset = i >= 16 && i < 12 + 8 * n && (i - 16) % 8 === 0;
    if (!offset && bsa.dir.compare(copy.dir, i, Math.min(i + 4, bsa.dir.length), i, Math.min(i + 4, bsa.dir.length))) throw new Error('the directory differs at byte ' + i);
  }
  let at = 0;
  for (const g of [...copy.files].sort((a, b) => a.at - b.at || a.size - b.size)) { if (g.at !== at) throw new Error('a gap or an overlap at ' + g.name); at += g.size; }
  if (copy.start + at !== fstatSync(copy.fd).size) throw new Error('the file is longer or shorter than its files');
  for (let i = 0; i < n; i++) {
    const f = bsa.files[i], g = copy.files[i], a = Buffer.alloc(f.size), b = Buffer.alloc(f.size);
    if (readSync(bsa.fd, a, 0, f.size, bsa.start + f.at) !== f.size || readSync(copy.fd, b, 0, f.size, copy.start + g.at) !== f.size || !a.equals(b)) throw new Error('not the same file: ' + f.name);
  }
  return n;
}

/** The archives of a Data Files folder (and our pack, which wins over them), what each cell shows, and the order. */
export function load(data, pack, boot = []) {
  const names = ['Morrowind', 'Tribunal', 'Bloodmoon'].filter((n) => existsSync(join(data, n + '.bsa')));
  if (!names.length) throw new Error(data + ': no archive here');
  const bsas = names.map((n) => join(data, n + '.bsa')).concat(pack || []).map(readBsa), owner = new Map(); // the last archive with a name wins
  bsas.forEach((b) => b.files.forEach((f) => owner.set(f.name, [b, f])));
  const nif = (p) => { const [b, f] = owner.get(p), x = Buffer.allocUnsafe(f.size); readSync(b.fd, x, 0, f.size, b.start + f.at); return x; };
  const world = readCells(names.map((n) => readFileSync(join(data, n + '.esm'))), (p) => owner.has(p), nif);
  return { bsas, owner, world, boot, order: playOrder(world, owner.keys(), boot) };
}

/** What the page fetches before the engine starts: `n` for a new character, `r` for one who returns (their waiting room). */
export function bootNames({ world, owner, boot }) {
  const start = [...owner.keys()].filter((p) => BOOT_RULE.test(p)).concat(boot.filter((p) => owner.has(p)));
  const all = [...new Set(start.flatMap((p) => [p, ...world.texturesOf(p)]))];
  return { n: all.concat(world.files.get(SHIP) || []), r: all.concat(world.files.get(ROOM) || []) };
}

/** <out> as the gateway and the page read it. The files of an earlier build stay: pages opened with them still read them. */
export function build(data, out, pack, boot) {
  const w = load(data, pack, boot), list = bootNames(w), files = {};
  let packed;
  for (const b of w.bsas) {
    const ours = b.path === pack, dir = ours ? join(out, 'pack') : out, name = basename(b.path), stem = name.replace(/\.bsa$/i, '');
    mkdirSync(dir, { recursive: true });
    const part = join(dir, name + '.part');
    writeBsa(b, w.order, part, (p) => w.owner.get(p)[0] === b);
    const copy = readBsa(part), n = sameFiles(b, copy), sha256 = sha(copy.fd), file = `${stem}.${versionOf(sha256)}.bsa`;
    const wins = (ps) => ps.filter((p) => w.owner.get(p)[0] === b);
    const e = { file, size: fstatSync(copy.fd).size, sha256, files: n, from: { size: fstatSync(b.fd).size, dir: dirHash(b), sha256: sha(b.fd) }, dir: dirHash(copy), b: { n: piecesOf(copy, wins(list.n)), r: piecesOf(copy, wins(list.r)) } };
    closeSync(copy.fd);
    renameSync(part, join(dir, file));
    if (ours) packed = e; else files[name] = e;
  }
  const put = (p, o) => { writeFileSync(p + '.part', JSON.stringify(o, null, 1) + '\n'); renameSync(p + '.part', p); };
  if (packed) put(join(out, 'pack', basename(pack).replace(/\.bsa$/i, '.json')), packed);
  put(join(out, 'playorder.json'), { v: 1, files }); // last: with it the gateway hands the new files out
  return { ...w, files, packed };
}

/** Reads everything back, as `build` wrote it or as it arrived on another machine. */
export function check(data, out, pack) {
  const list = JSON.parse(readFileSync(join(out, 'playorder.json'), 'utf8')).files, all = Object.entries(list).map(([n, e]) => [join(data, n), join(out, e.file), e]);
  if (pack) { const e = JSON.parse(readFileSync(join(out, 'pack', basename(pack).replace(/\.bsa$/i, '.json')), 'utf8')); all.push([pack, join(out, 'pack', e.file), e]); }
  return all.map(([from, to, e]) => {
    const a = readBsa(from), b = readBsa(to);
    try {
      const n = sameFiles(a, b);
      if (sha(a.fd) !== e.from.sha256) throw new Error('made from another file');
      if (sha(b.fd) !== e.sha256 || !to.endsWith(`.${versionOf(e.sha256)}.bsa`)) throw new Error('not the file the list names');
      return [basename(to), n];
    } catch (err) { throw new Error(`${to}: ${err.message}`); } finally { closeSync(a.fd); closeSync(b.fd); }
  });
}

/** What a player sees standing in cell x,y: the nine cells round it and the far view. */
export function grid(world, x, y) {
  const s = new Set();
  for (const k of around(x, y, 1)) for (const p of world.files.get(k) || []) s.add(p);
  for (const k of around(x, y, FAR)) for (const p of world.far.get(k) || []) s.add(p);
  return s;
}

function report({ bsas, owner, world, order, boot }) {
  const now = new Map([...owner].map(([p, [b, f]]) => [p, [bsas.indexOf(b), b.start + f.at, f.size]])), then = new Map(), end = bsas.map((b) => b.start);
  for (const p of order) { const [b, f] = owner.get(p), a = bsas.indexOf(b); then.set(p, [a, end[a], f.size]); end[a] += f.size; }
  const pieces = (at, fs) => { const s = new Set(); for (const p of fs) { const [a, o, z] = at.get(p); for (let q = Math.floor(o / PIECE); q <= Math.floor((o + Math.max(z, 1) - 1) / PIECE); q++) s.add(a + ':' + q); } return s.size; };
  const start = bootNames({ world, owner, boot }), sn = grid(world, -2, -9), creation = [...owner.keys()].filter((p) => CREATION_RULE.test(p));
  const rows = [['a new character\'s start and the ship', start.n], ['a returning start', start.r], ['Seyda Neen', sn], ['creation', creation], ['start, ship, Seyda Neen, creation', [...start.n, ...sn, ...creation]],
    ['Balmora', grid(world, -3, -2)], ['Vivec', grid(world, 3, -9)], ['Sadrith Mora', grid(world, 17, 4)], ['everything up to Balmora', [...start.n, ...sn, ...creation, ...grid(world, -3, -2)]]];
  for (const [n, fs] of rows) {
    const s = new Set(fs), mb = [...s].reduce((t, p) => t + owner.get(p)[1].size, 0) / 1e6;
    console.log(`${n}: ${s.size} files, ${mb.toFixed(1)} MB; pieces of 2 MB ${pieces(now, s)} -> ${pieces(then, s)}`);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2), opt = (n) => { const i = args.indexOf(n); return i < 0 ? undefined : args.splice(i, 2)[1]; };
  const pack = opt('--pack'), list = opt('--boot') ?? join(dirname(fileURLToPath(import.meta.url)), 'play-order-boot.txt');
  const boot = existsSync(list) ? readFileSync(list, 'utf8').split('\n').map((l) => l.trim().toLowerCase().replace(/\\/g, '/')).filter((l) => l && !l.startsWith('#')) : [];
  const [what, data, out] = args;
  if (what === 'report' && data) report(load(data, pack, boot));
  else if (what === 'build' && out) {
    const w = build(data, out, pack, boot);
    report(w);
    for (const e of [...Object.values(w.files), w.packed].filter(Boolean)) console.log(`${e.file}: ${e.files} files, every one the same; before the start: ${e.b.n.length} pieces for a new character, ${e.b.r.length} for one who returns`);
  } else if (what === 'check' && out) for (const [f, n] of check(data, out, pack)) console.log(`${f}: ${n} files, every one the same`);
  else { console.error('usage: play-order.mjs report|build|check <Data Files> [<out>] [--pack BSA] [--boot FILE]'); process.exit(2); }
}
