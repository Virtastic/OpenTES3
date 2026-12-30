// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2429: A FRIEND'S STANDING STONE, AND A BODY IN THE MANOR. Two mends of the release of Christmas 2026 on which a quest hangs and that no scenario played. S2429_ONLY=212401 plays only that part.
//   212401 (2124, OT3-3237) Bloodmoon's main quest. A and B, a party, stand at two of the six stones; A lays a hand on each and B after them, and both have BM_Sun 10 and BM_Trees 10. Then they part. B comes back alone with the
//          errand of the sun done, and after a login with that of the trees. WANTED: each stone takes it from B (100, the gift's BM_Stones, one more in `stones`), and afterwards A's sun stone takes A's.
//          s1747 has every friend open each stone with their own hand, so it cannot see this.
//   149001 (1490, OT3-2687) MS_Warlords_a. A has talked to Olvyne in the Vacant Manor and is out in Godsreach when the script of two days later kills Dovor Oren. B, a stranger, stays in the manor.
//          WANTED: A finds the body where he stood, a hand on it writes 40, it lies there after a login too, and for B he stands and lives.
// WHERE IT IS RED (by reading; no such build has been played). Both mends are in the release (40fbfa0f6), so NO BUILD OF TODAY HAS TO BE RED.
//   212401 is red on no build we know: until 28 December it asked that B is credited the 10 by A's hand, and the server never does that (the first step of a quest is not handed on).
//   149001 on 1a78321e0^, server: nobody lies in the manor, and MS_Warlords_a stays at 35.
// NOT JUDGED, 212401: a stone gave one of them no 10; the party did not end; an errand's stage did not land. 149001: the script did not run (35 never came), or Dovor was gone or dead before it.
// SEAMS (logged): quest: for BM_Stones 50, for each errand's last stage and for MS_Warlords_a 30, Player->Position and PositionCell for the ways, activate: is the hand, StartScript Warlord_aScript as Olvyne's line has it, and
//   its own count of days set to 2 (two nights are not slept). Everything the script does then, it does itself.
// NOT PLAYED: the other four stones and the two other things the mend of 2124 names (the horker of BM_Water 50, Malacath's statue), what is on the body, MS_Thief's two bodies, a friend beside A in the manor.
// RETAIL DATA with Tribunal and Bloodmoon, phase tables, managed peer, TEST_HOOKS. About 9 and 6 minutes, a guess. Unrun at commit time. Pinned by server/test/s2429plan.test.ts.
import { BOOT, SCRIPT_CLASSES_RULES, partyUp, rowOf, waitClasses } from './_phase.mjs';
import { LONG, STEP, partySizeExpr, relogFresh, stageOf } from './_journey.mjs';
import { closeWindows } from './_dayone.mjs';
import { W } from './_realfight.mjs';
import { activateAnswer } from './_hookanswer.mjs';
import { gOf, goInto, goOut, seam, seamStage, skipWithoutBloodmoon } from './_solstheim.mjs';
import { Unjudged, ofPlayer, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { SIX } from './s1747-skaal-stones-counted-for-the-friend.mjs';

export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES; // as on the live server: both stones' scripts and the manor's are the client's own
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 34 * 60_000;
export const CLAIMS = {
  212401: 'a standing stone a friend has opened opens for the other too, and takes the errand of each',
  149001: 'somebody a script killed while the player was away lies there when they come back',
};
export const NEEDS = {}, ORDER = [212401, 149001], EXTRA = [];
export const LIMIT_MS = { 212401: 16 * 60_000, 149001: 11 * 60_000 };
export const HALL = 'Skaal Village, The Greathall', CHAIR = 'furn_chieftains_chair', IN_HALL = { x: -27, y: -20, z: -230 }; // s1747's
export const [SUN, TREES] = ['bm_sun', 'bm_trees'].map((q) => SIX.find((s) => s.quest === q));
export const MANOR = 'Mournhold, Vacant Manor', TOWN = 'Mournhold, Godsreach', DOOR = 'ex_mh_door_02', DEAD = 'dovor oren', WARLORDS = 'ms_warlords_a', SCRIPT = 'warlord_ascript';
/** Before the manor's door, where he stands, and the free floor beside him. */
export const OUTSIDE = { x: -1156, y: 1968, z: 282 }, LIES = { x: -203, y: 430, z: -367 }, BESIDE = { x: -110, y: 400, z: -360 };
export const LOOKS = { 212401: [['bm_stones', SUN.quest, TREES.quest], [], /quest\.|party\.|player\.death/], 149001: [[WARLORDS, 'ms_warlords'], [DEAD, 'olvyne dobar'], /script|quest\.|phase\./] };

/** What one hand on a stone did. `before`, `after`: { quest, stones, count }; `gift`: the stage of BM_Stones it gives. null = it took the errand. */
export function judgeStone({ before, after, gift }) {
  if (after.quest === before.quest) return `the stone did not take the errand (it stays at ${after.quest})`;
  const off = [after.quest === 100 ? null : `the ritual reads ${after.quest}`, after.stones === gift ? null : `BM_Stones reads ${after.stones}, not ${gift}`, after.count === before.count + 1 ? null : `the count went from ${before.count} to ${after.count}`].filter(Boolean);
  return off.length ? off.join(', ') : null;
}
/** Dovor as a page shows him ({ x, y, dead } or null) to whoever the script killed him for. null = he lies where he stood. */
export function judgeBody(row) {
  if (!row) return 'nobody lies in the manor';
  if (row.dead !== true) return 'he stands there and lives';
  const off = Math.round(Math.hypot(row.x - LIES.x, row.y - LIES.y));
  return off > 300 ? `the body lies ${off} units from where he stood` : null;
}

const read = async (c, s) => ({ quest: Number(await stageOf(c, s.quest) ?? 0), stones: Number(await stageOf(c, 'bm_stones') ?? 0), count: await gOf(c, 'stones') });
/** `c`'s hand on the stone with the errand done, twice if need be. */
async function lay(ctx, P, c, s) {
  const before = await P.setup(`${c.name}'s errand for ${s.stone}`, async () => { await seamStage(ctx, c, s.quest, s.ready, 'the errand itself (s729 names it)'); await ctx.sleep(2_000); return await read(c, s); });
  return await P.setup(`${c.name}'s hand on ${s.stone}`, async () => {
    let after = before;
    for (let i = 0; i < 2 && after.quest === before.quest; i++) {
      await activateAnswer(ctx, c, s.stone);
      await until(ctx, async () => (await read(c, s)).quest !== before.quest, 12_000);
      await ctx.sleep(3_000);
      after = await read(c, s);
    }
    ctx.log(`   ${c.name} at ${s.stone}: ${JSON.stringify(before)} -> ${JSON.stringify(after)}`);
    return judgeStone({ before, after, gift: s.gift });
  });
}
/** The global script SCRIPT as this engine holds it: { running, vars }, or null. */
async function script(ctx, c) {
  const nonce = String(Date.now() % 1e9);
  await c.cmd(`gscript:${SCRIPT}:${nonce}`);
  return await until(ctx, async () => { const p = JSON.parse(String(await c.eval('window.omw.state.globalScript||"null"'))); return String(p?.nonce) === nonce ? p : null; }, 6_000, 300);
}

export const PARTS = {
  async 212401(ctx, P) {
    const boot = { ...BOOT, startCell: HALL };
    const { a, b } = await P.setup('two friends in the Greathall', async () => {
      const { cs: [a, b] } = await players(ctx, P, 'stone', HALL);
      for (const c of [a, b]) await waitClasses(c);
      await strong(ctx, P, [a, b], 3);
      await partyUp(ctx, a, [[b, 'stone-b']]);
      for (const c of [a, b]) await seamStage(ctx, c, 'bm_stones', 50, "Tharsten's and Korst's talks (s721)");
      return { a, b };
    });
    await P.setup('A opens two stones, and B after them', async () => {
      let via = CHAIR;
      for (const s of [SUN, TREES]) {
        for (const c of [a, b]) await goOut(ctx, c, via, c === a ? s.at : { ...s.at, y: s.at.y - 120 }, s.cell);
        via = s.stone;
        for (const c of [a, b]) if (Number(await stageOf(c, s.quest) ?? 0)) throw new Unjudged(`${c.name} has ${s.quest} already`);
        await ctx.sleep(3_000);
        for (const c of [a, b]) await c.keyHold(W, 250).catch(() => {}); // credit asks for somebody at the keyboard
        await activateAnswer(ctx, a, s.stone);
        if (!await until(ctx, async () => Number(await stageOf(a, s.quest)) === 10, STEP)) throw new Unjudged(`${a.name} did not get ${s.quest} 10 from their own hand`);
        await ctx.sleep(5_000);
        // The first step of a quest is not handed on (OT3-90: who never started it is not eligible): B opens the stone with their own hand, and it must still answer.
        if (Number(await stageOf(b, s.quest) ?? 0)) P.fault(`${b.name} was given the first step of ${s.quest} by A's hand`);
        await activateAnswer(ctx, b, s.stone);
        for (const c of [a, b]) if (!await until(ctx, async () => Number(await stageOf(c, s.quest)) === 10, STEP)) throw new Unjudged(`${c.name} did not get ${s.quest} 10 from the stone`);
        await ctx.sleep(3_000);
      }
      await a.cmd('social:PartyLeave:');
      for (const c of [a, b]) await c.waitFor(partySizeExpr(0), STEP, `${c.name} is in no party`);
      await goInto(ctx, a, TREES.stone, HALL, IN_HALL);
      await goOut(ctx, b, TREES.stone, SUN.at, SUN.cell);
      await ctx.sleep(3_000);
    });
    const first = await lay(ctx, P, b, SUN);
    ofPlayer(ctx, P, 212401, b, first && `alone at the sun stone A had opened: ${first}`, 'the sun stone took it');
    const again = await P.setup('B logs in again and goes to the trees', async () => {
      await goInto(ctx, b, SUN.stone, HALL, IN_HALL);
      await ctx.sleep(5_000);
      P.off(b);
      const c = await relogFresh(ctx, b, 'stone-b', boot);
      P.on(c);
      await waitClasses(c);
      await strong(ctx, P, [c], 3);
      await goOut(ctx, c, CHAIR, TREES.at, TREES.cell);
      await ctx.sleep(3_000);
      return c;
    });
    // BM_Stones is never written lower: the trees give 64, below the sun's 68.
    const second = await lay(ctx, P, again, first ? TREES : { ...TREES, gift: SUN.gift });
    ofPlayer(ctx, P, 212401, again, second && `after a login, at the tree stone A had opened: ${second}`, 'the tree stone took it, after a login');
    await P.setup("A goes to the sun stone B has finished", async () => { await goOut(ctx, a, CHAIR, SUN.at, SUN.cell); await ctx.sleep(3_000); });
    const own = await lay(ctx, P, a, SUN);
    ofPlayer(ctx, P, 212401, a, own && `their own errand at the sun stone, after B's: ${own}`, "B's hand did not use up A's stone");
  },

  async 149001(ctx, P) {
    const { a, b } = await P.setup('two strangers in the manor', async () => { const { cs: [a, b] } = await players(ctx, P, 'manor', MANOR); for (const c of [a, b]) await waitClasses(c); return { a, b }; });
    await P.setup('A has talked to Olvyne and goes out, and the two days pass', async () => {
      for (const c of [a, b]) { const r = await until(ctx, () => rowOf(c, DEAD), LONG); if (!r || r.dead === true) throw new Unjudged(`${c.name}: ${DEAD} does not stand there at the start`); }
      await seamStage(ctx, a, WARLORDS, 30, "Olvyne's promise to think it over");
      seam(ctx, a, `StartScript ${SCRIPT}, the other half of her line`);
      await a.cmd(`mwscript:${DEAD}:StartScript ${SCRIPT}`);
      if (!await until(ctx, async () => Number((await script(ctx, a))?.vars?.daysgoneby) === 1, 20_000)) throw new Unjudged(`${SCRIPT} does not run, or did not count its first day`);
      await goInto(ctx, a, DEAD, TOWN, OUTSIDE);
      seam(ctx, a, "the script's own count of days set to 2");
      await a.cmd(`mwscript:${DOOR}:set ${SCRIPT}.daysgoneby to 2`);
      if (!await until(ctx, async () => Number(await stageOf(a, WARLORDS)) === 35, STEP)) throw new Unjudged(`the script did not write ${WARLORDS} 35: ${JSON.stringify(await script(ctx, a))}`);
      await ctx.sleep(5_000);
    });
    const back = (c, via) => goInto(ctx, c, via, MANOR, BESIDE);
    const body = async (c) => { await until(ctx, async () => !judgeBody(await rowOf(c, DEAD)), 30_000); return await rowOf(c, DEAD); };
    const found = await P.setup('A comes back', async () => { await back(a, DOOR); await ctx.sleep(4_000); return judgeBody(await body(a)); });
    let wrong = found;
    if (!wrong) {
      await P.setup('A lays a hand on him', async () => { await activateAnswer(ctx, a, DEAD); await until(ctx, async () => Number(await stageOf(a, WARLORDS)) === 40, 15_000); });
      const at = Number(await stageOf(a, WARLORDS));
      if (at !== 40) wrong = `a hand on the body left ${WARLORDS} at ${at}, not 40`;
      await closeWindows(ctx, a);
    }
    ofPlayer(ctx, P, 149001, a, wrong, 'the body lies there, and the quest goes on');
    const alive = await rowOf(b, DEAD);
    ofPlayer(ctx, P, 149001, b, !alive ? 'he is gone for a stranger' : alive.dead === true ? 'he is dead for a stranger' : null, 'he stands and lives for the stranger');
    if (found) return;
    const later = await P.setup('A logs in again', async () => {
      await ctx.sleep(5_000);
      P.off(a);
      const c = await relogFresh(ctx, a, 'manor-a', { ...BOOT, startCell: MANOR });
      P.on(c);
      await waitClasses(c);
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', LONG, 'the manor is simulated');
      return { c, wrong: judgeBody(await body(c)) };
    });
    ofPlayer(ctx, P, 149001, later.c, later.wrong && `after a login: ${later.wrong}`, 'it lies there after a login too');
  },
};

export default async (ctx) => { if (!skipWithoutBloodmoon(ctx)) await runParts(ctx, HALL, { id: 's2429', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2429_ONLY); };
