// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2369: THE PARTY PARTS IN THE MIDDLE OF A QUEST'S FIGHT, AND HE FIGHTS ON (findings 2554, 2557; OT3-3475, OT3-3479). Karrod in the throne room of Mournhold, TR_Champion 70. And a summon that
// fights on when its caster has gone. Two parts, S2369_ONLY=225001 plays only that one:
//   255701  B's quest sets Karrod on B, beside A, who leads the party. A strikes him, and he goes for A. B leaves the party. B sees Karrod as B's own story has him, new and whole.
//           WANTED: within FIGHTS_MS he comes for B, who has not touched him, and the server says it gave the order again (quest.fight_again).
//           RED WITHOUT THE MEND: he stands there calm for good, and the throne room stays barred until he is beaten.
//           NOT JUDGED: he comes without an order (then he came along with B, finding 765, and nothing was tested), or he never went for A.
//   225001  A's scamp and Khargol gro-Boguk (Dagon Fel, Vacant Tower), wounded by A, fight each other, and A goes away (finding 2250, OT3-3409). B stays in the tower and does nothing, so that it goes on.
//           WANTED: they fight on, and his wounds stay. RED WITHOUT THE MEND: he is healed to full as A leaves, and the scamp strikes him again; by reading so on the Christmas build, whose images
//           can play this as they are (S2369_ONLY=225001). The mend is the simulator's (peer image).
//           NOT JUDGED: the scamp came along with A, is gone, or struck too seldom afterwards; A has a bounty (then an NPC keeps no such table); he died.
//           NOT PLAYED: A dead instead of gone, and the allies of somebody commanded (finding 2251): the host test has both (openmw/apps/openmw/mwmp/test/aggro_test.cpp).
// The two stories of 255701 differ on purpose (only B's has brought the King back, TR_Bamz 100): with the same story both would go on seeing the same Karrod.
// THE MENDS ARE ON OTHER BRANCHES (NEEDS): until they are in this tree the run is a SKIP, and a part is played all the same when it is named.
// NOT PLAYED: being thrown out, the leader's line that drops, a leader who walks in later, and whoever stands calm because a spell had calmed him (questfightleft1378.test.ts, questrest2557.test.ts).
// s2158 has the same fight left by Recall, by death and by a reload.
// SEAMS (logged): the stages, the way into the throne room, the script's own line by mwscriptas: (the day's wait and the King's two answers are s714's), A's blows by hitn:, health kept up; for the scamp the spell
// is given (the cast is real), and so is the Intervention A leaves by.
// RETAIL DATA (Morrowind + Tribunal), real tables, managed peer, TEST_HOOKS. Two clients, about 7 and 5 minutes. Unrun at commit time. Pinned by server/test/s2369plan.test.ts.
import assert from 'node:assert/strict';
import { SCRIPT_CLASSES_RULES, partyUp, rowOf, srvEvents, standingExpr, waitClasses } from './_phase.mjs';
import { LONG, STEP, cellOf } from './_journey.mjs';
import { snapTo } from './_dayone.mjs';
import { focus } from './_realfight.mjs';
import { PETS, parseHit, petOf, summoned } from './_sides.mjs';
import { TRIBUNAL, jump, seam, stageByHook } from './_trib.mjs';
import { Unjudged, hurtWithin, inTree, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { MARK as KHARGOL, PLACE as TOWER, STAND } from './s2190-two-swords-of-one-kind.mjs';

export const managedPeer = true;
export const serverEnv = tablesEnv;
export const serverRules = SCRIPT_CLASSES_RULES;
export const bootTimeoutMs = 420_000;
export const CLAIMS = { 255701: "a quest's opponent fights on when the party parts", 225001: 'the enemy my summon fights keeps its wounds when I go away' };
export const NEEDS = { 255701: ['server/src/core/calledout.ts', 'private parted('], 225001: ['openmw/apps/openmw/mwmp/aggro.hpp', 'inline Presence onlySummons('] };
export const { ORDER, EXTRA } = inTree([255701, 225001], NEEDS);
export const LIMIT_MS = { 255701: 14 * 60_000, 225001: 10 * 60_000 };
export const timeoutMs = 27 * 60_000;
export const LOOKS = { 255701: [['tr_champion', 'tr_bamz'], ['karrod'], /quest\.fight_again|phase\.fork/], 225001: [[], [KHARGOL], /aggro (reset|drop)|phase\.fork/] };
export const HALL = 'Mournhold, Royal Palace: Reception Area', THRONE = 'Mournhold, Royal Palace Throne Room', KARROD = 'karrod', KING = 'king hlaalu helseth';
export const THRONE_AT = { x: 1, y: 995, z: -44 };
export const HALL_DOOR = 'in_mh_door_02';
export const KARROD_AT = { x: -188, y: -49, z: -93 };
export const FIGHTS_MS = 45_000;

/** The end of it: null = held, or [is it a verdict?, why]. */
export function judge({ hurt, orders }) {
  if (hurt && orders > 0) return null;
  if (hurt) return [false, `he came for B (${hurt}) without an order: he came along, or somebody else struck`];
  return [true, `B left the party and Karrod stood calm for ${FIGHTS_MS / 1000} s (orders given again: ${orders})`];
}

export const WOUND = 55, WATCH_MS = 20_000, SCAMP_MS = 60_000;
const forgave = new RegExp(`\\[mp\\] aggro reset: ${KHARGOL}\\b.* healed=1`, 'i');
/** He strikes somebody else than the scamp: B is in the fight then, and nothing is healed on any build. */
const strikesB = (l) => { const h = parseHit(l); return !!h && h.by === KHARGOL && !PETS.a.re.test(h.victim); };
const scampHit = (l) => { const h = parseHit(l); return !!h && h.ok && h.victim === KHARGOL && PETS.a.re.test(h.by); };
/** What the simulator said from A's cast on (`late`: from three seconds after A had gone; until then he strikes A), and his health on B's page before and after. null = held, or [is it a verdict?, why]. */
export function judgeSummon({ lines, late, before = null, after = null }) {
  const healed = lines.findIndex((l) => forgave.test(l)), on = healed < 0 ? 0 : lines.slice(healed + 1).filter(scampHit).length;
  if (late.some(strikesB)) return [false, 'he went for somebody else than the scamp: the fight went on for another reason'];
  if (on) return [true, `he was healed to full when A had gone, and the scamp struck him ${on} time(s) after that`];
  if (healed >= 0) return [false, 'he was healed when the scamp struck no more: it was gone, or beaten'];
  const n = late.filter(scampHit).length;
  if (n < 2) return [false, `only ${n} blow(s) of the scamp after A had gone`];
  return before !== null && after !== null && after > before + 10 ? [true, `his health went from ${before} to ${after} while the scamp struck him ${n} times`] : null;
}

export const PARTS = {
  async 255701(ctx, P) {
    const { cs: [a, b] } = await P.setup('two friends in the palace', () => players(ctx, P, 'part', HALL));
    const [, letB] = await P.setup('both can take his blows', async () => { for (const c of [a, b]) await waitClasses(c); return strong(ctx, P, [a, b], 5); });
    await P.setup('the party, each with a story of their own', async () => {
      await stageByHook(ctx, b, 'tr_bamz', 100, 'it brings the King back, in B\'s story only');
      for (const c of [a, b]) await stageByHook(ctx, c, 'tr_champion', 70, "the King's word");
      for (const c of [a, b]) {
        await jump(ctx, c, HALL_DOOR, THRONE, THRONE_AT, 'the door between the two rooms');
        await c.waitFor(standingExpr(KARROD), LONG, `${c.name} sees Karrod`);
      }
      await b.waitFor(standingExpr(KING), LONG, 'B sees the King'); // before the party: beside A it is A's world, without him
      await partyUp(ctx, a, [[b, 'part-b']]);
      if (!await until(ctx, async () => !await b.eval(standingExpr(KING)), LONG)) throw new Error("B still sees the King, whom A's story does not have: the two stories are one here");
    });
    await P.setup('Karrod goes for B, whose quest set him on B', async () => {
      letB();
      seam(ctx, b, 'karrod->StartCombat Player, run as KarrodMovement');
      await b.cmd(`mwscriptas:karrodmovement:${KARROD}:StartCombat Player`);
      if (!await hurtWithin(ctx, b, FIGHTS_MS)) throw new Error('he never came for B');
    });
    await P.setup('A strikes him, and he goes for A', async () => {
      await b.cmd('sethp:300');
      await snapTo(ctx, b, THRONE_AT, { cell: THRONE, within: 400, what: 'the far end of the room' });
      seam(ctx, a, 'A stands beside Karrod and strikes him by hitn:');
      await snapTo(ctx, a, { x: KARROD_AT.x + 90, y: KARROD_AT.y + 90, z: KARROD_AT.z }, { cell: THRONE, within: 1_200, what: 'beside Karrod' });
      // B unhurt for eight seconds while A strikes: he has turned to A.
      const turned = await until(ctx, async () => {
        for (let i = 0; i < 3; i++) { await a.cmd(`hitn:${KARROD}:15`); await ctx.sleep(400); }
        return !await hurtWithin(ctx, b, 8_000);
      }, 60_000);
      if (!turned) throw new Error('he never let go of B');
    });
    const orders = () => srvEvents(ctx, 'quest.fight_again').filter((e) => e.result === 'forwarded' && e.from === b.name).length, before = orders();
    await P.setup('B leaves the party', async () => {
      await b.cmd('social:PartyLeave:');
      await b.waitFor(`(JSON.parse(window.omw.state.party||'{}').members||[]).length < 2`, STEP, "B has left A's party");
      await b.waitFor(standingExpr(KARROD), LONG, 'B sees the Karrod of their own story');
    });
    const seen = { hurt: await hurtWithin(ctx, b, FIGHTS_MS), orders: orders() - before }, wrong = judge(seen);
    ctx.log(`  after the parting: B's health ${seen.hurt ?? 'untouched'}, orders given again ${seen.orders}`);
    if (wrong && !wrong[0]) throw new Unjudged(wrong[1]);
    assert.equal(wrong, null, wrong?.[1]);
  },
  async 225001(ctx, P) {
    const said = () => srvEvents(ctx, 'simpeer.output', 1e9).map((e) => String(e.text ?? ''));
    const { cs: [a, b] } = await P.setup('A beside him, B elsewhere in the tower', async () => {
      const r = await players(ctx, P, 'pet', TOWER), [c] = r.cs;
      await strong(ctx, P, [c], 4);
      await c.cmd(`snapto:${STAND.x},${STAND.y},${STAND.z + 8}`);
      for (const x of r.cs) await x.waitFor(standingExpr(KHARGOL), LONG, `${x.name} sees ${KHARGOL}`);
      // One party, one fight: alone it is A's own copy of him, and ends with the last of its players in the room (28 December).
      await partyUp(ctx, c, [[r.cs[1], 'pet-b']]);
      return r;
    });
    const hp = async () => { const t = await rowOf(b, KHARGOL); return t && !t.dead && Number.isFinite(Number(t.hp)) ? Math.round(t.hp) : null; };
    const { gone, late, before } = await P.setup("A's scamp fights him, and A goes away", async () => {
      await focus(a);
      await a.cmd('setskill:mysticism:100'); // the Intervention below
      await summoned(ctx, a, PETS.a);
      const t0 = Date.now(), n0 = said().length;
      seam(ctx, a, `${KHARGOL} is wounded by hitn:, ${WOUND} twice`);
      for (let i = 0; i < 2; i++) { await a.cmd(`hitn:${KHARGOL}:${WOUND}`); await ctx.sleep(1_000); }
      if (!await until(ctx, () => said().slice(n0).some(scampHit), 25_000)) throw new Error('the scamp never struck him');
      const bounty = Number(await a.eval('window.omw.state.bounty||"0"')) || 0;
      if (bounty) throw new Error(`A has a bounty of ${bounty}`);
      // By an Intervention, which takes nobody along. (28 December: a jump to the foot of the tower took the scamp down with A, as a hatch in one room does, and from there it came along.)
      const was = await hp(), n = said().length;
      await a.cmd('learnspell:almsivi intervention');
      const away = async () => { const at = await cellOf(a); return at !== '' && at.toLowerCase() !== TOWER.toLowerCase(); };
      for (let i = 0; i < 5 && !await away(); i++) {
        await a.cmd(`setmp:${a.mpPool}`);
        await a.cmd('stance:spell');
        await ctx.sleep(700);
        await a.cmd('press:500');
        await until(ctx, away, 4_000, 300);
      }
      if (!await away()) throw new Error("A's Intervention never took");
      seam(ctx, a, `away by Almsivi Intervention, a real cast, to ${await cellOf(a)}; the scamp stays`);
      const left = SCAMP_MS - 8_000 - (Date.now() - t0);
      if (left < 8_000) throw new Error('the scamp has too little time left');
      await ctx.sleep(3_000);
      const later = said().length;
      await ctx.sleep(Math.min(WATCH_MS, left - 3_000));
      return { gone: n, late: later, before: was };
    });
    const after = await hp(), all = said(), seen = { lines: all.slice(gone), late: all.slice(late), before, after };
    ctx.log(`   after A had gone: ${seen.lines.filter(scampHit).length} blow(s) of the scamp, ${seen.late.filter(scampHit).length} of them from 3 s after it on; forgiven and healed ${seen.lines.filter((l) => forgave.test(l)).length} time(s); his health for B ${before} -> ${after}`);
    if (await petOf(a, PETS.a)) throw new Unjudged('the scamp came along with A');
    const wrong = judgeSummon(seen);
    if (wrong && !wrong[0]) throw new Unjudged(wrong[1]);
    assert.equal(wrong, null, wrong?.[1]);
  },
};

export default async (ctx) => {
  if (!TRIBUNAL) { ctx.log('SKIP: Morrowind.esm + Tribunal.esm required in play/mwdata'); return; }
  await runParts(ctx, '2,-13', { id: 's2369', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2369_ONLY);
};
