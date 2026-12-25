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
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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
  'meshes/b/b_n_wood elf_m_hair_03.nif', 'textures/levelup/knight.dds', 'textures/birthsigns/tx_birth_mage.dds', 'icons/s/tx_s_rst_fire.dds'];
const NOT = ['meshes/base_anim.nif', 'meshes/base_animkna.1st.nif', 'meshes/x/ex_de_oar.nif', 'textures/tx_vine_01.dds', 'meshes/b/b_v_dark elf_m_head_01.nif', 'icons/s/b_tx_s_rst_fire.dds'];

test('finding 662: a new character\'s menus are fetched ahead: every race\'s body, the beast skeleton, the class and birthsign pictures', { skip }, async () => {
  const page = readFileSync(join(PLAY, 'index.html'), 'utf8');
  const list = /var newGameMenus = function\(\)\{ (StreamFS\.prefetchPaths\(StreamFS\.packed\([^\n]*\)\)); \};/.exec(page);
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
