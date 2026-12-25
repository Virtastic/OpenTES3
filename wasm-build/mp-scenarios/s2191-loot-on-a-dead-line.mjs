// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2191: WHAT YOU TAKE OR PUT AWAY WHILE THE CONNECTION IS DEAD IS IN ONE PLACE AFTERWARDS (findings 1501, 1502). One player, one chest
// (a closet in Canodia Felannus' house in Caldera, not locked) with one such ring and one such amulet in it, two dead lines.
//   1. (1502) A takes the ring. The line dies, A puts the ring back and stays. The line comes back: the ring is in the chest and not in
//      the pack. Before: in both.
//   2. (1501) The line dies, A takes the amulet and goes out of the door. The line comes back: the amulet is in the pack and not in the
//      chest. Before: in both.
// COUNTED in the server's record (players.db for the pack, world.db for this character's view of the chest) and on the page; the record
// once more 5 s later. After 2 A goes in again, for the page shows the chest only from inside.
// THE DEAD LINE is s2175's: every frame the page sends is swallowed, then the socket goes (netdrop) and the same page resumes.
// NOT JUDGED instead of a verdict: the page never reported the move (its outbox stayed empty); no frame was lost; the server's chest changed
// while the line was dead (a weak check: the row in world.db can be 45 s old, the mute is what keeps the server from hearing A); the page did
// not resume its session.
// NOT COVERED: a story global written right after a resume that took less than a second is a known gap of the game (quests.lua: written after
// the server's values, before the page's next look at its globals; never told; live has it too). On 98b03052f the mark below fell into it
// and 1502 was not judged. So after a resume the mark waits until the page has looked. The ring and the amulet are judged as before.
// SEAMS (logged): the ways by PositionCell and Position; chesttake: and chest:put: move the thing as the window does, and the page's own
// watch reports it; gvar: has the record written now. No theft: the seam commits none, though the closet is hers.
// RETAIL DATA + managed peer + TEST_HOOKS. Engine with 4a5838f8a, 57c850ac0 and 5a4e955eb, server with the last two. One client, under five
// minutes after the boot. Both green on 65b8c54f; 1501 green on 98b03052f; the wait unrun. Pinned to the retail master by server/test/s2191plan.test.ts.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { scriptMove } from './_contract.mjs';
import { countOf, countUntil, pick, storedDocs } from './_journey.mjs';
import { BOOT, RETAIL } from './_phase.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const timeoutMs = 10 * 60_000;

export const HOUSE = "Caldera, Canodia Felannus' House", KEEPER = 'canodia felannus', TOWNSMAN = 'nedhelas';
export const CHEST = { id: 'com_closet_01_g1', key: 'c:165375:1' };
export const RING = 'common_ring_01', AMULET = 'common_amulet_02';
export const BESIDE = { x: 245, y: 53, z: -128 }, OUTSIDE = { x: -11507, y: 18259, z: 1320 }, STREET = '-2,2'; // a path point; where her door leads
const STORY = 'FreedSlavesCounter';
export const CLAIMS = {
  1502: 'a thing put away on a dead line is in the chest, and only there',
  1501: 'a thing taken on a dead line, and out of the door, is in the pack, and only there',
};

/** One thing, counted in both places. `want`: where it has to be. */
export function inOnePlace({ pack, chest }, want, where) {
  const at = `${where}: ${pack} in the pack, ${chest} in the chest`;
  assert.ok(pack + chest <= 1, `it is there twice (${at})`);
  assert.ok(pack + chest === 1, `it is gone (${at})`);
  assert.equal(want === 'pack' ? pack : chest, 1, `it is in the other place: what A did on the dead line was undone (${at})`);
}
/** contstates:'s answer for `id` as a count; null when the chest is not on this page. */
export function onPageChest(text, id) {
  const head = `chest|${id}=`, s = String(text ?? '').toLowerCase();
  if (!s.startsWith(head)) return null;
  const v = s.slice(head.length);
  if (v === 'none') return 0;
  return v === 'no-holder' || v.startsWith('error:') ? null : v.split(';').reduce((n, one) => n + Number(one.split('x')[0] || 0), 0);
}
/** A cell document's count of `id` in the chest: the character's own view, else the common row; null before it has one. */
export function inChest(doc, id) {
  const row = doc?.containers?.[CHEST.key];
  if (!row) return null;
  const views = Object.values(row.views ?? {});
  assert.ok(views.length <= 1, `${views.length} characters have a view of the chest: A is not alone`);
  return (views[0]?.items ?? row.items ?? []).reduce((n, it) => n + (String(it.id).toLowerCase() === id ? Number(it.n) : 0), 0);
}
const inPack = (doc, id) => (doc?.inventory ?? []).reduce((n, it) => n + (String(it.id).toLowerCase() === id ? Number(it.n) : 0), 0);

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  const v = verdicts(ctx, CLAIMS);
  await v.play(async () => {
    const a = await v.need('A is in the house', async () => {
      const c = await ctx.launchClient('looter', '', { ...BOOT, startCell: HOUSE });
      await c.dismissTour().catch(() => {});
      await c.waitFor('window.omw.state.journalSynced === "true"', 60_000, 'the journal is there');
      await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'the peer holds the house');
      return c;
    });
    const ask = async (cmd, key) => {
      await a.eval(`window.omw.state[${JSON.stringify(key)}] = null; 1`);
      await a.cmd(cmd);
      await a.waitFor(`typeof window.omw.state[${JSON.stringify(key)}] === "string"`, 15_000, `${cmd} is answered`);
      return String(await a.eval(`window.omw.state[${JSON.stringify(key)}]`));
    };
    const allSaid = () => a.waitFor('window.omw.state.outboxDepth === "0"', 60_000, 'the server has everything');
    const cellDoc = async () => {
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: true });
      try {
        const r = db.prepare('SELECT doc FROM cells WHERE lower(cellKey) = ?').get(HOUSE.toLowerCase());
        return r ? JSON.parse(r.doc) : null;
      } finally { db.close(); }
    };
    let mark = 0, known = 0;
    const globalsShown = async () => Object.keys(JSON.parse(await a.eval('window.omw.state.globalVars||"{}"'))).length;
    /** The page has looked at its globals in this session: it shows them all, and not only those the server sent. */
    const looked = async () => {
      await a.eval('window.omw.state.globalVars = null; 1');
      await a.waitFor(`Object.keys(JSON.parse(window.omw.state.globalVars||"{}")).length >= ${known}`, 15_000, 'the page has looked at its globals');
      ctx.log(`the page has looked at its globals (${await globalsShown()} of ${known}): from here on it tells what is written`);
    };
    /** The server's record of `id`, both places, written after now. */
    const onDisk = async (id) => {
      await a.cmd(`gvar:${STORY}:${++mark}`);
      for (const until = Date.now() + 20_000; Date.now() < until; await ctx.sleep(300)) {
        const doc = (await storedDocs(ctx).catch(() => [])).find((d) => pick(d.globals ?? {}, STORY) === mark);
        if (doc) return { pack: inPack(doc, id), chest: inChest(await cellDoc(), id) };
      }
      throw new Error(`the server's record was not written in 20 s (${STORY} ${mark}): nothing was tested`);
    };
    /** The record as soon as it says `want`, or as it is after `ms`. The chest's row may be written later than the pack. */
    const diskWhen = async (id, want, ms) => {
      let now = await onDisk(id);
      for (const until = Date.now() + ms; !(now.pack === want.pack && now.chest === want.chest) && Date.now() < until;) now = await onDisk(id);
      return now;
    };
    const onPage = async (id) => ({ pack: await countOf(a, id), chest: onPageChest(await ask(`contstates:chest:${id}`, 'contStates'), id) });
    const openChest = async () => {
      assert.notEqual(await ask(`chest:adopt:${CHEST.id}`, 'chestAdopted'), 'none', 'the chest is not here');
      await a.cmd('chest:open');
      await ctx.sleep(2_500); // the open's watch
    };
    const take = async (id) => {
      assert.equal(await ask(`chesttake::${id}*`, 'chestTakeAll'), `${id}=1`, `SETUP, not a verdict: ${id} did not leave the chest`);
      assert.equal(await countUntil(ctx, a, id, (n) => n === 1, 15_000), 1, `SETUP, not a verdict: ${id} is not in the pack`);
      await ctx.sleep(2_500); // the watch's diff
    };
    const cut = async () => {
      await a.eval('(function(){if(!window.__s2191){window.__s2191={mute:false,lost:0};var o=WebSocket.prototype.send;WebSocket.prototype.send=function(d){if(window.__s2191.mute){window.__s2191.lost++;return;}return o.call(this,d);};}window.__s2191.lost=0;window.__s2191.mute=true;return 1;})()');
      ctx.log('the line is dead: nothing A does reaches the server');
    };
    /** The page has the move and could not say it: the line really is dead for it, and the chest's watch saw it. */
    const waiting = () => a.waitFor('Number(window.omw.state.outboxDepth||0) > 0', 5_000, 'the move waits in the outbox').then(() => true, () => false);
    const UNSAID = 'the page never reported the move';
    /** The socket goes, the page resumes. A reason why nothing can be judged, or null. `id`'s chest count was `chest` when the line died. */
    const mend = async (id, chest) => {
      const before = inChest(await cellDoc(), id), pid = Number(await a.eval('window.omw.state.playerId')), lost = Number(await a.eval('window.__s2191.lost'));
      await a.eval('window.__s2191.mute = false; 1');
      await a.cmd('netdrop');
      await a.waitFor(`window.omw.state.state === "Joined" && Number(window.omw.state.playerId||0) > 0 && Number(window.omw.state.playerId) !== ${pid}`, 90_000, 'A is back in the world on a new session');
      const path = await a.eval('window.omw.state.authPath');
      ctx.log(`the line is back (${path}); ${lost} frames were lost; the server's chest had ${before} ${id} while it was dead`);
      await looked();
      if (path !== 'resume') return `the page came back by "${path}", not on its session`;
      if (lost === 0) return 'no frame was lost: the line was not dead';
      return before !== chest ? `the server's chest went from ${chest} to ${before} ${id} on the dead line: it heard A` : null;
    };
    /** Both counts of the record, now and 5 s later. */
    const judgeDisk = async (id, want) => {
      await allSaid();
      const good = want === 'pack' ? { pack: 1, chest: 0 } : { pack: 0, chest: 1 };
      const first = await diskWhen(id, good, 60_000);
      await ctx.sleep(5_000);
      const later = await onDisk(id);
      ctx.log(`  ${id}: the record ${JSON.stringify(first)}, 5 s later ${JSON.stringify(later)}`);
      inOnePlace(first, want, 'the record');
      inOnePlace(later, want, 'the record 5 s later');
    };
    const judgePage = async (id, want) => {
      const now = await onPage(id);
      ctx.log(`  ${id}: the page ${JSON.stringify(now)}`);
      assert.notEqual(now.chest, null, 'SETUP, not a verdict: the page does not show the chest');
      inOnePlace(now, want, 'the page');
    };

    await v.need('the chest, and the ring out of it', async () => {
      ctx.log('SEAM: beside the chest by PositionCell');
      await scriptMove(ctx, a, KEEPER, `Player->PositionCell ${BESIDE.x} ${BESIDE.y} ${BESIDE.z} 0 "${HOUSE}"`, /canodia/i, 'beside the chest');
      known = await globalsShown();
      assert.ok(known >= 50, `SETUP, not a verdict: the page shows ${known} globals: no sign to wait for after a resume`);
      await openChest();
      for (const id of [RING, AMULET]) assert.deepEqual(await onPage(id), { pack: 0, chest: 1 }, `SETUP, not a verdict: ${id} at the start`);
      await take(RING);
      await allSaid();
      // The control: this one the server heard, and it is on disk before the line dies.
      assert.deepEqual(await diskWhen(RING, { pack: 1, chest: 0 }, 60_000), { pack: 1, chest: 0 }, 'SETUP, not a verdict: the server never had the ring in the pack');
      assert.equal(inChest(await cellDoc(), AMULET), 1, 'SETUP, not a verdict: the amulet is not in the server\'s chest');
    });

    // ---- 1. put away on a dead line, in the same room
    let why = null;
    await v.need('the ring put back on a dead line', async () => {
      await allSaid();
      await openChest(); // the page watches an opened chest for 15 s
      await cut();
      const put = await ask(`chest:put:${RING}`, 'chestPut');
      assert.match(put, /=moved:/, `SETUP, not a verdict: ${put}`);
      assert.equal(await countUntil(ctx, a, RING, (n) => n === 0, 15_000), 0, 'SETUP, not a verdict: the ring did not leave the pack');
      const told = await waiting();
      why = await mend(RING, 0) ?? (told ? null : UNSAID);
    });
    if (why) v.skip(1502, why); else {
      await v.beat([1502], 'the ring in the server\'s record', () => judgeDisk(RING, 'chest'));
      await v.beat([1502], 'the ring on the page', () => judgePage(RING, 'chest'));
    }

    // ---- 2. taken on a dead line, and out of the door
    await v.need('the amulet taken on a dead line, and out', async () => {
      await allSaid();
      await openChest();
      await cut();
      await take(AMULET);
      const told = await waiting();
      ctx.log('SEAM: out of the door by Position');
      await scriptMove(ctx, a, KEEPER, `Player->Position ${OUTSIDE.x} ${OUTSIDE.y} ${OUTSIDE.z} 0`, /^-2,2$/, 'before her door');
      why = await mend(AMULET, 1) ?? (told ? null : UNSAID);
    });
    if (why) { v.skip(1501, why); return; }
    await v.beat([1501], 'the amulet in the server\'s record', () => judgeDisk(AMULET, 'pack'));
    await v.beat([1501], 'the amulet on the page, A in the house again', async () => {
      ctx.log('SEAM: in again by PositionCell');
      await scriptMove(ctx, a, TOWNSMAN, `Player->PositionCell ${BESIDE.x} ${BESIDE.y} ${BESIDE.z} 0 "${HOUSE}"`, /canodia/i, 'beside the chest again');
      await openChest();
      await judgePage(AMULET, 'pack');
    });
    const errs = a.luaErrors();
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
