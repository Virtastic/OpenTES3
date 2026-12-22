// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1751: THE VAMPIRE CLANS' CATTLE, FOR TWO VAMPIRES OF ONE CLAN (VA_VampHunter 100 -> 110). OT3-1906 (the guild and
// vampire clan quest audit, docs/quest-audit/guilds.md). Three clan lines end on the same kind of step: VA_VampHunter
// 110, VA_VampCountess 70 and VA_VampAmulet 50 are written by cattleScript's OnDeath and by nothing else. The cattle are
// the only targets of a guild or clan quest that exist as LEVELLED SPAWNS and nowhere as placed refs, so the killer's
// engine runs the script on a runtime body the peer made (a net id), on the server's OnDeath grant. If any link of that
// is missing, no character can ever finish the three lines. server/test/ondeathcredit.test.ts proves the grant goes to
// the killer alone, by net id; what the killer's engine does with it only a run can show.
// The ids, read from Morrowind.esm (pinned by server/test/scenarios1906.test.ts):
//   cattle: LEVC in_vamp_cattle_aun (six refs, all in "Ashmelech", the Aundae lair): CATTLE below, each with cattleScript
//           (Morrowind.esm): PCVampire 1 and VA_VampHunter == 100 at the death: Journal VA_VampHunter 110.
//   clan:   Vampire_Aundae_PC: the clan's abilities, PCVampire 1, VampClan 1.
// What it proves, per character:
//   1. A (stage 100) kills one of the cattle: A reads 110 by the script; B, a clan member at stage 90 beside them, stays
//      at 90, and at least one other of the cattle still stands for B.
//   2. B reaches 100 and kills another: B reads 110; A's stage does not move.
//   3. The server's records and a relog keep both.
// SEAMS (logged): the clan by mwscript: StartScript Vampire_Aundae_PC (s728 plays the infection), the stages before by
// quest:, the kills by hitn: through the holder, toughen. The lair's vampires are left alone.
// NEEDS: retail Morrowind.esm, the managed peer, TEST_HOOKS=1. Unrun at commit time.
import assert from 'node:assert/strict';
import { RETAIL, killUntil, scriptClassesEnv, SCRIPT_CLASSES_RULES } from './_phase.mjs';
import { STEP, hasExpr, toughen } from './_journey.mjs';
import { MARKS, findings, pair, reaches, relogBoth, runLine, seam, stageByHook, stageNow, stageWithin, stored, storedStage } from './_trib.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = scriptClassesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 45 * 60_000;

export const LAIR = 'Ashmelech', VIA = 'in_velothismall_ndoor_01', QUEST = 'va_vamphunter', LIST = 'in_vamp_cattle_aun';
export const CATTLE = ['cattle_dun_f01', 'cattle_dun_m01', 'cattle_red_f01', 'cattle_red_m01', 'cattle_bre_f01', 'cattle_bre_m01'];
const CLAN = 'Vampire_Aundae_PC';

const probe = async (c) => JSON.parse(String(await c.eval('window.omw.state.actorProbe||"{}"')) || '{}');
/** The cattle standing on this character's screen, by record id (the list may roll one record twice). */
const standing = async (c) => { const p = await probe(c); return CATTLE.filter((r) => p[r] && !p[r].dead); };

async function killOne(ctx, c, not = []) {
  let pick;
  for (const until = Date.now() + 90_000; Date.now() < until && !pick;) { pick = (await standing(c)).find((r) => !not.includes(r)); if (!pick) await ctx.sleep(2_000); }
  assert.ok(pick, `${c.name} sees none of the cattle standing in ${LAIR} (probe: ${Object.keys(await probe(c)).join(' ')})`);
  seam(ctx, c, `${pick} killed by hitn: blows through the peer's holder (the fight is not played)`);
  const k = await killUntil(ctx, c, pick, { dmg: 400, every: 1_500, budgetMs: 180_000 });
  assert.ok(k.n >= 0, `${c.name} could not kill ${pick} (${k.how}${k.why ? `: ${k.why}` : ''})`);
  await c.cmd('bounty:0');
  return pick;
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-3,-2')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pair(ctx, 'cattle', LAIR);
  for (const c of [a, b]) {
    await toughen(ctx, c, 2);
    seam(ctx, c, `StartScript ${CLAN} (the infection is s728's ground)`);
    await runLine(ctx, c, VIA, `StartScript ${CLAN}`);
    await c.waitFor(hasExpr('globalVars', 'pcvampire', 1), STEP, `${c.name}: PCVampire 1`);
    await c.waitFor(hasExpr('globalVars', 'vampclan', 1), STEP, `${c.name}: VampClan 1`);
    await stageByHook(ctx, c, QUEST, 90, "the hunter's own part of the quest is not played here");
  }
  await stageByHook(ctx, a, QUEST, 100, 'the count of twelve rival vampires is not played');

  // 1. A's kill, with B at stage 90 beside them.
  const first = await killOne(ctx, a);
  await reaches(a, QUEST, 110, `cattleScript's OnDeath on ${first}`);
  assert.ok(!(await stageWithin(b, QUEST, 110, 10_000)), "B read 110 from A's kill");
  assert.equal(await stageNow(b, QUEST), 90, "B's stage moved when A killed one of the cattle");
  ctx.log(`ok: A killed ${first} and reads ${QUEST} 110; B still reads 90`);

  // 2. B's own kill.
  await stageByHook(ctx, b, QUEST, 100, 'as for A');
  const second = await killOne(ctx, b);
  await reaches(b, QUEST, 110, `cattleScript's OnDeath on ${second}`);
  assert.equal(await stageNow(a, QUEST), 110, "A's stage moved when B killed one of the cattle");
  ctx.log(`ok: B killed ${second} and reads ${QUEST} 110`);

  // 3. The records and a relog.
  await ctx.sleep(6_000);
  for (const [who, m] of [['A', MARKS.a], ['B', MARKS.b]]) {
    const st = storedStage(await stored(ctx, m), QUEST);
    if (st !== 110) f.add(`the server's record of ${who} holds ${QUEST} at ${st}, not 110`);
  }
  [a, b] = await relogBoth(ctx, a, b, 'cattle', boot);
  for (const c of [a, b]) if ((await stageNow(c, QUEST)) !== 110) f.add(`${c.name} came back with ${QUEST} at ${await stageNow(c, QUEST)}, not 110`);
  const errs = a.luaErrors().concat(b.luaErrors());
  assert.equal(errs.length, 0, 'Lua errors:\n' + errs.join('\n'));
  f.check("the clan cattle for two vampires");
  ctx.log('PASS: each vampire finished VA_VampHunter with their own kill of a levelled spawn, and kept it over a relog');
}
