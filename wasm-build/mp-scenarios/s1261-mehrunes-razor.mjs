// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s1261: MEHRUNES DAGON'S QUEST (DA_Mehrunes) FOR TWO PLAYERS, Mehrunes' Razor one per character
// (OT3-1030, the full-game map's unassigned Daedric shrines). Read from Morrowind.esm (pinned by
// server/test/s1261plan.test.ts):
//   - "Yasammidan, Shrine": active_dae_mehrunes runs DaedraMehrunes. An Activate says the intro,
//     then Journal DA_Mehrunes 10 and a MessageBox with two buttons; button 0 ("I wish to prove my
//     worth.") says the charge and writes 20 (button 1 writes 25, the refusal). EVERY FRAME, with
//     no Activate, a character at 20 holding Rusty_Dagger_UNIQUE within 800 units of the statue is
//     written 30; an Activate at 30 with the dagger adds "mehrunes'_razor_unique", removes the
//     dagger and writes 40.
//   - "Alas Ancestral Tomb": the dagger lies in contain_dead_mehrunes00 (a dead thief's remains,
//     a container), the only copy in the files.
//   - DaedraMehrunes is `run: client`: the box, the button and the distance check are each
//     character's own engine's.
// What it proves:
//   1. A takes the charge by the statue's own box (10, then button 0: 20); B beside A sees no box,
//      keeps no stage, and its statue's locals stay at rest.
//   2. In the tomb A takes the dagger from the remains (loot:, the window's take); B, there too,
//      receives nothing.
//   3. Back at the statue the distance check writes A's 30 by itself; A's Activate gives the Razor
//      (40) and takes the dagger. B holds neither.
//   4. B plays the same: its own box (20), its OWN dagger from the same remains (FINDING when A's
//      take emptied B's copy: the only razor in the game would then be A's alone), the distance
//      30, the Razor (40). A still holds one Razor and no dagger.
//   5. Both relog: 40, one Razor, no dagger each; the server's stored records agree.
// THE HOOKS: activate:, bot:msgbox:0 (the box's own button), mwscript: PositionCell (the walk to
// the tomb near Molag Mar and back: SEAM), snapto: (to the statue's foot inside the shrine), loot:
// (the take from the remains), toughen (the tomb's dead and the shrine's worshippers).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: "Yasammidan, Shrine" is a valid ?start= cell; the
// statue's foot (snapto, traced down onto the floor) is within 800 units of it; the remains in the
// tomb answer loot: from the entrance (the reach check observes a far take, it does not refuse it).
// RETAIL DATA + managed peer + TEST_HOOKS (activate:, bot:, mwscript:, snapto:, loot:, lscript:).
// Unrun at commit time.
import assert from 'node:assert/strict';
import { countOf, countUntil, dist, give, poseOf, toughen } from './_journey.mjs';
import { RETAIL } from './_phase.mjs';
import { sameAs, seam, snapshotOf, stageWithin } from './_trib.mjs';
import { atStatue, pairCleared, boxOf, closeOut, findings, go, oneEach, stageNow, statueQuiet } from './_daedric.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 50 * 60_000;
export const QUEST = 'da_mehrunes';
export const STATUE = 'active_dae_mehrunes';
export const STATUE_AT = { x: -2065, y: 4100, z: -1155 };
export const REMAINS = 'contain_dead_mehrunes00';
export const DAGGER = 'rusty_dagger_unique';
export const RAZOR = "mehrunes'_razor_unique";
export const SHRINE = 'Yasammidan, Shrine';
export const TOMB = 'Alas Ancestral Tomb';
// Each arrival is its cell's load door's; FOOT is the floor beside the statue's platform, where
// Mindeli Saren stands in the files (the distance check wants < 800).
export const AT = { shrine: { x: -4, y: 5265, z: -281 }, tomb: { x: -1020, y: -1275, z: 208 } };
export const FOOT = { x: -1800, y: 4250, z: -1540 };
export const ANCHOR = { 'yasammidan, shrine': 'in_dae_platform_stairs', 'alas ancestral tomb': 'in_velothilarge_cap_01' };
const WATCH = { quests: [QUEST], globals: [], actors: [] };

/** To the statue's foot (inside the shrine): snapto, then the pose must be within the script's 800. */
async function toFoot(ctx, c, dx = 0) {
  await c.cmd(`snapto:${FOOT.x + dx},${FOOT.y},${FOOT.z}`);
  for (const until = Date.now() + 20_000; Date.now() < until;) {
    const p = await poseOf(c);
    if (p && dist(p, STATUE_AT) < 780) { ctx.log(`  ${c.name} at the statue's foot (${Math.round(dist(p, STATUE_AT))} u)`); return; }
    await ctx.sleep(1_000);
  }
  assert.fail(`${c.name} is not within 800 units of the statue after snapto: (pose ${JSON.stringify(await poseOf(c))})`);
}

/** `c`'s turn from the charge to the Razor; `o` stands by (in the shrine and the tomb). */
async function playQuest(ctx, f, c, o, dx) {
  const o0 = o ? await snapshotOf(o, WATCH) : null;
  await toFoot(ctx, c, dx);
  await atStatue(ctx, c, STATUE, QUEST, 20, { button: 0, what: "Mehrunes Dagon's statue" });
  ctx.log(`ok: ${c.name} took Mehrunes Dagon's charge by the box (${QUEST} 20)`);
  if (o) {
    const box = await boxOf(o);
    if (box?.msgbox) f.add(`${o.name} has a box up after ${c.name}'s audience: ${JSON.stringify(box.msgboxText)} (the statue's box is the activating engine's)`);
    f.add(sameAs(o0, await snapshotOf(o, WATCH), o.name, `${c.name} took Mehrunes Dagon's charge`));
  }
  const otherDaggers = o ? await countOf(o, DAGGER) : 0;
  await go(ctx, c, ANCHOR, TOMB, { ...AT.tomb, x: AT.tomb.x + dx }, 'the walk to the Alas tomb near Molag Mar');
  if (o) await go(ctx, o, ANCHOR, TOMB, { ...AT.tomb, x: AT.tomb.x + dx + 80 }, 'the bystander follows');
  await ctx.sleep(3_000);
  await c.eval('window.omw.state.lootTest = ""; 1');
  await c.cmd(`loot:${REMAINS}:${DAGGER}`);
  await c.waitFor('String(window.omw.state.lootTest||"").length > 0', 30_000, `${c.name}: the loot: hook never answered for ${REMAINS}`);
  const took = String(await c.eval('window.omw.state.lootTest'));
  if (took !== 'moved:1') {
    f.add(`${c.name}'s own ${REMAINS} held no ${DAGGER} (loot: answered "${took}")${o ? '' : `: the other character's take emptied it, the Razor is one character's only`}`);
    seam(ctx, c, `${DAGGER} given with give: (the remains held none: FINDING above)`);
    await give(ctx, c, DAGGER, 1);
  }
  // OT3-1030 (s1261 run 2): loot: answers "moved:1" before the pack mirror shows the dagger (B's
  // add reached the peer 3 s after one immediate read said 0): the count is waited for.
  assert.equal(await countUntil(ctx, c, DAGGER, (n) => n >= 1, 20_000), 1, `${c.name}: the dagger is not in the pack`);
  if (o) { await ctx.sleep(4_000); if ((await countOf(o, DAGGER)) !== otherDaggers) f.add(`${o.name}'s pack moved with ${c.name}'s take of the dagger (${otherDaggers} -> ${await countOf(o, DAGGER)})`); }
  await go(ctx, c, ANCHOR, SHRINE, { ...AT.shrine, x: AT.shrine.x + dx }, 'the walk back to Yasammidan');
  if (o) await go(ctx, o, ANCHOR, SHRINE, { ...AT.shrine, x: AT.shrine.x + dx + 80 }, 'the bystander follows');
  await toFoot(ctx, c, dx);
  if (!(await stageWithin(c, QUEST, 30, 60_000))) {
    f.add(`${c.name}: the statue's distance check did not write ${QUEST} 30 with the dagger at its foot (engine journal ${await stageNow(c, QUEST)})`);
  }
  await atStatue(ctx, c, STATUE, QUEST, 40, { what: "Mehrunes Dagon's statue (the Razor)" });
  if ((await countOf(c, DAGGER)) !== 0) f.add(`${c.name} still holds the rusty dagger after the Razor (RemoveItem)`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer('-15,14')) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const f = findings(ctx);
  let { a, b, boot } = await pairCleared(ctx, 'dmd', SHRINE);
  for (const c of [a, b]) {
    assert.equal(await stageNow(c, QUEST), null, `${c.name} already has ${QUEST}`);
    for (const it of [DAGGER, RAZOR]) assert.equal(await countOf(c, it), 0, `${c.name} already holds ${it}`);
  }
  await Promise.all([toughen(ctx, a, 4), toughen(ctx, b, 4)]);

  // --- 1-3. A's quest, B along.
  await toFoot(ctx, b, 150);
  await playQuest(ctx, f, a, b, 0);
  await statueQuiet(ctx, f, b, STATUE, "A's audiences");
  await oneEach(ctx, f, a, b, RAZOR, "Mehrunes Dagon's reward");
  if ((await stageNow(b, QUEST)) !== null) f.add(`A's quest wrote B's ${QUEST}: ${await stageNow(b, QUEST)}`);
  ctx.log("ok: A holds Mehrunes' Razor (40); B holds nothing");

  // --- 4. B's quest.
  await playQuest(ctx, f, b, null, 150);
  await oneEach(ctx, f, b, a, RAZOR, "Mehrunes Dagon's reward", 1);
  if ((await stageNow(a, QUEST)) !== 40) f.add(`B's quest moved A's ${QUEST} to ${await stageNow(a, QUEST)}`);
  if ((await countOf(a, DAGGER)) !== 0) f.add(`A holds a rusty dagger again after B's quest`);

  // --- 5. relog and the records.
  [a, b] = await closeOut(ctx, f, a, b, 'dmd', boot, { quest: QUEST, stage: 40, artifact: RAZOR, gone: DAGGER });
  f.check("Mehrunes Dagon's quest for two players");
  ctx.log("PASS: each character took Mehrunes Dagon's charge by its own box, took its own rusty dagger from the same remains and holds one Mehrunes' Razor; the records and a relog kept both");
}
