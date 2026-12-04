// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1070: which retail textures ship block-compressed without mipmaps, and which of them the
// engine gives a mip chain at load (Resource::buildsMissingMips, components/resource/s3tcdecode.cpp,
// gtest apps/components_tests/resource/tests3tcdecode.cpp; called by ImageManager on the web).
// The plan test reads the DDS headers of the three retail BSAs (read only, nothing kept) and skips
// without play/mwdata. The research note counted "~137 world textures (armour, clothing,
// weapons)"; the headers say otherwise: 271 single-level DXT files, of which 240 are GUI -- 97 menu
// textures in textures/, 142 INVENTORY ICONS under icons/ (the armour, clothing and weapon names
// the note took for world textures) and one bookart map -- and 31 are world textures, five of them
// the Bloodmoon bear armour (a_bear_*).

import test from 'node:test';
import assert from 'node:assert/strict';
import { srcMatch } from './srcassert';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
// @ts-expect-error plain ESM tool, no types
import { openArchives } from '../tools/mesh-cost.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const MWDATA = process.env['OMW_MWDATA'] ?? join(ROOT, 'play/mwdata');

/** Resource::buildsMissingMips, for a BSA name (backslashes). Keep in step with s3tcdecode.cpp. */
function buildsMissingMips(bsaName: string): boolean {
  const path = bsaName.toLowerCase().replace(/\\/g, '/');
  if (!path.startsWith('textures/')) return false;
  const name = path.slice(path.lastIndexOf('/') + 1);
  if (path.indexOf('/', 'textures/'.length) < 0) {
    if (name.startsWith('menu_') || name.startsWith('tx_menu')) return false;
    if (name === 'target.dds' || name === 'tx_scroll_bar.dds') return false;
  }
  return true;
}

// The 31 retail world textures the engine gives a chain (2026-12-01).
const WORLD = [
  'a_bear_boot1', 'a_bear_forearm', 'a_bear_gauntlet', 'a_bear_helm', 'a_bear_pauldron', 'amel_summon_glow',
  'amel_summon_spark', 'bm_player_hit_01', 'tx_alpha_01', 'tx_blade00', 'tx_bm_holly_03', 'tx_bm_lightbeam',
  'tx_bm_snowflakes_01', 'tx_fireash00', 'tx_firealpha10', 'tx_fireglow', 'tx_masser_new', 'tx_mh_door_burnt',
  'tx_mooncircle_new', 'tx_raindrop_01', 'tx_secunda_new', 'tx_sewer_trim_03', 'tx_sewer_wall_01', 'tx_sewer_wall_02',
  'tx_smokealpha00a', 'tx_w_nordic_claymore_edge', 'tx_w_nordic_claymore_edge01', 'tx_waterfall_01', 'tx_waterfall_02',
  'tx_wax_tan_01', 'vfx_restore_glow02',
].map((n) => `textures\\${n}.dds`);

test('the rule (mirror of Resource::buildsMissingMips): world textures under textures/, never the GUI\'s', () => {
  for (const p of ['textures\\a_bear_helm.dds', 'Textures\\TX_Sewer_Wall_01.DDS', 'textures\\nvwater\\menu_lookalike.dds']) assert.ok(buildsMissingMips(p), p);
  for (const p of ['textures\\menu_head_block_top.dds', 'textures\\tx_menubook.dds', 'textures\\target.dds', 'textures\\tx_scroll_bar.dds',
    'icons\\a\\tx_bear_helmet.dds', 'bookart\\magicstonemap4.dds', 'splash\\splash_bonelord.tga']) assert.ok(!buildsMissingMips(p), p);
});

test('the engine and the page are wired: [General] build missing mipmaps defaults on, the engine reads it, ?mipgen= sets it',
  { skip: !existsSync(join(ROOT, 'openmw/files/settings-default.cfg')) && 'no openmw/ beside server/' }, () => {
    const cfg = readFileSync(join(ROOT, 'openmw/files/settings-default.cfg'), 'utf8');
    const general = cfg.slice(cfg.indexOf('[General]'), cfg.indexOf('[', cfg.indexOf('[General]') + 1));
    srcMatch(general, /^build missing mipmaps = true$/m);
    srcMatch(readFileSync(join(ROOT, 'openmw/components/settings/categories/general.hpp'), 'utf8'), /"General", "build missing mipmaps"/);
    srcMatch(readFileSync(join(ROOT, 'openmw/apps/openmw/engine.cpp'), 'utf8'), /ImageManager::setBuildMissingMips\(\s*Settings::general\(\)\.mBuildMissingMipmaps/);
    const im = readFileSync(join(ROOT, 'openmw/components/resource/imagemanager.cpp'), 'utf8');
    srcMatch(im, /decodeForMips\(\*image, path\.value\(\)\)/);
    srcMatch(im, /s\.mipsBuilt = \$3;/);
    srcMatch(readFileSync(join(ROOT, 'play/streamfs.js'), 'utf8'), /\['General', 'build missing mipmaps'/);
  });

test('retail plan: 271 single-level DXT textures; the engine builds mips for the 31 world ones, the other 240 are GUI',
  { skip: !existsSync(join(MWDATA, 'Morrowind.bsa')) && 'no retail data (play/mwdata)' }, () => {
    const vfs = openArchives(['Morrowind.bsa', 'Tribunal.bsa', 'Bloodmoon.bsa'].map((n) => join(MWDATA, n)).filter(existsSync));
    try {
      const single: { name: string; four: string; w: number; h: number }[] = [];
      let dds = 0;
      for (const name of [...vfs.files.keys()].sort() as string[]) {
        if (!name.endsWith('.dds')) continue;
        const h: Buffer = vfs.read(name, 128);
        if (h.length < 128 || h.toString('latin1', 0, 4) !== 'DDS ') continue;
        dds++;
        const flags = h.readUInt32LE(8), mips = h.readUInt32LE(28), pf = h.readUInt32LE(80);
        if (!(pf & 4)) continue; // uncompressed: the renderer already builds its chain
        if ((flags & 0x20000) && mips > 1) continue;
        single.push({ name, four: h.toString('latin1', 84, 88), w: h.readUInt32LE(16), h: h.readUInt32LE(12) });
      }
      assert.ok(dds > 6000, `${dds} DDS files`);
      assert.equal(single.length, 271);
      const built = single.filter((t) => buildsMissingMips(t.name));
      assert.deepEqual(built.map((t) => t.name).sort(), [...WORLD].sort());
      assert.ok(built.every((t) => t.four === 'DXT1' || t.four === 'DXT3'));
      assert.equal(built.reduce((a, t) => a + t.w * t.h, 0), 851456); // the texels the gtest times
      const gui = single.filter((t) => !buildsMissingMips(t.name));
      const kind = (n: string) => (n.startsWith('icons\\') ? 'icons' : n.startsWith('bookart\\') ? 'bookart' : 'menu');
      const counts: Record<string, number> = {};
      for (const t of gui) counts[kind(t.name)] = (counts[kind(t.name)] ?? 0) + 1;
      assert.deepEqual(counts, { menu: 97, icons: 142, bookart: 1 });
      for (const t of gui.filter((x) => kind(x.name) === 'menu'))
        srcMatch(t.name, /^textures\\(menu_|tx_menu|target\.dds$|tx_scroll_bar\.dds$)/, t.name);
    } finally { vfs.close(); }
  });
