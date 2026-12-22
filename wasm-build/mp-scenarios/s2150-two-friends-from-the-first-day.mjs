// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2150 (OT3-2375): TWO FRIENDS START TOGETHER. A is in the world already, B is still making a character. Four findings, one
// VERDICT line each (_verdicts.mjs). What the build before each fix shows:
//   589  A invites B, who is on the prison ship. More than two minutes later B is done: B reads who invited them, and
//        Accept makes the party. Before: nothing on B's screen, and the invite was gone.
//   910  Meanwhile A, a journeyman's lockpick in the pack, looks into Fargoth's stump, and lookoutScript hides its own
//        lockpick there. The server still has A's. Before: it took A's for the one that was hidden.
//   445  A goes into Samarys Ancestral Tomb, out again until the sim peer has let the room go, and back: the undead A saw
//        are there. Before: nobody could see them, and they still struck.
//   457  A stands more than 4,096 u from B, walks some 800 u and stops: B sees A where A stands. Before: up to 1,372 u off.
// "NOTHING WAS TESTED" IS A FAIL: B in creation at the invite and for more than two minutes after; the hidden lockpick in
// the stump; undead in the tomb at the first visit and the room let go; a walk of 600 to 1,000 u at 4,096 to 8,192 u from B.
// SEAMS (logged): the invite and Accept by social:, the end of creation by chargenstate -1 (what the census office's last
// script writes; B gives a name, the windows for race, class and sign never come), the script's line by mwscriptas:, snapto: between the places.
// REAL: the doors, B's name, A's walk, the two minutes.
// ASSUMPTION ONLY A REAL RUN CAN CONFIRM: mwscriptas: finds the stump as it finds a person.
// NEEDS retail data, managed peer, TEST_HOOKS, phase tables. Server with OT3-2009, OT3-2342 and OT3-1839, peer with OT3-1839,
// engine with OT3-1863, all of one build. Two clients, about 9 minutes. 457 and 589 ran without a sim peer (2026-12-22); 445 and 910 have not run.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { chargenNameOwn, escapeWindows, leaveShip, snapTo, uiModeOf } from './_dayone.mjs';
import { enterDoor, give, storedDocs, toughen } from './_journey.mjs';
import { BOOT, RETAIL, STEP, acctName, probeAll, realTables, srvEvents } from './_phase.mjs';
import { W, focus, poseOf } from './_realfight.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const serverEnv = () => { const d = realTables(); return d ? { OMW_PHASE_TABLES: d } : {}; };
export const bootTimeoutMs = 420_000;
export const timeoutMs = 22 * 60_000;

export const STUMP = 'flora_treestump_unique', STUMP_AT = { x: -12745, y: -70974, z: -200 }, PICK = 'pick_journeyman_01';
export const HIDES = `additem "${PICK}" 1`; // lookoutScript, at the pond
export const TOMB = { cell: 'Samarys Ancestral Tomb', outsideCell: '-4,-8', outside: { x: -25792, y: -60792, z: 311 } };
const STAND = { x: -10700, y: -71800, z: 200 }, WALK = { x: -6735, y: -67063, z: 400 }; // B in Seyda Neen's courtyard, A at Addamasartus
export const INVITE_MS = 120_000; // [social] an ordinary party invite's life
const NEAR = 4096, MID = 8192, SETTLED = 160;

/** What B's page says about the invite from now on: the prompt, and new chat lines (one that came while B had no chat
 *  on screen was read by nobody). */
export const HEARD = `(function(){ window.__s2150 = []; clearInterval(window.__s2150i);
  var lines = function(){ return [].slice.call(document.querySelectorAll('#omw-chat .feed .ln')); }, old = lines();
  window.__s2150i = setInterval(function(){
  var seen = [window.__omwPrompt && window.__omwPrompt.text].concat(lines().filter(function(e){ return old.indexOf(e) < 0; }).map(function(e){ return e.textContent; }));
  seen.forEach(function(t){ if (t && /invited you to their party/.test(t) && window.__s2150.indexOf(t) < 0) window.__s2150.push(t); }); }, 200); return 1; })()`;

/** The undead of the first visit that are missing at the second: not dead then, and not followed A out of the door. */
export const missing = (first, followed, second) => Object.entries(first)
  .filter(([rec, r]) => r.net && !r.dead && !Object.values(followed).some((f) => f.net === r.net) && !second[rec]).map(([rec]) => rec);

/** One judge for each finding: throws what a player would have seen. */
export const JUDGE = {
  589({ creating, waitedMs, told, joined }) {
    assert.ok(creating, 'B was not in creation when A sent the invite: nothing was tested');
    assert.ok(waitedMs > INVITE_MS + 5_000, `B was done ${Math.round(waitedMs / 1000)} s after the invite, inside its ordinary two minutes: nothing was tested`);
    assert.ok(told, 'nothing on B\'s screen says that A invited them');
    assert.ok(joined, 'B could not accept: the invite was gone');
  },
  910({ had, hidden, stored }) {
    assert.ok(had, 'the server never had the lockpick in A\'s pack: nothing was tested');
    assert.ok(hidden, 'the script\'s lockpick is not in the stump: nothing was tested');
    assert.ok(stored.length > 0 && Math.min(...stored) >= 1, `the script hid its lockpick and the server took A's (it holds ${stored.join(', ')})`);
  },
  445({ first, letGo, gone }) {
    assert.ok(first > 0, 'no creature in the tomb at the first visit: nothing was tested');
    assert.ok(letGo, 'the sim peer never let the tomb go: nothing was tested');
    assert.equal(gone.length, 0, `back in the tomb, nobody sees ${gone.join(', ')}`);
  },
  457({ walked, apart, off }) {
    assert.ok(walked >= 600 && walked <= 1_000, `A got ${Math.round(walked)} u away from the start (600 to 1,000 wanted: from 1,024 on the copy was put right before too): nothing was tested`);
    assert.ok(apart > NEAR && apart < MID, `A stopped ${Math.round(apart)} u from B: nothing was tested`);
    assert.ok(off !== null, 'B does not see A at all');
    assert.ok(off <= SETTLED, `B sees A ${Math.round(off)} u from where A stands`);
  },
};
export const CLAIMS = {
  445: 'the creatures of a room are there when a player comes back',
  457: 'a friend far off is seen where they stopped',
  589: 'an invite to a friend who is still making a character waits for them',
  910: 'what a script hides in a container costs the player nothing',
};

/** How many of `item` the server has in the pack of the one character that ever held it. */
export const storedCount = (docs, item) => docs.reduce((n, d) => n + (d.inventory ?? []).filter((i) => String(i.id).toLowerCase() === item).reduce((k, i) => k + Number(i.n ?? 0), 0), 0);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const [a, b] = await v.need('A in Seyda Neen, B on the prison ship', async () => {
      const both = await Promise.all([ctx.launchClient('day-a', '', BOOT),
        ctx.launchClient('day-b', '', { ...BOOT, newGame: true, charId: 'c' + randomBytes(12).toString('hex') })]);
      for (const c of both) await c.dismissTour(15_000).catch(() => {});
      await both[0].waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds Seyda Neen');
      return both;
    });
    const creating = async () => String(await b.eval('window.omw.state.chargenDone||""')) !== '1';

    // --- 589, first half
    const seen589 = { creating: false, waitedMs: 0, told: false, joined: false };
    let sentAt = 0;
    try {
      seen589.creating = await creating();
      await a.eval("window.omw.state.socialResult = ''; 1");
      await a.cmd(`social:PartyInvite:${acctName(ctx, 'day-b')}`);
      await a.waitFor("JSON.parse(window.omw.state.socialResult||'{}').op === 'PartyInvite'", STEP, 'the invite was answered');
      const res = JSON.parse(await a.eval('window.omw.state.socialResult'));
      assert.ok(res.ok, `the invite was refused: ${res.detail}`);
      sentAt = Date.now();
    } catch (e) { v.fail(589, `A could not invite B, nothing was tested: ${String(e?.message ?? e).split('\n')[0]}`); }

    // --- 910
    await v.beat([910], "Fargoth's stump", async () => {
      await give(ctx, a, PICK);
      let had = false;
      for (const until = Date.now() + 40_000; !had && Date.now() < until; await ctx.sleep(1_500)) had = storedCount(await storedDocs(ctx), PICK) >= 1;
      await snapTo(ctx, a, { x: STUMP_AT.x + 60, y: STUMP_AT.y, z: STUMP_AT.z }, { within: 150, what: 'the stump' });
      await ctx.sleep(3_000);
      /** Opens the stump and takes `item` out if it is there: "moved:<n>". */
      const look = async (item) => {
        await a.eval('window.omw.state.lootTest = ""; 1');
        await a.cmd(`loot:${STUMP}:${item}`);
        await a.waitFor('String(window.omw.state.lootTest||"").length > 0', STEP, 'the stump opened');
        return String(await a.eval('window.omw.state.lootTest'));
      };
      const before = await look('none'); // open it: from here on A's game knows what it holds
      ctx.log(`the stump before: ${before}; SEAM: lookoutScript's line by mwscriptas:`);
      await a.cmd(`mwscriptas:lookoutscript:${STUMP}:${HIDES}`);
      const stored = [];
      for (const until = Date.now() + 15_000; Date.now() < until; await ctx.sleep(1_500)) stored.push(storedCount(await storedDocs(ctx), PICK));
      const hidden = (await look(PICK)) === 'moved:1'; // last: a take is a change of the pack, which repairs the record
      ctx.log(`had ${had}, stored ${stored.join(' ')}, hidden ${hidden}`);
      JUDGE[910]({ had, hidden, stored });
    }, { ms: 180_000 });

    // --- 445
    await v.beat([445], 'the tomb', async () => {
      await toughen(ctx, a, 2); // they strike on sight
      const rooms = () => Number(srvEvents(ctx, 'simpeer.anchors').at(-1)?.interiors ?? 0);
      const undead = async () => Object.fromEntries(Object.entries(await probeAll(a)).filter(([k, r]) => k !== 'player' && r && r.net));
      // A who dies in there wakes up somewhere else, and every creature would count as missing.
      const inTomb = async () => { if (String(await a.eval('window.omw.state.cell||""')).toLowerCase() !== TOMB.cell.toLowerCase()) throw new Error('A is no longer in the tomb: nothing was tested'); };
      await enterDoor(ctx, a, TOMB);
      await a.waitFor('Object.values(JSON.parse(window.omw.state.actorProbe||"{}")).some(function(r){ return r && r.net; })', 60_000, 'a creature in the tomb').catch(() => {});
      await ctx.sleep(3_000);
      const first = await undead();
      await inTomb();
      const held = rooms(), n0 = srvEvents(ctx, 'simpeer.anchors').length;
      await a.cmd('door:enter');
      await a.waitFor(`String(window.omw.state.cell||"") === ${JSON.stringify(TOMB.outsideCell)}`, STEP, 'A is outside the tomb');
      let letGo = false;
      for (const until = Date.now() + 40_000; !letGo && Date.now() < until; await ctx.sleep(1_000)) letGo = held > 0 && srvEvents(ctx, 'simpeer.anchors').slice(n0).some((e) => e.interiors < held);
      await ctx.sleep(3_000);
      const followed = await undead();
      await enterDoor(ctx, a, TOMB);
      let gone = [];
      for (const until = Date.now() + 45_000; ; await ctx.sleep(1_500)) { gone = missing(first, followed, await probeAll(a)); await inTomb(); if (!gone.length || Date.now() > until) break; }
      ctx.log(`the tomb: first ${Object.keys(first).join(', ')}; rooms held ${held}, let go ${letGo}; came out with A: ${Object.keys(followed).join(', ') || 'none'}; missing ${gone.join(', ') || 'none'}`);
      JUDGE[445]({ first: Object.values(first).filter((r) => !r.dead).length, letGo, gone });
    }, { ms: 240_000 });
    if (!/^-?\d+,-?\d+$/.test(String(await a.eval('window.omw.state.cell||""')))) { await a.cmd('door:enter'); await ctx.sleep(5_000); }

    // --- 589, second half
    if (sentAt) await v.beat([589], 'the friend is done', async () => {
      const left = sentAt + INVITE_MS + 10_000 - Date.now();
      if (left > 0) await ctx.sleep(left);
      assert.ok(await creating(), 'B is out of creation too early: nothing was tested');
      await escapeWindows(ctx, b);
      if (await uiModeOf(b) === 'ChargenName') await chargenNameOwn(ctx, b, 'Bryn', 10_000);
      await leaveShip(ctx, b);
      seen589.waitedMs = Date.now() - sentAt;
      ctx.log('SEAM: chargenstate -1, what the census office writes at the end of creation');
      await b.eval(HEARD);
      await b.cmd('gvar:chargenstate:-1');
      await b.waitFor('window.omw.state.chargenDone === "1"', STEP, 'B saw creation end');
      await b.waitFor('(window.__s2150 || []).length > 0', 60_000, 'told').then(() => { seen589.told = true; }, () => {});
      ctx.log(`B read: ${await b.eval('JSON.stringify(window.__s2150)')}`);
      const card = JSON.parse(await b.eval("window.omw.state.partyInvites||'[]'"))[0];
      if (card) await b.cmd(`social:PartyAccept:${card.acct}`);
      seen589.joined = await a.waitFor("(JSON.parse(window.omw.state.party||'{}').members||[]).length === 2", 20_000, 'a party of two').then(() => true, () => false);
      JUDGE[589](seen589);
    }, { ms: 300_000 });

    // --- 457: A walks, whose controls no opening ever took away; B looks on.
    await v.beat([457], 'a friend walks far off, and stops', async () => {
      if (await creating()) throw new Error('B is still in creation and sees nobody: nothing was tested');
      const id = String(await a.eval('window.omw.state.playerId'));
      await snapTo(ctx, b, STAND, { what: 'the courtyard' });
      await focus(a);
      let from = null, walked = 0;
      for (let turn = 0; turn < 4 && walked < 600; turn++) {
        await snapTo(ctx, a, WALK, { what: 'the cave door' }); // waits until A is there
        await ctx.sleep(6_000); // and B's copy of A with them
        from = await poseOf(a);
        const way = (turn + 1) * Math.PI / 2 + Math.PI / 4; // the first of them is free for 800 u
        await a.cmd(`face:${Math.round(from.x + 2_000 * Math.cos(way))},${Math.round(from.y + 2_000 * Math.sin(way))},${Math.round(from.z + 60)}`);
        await ctx.sleep(500);
        const gone = async () => { const p = await poseOf(a); return Math.hypot(p.x - from.x, p.y - from.y); };
        // Until 800 u are walked, however few frames a second there are, or a wall: 30 s without 10 u of way.
        let far = 0, at = Date.now();
        await a.keyHold(W, 150_000, { until: async () => { const g = await gone(); if (g > far + 10) { far = g; at = Date.now(); } return g >= 800 || Date.now() - at > 30_000; } });
        await ctx.sleep(1_000);
        walked = await gone();
        ctx.log(`  A walked ${Math.round(walked)} u, heading ${turn}`);
      }
      // The fault lasted as long as A stood there, so B's copy gets 45 s: a slow machine is not the fault.
      let seen;
      const rested = Date.now();
      do {
        await ctx.sleep(2_000);
        const [pa, pb] = [await poseOf(a), await poseOf(b)];
        const copy = JSON.parse(await b.eval('window.omw.state.puppets||"{}"'))[id];
        seen = { walked, apart: Math.hypot(pa.x - pb.x, pa.y - pb.y), off: copy ? Math.hypot(copy.x - pa.x, copy.y - pa.y) : null };
      } while ((seen.off === null || seen.off > SETTLED) && Date.now() - rested < 45_000);
      ctx.log(`A, ${Math.round((Date.now() - rested) / 1000)} s after the last step: ${JSON.stringify(seen)}`);
      JUDGE[457](seen);
    }, { ms: 300_000 });
    for (const c of [a, b]) assert.deepEqual(c.luaErrors(), [], `${c.name}: no Lua error along the way`);
  });
  ctx.log('PASS: s2150');
}
