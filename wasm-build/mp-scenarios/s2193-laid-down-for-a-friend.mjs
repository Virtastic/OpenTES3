// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2193: WHAT YOU LAY ON THE GROUND FOR A FRIEND, THE FRIEND HAS (findings 1527, 1528, 1529, 1530). Two players, Seyda Neen.
//   1. In Arrille's Tradehouse A takes the steel dagger of swiftblade, a loose thing nobody owns that lies upstairs in the world from the start,
//      and drags it out of the inventory window onto the ground (1530: it kept the number of the thing in the world, so nobody was told and the
//      next look at the room removed it). B sees it.
//   2. Both go out. A lays down 20 iron arrows, 3 throwing stars (1527: the page deleted ammunition the moment it lay there), 50 gold (1528: the
//      server refused a purse of five or more and noted it against A) and, from high up in the air, an iron dagger (1529: more than 600 units
//      below A it was told to nobody). B sees each pile and picks it up.
//   3. Both go back in: A's dagger is still there on both screens, and B picks it up.
//   4. Each thing is with B, once: on both pages, in the server's record of both, and no pile is left on either screen.
// THE PATH OF EACH DROP (the log says it again):
//   window: real clicks and keys. The name typed into the window's search box, a click on the thing, a click into the world: HUD::onWorldClicked,
//     WorldItemModel::dropItemImpl. The dagger of 1, the arrows and the gold (Shift held: the whole stack without the question how many).
//   command: Player->Drop, World::dropObjectOnGround without the window. The throwing stars and the dagger from the air; also arrows or gold when
//     the clicks laid nothing down. For 1530 there is no such way out: the command never had the fault, so 1530 is then NOT JUDGED.
// NOT JUDGED instead of a verdict: the drop did nothing (A still has all, nobody refused it); for 1529, A was not high enough.
// SEAMS (logged): takeref: (a step to the thing and the hand's own activation), PositionCell for the doors, give:, more health for A's fall,
// Player->SetPos for the height, snapto:, takenet: (the hand's own activation), gvar: has the record written now.
// RETAIL DATA + managed peer + TEST_HOOKS. Engine with "CL (OT3-2744)", "CL (OT3-2748)" and "CL (OT3-2758)", server with "CL (OT3-2747)". About
// five minutes after the boot. First run (60271e3a): 1527 1528 1529 PASS by the command, 1530 not judged. Pinned to the retail master and to the window's layout by server/test/s2193plan.test.ts.
import assert from 'node:assert/strict';
import { GOLD, countOf, countUntil, give, poseOf, toughen } from './_journey.mjs';
import { BOOT, FARGOTH, RETAIL, SEYDA, STEP, srvEvents } from './_phase.mjs';
import { invCount, markAs, nameOf, noiseFor, recordOf } from './_systems.mjs';
import { runLine, seam } from './_trib.mjs';
import { closeWindows } from './_dayone.mjs';
import { verdicts } from './_verdicts.mjs';

export const managedPeer = true;
export const windowSize = '1280,720'; // at the usual 640 wide the window has no room for a slot or its search box (first run, 60271e3a)
export const bootTimeoutMs = 420_000;
export const timeoutMs = 12 * 60_000;

export const CLAIMS = {
  1527: 'arrows and throwing stars laid down are there for a friend',
  1528: 'a purse laid down is there for a friend, and nothing is noted against the giver',
  1529: 'a thing dropped from a height is there for a friend',
  1530: 'a loose thing taken from the world and laid down again is there for a friend, also after a look away',
};
export const SHOP = "Seyda Neen, Arrille's Tradehouse", FOUND = 'steel dagger of swiftblade';
/** Arrille's own side of the counter's front (s2132), and before his door (s434). */
export const INSIDE = `Player->PositionCell -257 -100 135 0 "${SHOP}"`, OUTSIDE = '-12415 -70046 427';
/** `typed`: what goes into the search box of the inventory window; no other thing A carries has it in its name. */
export const GOODS = [
  { f: 1530, id: FOUND, n: 1, typed: 'swiftblade' },
  { f: 1527, id: 'iron arrow', n: 20, typed: 'arrow' }, { f: 1527, id: 'steel throwing star', n: 3 },
  { f: 1528, id: GOLD, n: 50, typed: 'gold' }, { f: 1529, id: 'iron dagger', n: 1 }];
export const LIFT = 1_000, NEAR = 600; // objects.lua DROP_DETECT_RANGE
const lc = (s) => String(s).toLowerCase();
const SHIFT = { key: 'Shift', code: 'ShiftLeft', windowsVirtualKeyCode: 16, nativeVirtualKeyCode: 16 };

/** Where to click, in pixels of a w x h canvas (the interface is drawn 1:1): settings-default.cfg "inventory x/y/w/h", the frame of
 *  MW_Window_Pinnable, InventoryWindow::adjustPanes, openmw_inventory_window.layout. `ground`: between the four windows. Throws when the
 *  canvas is too small: the row of buttons (six, about 60 wide) needs its width beside the search box, the list one slot of 42. */
export const INVENTORY = { x: 0.015, y: 0.54, w: 0.45, h: 0.38 };
export function spots(w, h) {
  const left = Math.trunc(INVENTORY.x * w), top = Math.trunc(INVENTORY.y * h), wide = Math.trunc(INVENTORY.w * w), high = Math.trunc(INVENTORY.h * h);
  const figure = Math.trunc((high - 44 - 24) * 0.5), pane = left + 8 + figure + 4, paneWide = wide - 12 - figure - 15;
  if (paneWide < 400 || high - 28 - 38 - 3 - 16 < 42) throw new Error(`a canvas of ${w} x ${h} leaves the inventory window no room for its search box and one slot`);
  return { search: { x: pane + paneWide - 20, y: top + 28 + 18 }, first: { x: pane + 3 + 21, y: top + 28 + 38 + 3 + 21 }, ground: { x: 0.545 * w, y: 0.6 * h } };
}
/** A drag out of the inventory window onto the ground, with the mouse and the keyboard. True when A's page has `n` fewer. */
async function dragOut(ctx, c, { id, n, typed }) {
  const had = await countOf(c, id);
  await c.cmd('ui:Interface');
  await c.waitFor('String(window.omw.state.uiMode||"") === "Interface"', STEP, `${c.name}: the inventory is open`);
  await ctx.sleep(1_000);
  const box = await c.eval('(function(){var c=document.getElementById("canvas"),r=c.getBoundingClientRect();return {w:c.width,h:c.height,l:r.left,t:r.top,sx:r.width/c.width,sy:r.height/c.height};})()');
  ctx.log(`  the canvas is ${box.w} x ${box.h}`);
  const at = spots(box.w, box.h), click = async (p) => {
    const x = box.l + p.x * box.sx, y = box.t + p.y * box.sy, over = await c.eval(`(function(){var e=document.elementFromPoint(${x},${y});return e?e.id||e.tagName:"nothing";})()`);
    if (over !== 'canvas') ctx.log(`  the page has "${over}" over the game at ${Math.round(x)},${Math.round(y)}: the click may go there`);
    await c.clickAt(x, y);
    await ctx.sleep(500);
  };
  const type = async (s) => { for (const ch of s) await c.key({ key: ch, code: `Key${ch.toUpperCase()}`, keyCode: ch.toUpperCase().charCodeAt(0), text: ch }); };
  await click(at.search);
  for (let i = 0; i < 12; i++) await c.key({ key: 'Backspace', code: 'Backspace', keyCode: 8 });
  await type(typed);
  await ctx.sleep(500);
  // Letters no box takes are keys of the game: the "o" of "arrow" opened Social in the first run, and a later click pressed a button in it.
  const lost = await c.eval('(function(){var s=document.getElementById("omw-social");return s&&s.classList.contains("show")?"Social is open":String(window.omw.state.uiMode||"")!=="Interface"?"the inventory is closed":"";})()');
  await c.screenshot(new URL(`../harness-out/s2193-${typed}-typed.png`, import.meta.url).pathname).catch(() => {}); // by eye: the name in the box, one slot under it
  if (lost) {
    ctx.log(`  "${typed}" went past the search box: ${lost}`);
    await c.key({ key: 'Escape', code: 'Escape', keyCode: 27 });
    await closeWindows(ctx, c);
    return false;
  }
  if (n > 1) await c.cdp('Input.dispatchKeyEvent', { type: 'rawKeyDown', ...SHIFT });
  try { await click(at.first); } finally { if (n > 1) await c.cdp('Input.dispatchKeyEvent', { type: 'keyUp', ...SHIFT }); }
  await click(at.ground);
  const down = (await countUntil(ctx, c, id, (x) => x <= had - n, 5_000)) <= had - n;
  if (!down) await c.screenshot(new URL(`../harness-out/s2193-${typed}.png`, import.meta.url).pathname).catch(() => {});
  await closeWindows(ctx, c); // a thing still on the pointer goes back into the pack
  return down;
}
/** Is `record` (as the page names what lies there) this thing? The engine names a pile of gold by its size. */
export const isIt = (id, record) => (id === GOLD ? /^gold_\d+$/i.test(record) : lc(record) === lc(id));

/** Why nothing can be said about this thing, or null. `depth`: how far below A it appeared (null: the page never said). */
export function untested({ f, id, n, a, pile, refused, depth, path }) {
  if (f === 1530 && path !== 'window') return 'the clicks in the inventory window laid nothing down';
  if (!pile && !refused && a.page === a.had + n) return `the drop of ${n} ${id} did nothing`;
  return f === 1529 && depth !== null && depth <= NEAR ? `A was only ${depth} units above it` : null;
}
/** One thing handed over. `had`: before A was given it. `left`: such piles still lying on each screen. */
export function handedOver({ id, n, a, b, pile, refused, left, later }) {
  assert.equal(refused, 0, `the server took A for a cheat over ${n} ${id}`);
  assert.ok(pile, `B never saw ${n} ${id}: A has ${a.page - a.had} left of them`);
  if (later) assert.deepEqual(later, { a: true, b: true }, `${id} was not there any more when they came back into the room`);
  for (const where of ['page', 'record']) {
    assert.equal(b[where] - b.had, n, `by the ${where} B got ${b[where] - b.had} ${id}, not ${n}`);
    assert.equal(a[where] - a.had, 0, `by the ${where} A still has ${a[where] - a.had} of the ${n} ${id}`);
  }
  assert.deepEqual(left, { a: 0, b: 0 }, `${id} still lies there after B took it`);
}

export default async function run(ctx) {
  if (!RETAIL) { ctx.log('SKIP: play/mwdata/Morrowind.esm absent (retail data required)'); return; }
  if (!ctx.startSimPeer(SEYDA)) { ctx.log('SKIP: no simulating sim peer available (OMW_SIM_PEER_BIN unset).'); return; }
  const v = verdicts(ctx, CLAIMS), names = { a: nameOf(ctx, 'lay-a'), b: nameOf(ctx, 'lay-b') };
  const lying = async (c, id) => Object.entries(JSON.parse(await c.eval('window.omw.state.netObjects||"{}"'))).filter(([, r]) => isIt(id, r)).map(([net]) => net);
  const accused = () => ['object.unowned_drop', 'object.unowned_drop_refused'].flatMap((e) => srvEvents(ctx, e, 1e9)).filter((e) => JSON.stringify(e).includes(names.a)).length;
  await v.play(async () => {
    const boot = { ...BOOT, startCell: SHOP };
    const [a, b] = await v.need('both in the shop', async () => {
      const two = await Promise.all([ctx.launchClient('lay-a', '', boot), ctx.launchClient('lay-b', '', boot)]);
      for (const c of two) await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, `${c.name} puppets the shop`);
      for (const c of two) await c.dismissTour(); // the first-join card lies over the canvas
      return two;
    });
    let mark = 0;
    /** What the server has written of A and B, after now. */
    const records = async () => {
      mark++;
      await Promise.all([markAs(a, 100 + mark), markAs(b, 200 + mark)]);
      return { a: await recordOf(ctx, 100 + mark), b: await recordOf(ctx, 200 + mark) };
    };
    const still = async (c, s) => (await lying(c, s.id)).filter((net) => !s.before.includes(net)).length;
    const heard = (c) => c.waitFor('window.omw.state.outboxDepth === "0"', STEP, `the server has heard ${c.name}`);
    const seen = GOODS.map((g) => ({ ...g, a: {}, b: {}, before: [], pile: null, refused: 0, depth: null, left: null, path: 'command' }));
    const [found, ...given] = seen;
    /** Both through a door that is not walked to. */
    const go = async (via, line, cellIs, where) => {
      for (const c of [a, b]) {
        seam(ctx, c, `${where} by PositionCell`);
        await runLine(ctx, c, via, line);
      }
      for (const c of [a, b]) {
        await c.waitFor(`String(window.omw.state.cell||"").toLowerCase() === ${JSON.stringify(lc(cellIs))}`, 90_000, `${c.name} is ${where}`);
        await c.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 90_000, `${c.name} sees the people ${where}`);
      }
      await ctx.sleep(2_000);
    };
    /** The control: the server knows A carries it, else its refusal would be right. */
    const carries = async (things) => {
      await heard(a);
      let doc = null;
      for (const end = Date.now() + 40_000; Date.now() < end;) { doc = (await records()).a; if (things.every((s) => invCount(doc, s.id) === s.a.had + s.n)) break; }
      for (const s of things) assert.equal(invCount(doc, s.id), s.a.had + s.n, `SETUP, not a verdict: ${s.id} in the server's record of A`);
    };
    const layDown = async (s, via, first) => {
      s.before = [...await lying(a, s.id), ...await lying(b, s.id)];
      const accusedBefore = accused();
      if (first && !(await first())) return;
      if (s.typed && await dragOut(ctx, a, s)) s.path = 'window';
      else if (s.f === 1530) return ctx.log(`  ${s.id}: the clicks in the window laid nothing down, see harness-out/s2193-${s.typed}.png`);
      else await a.cmd(`mwscript:${via}:Player->Drop "${s.id}" ${s.n}`);
      for (const end = Date.now() + 8_000; Date.now() < end && !s.pile;) { s.pile = (await lying(b, s.id)).find((net) => !s.before.includes(net)) ?? null; await ctx.sleep(200); }
      await ctx.sleep(s.pile ? 0 : 1_000);
      s.refused = accused() - accusedBefore;
      const said = a.logMatches(/\[mp\] drop: \d+ x .* appeared \d+ u from us/).map((l) => /drop: \d+ x (.+) appeared (\d+) u/.exec(l)).filter((m) => m && isIt(s.id, m[1])).at(-1);
      s.depth = said ? Number(said[2]) : null;
      ctx.log(`  PATH ${s.path}: ${s.n} ${s.id}: pile ${s.pile} on B's screen, ${s.depth ?? '?'} units from A; ${s.refused} notes against A`);
    };

    await v.need('A finds a dagger and lays it down', async () => {
      for (const s of seen) { s.a.had = await countOf(a, s.id); s.b.had = await countOf(b, s.id); }
      seam(ctx, a, 'takeref: to the dagger and the hand on it');
      await a.cmd(`takeref:${FOUND}`);
      const n = await countUntil(ctx, a, FOUND, (x) => x === found.a.had + 1, 20_000);
      assert.equal(n, found.a.had + 1, `A took ${FOUND}: ${await a.eval('String(window.omw.state.takeRef||"")')}`);
      await carries([found]);
      await layDown(found, 'arrille');
    });

    await v.need('A lays things down outside', async () => {
      await go('arrille', `Player->PositionCell ${OUTSIDE} 0 "Seyda Neen"`, SEYDA, 'outside');
      seam(ctx, a, 'more health for the fall; the goods by give:');
      await toughen(ctx, a, 1); // some 100 health; the fall costs about 50
      for (const s of given) await give(ctx, a, s.id, s.n);
      await carries(given);
      const at = await poseOf(a);
      await b.cmd(`snapto:${Math.round(at.x + 90)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
      await ctx.sleep(1_500);
      for (const s of given) {
        if (s.f !== 1529) { await layDown(s, FARGOTH.id); continue; }
        await layDown(s, FARGOTH.id, async () => {
          const { z } = await poseOf(a);
          seam(ctx, a, `${LIFT} units up by Player->SetPos, and falling`);
          await a.cmd(`mwscript:${FARGOTH.id}:Player->SetPos z ${Math.round(z + LIFT)}`);
          const up = await a.waitFor(`(JSON.parse(window.omw.state.pose||"null")||{}).z > ${z + NEAR + 200}`, 5_000, 'A is up there').then(() => true, () => false);
          if (!up) { v.skip(1529, 'A never got up there'); s.gone = true; }
          return up;
        });
      }
      for (const s of given.filter((x) => x.pile)) await b.cmd(`takenet:${s.pile}`);
      await ctx.sleep(4_000); // a refused take is given back, a second pile has come
      for (const c of [a, b]) await heard(c);
      for (const s of given) s.left = { a: await still(a, s), b: await still(b, s) };
    });

    await v.need('B picks up the dagger, and all is counted', async () => {
      if (found.pile) {
        await go(FARGOTH.id, INSIDE, SHOP, 'in the shop again');
        const there = async (c) => { for (let i = 0; i < 20; i++) { if ((await lying(c, FOUND)).includes(found.pile)) return true; await ctx.sleep(500); } return false; };
        found.later = { a: await there(a), b: await there(b) };
        ctx.log(`  back in the shop: the dagger lies there for ${JSON.stringify(found.later)}`);
        await b.cmd(`takenet:${found.pile}`);
        await ctx.sleep(4_000);
        for (const c of [a, b]) await heard(c);
      }
      let docs = null;
      const right = (s) => invCount(docs.b, s.id) === s.b.had + s.n && invCount(docs.a, s.id) === s.a.had;
      for (const end = Date.now() + 30_000; Date.now() < end;) { docs = await records(); if (seen.every((s) => !s.pile || right(s))) break; }
      for (const s of seen) {
        for (const [who, c] of [['a', a], ['b', b]]) { s[who].page = await countOf(c, s.id); s[who].record = invCount(docs[who], s.id); }
        if (s === found) s.left = { a: await still(a, s), b: await still(b, s) };
        ctx.log(`  ${s.id}: A ${JSON.stringify(s.a)}, B ${JSON.stringify(s.b)}, still lying ${JSON.stringify(s.left)}`);
      }
    });

    for (const s of seen.filter((x) => !x.gone)) {
      const why = untested(s);
      if (why) v.skip(s.f, why); else await v.beat([s.f], `${s.n} ${s.id}`, async () => handedOver(s));
    }
    ctx.log(`  the server's other objections: ${JSON.stringify(noiseFor(ctx, Object.values(names)).map((e) => e.event))}`);
    const errs = a.luaErrors().concat(b.luaErrors());
    assert.equal(errs.length, 0, 'Lua errors:\n' + errs.slice(0, 5).join('\n'));
  });
}
