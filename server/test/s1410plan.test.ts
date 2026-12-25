// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1056: s1410-s1419 play the Imperial Legion's orders and escorts, the Imperial Cult's Kaye,
// almoner, widows' fund, Ponius and oracle lines, Bloodmoon's East Empire Company halves and
// estate, and Vivec's EB_ quests, for two players, on _chain2p.mjs. This pins, without a browser:
// the shape (one file per id, a JOURNEY.md row, the spec exported, the tracked quests listed);
// and on the retail masters (skipped without them), for EVERY INFO a spec quotes: it is in the
// topic the step asks, said by the NPC the step talks to, its result writes the stage the step says
// it reaches, and the items the step says it gives or takes are in its results; where the
// scenario places the players (beside the NPC, or the object the place names); and the first line
// an NPC says to each character's state, where the scenario's claim is "answered by its own
// journal".
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DIR, MW, checkBeside, firstLine, hasMaster, retailDb, skipRetail, skipShape } from './fullgameplan';

type Step = { talk?: string; topic?: string; expectInfo?: string | string[]; greets?: string; choices?: { n: number; expectInfo?: string }[]; reaches?: [string, number]; gets?: [string, number][]; takes?: [string, number][]; b?: Step; seam?: string; quest?: string; stage?: number };
type Spec = { quests: string[]; steps: Step[]; places?: Record<string, { npc: string; cell: string; x: number; y: number; of?: string }>; joins?: { steps?: { expectInfo?: string }[] }[] };

const FILES: Record<string, string> = {
  s1410: 's1410-legion-orders-radd-and-imsin.mjs',
  s1411: 's1411-legion-escort-rescues.mjs',
  s1412: 's1412-legion-talos-treason-and-frald.mjs',
  s1413: 's1413-imperial-cult-kaye-assignments.mjs',
  s1414: 's1414-imperial-cult-almoner-chain.mjs',
  s1415: 's1415-imperial-cult-widows-fund-and-ponius.mjs',
  s1416: 's1416-imperial-cult-oracle-quests.mjs',
  s1417: 's1417-east-empire-uryn-maren-two-halves.mjs',
  s1418: 's1418-east-empire-estate-and-carnius-end.mjs',
  s1419: 's1419-vivec-company-side-quests.mjs',
};
const BLOODMOON = new Set(['s1417', 's1418']);
const load = async (file: string): Promise<Spec> => (await import(join(DIR, file))).SPEC as Spec;
const ids = (v: string | string[] | undefined): string[] => (v === undefined ? [] : [v].flat());
/** The INFO ids one variant of a step quotes, in the order the conversation plays them. */
const quoted = (s: Step): string[] => [...ids(s.expectInfo), ...ids(s.greets), ...(s.choices ?? []).flatMap((c) => ids(c.expectInfo))];

for (const [id, file] of Object.entries(FILES)) {
  test(`${id}: one scenario on _chain2p.mjs, documented in JOURNEY.md, every reached quest tracked`, { skip: skipShape(file) }, async () => {
    assert.deepEqual(readdirSync(DIR).filter((f) => f.startsWith(`${id}-`)), [file], `the id ${id} is used by exactly one scenario`);
    const { readFileSync } = await import('node:fs');
    assert.ok(readFileSync(join(DIR, 'JOURNEY.md'), 'utf8').split('\n').some((l) => l.startsWith(`| ${id} | ${file} |`)), `JOURNEY.md has the ${id} row`);
    const src = readFileSync(join(DIR, file), 'utf8');
    assert.match(src, /from '\.\/_chain2p\.mjs'/);
    assert.match(src, /export const managedPeer = true/);
    assert.match(src, /export default \(ctx\) => runChain\(ctx, SPEC\)/);
    const spec = await load(file);
    const tracked = new Set(spec.quests);
    for (const s of spec.steps) {
      for (const v of [s, s.b].filter(Boolean) as Step[]) {
        if (v.reaches) assert.ok(tracked.has(v.reaches[0]), `${id}: a step reaches ${v.reaches[0]}, which the spec does not track (a leak there would go unseen)`);
      }
      if (s.seam === 'quest') assert.ok(tracked.has(s.quest!), `${id}: a seam sets ${s.quest}, which the spec does not track`);
    }
    if (BLOODMOON.has(id)) assert.match(src, /expansion: 'Bloodmoon\.esm'/, 'skips without Bloodmoon');
  });

  const skip = skipRetail(file, BLOODMOON.has(id) ? 'Bloodmoon.esm' : 'Morrowind.esm');
  test(`${id} on the retail masters: every INFO it quotes is the NPC's line in the topic, writing the stage and items the step names`, { skip }, async () => {
    const db = await retailDb();
    const spec = await load(file);
    for (const s of spec.steps) {
      if (!s.talk) continue;
      const ofVariant = [s, s.b].filter(Boolean) as Step[];
      for (const v of ofVariant) {
        const all = quoted({ ...s, ...v });
        for (const idn of all) {
          const topic = v.topic ?? s.topic;
          const found = [...db.dials].filter(([t, d]) => d.infos.has(idn)).map(([t, d]) => ({ t, i: d.infos.get(idn)! }));
          assert.ok(found.length > 0, `${id}: INFO ${idn} (${s.talk}) is in no topic`);
          const isTopicInfo = idn === ids(v.expectInfo ?? s.expectInfo)[0] || ids(v.expectInfo ?? s.expectInfo).includes(idn);
          const hit = found.find((x) => (!topic || !isTopicInfo || x.t === topic) && (x.i.actor ?? null) === s.talk);
          assert.ok(hit, `${id}: INFO ${idn} is not ${s.talk}'s${topic && isTopicInfo ? ` in "${topic}"` : ''} (found in ${found.map((x) => `${x.t}/${x.i.actor}`).join(', ')})`);
        }
        const reach = v.reaches ?? s.reaches;
        const results = resultsOf(quoted({ ...s, ...v }), db);
        if (reach && !(s as { viaScript?: boolean }).viaScript) {
          const writer = results.at(-1)!;
          assert.match(writer, new RegExp(`journal\\s+"?${reach[0]}"?\\s+${reach[1]}\\b`, 'i'), `${id}: ${s.talk}'s last line does not write ${reach[0]} ${reach[1]}: ${JSON.stringify(writer.slice(0, 160))}`);
        }
        for (const [item] of s.gets ?? []) assert.ok(results.some((r) => new RegExp(`additem\\W+"?${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(r)), `${id}: no line of ${s.talk}'s step gives ${item}`);
        for (const [item] of s.takes ?? []) assert.ok(results.some((r) => new RegExp(`removeitem\\W+"?${item.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i').test(r)), `${id}: no line of ${s.talk}'s step takes ${item}`);
      }
    }
    for (const j of spec.joins ?? []) for (const st of j.steps ?? []) if (st.expectInfo) assert.ok([...db.dials].some(([, d]) => d.infos.has(st.expectInfo!)), `${id}: join INFO ${st.expectInfo}`);
  });

  test(`${id} on the retail masters: the places stand beside the NPC (or the object) they are named for`, { skip }, async () => {
    const spec = await load(file);
    const spots = Object.values(spec.places ?? {}).map((p) => ({ npc: p.of ?? p.npc, cell: p.cell, x: p.x, y: p.y }));
    await checkBeside(spots, 250);
  });
}

/** `results` of each INFO id, from whichever topic holds it. */
function resultsOf(idsOf: string[], db: Awaited<ReturnType<typeof retailDb>>): string[] {
  return idsOf.map((idn) => {
    for (const [, d] of db.dials) { const i = d.infos.get(idn); if (i) return i.result; }
    return '';
  });
}

// The claims that rest on the ENGINE's line order: who a character is answered by.
const R = skipRetail(FILES.s1410!);
test('s1410: Radd offers Dandsa only past IL_ScrapMetal 100, and the scrap-metal hand-in only with the metal held', { skip: R }, async () => {
  const at = (j: Record<string, number>, items: Record<string, number> = {}) => ({ cell: 'moonmoth legion fort, interior', disposition: 50, journal: j, items, pcFaction: 'imperial legion', pcRank: 0, fns: { 39: 0 } });
  assert.equal(await firstLine('dandsa', 'radd hard-heart', at({ il_scrapmetal: 100 })), '142989632957814351');
  assert.notEqual(await firstLine('dandsa', 'radd hard-heart', at({ il_scrapmetal: 10 })), '142989632957814351', 'B, at 10, is offered Dandsa');
  assert.equal(await firstLine('scrap metal', 'radd hard-heart', at({ il_scrapmetal: 10 }, { ingred_scrap_metal_01: 1 })), '3147212018232354118');
});
test('s1413: Kaye answers by the journal of the one she speaks to', { skip: skipRetail(FILES.s1413!) }, async () => {
  const st = (j: Record<string, number>, items: Record<string, number> = {}, extra: object = {}) => ({ cell: 'ebonheart, imperial chapels', disposition: 50, journal: j, items, pcFaction: 'imperial cult', pcRank: 0, fns: { 39: 0, 46: 0 }, ...extra });
  assert.equal(await firstLine('greeting 5', 'kaye', st({})), '72299549489932063');
  assert.equal(await firstLine('greeting 5', 'kaye', st({ ic15_missing_limeware: 1 }, { misc_lw_bowl_chapel: 1 })), '1192621886197472006');
  assert.equal(await firstLine('greeting 5', 'kaye', st({ ic15_missing_limeware: 50 })), '287052387491320769');
});

// forkrule.lua HOSTILE_FIGHT (OT3-270): a blow on an actor whose AI Fight is 80 or more forks nothing, and its body lies
// there for both players. s1413 kills the ancestor guardian (Fight 90) twice and called the first kill's world.kill a leak.
test('every kill of the chain scenarios is `shared` exactly when the victim is hostile by default', { skip: skipRetail(FILES.s1418!) || (hasMaster('Bloodmoon.esm') ? false : 'no Bloodmoon.esm') }, async () => {
  type Rec = { type: string };
  const { readRecords, sub, zstr } = await import('../tools/esm-reader.mjs' as string) as {
    readRecords: (f: string) => Iterable<Rec>; sub: (r: Rec, k: string) => Buffer; zstr: (b: Buffer) => string };
  const kills: { id: string; npc: string; shared: boolean }[] = [];
  for (const [id, file] of Object.entries(FILES)) {
    for (const s of (await load(file)).steps as { kill?: string; shared?: boolean }[]) if (s.kill) kills.push({ id, npc: s.kill.toLowerCase(), shared: s.shared === true });
  }
  assert.ok(kills.length >= 7, `${kills.length} kill steps`);
  const fight = new Map<string, number>();
  for (const m of ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm']) {
    if (!hasMaster(m)) continue;
    for (const r of readRecords(join(MW!, m))) {
      if (r.type !== 'NPC_' && r.type !== 'CREA') continue;
      const npc = zstr(sub(r, 'NAME')).toLowerCase();
      if (kills.some((k) => k.npc === npc)) fight.set(npc, sub(r, 'AIDT')[2]!);
    }
  }
  for (const k of kills) assert.equal(k.shared, (fight.get(k.npc) ?? -1) >= 80, `${k.id}: ${k.npc} has Fight ${fight.get(k.npc)}`);
});

// talosTraitorScript (Oritius Maro, Arius Rulician): SetFight 100 for whoever holds bk_talostreason near them.
test('s1412: nobody is given the letter in the barracks', { skip: skipShape(FILES.s1412!) }, async () => {
  let at = '';
  for (const s of (await load(FILES.s1412!)).steps as { move?: string; seam?: string; id?: string }[]) {
    if (s.move) at = s.move;
    if (s.seam === 'item' && s.id === 'bk_talostreason') assert.equal(at, 'darius');
  }
});
