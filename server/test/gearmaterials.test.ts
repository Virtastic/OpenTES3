// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3680: about 80 textures of armour and weapons had no line in materials.yaml. The name guess took Bloodmoon's bear and wolf
// armour for animals (no relief) and knew nothing of the Ebony Mail, the Lord's Mail or Volendrung
// (dull, and dark in the rain like cloth). Every texture of every piece somebody can wear or hold needs a line there; those
// that have none stand below with the reason.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const YAML = join(ROOT, 'openmw', 'files', 'data', 'materials', 'materials.yaml');
const SCAN = join(ROOT, 'wasm-build', 'webgpu', 'tools', 'nif-scan.mjs');
const KEYS = join(ROOT, 'wasm-build', 'webgpu', 'keycheck.mjs');
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const MASTERS = ['Morrowind', 'Tribunal', 'Bloodmoon'];
const opts = existsSync(YAML) ? {} : { skip: 'openmw/ is not part of the server image' };
const retail = [YAML, SCAN, ...MASTERS.flatMap((m) => [join(DATA, `${m}.esm`), join(DATA, `${m}.bsa`)])].every((p) => existsSync(p))
  ? {} : { skip: 'no Morrowind files here (OMW_MWDATA)' };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

let cache: { cls: string; glob: string; re: RegExp }[] | undefined;
const rules = () => cache ??= [...readFileSync(YAML, 'utf8').matchAll(/^ {2}- \{class: ([\w-]+), match: \[([\s\S]*?)\]\}/gm)].flatMap((m) =>
  [...m[2]!.matchAll(/"([^"]+)"/g)].map((g) => ({ cls: m[1]!, glob: g[1]!, re: new RegExp(`^${g[1]!.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`) })));
/** The first rule that takes a texture's name, as Resource::MaterialTable::lookup does. */
const ruleOf = (name: string) => rules().find((r) => r.re.test(name));

const FUR = 'boot1 boot2 chest chest_f forearm gauntlet helm pauldron upperleg'.split(' ').flatMap((p) => [`a_bear_${p}`, `a_bear2_${p}`])
  .concat('backtorso backtorso_f boot1 boot2 fronttorso fronttorso_f groin helmet1 helmet2 upperarm1 upperarm2 upperleg1 upperleg2 wolfhead'.split(' ').flatMap((p) => [`a_wolf_${p}`, `a_wolf2_${p}`]))
  .concat('a_bear_shield', 'a_bear_shield2', 'a_wolf_shield').sort();
const NAMED: Record<string, string[]> = {
  fur: [...FUR, 'tx_helm_bearclaw00', 'tx_helm_bearclaw02'],
  lacquer: ['tx_helm_bearclaw01'],
  leather: ['darkbrotherhood_arm', 'darkbrotherhood_foot', 'darkbrotherhood_g', 'darkbrotherhood_head', 'tx_darkbrotherhood_torso'],
  'dwemer-gear': ['tx_spherearcherdart'],
  ebony: ['tx_cuirass_ebon00', 'tx_cuirass_ebon01'],
  daedric: ['tx_daedra_glove2'],
  steel: ['tx_lordsmail00', 'tx_lordsmail01', 'tx_lordsmail02', 'tx_fist_rand00', 'tx_fist_rand01', 'tx_fist_rand02', 'tx_ringmail_cuirass_c', 'tx_ringmail_cuirass_c_01',
    'tx_eb_helm of tohan', 'tx_art_battle axe', 'tx_art_metal_shaft2', 'tx_art_volendrung', 'tx_weapon_stendar'],
  bronze: ['tx_art_crosier'],
};
// Names that look like these and are something else: an animal, a rug, a carving, a plant, a statue, an ore.
const OTHERS = ['tx_bm_bear_01', 'tx_ wolf_black', 'tx_ wolf_red', 'tx_ hircinewolf', 'c_hircine_bear', 'c_hircine_01', 'tx_bm_wolfsbane_01', 'tx_s_bluebear', 'tx_s_wolfhorsecarve',
  'tx_ing_bear', 'tx_ing_wolf1', 'tx_creature_werewolf', 'tx_statue_werewolf', 'tx_rock_ebony_01', 'tx_gem_rawebony', 'tx_saint_felms_01', 'tx_saint_llothis_01',
  'tx_daedra_skin_01', 'tx_daedra_heart_01', 'tx_spherearcher_00'];
// The Dwemer boots, maces and Sunder wear pieces of a centurion: OT3-3693, the machine's class.
const MACHINE = ['tx_steam_centurion_02', 'tx_steam_centurion_05', 'tx_steam_centurion_15', 'tx_steam_centurion_16', 'tx_steam_centurions_34', 'tx_steam_centurions_36'];
const left = (why: string, names: string) => Object.fromEntries(names.split(' ').map((n) => [n, why]));
// Worn or held, and left without a line, with the reason.
const LEFT: Record<string, string> = {
  tx_hinge_01: 'a hinge of doors and chests, 32 x 32, as the ring on two battle axes',
  tx_keyhole_01: 'a keyhole of doors and chests, 32 x 32, as a stud on the Armun-An shoulder plates',
  tx_ashland_rock_03: 'a rock of the Ashlands, under the Dwemer shoulder plates',
  tx_ashl_bug_shell_01: 'the shell of the Ashlanders\' huts, on two shields',
  c_hircine_spear: 'Hircine\'s spear: as before, until somebody has looked at its picture (OT3-3680)',
  ...left('jewellery, a few points on the screen: as before', 'tx_amulet_common_1 tx_amulet_common_2 tx_amulet_common_3 tx_amulet_common_4 tx_amulet_common_5 tx_amulet_chain '
    + 'tx_amulet_extravagant_1 tx_amulet_extravagant_2 tx_amulet_exquisit_1 tx_amulet_urshilaku tx_amulet_madstone tx_amulet_thongzainab tx_amulet_usheeja amulet_heartfire '
    + 'tx_ring_vamp00 tx_ring_vamp01 tx_ring_vamp02 tx_ring_warlock00 tx_ring_warlock01 tx_ring_warlock02 tx_hircinering'),
  'tx_amulet_expensive_1 ': 'jewellery; the file\'s name ends in a blank', 'tx_amulet_expensive_2 ': 'the same', 'tx_amulet_expensive_3 ': 'the same',
  ...left('stone, cloth and flesh of the Sixth House\'s rooms, on gear too', 'tx_stone_6th_trim_01 tx_stone_6th_ashstatue tx_nasty_6th_corpusmeat tx_fabric_6th_bedroll'),
  ...left('the glow or the flame of a blade', 'vfx_liteglow vfx_fireglow'),
};
// In the archive, on nobody: the women's model of the first bear cuirass has the men's picture. The second set's has its own.
const UNWORN = ['a_bear_chest_f'];
// "No material" on something worn that is no skin, and right.
const BARE: Record<string, string> = {
  tx_creature_werewolf: 'the wolf\'s body, which the files call a robe', tx_creature_werewolf_1st: 'the same, in first person', tx_bm_steam00: 'the steam of Aevar\'s mace',
};
// A metal of doors, chests and lamps that is on gear too: it keeps the whole highlight, for it also stands on things nobody wears.
const SHARED = ('tx_metal_iron_rusty tx_metal_iron_rusty_01 tx_metal_iron_rusty_strip_01 tx_metal_iron_rusty_strip_02 tx_metal_strip_01 tx_metal_strip_02 tx_metal_pewter_01 '
  + 'tx_metal_6th_bells tx_metal_6th_bells_top tx_metal_6th_design tx_metal_6th_strip tx_metal_6th_strip_01 tx_metal_6th_top').split(' ');

test('the pieces the guess got wrong have their material', opts, () => {
  assert.equal(FUR.length, 49);
  for (const [cls, names] of Object.entries(NAMED)) for (const n of names) assert.equal(ruleOf(n)?.cls, cls, n);
  for (const n of MACHINE) assert.equal(ruleOf(n)?.cls, 'dwemer-machine', n);
});

test('the lines for them take nothing else: whole names, and four beginnings of the fur sets', opts, () => {
  const ours = new Set(Object.values(NAMED).flat().map((n) => ruleOf(n)!.glob));
  assert.deepEqual([...ours].filter((g) => g.includes('*')).sort(), ['a_bear2_*', 'a_bear_*', 'a_wolf2_*', 'a_wolf_*']);
  for (const n of OTHERS) assert.ok(!ours.has(ruleOf(n)?.glob ?? ''), `${n} is taken by "${ruleOf(n)?.glob}"`);
  const all = Object.values(NAMED).flat();
  assert.equal(new Set(all).size, all.length);
});

// OT3-3747: Dwemer armour had the whole computed highlight of the ruins' walls. Metal one wears has its shine painted in.
const classRow = (c: string) => new RegExp(`^ {2}${c}:\\s*\\{([^}]*)\\}`, 'm').exec(readFileSync(YAML, 'utf8'))?.[1] ?? '';
const uncutMetal = (c: string) => /\bmetal: 0\.[1-9]/.test(classRow(c)) && !/\bpainted: 0\./.test(classRow(c));
const except = () => [.../\npainted-except:\n((?: {2}- \S+\n)+)/.exec(readFileSync(YAML, 'utf8'))![1]!.matchAll(/- (\S+)/g)].map((m) => new RegExp(`^${m[1]!.replace(/\*/g, '.*')}$`));

test('Dwemer gear is painted like other gear, the walls of the ruins are not', opts, () => {
  for (const n of ['tx_a_dwemer_00', 'tx_a_dwemer_08', 'tx_a_dwemer_shield', 'tx_w_dwemer_mace', 'tx_w_dwemer_speargrip', 'tx_w_crossbow_dwemer']) assert.equal(ruleOf(n)?.cls, 'dwemer-gear', n);
  for (const n of ['tx_dwrv_wall10', 'tx_dwe_wall02', 'tx_dwrv_statue00', 'tx_sotha_panel']) assert.equal(ruleOf(n)?.cls, 'dwemer', n);
  assert.equal(classRow('dwemer-gear').replace('painted: 0.35, ', ''), classRow('dwemer'));
  assert.deepEqual([uncutMetal('dwemer'), uncutMetal('dwemer-gear'), uncutMetal('steel')], [true, false, false]);
});

test('every texture of every retail armour, clothing and weapon has a line in materials.yaml, or a reason', retail, async () => {
  const { openArchives, parseNif, resolveTexture } = await import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs')) as Any;
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as Any;
  const { nifDrawables } = await import(SCAN) as Any;
  const bsa = openArchives(MASTERS.map((m) => join(DATA, `${m}.bsa`)));
  try {
    const mesh = (m: string) => `meshes\\${m.toLowerCase().replace(/\//g, '\\')}`, id = (v: Any) => zstr(v).toLowerCase() as string;
    const body = new Map<string, string>(), items: { name: string; ground: string; parts: string[] }[] = [];
    for (const m of MASTERS) for (const r of readRecords(join(DATA, `${m}.esm`))) {
      if (r.type === 'BODY') body.set(id(sub(r, 'NAME')), mesh(zstr(sub(r, 'MODL'))));
      else if (['ARMO', 'CLOT', 'WEAP'].includes(r.type)) items.push({ name: `${r.type} ${id(sub(r, 'NAME'))}`, ground: mesh(zstr(sub(r, 'MODL'))),
        parts: r.subs.filter(([k]: [string]) => k === 'BNAM' || k === 'CNAM').map(([, v]: [string, Any]) => id(v)) });
    }
    const of = new Map<string, Set<string>>(), textures = (m: string) => {
      if (!of.has(m)) of.set(m, new Set(bsa.files.has(m) ? nifDrawables(parseNif(bsa.read(m))).filter((d: Any) => d.texture).map((d: Any) => resolveTexture(d.texture, (x: string) => bsa.files.has(x)))
        .filter(Boolean).map((p: string) => p.replace(/^.*\\/, '').replace(/\.\w+$/, '')) : []));
      return of.get(m)!;
    };
    const worn = new Map<string, string>();
    for (const i of items) for (const m of [i.ground, ...i.parts.flatMap((p) => [body.get(p), body.get(`${p}.1st`)])]) {
      if (m && !/\\magic_[^\\]*$/.test(m)) for (const t of textures(m)) if (!worn.has(t)) worn.set(t, i.name); // magic_*: bolts, nobody holds them
    }
    assert.ok(items.length > 1000 && worn.size > 900, `${items.length} items, ${worn.size} textures read`);
    const loose = [...worn].filter(([t]) => !ruleOf(t)).map(([t]) => t).sort();
    assert.deepEqual(loose.filter((t) => !LEFT[t]).map((t) => `${t} (${worn.get(t)})`), [], 'no line in materials.yaml');
    assert.deepEqual(Object.keys(LEFT).filter((t) => !loose.includes(t)), [], 'has a line now, or is worn by nobody');
    // A line that says "no material" is right for skin and nothing else one wears.
    const none = [...worn].filter(([t]) => ['none', 'default', 'paper'].includes(ruleOf(t)?.cls ?? '') && !/^(tx_)?b_/.test(t)).map(([t]) => t).sort();
    assert.deepEqual(none.filter((t) => !BARE[t]).map((t) => `${t} = ${ruleOf(t)!.cls} (${worn.get(t)})`), []);
    assert.deepEqual(Object.keys(BARE).filter((t) => !none.includes(t)), [], 'has a material now, or is worn by nobody');
    const glare = [...worn].filter(([t]) => uncutMetal(ruleOf(t)?.cls ?? '') && !except().some((e) => e.test(t))).map(([t]) => t).sort();
    assert.deepEqual(glare.filter((t) => !SHARED.includes(t)).map((t) => `${t} = ${ruleOf(t)!.cls} (${worn.get(t)})`), [], 'metal gear with the whole highlight, and not in painted-except');
    assert.deepEqual(SHARED.filter((t) => !glare.includes(t)), [], 'cut now, or worn by nobody');
    // The names above are all real, and the four beginnings take the fur sets and nothing more.
    const names = [...bsa.files.keys()].filter((f: string) => f.startsWith('textures\\')).map((f: string) => f.replace(/^.*\\/, '').replace(/\.\w+$/, ''));
    assert.deepEqual([...Object.values(NAMED).flat(), ...MACHINE].filter((n) => !worn.has(n)), UNWORN, 'worn by nobody');
    assert.deepEqual([...new Set(names.filter((n: string) => /^a_(bear|wolf)2?_/.test(n)))].sort(), FUR);
  } finally { bsa.close(); }
});

// A piece that had no relief gets one now. That is a shader of its own on WebGPU, and one on the figure in the inventory; a missing
// one there takes the page to WebGL2. The bear helmet (an alpha test above 50 %) was the first of its kind.
test('no material a piece of gear can be given asks for a shader that is not baked', existsSync(KEYS) && existsSync(join(ROOT, 'play', 'index.html')) && existsSync(join(ROOT, 'fsroot', 'resources', 'shaders')) ? opts : { skip: 'wasm-build/, play/ or fsroot/ is not here' }, async () => {
  const k = await import(KEYS) as Any, { readNifMaterials } = await import(join(ROOT, 'wasm-build', 'webgpu', 'permutations.mjs')) as Any;
  let kinds = 0;
  const tuples = readNifMaterials().map((t: Any) => {
    if (!t.item || t.particle || t.maps.diffuseMap === undefined) return t;
    kinds++;
    return { ...t, gen: t.gen || t.item, dollGen: t.dollGen || t.doll || t.item, itemGen: t.itemGen || t.item };
  });
  assert.equal(kinds, 5, 'plain, tested, blended, both, and with a sphere map');
  assert.deepEqual(k.check({ tuples }).missing.map((x: Any) => x.id), []);
  const helmet = readNifMaterials().find((t: Any) => t.alphaFunc === 516 && !t.blend && t.maps.diffuseMap === 0 && Object.keys(t.maps).length === 1);
  assert.equal(helmet.itemGen, 'meshes/a/a_bear_helmet.nif', 'nif-materials.json is from before the fur sets had relief: run tools/nif-scan.mjs');
});
