// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1044: the Great House scenarios s1440 (Telvanni stronghold), s1441 (Hlaalu stronghold and the
// Kwama queen), s1442 (House rank-ups), s1443 (HR_CowardDisgrace) and s1444 (the houses matrix slice).
// This pins, without a browser, that each file exists once and is documented, and, on the retail
// masters (skipped without them), every INFO id, filter and script line the scenarios' verdicts read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(process.cwd(), '..');
const DIR = join(ROOT, 'wasm-build', 'mp-scenarios');
const skip = existsSync(DIR) ? false : 'wasm-build/ is not in this build context';
const MW = [process.env.OMW_MWDATA, join(ROOT, 'play', 'mwdata')].find((d) => !!d && existsSync(join(d, 'Morrowind.esm')));
const IDS = ['s1440', 's1441', 's1442', 's1443', 's1444'];
const mod = async (id: string) => import(join(DIR, readdirSync(DIR).find((f) => f.startsWith(`${id}-`))!) as string) as Promise<Record<string, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any

test('s1440-s1444: one file each, documented in JOURNEY.md, the stronghold runner shared', { skip }, () => {
  const journey = readFileSync(join(DIR, 'JOURNEY.md'), 'utf8');
  for (const id of IDS) {
    const files = readdirSync(DIR).filter((f) => f.startsWith(`${id}-`));
    assert.equal(files.length, 1, `${id}: exactly one file`);
    assert.match(journey, new RegExp(`^\\| ${id} \\| ${files[0]!.replace(/\./g, '\\.')} \\|`, 'm'), `JOURNEY.md has the ${id} row`);
  }
  for (const id of ['s1440', 's1441']) assert.match(readFileSync(join(DIR, readdirSync(DIR).find((f) => f.startsWith(`${id}-`))!), 'utf8'), /runStronghold/);
});

test('s1444 only runs on HOUSES_MATRIX=1 and selects the houses preset in pair mode', { skip }, async () => {
  const m = await mod('s1444');
  assert.deepEqual(m.DEFAULTS, { QUEST_MATRIX: '1', QUEST_PRESET: 'houses', QUEST_MODE: 'pair' });
  const logs: string[] = [];
  await m.default({ log: (l: string) => logs.push(l) });
  assert.match(logs.join('\n'), /SKIP: .*HOUSES_MATRIX=1/);
  const q = await import(join(DIR, '_qmrun.mjs') as string) as { PRESETS: Record<string, { test: (p: unknown) => boolean }> };
  assert.ok(q.PRESETS.houses, 'the houses preset exists');
});

type Cond = { fn: string; cmp: string; name: string; value: number | null };
type Info = { id: string; actor?: string; pcFaction?: string; faction?: string; cell?: string; result: string; conds: Cond[] };

test('s1440-s1443 on the retail masters: the INFOs, filters and scripts the scenarios read', { skip: skip || (MW ? false : 'no retail Morrowind.esm under play/mwdata') }, async () => {
  const { load } = await import('../tools/scan-quests.mjs' as string) as { load: (files: string[]) => {
    dials: Map<string, { infos: Map<string, Info> }>; scripts: Map<string, string>; attached: Map<string, string[]>; refsById: Map<string, { cell: string }[]> } };
  const { defaultContentList } = await import('../tools/content-args.mjs' as string) as { defaultContentList: (d: string) => string[] };
  const { buildPlans } = await import('../tools/quest-plans.mjs' as string) as { buildPlans: (f: string[], o: object) => { plans: { id: string; steps: { stage?: number; expectInfo?: string; expectRank?: number }[] }[] } };
  const files = defaultContentList(MW!);
  const db = load(files);
  const info = (topic: string, id: string) => { const i = db.dials.get(topic)?.infos.get(id); assert.ok(i, `${topic} ${id} exists`); return i!; };
  const scriptHas = (name: string, re: RegExp) => assert.ok(re.test(String(db.scripts.get(name))), `script ${name} matches ${re}`);
  const has = (i: Info, name: string, value?: number) => i.conds.some((c) => c.name === name && (value === undefined || c.value === value));

  // s1440: Llunela.
  const t = await mod('s1440');
  const T = t.INFO as Record<string, string>;
  assert.equal(info('stronghold', T.take!).actor, 'llunela hleran');
  assert.match(info('stronghold', T.take!).result, /Journal HT_Stronghold 10/i);
  assert.match(info('strong souls', T.souls!).result, /Journal HT_Stronghold 20[\s\S]*AddItem "misc_soulgem_grand" 2/i);
  assert.match(info('stronghold', T.payMenu!).result, /Choice "Yes, here they are\." 1/i);
  const paid = info('stronghold', T.paid!);
  for (const re of [/Journal HT_Stronghold 50/i, /StartScript StrongSoulRemove/i, /StartScript Strong_Build_Start_T/i]) assert.match(paid.result, re);
  assert.ok(has(paid, 'hassoul') && has(paid, 'bk_stronghold_c_hlaalu'), 'the payment needs hasSoul and the contract');
  assert.match(info('greeting 5', '1981721652168218966').result, /StartScript StrongSoulCheck/i);
  assert.match(info('stronghold', T.check!).result, /Journal HT_Stronghold 60/i);
  assert.match(info('stronghold', T.build!).result, /Journal HT_Stronghold 90[\s\S]*StartScript Strong_Build1_T/i);
  assert.equal(info('greeting 1', T.foreman!).actor, 'gashnakh gra-mughol');
  scriptHas('strongsoulcheck', /HasSoulGem "atronach_storm" > 1 \)\s+Set counter to \( counter \+ 2 \)/i);
  scriptHas('strongsoulcheck', /if \( counter > 1 \)\s+Set "llunela hleran"\.hasSoul to 1/i);
  scriptHas('strong_build_start_t', /GetPCCell "Uvirith's Grave" == 0[\s\S]*daysPassed > 5[\s\S]*Journal HT_Stronghold 55[\s\S]*set Stronghold to 1/i);
  scriptHas('strong_build1_t', /daysPassed > 5[\s\S]*Journal HT_Stronghold 100[\s\S]*set Stronghold to 2/i);
  assert.ok((db.attached.get('strong1_construct') ?? []).includes('ex_t_playertower_sprout'));
  assert.ok((db.attached.get('strong1_only') ?? []).includes('flora_t_pc_hold_podbud_01'));
  scriptHas('strong1_construct', /if \( Stronghold ==\s+1 \)/i);
  scriptHas('strong1_only', /if \( Stronghold == 2 \)/i);
  for (const [rec, cell] of [['llunela hleran', t.HOME.name.toLowerCase()], ['gashnakh gra-mughol', '10,1'], ['ex_t_playertower_sprout', '10,1'], ['flora_t_pc_hold_podbud_01', '10,1'], ['terrain_rock_ma_54', '10,1'], [t.HOME.via, t.HOME.name.toLowerCase()]] as [string, string][]) {
    assert.ok((db.refsById.get(rec) ?? []).some((r) => r.cell.toLowerCase() === cell), `${rec} stands in ${cell}`);
  }
  const [tx, ty] = /Player->Position (-?\d+) (-?\d+) /.exec(t.SITE.line)!.slice(1).map(Number) as [number, number];
  assert.equal(`${Math.floor(tx / 8192)},${Math.floor(ty / 8192)}`, '10,1');

  // s1441: Dondos and the queen.
  const h = await mod('s1441');
  const H = h.INFO as Record<string, string>;
  assert.equal(info('stronghold', H.take!).actor, 'dondos driler');
  assert.match(info('stronghold', H.take!).result, /Journal HH_Stronghold 10/i);
  const hp = info('stronghold', H.paid!);
  for (const re of [/Journal HH_Stronghold 50/i, /RemoveItem bk_stronghold_ld_hlaalu 1/i, /StartScript Strong_Build_Start_H/i]) assert.match(hp.result, re);
  assert.ok(has(hp, 'bk_stronghold_ld_hlaalu') && has(hp, 'bk_stronghold_c_hlaalu'));
  assert.match(info('stronghold', H.check!).result, /Journal HH_Stronghold 60/i);
  assert.match(info('stronghold', H.build!).result, /Journal HH_Stronghold 90[\s\S]*StartScript Strong_Build1_H/i);
  assert.equal(info('greeting 1', H.foreman!).actor, 'durbul gro-rush');
  const dead = info('egg mining', H.eggDead!), open = info('egg mining', H.eggOpen!);
  assert.ok(has(dead, 'kwama queen_shurdan') && has(dead, 'hh_stronghold', 100) && dead.result === '');
  assert.match(open.result, /Journal HH_Stronghold 110/i);
  const order = [...db.dials.get('egg mining')!.infos.keys()];
  assert.ok(order.indexOf(H.eggDead!) < order.indexOf(H.eggOpen!), 'the dead line precedes the open line in the file, so a character with the queen dead hears it first');
  scriptHas('strong_build1_h', /GetPCCell "Odai Plateau" == 0[\s\S]*Journal HH_Stronghold 100[\s\S]*set Stronghold to 2/i);
  assert.ok((db.attached.get('strong1') ?? []).includes('ex_h_pcfort_01'));
  assert.ok((db.attached.get('strong1_construct') ?? []).includes('ex_h_pcfort_lockedd_01'));
  for (const [rec, cell] of [['ex_h_pcfort_01', '-5,-5'], ['ex_h_pcfort_lockedd_01', '-5,-5'], ['durbul gro-rush', '-5,-5'], ['terrain_rock_bc_17', '-5,-5'], ['kwama queen_shurdan', 'shurdan-raplay egg mine'], [h.MINE.via, 'shurdan-raplay egg mine'], [h.HOME.via, 'balmora, hlaalu council manor']] as [string, string][]) {
    assert.ok((db.refsById.get(rec) ?? []).some((r) => r.cell.toLowerCase() === cell), `${rec} stands in ${cell}`);
  }
  const [hx, hy] = /Player->Position (-?\d+) (-?\d+) /.exec(h.SITE.line)!.slice(1).map(Number) as [number, number];
  assert.equal(`${Math.floor(hx / 8192)},${Math.floor(hy / 8192)}`, '-5,-5');
  const hplan = buildPlans(files, { quests: /^(hh|ht)_stronghold$/ }).plans;
  assert.equal(hplan.find((p) => p.id === 'hh_stronghold')?.steps.find((s) => s.stage === 10)?.expectInfo, H.take);
  assert.equal(hplan.find((p) => p.id === 'ht_stronghold')?.steps.find((s) => s.stage === 10)?.expectInfo, T.take);

  // s1442: the advancement lines (RankRequirement 3 raises, 1 refuses on reputation).
  const r = await mod('s1442');
  for (const hs of r.HOUSES as { faction: string; npc: string; info: { raise: string; refuse: string }; home: { name: string; via: string } }[]) {
    const raise = info('advancement', hs.info.raise), refuse = info('advancement', hs.info.refuse);
    assert.match(raise.result, new RegExp(`PCRaiseRank "${hs.faction}"`, 'i'), hs.faction);
    assert.ok(raise.conds.some((c) => c.fn === '02' && c.value === 3), `${hs.faction}: the raise reads RankRequirement 3`);
    assert.ok(refuse.conds.some((c) => c.fn === '02' && c.value === 1) && refuse.result === '', `${hs.faction}: the refusal reads RankRequirement 1 and raises nothing`);
    assert.ok((raise.actor ?? '') === hs.npc || raise.faction === hs.faction, `${hs.faction}: spoken by ${hs.npc} or its cell`);
    assert.ok((db.refsById.get(hs.npc) ?? []).length > 0, `${hs.npc} is placed`);
    assert.ok((db.refsById.get(hs.home.via) ?? []).some((x) => x.cell.toLowerCase() === hs.home.name.toLowerCase()), `${hs.home.via} stands in ${hs.home.name}`);
  }
  const rank = buildPlans(files, {}).plans.find((p) => p.id === 'rank:telvanni')!;
  assert.equal(rank.steps[0]?.expectInfo, (r.HOUSES as { info: { raise: string } }[])[0]!.info.raise, 'the planner and the scenario agree on the Telvanni raise');
  assert.equal(buildPlans(files, {}).plans.some((p) => p.id === 'rank:hlaalu' || p.id === 'rank:redoran'), false, 'the matrix has no Hlaalu or Redoran rank-up plan (s1442 is the only one that plays them)');

  // s1443: the coward's duel.
  const c = await mod('s1443');
  const C = c.INFO as Record<string, string>;
  assert.match(info('duel', C.take!).result, /^Journal HR_CowardDisgrace 10$/i);
  assert.ok(has(info('duel', C.take!), 'hr_redastomb', 100));
  assert.match(info('duel', C.menu!).result, /Choice "Yes, here they are\." 1/i);
  assert.match(info('duel', C.accept!).result, /Journal HR_CowardDisgrace 50/i);
  assert.match(info('duel', C.paid!).result, /Journal HR_CowardDisgrace 100[\s\S]*"Brethas Deras"->Disable[\s\S]*"Rothis Nethan"->Disable/i);
  scriptHas('vivecarenascript', /GetJournalIndex HR_CowardDisgrace == 50[\s\S]*"Rothis Nethan"->PositionCell 840 1 -325 270 "Vivec, Arena Pit"[\s\S]*"Brethas Deras"->PositionCell -840 1 -325 270 "Vivec, Arena Pit"[\s\S]*"Rothis Nethan"->StartCombat "Brethas Deras"/i);
  scriptHas('brerasscript', /OnDeath == 1 \)\s+Journal HR_CowardDisgrace 70\s+Set DuelActive to 0/i);
  for (const [rec, cell] of [['faral retheran', 'vivec, redoran treasury'], ['rothis nethan', 'vivec, the flowers of gold'], ['brethas deras', 'vivec, elven nations cornerclub'], [c.HALL.treasury.via, 'vivec, redoran treasury'], [c.HALL.flowers.via, 'vivec, the flowers of gold'], [c.HALL.club.via, 'vivec, elven nations cornerclub']] as [string, string][]) {
    assert.ok((db.refsById.get(rec) ?? []).some((x) => x.cell.toLowerCase() === cell), `${rec} stands in ${cell}`);
  }

  // s1444: the houses slice is the one the ticket counts.
  const q = await import(join(DIR, '_qmrun.mjs') as string) as { PRESETS: Record<string, { test: (p: unknown) => boolean }> };
  const plans = buildPlans(files, {}).plans;
  const slice = plans.filter((p) => q.PRESETS.houses!.test(p));
  assert.equal(plans.filter((p) => /^(hh|hr|ht)_/.test(p.id)).length, 102, 'the 102 hh_/hr_/ht_ plans OT3-1044 counts');
  assert.ok(slice.length >= 102, `the houses slice holds ${slice.length} plans`);
  for (const id of ['hh_stronghold', 'ht_stronghold', 'hr_cowarddisgrace']) assert.ok(slice.some((p) => p.id === id), `${id} is in the slice`);
});
