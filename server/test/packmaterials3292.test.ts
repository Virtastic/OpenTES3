// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3292: the asset pack puts several textures on one sheet with a name of its own. materials.yaml knew none of them, so relief,
// shine and wetness were guessed: Dark Elf furniture as cloth ("fur"), ash trees as ground ("ash"), bottles without their glass.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const YAML = join(import.meta.dirname, '..', '..', 'openmw', 'files', 'data', 'materials', 'materials.yaml');
const PACK = join(import.meta.dirname, '..', '..', 'play', 'moddata', 'openmw-web-assets.bsa');
const opts = existsSync(YAML) ? {} : { skip: 'openmw/ is not part of the server image' };

/** The first rule that takes a texture's name, as Resource::Materials does (lower case, * = any run). */
function classOf(name: string): string | undefined {
  const y = readFileSync(YAML, 'utf8');
  for (const m of y.matchAll(/^ {2}- \{class: ([\w-]+), match: \[([\s\S]*?)\]\}/gm))
    for (const g of m[2]!.matchAll(/"([^"]+)"/g))
      if (new RegExp(`^${g[1]!.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(name)) return m[1];
  return undefined;
}

// The 62 sheets of the pack of December 2026.
const SHEETS: Record<string, string> = {
  none: 'atlad_a_helm_bearclaw atlad_black_anther atlad_kelp atlad_marshmerrow atlad_siltstrider atlad_siltstrider_d atlad_skeleton atlad_stoneflower atlad_willow_flower tx_bc_mushroom_atlas',
  wood: 'atlad_ashtree atlad_bm_cavedoor atlad_colony_roof atlad_colony_wood atlad_shack atlad_ship_hull atlad_wood_docks atlas_de_furniture atlas_doors_01 atlas_woodpoles',
  stone: 'atlad_colony_rock tx_imperial_atlas1 tx_imperial_atlas2 tx_nord_atlas',
  plaster: 'atlad_stat_saints atlas_velothi_01 atlas_velothi_02 tx_hlaalu_atlas tx_nordcommon_atlas tx_redoran_atlas tx_redwall_atlas',
  fibre: 'atlas_furn_basket',
  'glass-dark': 'atlad_bottle_bl atlad_bottle_br atlad_bottle_gr',
  leather: 'atlad_a_boots_apostle',
  steel: 'atlad_a_eleidon atlad_a_helm_red_watch atlad_molagbal atlad_w_umbra',
  'arch-metal': 'atlad_silverware',
  default: 'atlad_6th atlad_6th01 atlad_a_cuirass_ebon atlad_barnacle atlad_coins atlad_dae_molag atlad_dae_molag01 atlad_dae_sheo atlad_dae_stat_azura atlad_dae_stat_boe atlad_dae_stat_boe01 atlad_dae_stat_dagon atlad_dae_stat_mala atlad_lw atlad_lwplatter atlad_tree_ac tx_drag_stat_atlas tx_item_pot_redware_atlas tx_parasol_atlas tx_redware_atlas tx_urns_atlas',
};
const all = Object.entries(SHEETS).flatMap(([cls, names]) => names.split(' ').map((n) => [n, cls] as const));

test('every sheet of the asset pack has the material of what covers most of it', opts, () => {
  assert.equal(all.length, 62);
  for (const [name, cls] of all) assert.equal(classOf(name), cls, name);
});

test('no rule for the sheets takes a texture of the original', opts, () => {
  for (const [name, cls] of [['tx_wood_oldwood', 'wood'], ['tx_glass_bottle_green', 'glass-dark'], ['tx_hlaalu_wall2_01', 'plaster'], ['tx_metal_silver', 'arch-metal'], ['tx_siltstrider_skin_01', 'none'], ['tx_bm_ic_cavedoor_01', 'wood']] as const)
    assert.equal(classOf(name), cls, name);
  const y = readFileSync(YAML, 'utf8'), ours = y.slice(y.indexOf('# OT3-3292'), y.indexOf('# Exclusions first'));
  for (const g of ours.replace(/^\s*#.*$/gm, '').matchAll(/"([^"]+)"/g)) assert.match(g[1]!, /^atla[ds]_|atlas|^tx_bm_ic_cavedoor_/, g[1]!);
});

test('a new pack with a sheet nobody listed is noticed', existsSync(YAML) && existsSync(PACK) ? {} : { skip: 'no asset pack here' }, () => {
  const f = readFileSync(PACK), count = f.readUInt32LE(8), names = f.subarray(12 + 12 * count, 12 + f.readUInt32LE(4)).toString('latin1').toLowerCase().split('\0');
  const sheets = names.filter((n) => n.startsWith('textures')).map((n) => n.replace(/^.*[\\/]/, '').replace(/\.\w+$/, ''));
  assert.ok(sheets.length > 0);
  for (const s of sheets) assert.ok(all.some(([n]) => n === s), `${s} has no line in materials.yaml`);
});
