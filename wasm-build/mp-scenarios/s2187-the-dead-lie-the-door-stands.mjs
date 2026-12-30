// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2187: WHAT HAPPENED BEFORE YOU CAME IS NOT PLAYED AGAIN BEFORE YOUR EYES (OT3-2679, OT3-2695), and an archer's copy leans into the
// aim (OT3-2705). Balmora, Lucky Lockup, the lower rooms; two clients in a party, B is the one who looks.
//   1. A and B stand in the passage. A draws a bow steeply up, then steeply down: B's engine has A's copy lean by that much (2705).
//      Then A throws a star: the hand of A's copy is empty after the throw, until the next one is in it (OT3-2733).
//   2. Both go to Hickim and A kills him. A party, and B beside him, because such a person dies per character (phase/fork.ts): B is
//      credited. The live death falls on A's screen: the control, without which the engine's lines are missing and the body is not judged.
//   3. B goes to the Eight Plates and reloads the page there: B's engine forgets the body. (A body it still holds as dead never comes to
//      the line, with the old code either.) Meanwhile A opens the door at the end of the passage.
//   4. "back": B comes in beside the body: it lies there (2679) and the door stands open (2695).
//   5. A dies in the room (B's page sees that fall: the control) and waits for the respawn. "reload": B reloads the page beside the body:
//      both once more, and A, dead before this page came, lies there too (OT3-2718).
// NOT COVERED: who arrives where strangers killed a creature that is hostile by default (Fight 80 and more: one corpse for all).
// THE LINES, all from the engine and only in a build with test hooks: "[mp] death lies|falls <record>" (CharacterController::kill),
// "[mp] door stands|swings <record> open" (mp.standDoor), "[mp] copy aims <group> <degrees, down is positive>" (one a second at most),
// "[mp] copy hand empty|filled" (a thrown weapon).
// NOT JUDGED instead of a verdict: A's death did not say "falls"; B never had him dead; B had no open door either; B's copy of A held no
// drawn bow. All are red.
// WHAT THE LINES CANNOT SAY: how it looks, and whether a cry was heard. Pictures for the eye: harness-out/s2187/live.png (A's screen, just
// killed), back.png and reload.png (B's).
// SEAMS (logged): PositionCell, snapto:, equip: and give:, face:, door:toggle, more health, the blow by hitn:, A's death by a script's line. The draw is a held mouse button.
// IMAGES: engine with "CL (OT3-2695)", "CL (OT3-2705)", "CL (OT3-2718)", "CL (OT3-2733)" and this commit, TEST_HOOKS=1. Retail data, managed peer. About 11 minutes. Unrun at
// commit. Pinned to the retail master by server/test/s2187plan.test.ts.
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { scriptMove } from './_contract.mjs';
import { countOf, reloadPage, toughen } from './_journey.mjs';
import { keepFull, maxHp } from './_bm2.mjs';
import { runLine } from './_trib.mjs';
import { BOOT, RETAIL, SEYDA, partyUp } from './_phase.mjs';
import { focus } from './_realfight.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 18 * 60_000;
/** A lies dead while B's page reloads; nobody dies before that. */
export const serverRules = '\n[rules]\ndowned = false\nrespawnDelaySeconds = 300\n';

export const VICTIM = 'hickim', DOOR = 'in_hlaalu_door', BOW = 'long bow', ARROW = 'iron arrow', STAR = 'steel throwing star';
export const HOUSE = 'Balmora, Lucky Lockup', AWAY = 'Balmora, Eight Plates', IN_HOUSE = 'chuna', IN_AWAY = 'dulnea ralaal';
/** Places people walk (the cells' own path points): two in the passage, one of them at the door; two beside Hickim; one in the other house. */
export const AT_DOOR = { x: 42, y: 250, z: -507 }, PASSAGE = { x: -174, y: 272, z: -507 }, BODY_A = { x: 10, y: 946, z: -507 },
  BODY_B = { x: 213, y: 990, z: -507 }, ELSEWHERE = { x: 7, y: 488, z: -251 };
export const LOOKS_MS = 8_000;
/** The engine hands such a loss to the simulator, whose body of A dies of it (OT3-622). */
export const DEADLY = 'Player->ModCurrentHealth -1000';
export const CLAIMS = {
  2679: 'whoever died before you came lies there, and does not fall again',
  2695: 'a door left open stands open, and does not swing before you',
  2705: "an archer's copy leans up and down with the aim",
  2718: 'a friend who was dead before you came lies there, and does not fall again',
  2733: 'a thrown weapon leaves the hand of the copy',
};
const RECORD = (id) => `"?${id}"?`;
export const DEATH = new RegExp(`\\[mp\\] death (lies|falls) ${RECORD(VICTIM)}`, 'i');
export const STOOD = new RegExp(`\\[mp\\] door (stands|swings) ${RECORD(DOOR)} (open|shut)`, 'i');
export const AIMS = /\[mp\] copy aims (\S+) (-?[\d.]+(?:e-?\d+)?)/i;
/** The death of a player's copy: any record that is not his. */
export const FRIEND = new RegExp(`\\[mp\\] death (lies|falls) (?!${RECORD(VICTIM)})`, 'i');
export const HAND = /\[mp\] copy hand (empty|filled)/i;
const OUT = join(dirname(dirname(fileURLToPath(import.meta.url))), 'harness-out', 's2187');

/** B's arrival. `lines`: the engine's lines on B's page since then; `dead`: B has him dead. Null: judged and good; a text: not judged. */
export function judgeBody({ lines, dead }) {
  const said = lines.map((l) => DEATH.exec(l)?.[1].toLowerCase()).filter(Boolean);
  assert.ok(!said.includes('falls'), 'he fell once more before the eyes of who arrives');
  if (!dead) return `B never had ${VICTIM} dead`;
  return said.includes('lies') ? null : 'the engine said nothing about his death on this page';
}
/** `open`: the page's own door is open, asked beside it after the look. */
export function judgeDoor({ lines, open }) {
  const said = lines.map((l) => STOOD.exec(l)).filter((m) => m && m[2].toLowerCase() === 'open').map((m) => m[1].toLowerCase());
  assert.ok(!said.includes('swings'), 'the door swung open before who arrives, who stands nowhere near it');
  if (!open) return 'the door is not open on this page: what the server keeps never came';
  assert.ok(said.includes('stands'), 'the door is open and was not stood so: it swung');
  return null;
}
/** `pitch`: how A looks, in degrees, down is positive; `lines`: B's since A drew; `copy`: B's own view of A meanwhile. */
export function judgeAim({ lines, pitch, copy }) {
  const leans = lines.map((l) => AIMS.exec(l)).filter(Boolean);
  if (!leans.length && !(copy?.stance === 1 && JSON.stringify(copy.eq ?? []).includes(BOW))) return "B's copy of A has no bow in its hands";
  assert.ok(leans.length, `A looks ${Math.round(pitch)} degrees ${pitch < 0 ? 'up' : 'down'} and the copy holds the bow level`);
  const got = Number(leans.at(-1)[2]);
  assert.equal(leans.at(-1)[1].toLowerCase(), 'bowandarrow');
  assert.ok(Math.abs(got - pitch) <= 12, `A looks at ${Math.round(pitch)} degrees and the copy leans by ${Math.round(got)}`);
  return null;
}

/** `before`: B's lines when A died before B's eyes; `lines`: those of the page that came later; `dead`: that page has A dead. */
export function judgeFriend({ before, lines, dead }) {
  const said = (list) => list.map((l) => FRIEND.exec(l)?.[1].toLowerCase()).filter(Boolean);
  assert.ok(!said(lines).includes('falls'), 'A fell once more before the eyes of who arrives');
  if (!said(before).includes('falls')) return "B's engine did not say that A fell before B's eyes";
  if (!dead) return 'the new page never had A dead';
  return said(lines).includes('lies') ? null : "the engine said nothing about A's death on this page";
}
/** `lines`: B's since A drew the star; `copy`: B's own view of A before the throw. */
export function judgeThrow({ lines, copy, thrown }) {
  if (!thrown) return 'A threw nothing';
  if (!(copy?.stance === 1 && JSON.stringify(copy.eq ?? []).includes(STAR))) return "B's copy of A has no star in its hand";
  const said = lines.map((l) => HAND.exec(l)?.[1].toLowerCase()).filter(Boolean);
  assert.ok(said.includes('empty'), 'the star flies and is still in the hand of the copy');
  assert.equal(said.at(-1), 'filled', 'the next star never came into the hand of the copy');
  return null;
}

const isCell = (cell) => new RegExp(`^${cell}$`, 'i');
const lineTo = (p, cell) => `Player->PositionCell ${p.x} ${p.y} ${p.z} 0 "${cell}"`;
const spot = (p) => `${p.x},${p.y},${p.z}`;
const row = (id) => `(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(id)}]||{})`;
const deadHere = `${row(VICTIM)}.dead === true`;

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS);
  mkdirSync(OUT, { recursive: true });
  const lookAtHim = async (c) => {
    const at = JSON.parse(await c.eval(`JSON.stringify(${row(VICTIM)})`) || 'null');
    if (Number.isFinite(at?.x)) await c.cmd(`face:${Math.round(at.x)},${Math.round(at.y)},${Math.round(at.z)}`);
  };
  const picture = (c, name) => c.screenshot(join(OUT, `${name}.png`)).catch((e) => ctx.log(`  no picture ${name}: ${e.message}`));
  await v.play(async () => {
    const enter = (name) => v.need(`${name} is in the house`, async () => {
      const c = await ctx.launchClient(name, '', { ...BOOT, startCell: HOUSE });
      await c.waitFor('String(window.omw.state.baselineReady||"") === "1"', 300_000, `${name} is settled`);
      await c.waitFor(`${row(VICTIM)}.dead === false`, 120_000, `${name} sees ${VICTIM} alive`);
      return c;
    });
    const a = await enter('killer'), b = await enter('looker');
    await v.need('A and B are a party', () => partyUp(ctx, a, [[b, 'looker']]));
    maxHp[a.name] = await toughen(ctx, a, 2);
    const idA = await a.eval('String(window.omw.state.playerId||"")');
    const stop = keepFull(ctx, a);
    try {
      // --------------------------------------------------------------- 1. the archer
      let noBow = null;
      const aimed = await v.beat([2705], 'A aims, B looks on', async () => {
        ctx.log('SEAM: both into the passage by snapto:, bow and arrows by equip: and give:');
        await a.cmd(`snapto:${spot(AT_DOOR)}`);
        await b.cmd(`snapto:${spot(PASSAGE)}`);
        await a.cmd(`equip:${BOW}:16`);
        for (let i = 0; i < 5; i++) await a.cmd(`give:${ARROW}`);
        await ctx.sleep(1_000);
        await a.cmd(`equip:${ARROW}:18`);
        await a.waitFor(`(window.omw.state.equippedIds||"").includes(${JSON.stringify(ARROW)}) && (window.omw.state.equippedIds||"").includes(${JSON.stringify(BOW)})`, 20_000, 'bow and arrows in A\'s hands');
        await focus(a);
        await a.cmd('stance:weapon');
        await ctx.sleep(4_000); // B's copy takes the bow and draws it from the back
        for (const up of [200, -200]) { // into the ceiling and the floor of the passage, away from B
          await a.cmd(`face:${AT_DOOR.x + 200},${AT_DOOR.y},${AT_DOOR.z + 100 + up}`);
          await ctx.sleep(1_000);
          const pitch = Number(JSON.parse(await a.eval('window.omw.state.pose||"{}"')).pitch) * 180 / Math.PI;
          assert.ok(Math.sign(pitch) === -Math.sign(up) && Math.abs(pitch) > 25, `A did not look ${up > 0 ? 'up' : 'down'}: ${pitch}`);
          const n = b.logMatches(AIMS).length;
          const held = a.mouseHold(3_000);
          await ctx.sleep(1_500);
          const all = JSON.parse(await b.eval('window.omw.state.puppets||"{}"')), copy = all[idA] ?? Object.values(all)[0] ?? null;
          await held;
          await ctx.sleep(1_500);
          const lines = b.logMatches(AIMS).slice(n);
          ctx.log(`  A looks at ${pitch.toFixed(1)} degrees; B's copy of A: stance ${copy?.stance}, ${JSON.stringify(copy?.eq ?? null)}; B's engine: ${lines.join(' | ') || 'nothing'}`);
          noBow ??= judgeAim({ lines, pitch, copy });
          await ctx.sleep(2_000);
        }
        assert.ok(!noBow, `NOT JUDGED: ${noBow}`);
      });
      let noThrow = null;
      await v.beat([2733], 'A throws, B looks on', async () => {
        ctx.log('SEAM: five stars by equip: and give:');
        // The pack first, then the hand: what comes into the pack does not join the pile in the hand (containerstore.cpp addImp), and with one star in it no next one ever comes.
        for (let i = 0; i < 4; i++) await a.cmd(`give:${STAR}`);
        for (const end = Date.now() + 20_000; await countOf(a, STAR) < 4 && Date.now() < end;) await ctx.sleep(500);
        await a.cmd(`equip:${STAR}:16`);
        await a.waitFor(`(window.omw.state.equippedIds||"").includes(${JSON.stringify(STAR)})`, 20_000, "the star in A's hand");
        await a.cmd('stance:weapon');
        await a.cmd(`face:${AT_DOOR.x + 200},${AT_DOOR.y},${AT_DOOR.z + 300}`); // the ceiling, away from B
        await ctx.sleep(4_000);
        const had = await countOf(a, STAR), n = b.logMatches(HAND).length;
        const all = JSON.parse(await b.eval('window.omw.state.puppets||"{}"')), copy = all[idA] ?? null;
        await a.mouseHold(2_000);
        await ctx.sleep(5_000);
        const lines = b.logMatches(HAND).slice(n), left = await countOf(a, STAR);
        ctx.log(`  A threw ${had - left} of ${had}; B's copy of A: stance ${copy?.stance}, ${JSON.stringify(copy?.eq ?? null)}; B's engine: ${lines.join(' | ') || 'nothing'}`);
        noThrow = judgeThrow({ lines, copy, thrown: left < had });
        assert.ok(!noThrow, `NOT JUDGED: ${noThrow}`);
      }, { ms: 90_000 });
      if (!aimed) ctx.log('  (the journey goes on without the archer)');

      // --------------------------------------------------------------- 2. the death, with both of them there
      await v.need('A kills him, B beside them', async () => {
        await a.cmd('stance:none');
        await b.cmd(`snapto:${spot(BODY_B)}`);
        await a.cmd(`snapto:${spot(BODY_A)}`);
        await ctx.sleep(3_000);
        for (let blow = 1; blow <= 4 && !await a.eval(deadHere); blow++) {
          await a.cmd(`hitn:${VICTIM}:400`);
          await a.waitFor(deadHere, 10_000, `${VICTIM} is dead for A`).catch(() => {});
        }
        assert.ok(await a.eval(deadHere), `${VICTIM} did not die of four blows`);
        await b.waitFor(deadHere, 30_000, `${VICTIM} is dead for B too: B was credited`);
        await ctx.sleep(5_000);
        await lookAtHim(a); // it still looked at the ceiling
        await a.dismissTour(3_000).catch(() => {});
        await ctx.sleep(1_000);
        await picture(a, 'live');
        ctx.log(`  live: A's engine: ${a.logMatches(DEATH).join(' | ') || 'nothing'}; B's: ${b.logMatches(DEATH).join(' | ') || 'nothing'}; A's health ${await a.eval('String(window.omw.state.selfStats||"")')}`);
      });

      // --------------------------------------------------------------- 3. B away, with a fresh page; the door
      await v.need('B leaves and reloads, A opens the door', async () => {
        ctx.log(`SEAM: B to ${AWAY} by PositionCell`);
        await scriptMove(ctx, b, IN_HOUSE, lineTo(ELSEWHERE, AWAY), isCell(AWAY), 'in the other house');
        await a.cmd(`snapto:${spot(AT_DOOR)}`);
        await ctx.sleep(2_000);
        assert.equal(await a.eval('String(window.omw.state.doorOpen||"")'), 'false', 'the door is shut to begin with');
        await a.cmd('door:toggle');
        await a.waitFor('String(window.omw.state.doorOpen||"") === "true"', 15_000, 'the door is open for A');
        await ctx.sleep(4_000); // it says so once the swing is over
        await a.cmd(`snapto:${spot(PASSAGE)}`); // players are solid, and B is put on this very spot later
        await reloadPage(b);
        await b.waitFor(`${isCell(AWAY)}.test(String(window.omw.state.cell||""))`, 30_000, 'B is in the other house after the reload');
        await b.waitFor(`${row(IN_AWAY)}.dead === false`, 60_000, `B sees ${IN_AWAY}`);
      });
      const falls = a.logMatches(DEATH).some((l) => /falls/i.test(l));
      if (!falls) v.skip(2679, 'A\'s engine did not say that the live death fell: not a build with the lines');

      // --------------------------------------------------------------- 4. and 5. B arrives, twice
      const unjudged = {};
      const look = async (how, arrive) => {
        const nBody = b.logMatches(DEATH).length, nDoor = b.logMatches(STOOD).length;
        await v.need(`B arrives (${how})`, arrive);
        const dead = await b.waitFor(deadHere, 30_000, `${VICTIM} is dead for B`).then(() => true, () => false);
        await lookAtHim(b);
        await b.dismissTour(3_000).catch(() => {}); // it covered both pictures of the first run
        await picture(b, how);
        await ctx.sleep(LOOKS_MS);
        const body = b.logMatches(DEATH).slice(nBody), door = b.logMatches(STOOD).slice(nDoor);
        ctx.log(`  ${how}: ${[...body, ...door].join(' | ') || 'the engine said nothing'}`);
        await b.waitFor('String(window.omw.state.restoreHold||"") !== "1"', 20_000, 'the page lets B move after the login');
        await b.cmd(`snapto:${spot(AT_DOOR)}`);
        const open = await b.waitFor('String(window.omw.state.doorOpen||"") === "true"', 8_000, 'the door is open for B').then(() => true, () => false);
        const judge = async (n, what, fn) => {
          let not = null;
          try { not = fn(); } catch (e) { v.fail(n, `${what}: ${e.message}`); return; }
          if (not) v.skip(n, `${what}: ${not}`); else v.ok(n, what);
          unjudged[n] ||= !!not;
        };
        if (falls) await judge(2679, how, () => judgeBody({ lines: body, dead }));
        await judge(2695, how, () => judgeDoor({ lines: door, open }));
      };
      await look('back', () => scriptMove(ctx, b, IN_AWAY, lineTo(BODY_B, HOUSE), isCell(HOUSE), 'beside the body'));
      // A dies in the room before B's page is reloaded: it arrives where a friend lies dead.
      let before = null, nFriend = 0;
      const friendDead = `(JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(idA)}]||{}).dead === true`;
      try {
        await b.cmd(`snapto:${spot(BODY_B)}`);
        await stop();
        const n = b.logMatches(FRIEND).length;
        ctx.log(`SEAM: A dies by a script's line, ${DEADLY}`); // not sethp:0: the simulator rules the bars, and the first two runs' A lived on
        const waits = 'JSON.parse(window.omw.state.deathWait||"{}").waiting === true';
        for (let i = 0; i < 3 && !await a.eval(waits); i++) {
          await runLine(ctx, a, IN_HOUSE, DEADLY);
          await a.waitFor(waits, 15_000, 'A is dead and waits').catch(() => {});
        }
        assert.ok(await a.eval(waits), 'A did not die');
        await b.waitFor(friendDead, 20_000, 'A is dead for B');
        await ctx.sleep(3_000);
        before = b.logMatches(FRIEND).slice(n);
        nFriend = b.logMatches(FRIEND).length;
      } catch (e) { v.skip(2718, e.message.split('\n')[0]); before = null; }
      let friend = false;
      await look('reload', async () => { await reloadPage(b); friend = await b.waitFor(friendDead, 30_000, 'A is dead for the new page').then(() => true, () => false); });
      if (before) {
        const lines = b.logMatches(FRIEND).slice(nFriend);
        ctx.log(`  A's death: before B's eyes ${before.join(' | ') || 'nothing'}; on the new page ${lines.join(' | ') || 'nothing'}`);
        try {
          const not = judgeFriend({ before, lines, dead: friend });
          if (not) v.skip(2718, not); else v.ok(2718, 'reload');
        } catch (e) { v.fail(2718, e.message); }
      }
      for (const n of [2679, 2695]) if (unjudged[n]) v.fail(n, 'one of the two arrivals could not be judged, see above');
    } finally { await stop(); }
    for (const c of [a, b]) assert.equal(c.luaErrors().length, 0, `${c.name}: Lua errors:\n` + c.luaErrors().slice(0, 5).join('\n'));
  });
}
