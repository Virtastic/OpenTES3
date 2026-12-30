// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 662: the race menu opens on the Seyda Neen dock, and each race, sex, head and hair the
// player tries is a model and textures the game had not read: 0.4-2 s frozen per click on a cold
// piece of the archive (live 2026-12-10..22, new characters at -2,-9: Morrowind.bsa@16, @18 and
// @20MB, the Argonian and Khajiit skeleton, 4-6 sessions, up to 5.6 s for one player; @204MB, Breton
// and Argonian bodies, 6; @232MB, Redguard and Wood Elf skins). A new character's boot set was recorded with
// one race. The page now fetches the menus' files in the background during the ship.
// Runs the page's own list through the real play/streamfs.js on a small archive.

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { bsa, game, skip } from './streamfsgame';

const PLAY = join(process.cwd(), '..', 'play');
/** StreamFS with these archives, their directories in the page's memory as after a boot. */
async function streamfs(files: Record<string, Uint8Array>) {
  const { SF } = game(files);
  await SF.preload(Object.keys(files).map((f) => ({ path: '/mwdata/' + f })));
  return SF;
}

const B = new Uint8Array(8);
const WANTED = ['meshes/base_animkna.nif', 'meshes/xbase_animkna.nif', 'meshes/xbase_animkna.kf', 'meshes/b/b_n_argonian_f_head_01.nif',
  'meshes/b/b_n_wood elf_m_hair_03.nif', 'textures/levelup/knight.dds', 'textures/birthsigns/tx_birth_mage.dds', 'icons/s/tx_s_rst_fire.dds', 'bookart/efoulkefirmament_warrior.dds'];
const NOT = ['meshes/base_anim.nif', 'meshes/base_animkna.1st.nif', 'meshes/x/ex_de_oar.nif', 'textures/tx_vine_01.dds', 'meshes/b/b_v_dark elf_m_head_01.nif', 'icons/s/b_tx_s_rst_fire.dds', 'bookart/boethiah_256.dds'];

test('finding 662: a new character\'s menus are fetched ahead: every race\'s body, the beast skeleton, the class and birthsign pictures', { skip }, async () => {
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const list = /var newGameMenus = function\(\)\{ (StreamFS\.prefetchPaths\(StreamFS\.packed\([^\n]*\)(?:, undefined, false, 'menus')?\)); \};/.exec(page);
  assert.ok(list, 'the page names them for a new character, and at the title menu without a save (finding 1348)');
  assert.equal(page.match(/newGameMenus\(\)/g)!.length, 2);
  assert.match(page, /if \(window\.__omwNewGame\) newGameMenus\(\)/);
  assert.match(page, /if \(!played\) newGameMenus\(\)/);
  assert.ok(page.indexOf(list[1]!) < page.indexOf('/^\\/mwdata\\/music\\/explore\\//i'), 'before the music and the splash screens');
  const SF = await streamfs({ 'Morrowind.bsa': bsa(Object.fromEntries([...WANTED, ...NOT].map((f) => [f, B]))) });
  const named: string[] = [];
  let args: unknown[] = [];
  new Function('StreamFS', `${list[1]}`)({ packed: SF.packed, prefetchPaths: (...a: any[]) => { args = a; named.push(...a[0]); } });
  assert.deepEqual(named.sort(), [...WANTED].sort());
  assert.equal(args[1], undefined, 'with the textures their models name');
});

test('finding 662: packed() lists what the archives hold, each name once, and nothing without archives', { skip }, async () => {
  const SF = await streamfs({ 'Morrowind.bsa': bsa({ 'meshes/a.nif': B, 'meshes/b.nif': B }), 'Bloodmoon.bsa': bsa({ 'meshes/a.nif': B, 'meshes/c.nif': B }) });
  assert.deepEqual([...SF.packed(/^meshes\/[ac]\.nif$/)].sort(), ['meshes/a.nif', 'meshes/c.nif']);
  assert.equal((await streamfs({ 'readme.txt': B })).packed(/./).length, 0);
});

// Finding 2910 (OT3-3828): THE GAME STOOD FOR 7.6 s IN THE CENSUS OFFICE (live 2026-12-25) in three pictures nobody had named: not the
// birthsign menu's, which are fetched, but those of the book The Firmament, which lies there to be read before the sign is chosen.
const ROOT = join(process.cwd(), '..'), DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const noData = skip || (existsSync(join(DATA, 'Morrowind.esm')) && existsSync(join(DATA, 'Morrowind.bsa')) ? false : 'no retail data here');

test('finding 2910: every picture character creation can show is in that list: signs, classes, and the books that lie on the way', { skip: noData }, async () => {
  const { readRecords, zstr, sub } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'esm-reader.mjs')).href);
  const { readBsa } = await import(pathToFileURL(join(ROOT, 'server', 'tools', 'play-order.mjs')).href);
  const packed: string[] = readBsa(join(DATA, 'Morrowind.bsa')).files.map((f: { name: string }) => f.name), have = new Set(packed);
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8'), list = /var newGameMenus = function\(\)\{ (StreamFS\.prefetchPaths\(StreamFS\.packed\([^\n]*\)(?:, undefined, false, 'menus')?\)); \};/.exec(page)!;
  const named = new Set<string>();
  new Function('StreamFS', list[1]!)({ packed: (re: RegExp) => packed.filter((n) => re.test(n)), prefetchPaths: (a: string[]) => a.forEach((n) => named.add(n)) });
  const dds = (p: string) => p.toLowerCase().replace(/\\/g, '/').replace(/\.[^./]+$/, '.dds');
  const wanted = new Set<string>(), books = new Map<string, string[]>(), lie = new Set<string>();
  for (const r of readRecords(join(DATA, 'Morrowind.esm'))) {
    if (r.type === 'BSGN') wanted.add('textures/' + dds(zstr(sub(r, 'TNAM'))));
    else if (r.type === 'CLAS') wanted.add(`textures/levelup/${zstr(sub(r, 'NAME')).toLowerCase()}.dds`);
    else if (r.type === 'BOOK') { const t = sub(r, 'TEXT'); books.set(zstr(sub(r, 'NAME')).toLowerCase(), t ? [...zstr(t).matchAll(/<img[^>]*src="([^"]+)"/gi)].map((m) => 'bookart/' + dds(m[1]!)) : []); }
    else if (r.type === 'CELL' && /^(imperial prison ship|seyda neen, census and excise)/i.test(zstr(sub(r, 'NAME')))) for (const [k, v] of r.subs) if (k === 'NAME') lie.add(zstr(v).toLowerCase());
  }
  for (const id of lie) for (const p of books.get(id) ?? []) wanted.add(p);
  const packs = [...wanted].filter((p) => have.has(p)); // a class nobody can play has no picture
  assert.ok(packs.filter((p) => p.includes('birthsigns/')).length === 13 && packs.filter((p) => p.includes('levelup/')).length >= 21 && packs.some((p) => p.includes('bookart/')), packs.join(' ').slice(0, 600));
  assert.deepEqual(packs.filter((p) => !named.has(p)), []);
});

test('finding 2910: the pictures of all other books come in idle time, for every start, before the creatures\' voices', { skip }, async () => {
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const at = page.search(/Module\.__omwPrefetch\(StreamFS\.packed\(\/\^bookart\\\/\/\)\.join\(String\.fromCharCode\(10\)\), 9\)/);
  assert.ok(at > 0, 'named, mode 9: one file at a time, behind the scene; not on a Save-Data line, nor where nothing is kept');
  assert.ok(at > page.indexOf('if (window.__omwNewGame) newGameMenus()') && at < page.indexOf("sound\\/cr\\/(?!_old"), 'after the menus, before the voices');
});
