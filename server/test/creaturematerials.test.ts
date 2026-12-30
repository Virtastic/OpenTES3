// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-3693: a creature's skin is a picture: no relief, no shine. Most names said so to materials.yaml or to the name guess; the
// shalk, the durzog, the bristleback, Karstaag and Hircine did not, and the furry fabricant was metal by the word "sotha".
// The Dwemer's machines are the exception: they shine as Dwemer gear does, and still get no relief.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dirname, '..', '..');
const YAML = join(ROOT, 'openmw', 'files', 'data', 'materials', 'materials.yaml');
const SCAN = join(ROOT, 'wasm-build', 'webgpu', 'tools', 'nif-scan.mjs');
const RENDER = join(ROOT, 'openmw', 'apps', 'openmw', 'mwrender');
const DATA = process.env.OMW_MWDATA || join(ROOT, 'play', 'mwdata');
const MASTERS = ['Morrowind', 'Tribunal', 'Bloodmoon'];
const opts = existsSync(YAML) ? {} : { skip: 'openmw/ is not part of the server image' };
const retail = [YAML, SCAN, ...MASTERS.flatMap((m) => [join(DATA, `${m}.esm`), join(DATA, `${m}.bsa`)])].every((p) => existsSync(p))
  ? {} : { skip: 'no Morrowind files here (OMW_MWDATA)' };
type Any = any; // eslint-disable-line @typescript-eslint/no-explicit-any

let cache: { cls: string; re: RegExp }[] | undefined;
const rules = () => cache ??= [...readFileSync(YAML, 'utf8').matchAll(/^ {2}- \{class: ([\w-]+), match: \[([\s\S]*?)\]\}/gm)].flatMap((m) =>
  [...m[2]!.matchAll(/"([^"]+)"/g)].map((g) => ({ cls: m[1]!, re: new RegExp(`^${g[1]!.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`) })));
/** The first rule that takes a texture's name, as Resource::MaterialTable::lookup does. */
const ruleOf = (name: string) => rules().find((r) => r.re.test(name))?.cls;

let words: string[][] | undefined;
/** Does NormalGen::classify say "nothing" to a name no rule takes? Its two word lists, read from the source. */
function guessedOff(name: string): boolean {
  const src = readFileSync(join(ROOT, 'openmw', 'components', 'resource', 'normalgen.cpp'), 'utf8'), at = src.indexOf('MaterialClass classify(');
  words ??= [...src.slice(at, src.indexOf('\n    }\n', at)).matchAll(/hasAny\(name,\s*\{([^}]*)\}/g)].map((m) => [...m[1]!.matchAll(/"([^"]*)"/g)].map((w) => w[1]!));
  const list = (one: string) => words!.find((l) => l.includes(one))!, any = (l: string[]) => l.some((w) => name.includes(w));
  assert.ok(list('menu') && list('guar') && list('dwrv'), 'the word lists of NormalGen::classify');
  return /^(tx_b_|b_|tx_cr_)/.test(name) || any(list('menu')) || (any(list('guar')) && !any(['dwrv', 'dwemer', 'dwe_']));
}

const MACHINE = ['tx_steam_centurion_02', 'tx_steam_centurion_09', 'tx_steam_centurions_25', 'tx_creature_goldsipder00', 'tx_spherearcher_00'];
const HIDE = ['tx_ashshalk00', 'tx_mount', 'tx_sludgehound', 'tx_frost_giant', 'c_hircine_01', 'tx_sotha sil_var1', 'tx_yagam_hand2', 'tx_dwarven_robe5',
  'raven01', 'tx_creature_mudcrab_00a', 'tx_skeleton_skull'];
// What a creature wears or holds in its own model: the material of the thing.
const CARRIED: Record<string, string | undefined> = {
  // Vivec's armour and jewels, a dremora's gloves, the brass on the old clannfear: as on whoever else wears them
  tx_daedra_glove2: 'daedric', tx_nipplebrass: 'bronze', tx_a_ua_chitin_pauldron: 'lacquer', tx_a_bonemold_wrist00: 'lacquer', tx_a_bonemold_wrist01: 'lacquer', tx_a_bonemold_ulaf: 'lacquer',
  tx_c_vivecjewel: 'cloth', tx_c_vivecjewel01: 'cloth', tx_c_vivecjewel03: 'cloth',
  tx_a_clavicus02: 'steel', 'tx_a_ice minions_sheath': 'steel', 'tx_a_ice minions_shield1': 'steel', 'tx_a_ice minions_shield_bk': 'steel', tx_a_shieldgrip: 'leather',
  tx_w_icemspear: 'steel', tx_w_nordleg: 'steel', tx_w_silver_arrow: 'silver', tx_c_vivecjewel02: 'cloth', c_hircine_spear: undefined,
  tx_goblinccloth00: undefined, tx_goblin_helm: undefined, tx_goblinweapon00: undefined, tx_goblinweapon01: undefined,
};
const DREMORA = /^tx_a_daedric_/; // in the player's own daedric armour

test('the Dwemer\'s machines shine and have no relief, hides have neither', opts, () => {
  for (const n of MACHINE) assert.equal(ruleOf(n), 'dwemer-machine', n);
  for (const n of HIDE) assert.equal(ruleOf(n), 'none', n);
  const y = readFileSync(YAML, 'utf8'), row = (c: string) => new RegExp(`^ {2}${c}:\\s*\\{([^}]*)\\}`, 'm').exec(y)![1]!;
  assert.equal(row('dwemer-machine').replace('normal: off', 'normal: dwemer'), row('dwemer-gear'), 'the shine of Dwemer gear: with the whole one of the walls a round back gets a white patch');
  // The walls and loot of the ruins, the clockwork city and a statue keep theirs.
  for (const [n, c] of [['tx_dwrv_wall10', 'dwemer'], ['tx_sotha_panel', 'dwemer'], ['tx_spherearcherdart', undefined], ['tx_ashshalk_statue_01', undefined]] as const)
    if (c) assert.equal(ruleOf(n), c, n); else assert.ok(!['none', 'dwemer-machine'].includes(ruleOf(n) ?? ''), n);
});

test('every texture of every retail creature has no material, or is a machine, or is a thing it carries', retail, async () => {
  const { openArchives, parseNif, resolveTexture } = await import(join(ROOT, 'server', 'tools', 'mesh-cost.mjs')) as Any;
  const { readRecords, sub, zstr } = await import(join(ROOT, 'server', 'tools', 'esm-reader.mjs')) as Any;
  const { nifDrawables } = await import(SCAN) as Any;
  const bsa = openArchives(MASTERS.map((m) => join(DATA, `${m}.bsa`)));
  try {
    const models = new Map<string, { red: number; all: number }>();
    const last = new Map<string, Any>(); // a later file's record takes the place of an earlier one
    for (const m of MASTERS) for (const r of readRecords(join(DATA, `${m}.esm`))) if (r.type === 'CREA') last.set(zstr(sub(r, 'NAME')).toLowerCase(), r);
    for (const r of last.values()) {
      const m = zstr(sub(r, 'MODL')).toLowerCase().replace(/\//g, '\\'), e = models.get(m) ?? { red: 0, all: 0 };
      e.all++; if ((sub(r, 'FLAG').readUInt32LE(0) >> 10 & 63) === 0) e.red++;
      models.set(m, e);
    }
    const worn = new Map<string, string>(), of = new Map<string, Set<string>>();
    for (const m of models.keys()) for (const f of [m, m.replace(/([^\\]+)$/, 'x$1')]) {
      const file = `meshes\\${f}`;
      if (!bsa.files.has(file)) continue;
      for (const d of nifDrawables(parseNif(bsa.read(file)))) {
        const p = d.texture && resolveTexture(d.texture, (x: string) => bsa.files.has(x));
        if (!p) continue;
        const t = p.replace(/^.*\\/, '').replace(/\.\w+$/, '');
        worn.set(t, m); of.set(m, (of.get(m) ?? new Set()).add(t));
      }
    }
    assert.ok(models.size >= 80 && worn.size > 300, `${models.size} models, ${worn.size} textures`);
    const wrong = [...worn].filter(([t]) => {
      const c = ruleOf(t);
      if (t in CARRIED) return c !== CARRIED[t];
      return !(c === 'none' || c === 'dwemer-machine' || DREMORA.test(t) || (c === undefined && guessedOff(t)));
    }).map(([t, m]) => `${t} = ${ruleOf(t) ?? 'by the guess'} (${m})`);
    assert.deepEqual(wrong, []);
    assert.deepEqual(Object.keys(CARRIED).filter((t) => !worn.has(t)), [], 'carried by no creature');
    // The bodies without flesh: every one is there, and every machine that has red blood in the files is among them.
    const listed = fleshless();
    for (const m of listed) assert.ok(models.has(m), `${m} is no creature's model`);
    const machine = [...of].filter(([, t]) => [...t].some((x) => ruleOf(x) === 'dwemer-machine')).map(([m]) => m);
    assert.deepEqual(machine.filter((m) => models.get(m)!.red && !listed.includes(m)), ['r\\byagram.nif'], 'Yagrum Bagarn is flesh above his legs');
    assert.equal(listed.reduce((n, m) => n + models.get(m)!.red, 0), 25, 'records that had the light for skin and lose it');
  } finally { bsa.close(); }
});

const fleshless = () => [.../sFleshlessModels = \{([^}]*)\}/.exec(readFileSync(join(RENDER, 'creatureflesh.hpp'), 'utf8'))![1]!.matchAll(/"([^"]+)"/g)].map((m) => m[1]!.replace(/\//g, '\\'));

test('no light for skin on metal, stone, fire, ice, bone and mist, whatever blood the file names', opts, () => {
  const h = readFileSync(join(RENDER, 'creatureflesh.hpp'), 'utf8'), c = readFileSync(join(RENDER, 'creatureanimation.cpp'), 'utf8');
  assert.equal(fleshless().length, +/std::array<std::string_view, (\d+)>/.exec(h)![1]!, 'the list is full: an empty name at its end would be a creature without a model');
  for (const m of fleshless()) assert.match(m, /^r\\[a-z0-9_ ]+\.nif$/, 'as the engine writes a path: lower case');
  assert.match(h, /creature\.mBloodType == 0 && !isFleshless\(creature\.mModel\.getNormalized\(\)\.value\(\)\)/);
  assert.equal(c.match(/if \(hasFlesh\(\*ref->mBase\)\)\s*setSkinAmount\(mObjectRoot\.get\(\), 0\.6f\);/g)?.length, 2, 'both kinds of creature: with and without a weapon');
  assert.doesNotMatch(c, /mBloodType/);
});
