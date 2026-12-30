// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2379: THE PARTY CHANGES BESIDE SOMEBODY, AND HE IS GONE. Seyda Neen; one friend's story has no Vodunius Nuccius there (MS_Nuccius), the others' has. A party sees one world, so he stands for all of
// them, or for none, by who leads. Two parts, and a third of the same kind in Solstheim. S2379_ONLY=254801 plays only that one.
//   254801. Finding 2548 (OT3-3417), three friends. B talks to Vodunius, A hands the lead to C, whose story has him gone. He goes from A's screen (the sign that C's world is the party's now).
//           WANTED: for B, who talks, he stays, and the talk stays open; within OVER_MS after the goodbye he is gone for B too. RED: he vanishes in the middle of the talk, or never.
//   206901. Finding 2069 (OT3-3416), two friends. A leads Fargoth, B walks with them; B's own story has no Vodunius, so B's world is another than A's. B leaves the party beside them.
//           The walk is AWAY units long before that. WANTED: within PART_MS B sees Fargoth, within AT_HOME of his place in the game's files, and A's goes on following A.
//           RED: he is nowhere for B until B walks away and comes back, or B sees him where A's stands.
// NOT JUDGED: the two stories did not differ on the screen; the lead was not handed over; Fargoth did not follow A, or did not get AWAY from his place.
//   227201. Finding 2272 in one session (OT3-3428), two friends in the Gloomy Cave. A's BM_WolfGiver is at 30 and leads, B's is at 10: the witch stands there for B only because of A. B talks to her, and her
//           first line (she writes 40 in the first talk one ever has with her, and never again) is refused, rightly. B talks to her again without leaving the game. WANTED: the same line, refused again; and once
//           B's own quest is at 30, the line once more, and 40 stays. RED: she only says goodbye, and B's quest is at its end.
//           The line is known by what the server says of it (quest.talk_journal_corrected), for a talk she opens by herself has no INFO in the bot's report. The mend is on ot3-jan-walk.
//           SEAMS: both stages and PCWerewolf 1, as in s1463, which plays the way there (the raven).
// BOTH MENDS ABOVE ARE ON ot3-jan-quest AND NOT YET HERE: until then each part is red, and played only when it is named (NEEDS, inTree of _parts.mjs).
// HOOKED (logged as SEAM): Vodunius taken out of one story as his own script does it (setenabled:, s206), Fargoth's walk (escort:, s1682: no line of his asks anybody along), the ways to them.
// NOT PLAYED: the lead given to the one who talks, Sync Up, the leader who leaves, a friend whose quest it is as well (talkjoined2098.test.ts, partedworlds2069.test.ts).
// Pinned by server/test/s2379plan.test.ts. RETAIL DATA + phase tables + managed peer + TEST_HOOKS. About 6, 6 and 5 minutes, a guess. Unrun at commit time.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { readRecords, zstr } from '../../server/tools/esm-reader.mjs';
import { BOOT, FARGOTH, ROOT, SCRIPT_CLASSES_RULES, VODUNIUS, goneExpr, memberAcct, partyUp, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { LONG, STEP } from './_journey.mjs';
import { goodbye, talkTo } from './_dialogue.mjs';
import { seam } from './_trib.mjs';
import { aiProbeUntil } from './_companion.mjs';
import { snapTo } from './_dayone.mjs';
import { seamGlobal, seamStage, stageIs } from './_solstheim.mjs';
import { inTree, low, runParts, tablesEnv, until } from './_parts.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const CLAIMS = {
  254801: 'the lead is handed over while I talk, and the one I talk to stays until we are done',
  206901: 'I leave the party beside the one my friend leads, and he stands there for both of us',
  227201: 'the witch I greeted too early, beside a friend, says her first line again when it is my turn',
};
export const NEEDS = { 254801: ['server/src/phase/partyphase.ts', 'private heldByTalk('], 206901: ['server/src/phase/escort.ts', 'const unseen = (c: string)'], 227201: ['server/src/core/quests.ts', "sendEvent('TalkNotCounted'"] };
export const { ORDER, EXTRA } = inTree([254801, 206901, 227201], NEEDS);
export const LIMIT_MS = { 254801: 10 * 60_000, 206901: 11 * 60_000, 227201: 9 * 60_000 };
export const timeoutMs = 32 * 60_000;
export const TOWN = '-2,-9', TALK_MS = 15_000, OVER_MS = 20_000, PART_MS = 20_000, AWAY = 1_500, AT_HOME = 700;

/** For five seconds after a goodbye the server counts the last one spoken to as the speaker of what comes (RECENT_LOCK_MS, quests.ts). The raven's word by the hook 0.3 s after B left the witch was
 *  taken for HER line (26 December): she counted as met, and her first line was over. A player gets it from the raven, elsewhere, in a talk of its own. So the hook waits that long. */
export const GOODBYE_MS = 8_000;
export const CAVE = 'Solstheim, Gloomy Cave', WITCH = 'glenmoril_witch_cave', BY_WITCH = { x: 300, y: 940, z: -179 }, WOLF = 'bm_wolfgiver', SENT = 30, SAID = 40, EARLY = 10; // s1463
const V = VODUNIUS.id, F = FARGOTH.id;
export const TO = { x: -12288, y: -69632, z: 87 }; // s1682
export const beside = async (ctx, cs, rec) => {
  const at = await rowOf(cs[0], rec);
  if (!at) throw new Error(`${cs[0].name} does not see ${rec}`);
  for (const [i, c] of cs.entries()) await c.cmd(`snapto:${Math.round(at.x + 90 * Math.cos(i * 2))},${Math.round(at.y + 90 * Math.sin(i * 2))},${Math.round(at.z + 8)}`);
  await ctx.sleep(4_000);
};
/** `cs` in town; Vodunius is gone from the story of the last of them, and stands there for it again beside the first, who leads. `before`: what each has of their own before the party. s2411 has it too. */
export async function twoStories(ctx, P, tag, n, before = async () => {}) {
  const cs = await Promise.all(['a', 'b', 'c'].slice(0, n).map((x) => ctx.launchClient(`${tag}-${x}`, '', { retail: true, joinTimeoutMs: 420_000 }).then((c) => { P.on(c); return c; }))); // in the street
  await Promise.all(cs.map((c) => c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 180_000, `${c.name} sees Seyda Neen`)));
  const lead = cs[0], other = cs.at(-1);
  await Promise.all(cs.flatMap((c) => [V, F].map((r) => c.waitFor(standingExpr(r), LONG, `${c.name} sees ${r}`))));
  seam(ctx, other, `${V} gone as his own script does it at MS_Nuccius 100`);
  await other.cmd(`setenabled:${V}:0`);
  await other.waitFor(goneExpr(V), STEP, `${V} is gone from ${other.name}'s screen`);
  await ctx.sleep(3_000);
  await before(cs);
  await beside(ctx, cs, F);
  await partyUp(ctx, lead, cs.slice(1).map((c, i) => [c, `${tag}-${'bc'[i]}`]));
  await other.waitFor(standingExpr(V), LONG, `${other.name} sees ${V} again, in the leader's world`);
  return cs;
}

/** Where the game's files place `id`, the first time they do, or null. */
export function placeOf(records, id) {
  for (const r of records) {
    if (r.type !== 'CELL') continue;
    let who = null; // behind the first FRMR each NAME begins a ref, and its DATA are six numbers
    for (const [k, d] of r.subs.slice(Math.max(0, r.subs.findIndex(([n]) => n === 'FRMR')))) {
      if (k === 'FRMR') who = null; else if (k === 'NAME') who = zstr(d).toLowerCase();
      else if (k === 'DATA' && who === id && d.length === 24) return { x: d.readFloatLE(0), y: d.readFloatLE(4), z: d.readFloatLE(8) };
    }
  }
  return null;
}
const off = (row, at) => row ? Math.round(Math.hypot(row.x - at.x, row.y - at.y)) : null;

export const PARTS = {
  async 254801(ctx, P) {
    const [a, b, c] = await P.setup('a party of three, and C\'s story has him gone', () => twoStories(ctx, P, 's79lead', 3));
    await P.setup('B talks to him', async () => {
      await beside(ctx, [a, b, c], V);
      await talkTo(ctx, b, V);
    });
    await P.setup('A hands the lead to C', async () => {
      const acct = await memberAcct(a, c.name);
      assert.ok(acct, "A's party does not list C");
      await a.cmd(`social:PartyLead:${acct}`);
      for (const x of [a, b, c]) await x.waitFor(`JSON.parse(window.omw.state.party||'{}').leader === ${JSON.stringify(acct)}`, STEP, `${x.name}: C leads`);
      await a.waitFor(goneExpr(V), LONG, 'A sees that he is gone: C\'s world is the party\'s');
    });
    const talks = async () => String(await b.eval('window.omw.state.uiMode||""')) === 'Dialogue';
    const lost = await until(ctx, async () => await b.eval(goneExpr(V)) ? 'he was gone from the screen' : !await talks() ? 'the talk was closed' : null, TALK_MS, 500);
    if (lost) assert.fail(`C leads, and in the middle of B's talk with him ${lost}`);
    await goodbye(b);
    assert.ok(await b.waitFor(goneExpr(V), OVER_MS, 'he goes').then(() => true, () => false), `the talk is over for ${OVER_MS / 1000} s, and B still stands in the world of A, who does not lead`);
  },
  async 206901(ctx, P) {
    const [a, b] = await P.setup("a party of two, and B's story has Vodunius gone", () => twoStories(ctx, P, 's79walk', 2));
    const follows = (s) => /Follow|Escort/.test(s);
    const escort = await P.setup('Fargoth goes along with A', async () => {
      const me = String(await a.eval('window.omw.state.playerId||""')), t0 = Date.now();
      await beside(ctx, [a, b], F);
      seam(ctx, a, `${F} is asked along by the escort: hook in a real talk (s1682)`);
      await a.cmd(`dlg:${F}`);
      await a.waitFor('/"granted":true/.test(window.omw.state.dialogueLock||"")', STEP, 'A may talk to him');
      await a.cmd(`escort:${F}:${TO.x},${TO.y},${TO.z}`);
      await a.waitFor('/^sent:/.test(window.omw.state.followClaim||"")', STEP, 'the claim went out');
      await a.cmd('dlg:release');
      const e = await until(ctx, () => srvEvents(ctx, 'phase.escort', 1e9).find((x) => Date.parse(x.ts) >= t0 && String(x.player) === me), STEP);
      if (!e || e.members !== 2) throw new Error(`no walk of the two with him: ${JSON.stringify(e)}`);
      const f = await aiProbeUntil(ctx, a, F, follows, LONG);
      if (!f.ok) throw new Error(`he does not come along (${f.said})`);
      for (const x of [a, b]) await x.waitFor(standingExpr(F), STEP, `${x.name} has him beside them`);
      return e;
    });
    const home = await P.setup('the three are on their way', async () => {
      const at = placeOf(readRecords(join(ROOT, 'play', 'mwdata', 'Morrowind.esm')), F);
      if (!at) throw new Error('the game places no Fargoth');
      if (!await until(ctx, async () => { await beside(ctx, [a, b], F); return off(await rowOf(a, F), at) > AWAY; }, 120_000, 1_000)) throw new Error(`he is ${off(await rowOf(a, F), at)} units from his place, not ${AWAY}`);
      return at;
    });
    await P.setup('B leaves the party beside them', async () => {
      await b.cmd('social:PartyLeave:');
      await b.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length < 2`, STEP, 'B has left');
      await b.waitFor(goneExpr(V), LONG, "B is in B's own world again: no Vodunius");
    });
    await ctx.sleep(3_000);
    const atHome = async () => { const d = off(await rowOf(b, F), home); return d !== null && d < AT_HOME && await b.eval(standingExpr(F)); };
    const there = await until(ctx, atHome, PART_MS, 500), seen = off(await rowOf(b, F), home), withA = off(await rowOf(a, F), home);
    ctx.log(`   from his place in the game's files: B's ${seen ?? 'nowhere'}, A's ${withA ?? 'nowhere'}`);
    assert.ok(there, `B left the party, and ${PART_MS / 1000} s later Fargoth is ${seen === null ? 'nowhere for B' : `${seen} units from his place for B, and A's ${withA}`}`);
    await ctx.sleep(10_000);
    if (!await atHome()) P.fault(`B saw him at his place, and ten seconds later he is ${off(await rowOf(b, F), home) ?? 'gone'}`);
    const row = await rowOf(b, F);
    if (row && (row.n ?? 1) !== 1) P.fault(`B sees ${row.n} of him`);
    const ends = srvEvents(ctx, 'phase.escort_end', 1e9).filter((e) => e.id === escort.id), f = await aiProbeUntil(ctx, a, F, follows, STEP);
    if (!await a.eval(standingExpr(F)) || !f.ok || ends.length) P.fault(`he goes no further with A (${f.said}; ended ${JSON.stringify(ends)})`);
  },
  async 227201(ctx, P) {
    const boot = { ...BOOT, startCell: CAVE };
    const [a, b] = await P.setup('two friends in the cave, one of them sent there', async () => {
      const cs = await Promise.all(['a', 'b'].map((x) => ctx.launchClient(`s79witch-${x}`, '', boot).then((c) => { P.on(c); return c; })));
      await Promise.all(cs.map(async (c, i) => {
        await c.waitFor('window.omw.state.journalSynced === "true"', STEP, `${c.name}: the journal is there`);
        await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(low(CAVE))}`, 120_000, `${c.name} is in the cave`);
        await seamGlobal(ctx, c, 'PCWerewolf', 1, 's1463');
        await seamStage(ctx, c, WOLF, i ? EARLY : SENT, i ? 'the rumour, and no raven yet' : 'the raven has sent A');
      }));
      await cs[0].waitFor(standingExpr(WITCH), LONG, 'the witch stands there for A');
      if (!await cs[1].eval(goneExpr(WITCH))) throw new Error("the witch stands there for B before anybody has sent them, without A's world");
      await partyUp(ctx, cs[0], [[cs[1], 's79witch-b']]);
      await cs[1].waitFor(standingExpr(WITCH), LONG, "B sees her in the leader's world");
      return cs;
    });
    const refused = () => srvEvents(ctx, 'quest.talk_journal_corrected', 1e9).filter((e) => low(e.questId) === WOLF && e.refused === SAID && e.from === b.name).length;
    const talk = async () => { await talkTo(ctx, b, WITCH, { firstTalk: true }); await ctx.sleep(2_000); await goodbye(b).catch(() => {}); };
    await P.setup('B greets her too early', async () => {
      await snapTo(ctx, b, BY_WITCH, { cell: CAVE, within: 300, what: 'beside the witch' });
      await talk();
      if (!await until(ctx, refused, STEP)) throw new Error(`the server refused no ${WOLF} ${SAID}`);
    });
    await ctx.sleep(8_000); // the page has heard of it and looked around
    const n = refused();
    await talk();
    const again = await until(ctx, () => refused() > n, 15_000);
    if (!again) P.fault('B talks to her again, and she does not say her first line any more');
    await ctx.sleep(GOODBYE_MS);
    await P.setup('B is sent to her too', async () => { await seamStage(ctx, b, WOLF, SENT, 'the raven has sent B'); await ctx.sleep(8_000); });
    await talk();
    await stageIs(b, WOLF, SAID, 'sent to her, B hears her first line');
    await ctx.sleep(8_000);
    await stageIs(b, WOLF, SAID, 'and it stays');
    ctx.log(`   refused ${refused()} time(s) before, then ${WOLF} ${SAID}`);
  },
};
export const LOOKS = { 254801: [[], [V], /party|phase\.|dialogue/i], 206901: [[], [F, V], /party|phase\.escort/i], 227201: [[WOLF], [WITCH], /talk_journal|party|dialogue/i] };

export default (ctx) => runParts(ctx, '-2,-9', { id: 's2379', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2379_ONLY);
