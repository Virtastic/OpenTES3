// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2380: TAKE ALL, AND EVERYTHING IS THERE ONCE. After every part each thing is counted four times: on the page and in the server's record, now and after a fresh login; in the packs and in what it was
// taken from. Eight parts, S2380_ONLY=240001,255801 plays only those.
//   A CHEST WITH 440 KINDS OF THINGS IN IT (finding 2400, OT3-3391), a closet in Caldera. One player a part; the server keeps a view of the chest for each of them.
//   240001  A takes all of it and waits until the server has heard everything.
//   240002  the same, and the connection is gone for a while right after the click.
//   240003  the same, and the server is stopped as for an update right after the click, and comes back.
//           RED: a thing is not in exactly one place, or the server's record and the page do not say the same.
//           In the closet's record stand the copies of OTHERS other characters as well (made up; finding 2054, OT3-3142: from 16 on their texts are kept and not made anew). RED: one of them has changed.
//   THINGS ON THE FLOOR of that house.
//   155901  A picks up eight things, one after the other, while the server is stopped as for an update (finding 1559, OT3-2961). RED: a thing is there twice, in the pack and on the floor, or nowhere.
//           NOT JUDGED: the server closed no pickup it had granted and not yet heard of.
//   235101  A lays down a scroll that is picked up through a box of its own; the friend B presses "Pick up" (finding 2351, OT3-3393). RED: it still lies there, for A or after a new login.
//   THE BODY OF A COMPANION (findings 2558, 2559, 2510; OT3-3411, OT3-3492, OT3-3494). A has hired Calvus Horatius; three potions of A's are on him, and two potions and a bucket of A's friend B.
//   255801  he falls while he walks with them.
//   255901  he falls after he was told to wait.
//           Both have his body open, and both take all at the same moment. RED: a friend does not find their own things on him; a thing is not in exactly one place.
//   216301  THE LAST PIECE (finding 2163, OT3-3290). One potion on him, alive, and both have his pack open. A takes it. B's page hears nothing any more, takes it as well, and is closed; B logs in anew.
//           RED: B has one too, on the page or in the server's record. By reading so on the Christmas build, and on every build without the mend; it needs none of the new hooks, so those images can play it.
//           NOT JUDGED: B's page did not take it, or did not tell the take and then its pack; B's line came back; A does not have it.
// NOT JUDGED: the chest was not full, or the page did not take everything; no message was lost on the way (240002); he is not dead, or the things were not on him.
// THE MENDS ARE ON ot3-jan-items (2400, 1559) AND ot3-jan-quest (2558, 2559, 2351), NOT YET HERE: until then each part is played only when it is named (NEEDS, inTree of _parts.mjs).
// HOOKED (logged as SEAM): the chest is filled in the world's file while the server is down; Take All by chesttake:**, every stack in one frame as the window's button does, with the chest open;
// share:give: for the companion's window; 400 gold; A's blows (hitn:, as s2033) and more health for both: a guard may have seen them. The hire and "wait here" are clicked.
// NOT PLAYED: a server that is killed (packcrash2510.test.ts), things with a soul or wear, the owner away when he dies (companionquestthing.test.ts), two such chests at once.
// Pinned to the retail files by server/test/s2380plan.test.ts. RETAIL DATA with Tribunal + phase tables + managed peer + TEST_HOOKS, engine baked with this commit's hooks (chest:adopt:body:, count:*).
// About 5, 5, 6, 4, 4, 9, 9 and 6 minutes, a guess from s782, s2191 and s1981. Unrun at commit time.

import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { readRecords, sub, zstr } from '../../server/tools/esm-reader.mjs';
import { collect, finish, newState } from '../../server/tools/quest-items.mjs';
import { ROOT, SCRIPT_CLASSES_RULES, killUntil, partyUp, rowOf, srvEvents, standingExpr } from './_phase.mjs';
import { GOLD, LONG, STEP, countOf, countUntil, give, joinFresh } from './_journey.mjs';
import { aiProbeUntil, shareCount, shareHolds } from './_companion.mjs';
import { deafLine } from './_deadline.mjs';
import { bot } from './_dialogue.mjs';
import { TRIBUNAL, converse, runLine, seam } from './_trib.mjs';
import { scriptMove } from './_contract.mjs';
import { Unjudged, first, inTree, players, runParts, strong, tablesEnv, until } from './_parts.mjs';
import { ask, askew, heard, joined, layDown, lineGone, listed, loose, packOf, recordNow, together } from './_pack.mjs';
import { COURT, HIRE, PLAN, REC, REF } from './s1981-two-hire-the-same-mercenary.mjs';
import { BESIDE, CHEST, HOUSE, KEEPER } from './s2191-loot-on-a-dead-line.mjs';

export { askew, together }; // for the plan test
export const managedPeer = true;
export const serverRules = SCRIPT_CLASSES_RULES;
export const serverEnv = tablesEnv;
export const bootTimeoutMs = 420_000;
const FULL = 'all of a very full chest is taken, and every thing is there once', BODY = "two friends take all from a companion's body, and every thing is there once";
export const CLAIMS = { 240001: FULL, 240002: `${FULL}, though the line was gone`, 240003: `${FULL}, though the server went for an update`,
  155901: 'things picked up as the server stops are there once afterwards', 235101: 'a sealed scroll laid down for a friend is gone from the floor once the friend has it',
  255801: BODY, 255901: `${BODY}, though he had been told to wait`, 216301: 'two friends reach for the same last thing, and there is still one of it, though one of them never heard that it was gone' };
const LONGER = ['openmw/files/data/scripts/mp/outbox.lua', 'M.DRAIN_MAX = 400'], WAITED = ['server/src/phase/followerpack.ts', '  resting(cellKey: string'];
export const NEEDS = { 240001: LONGER, 240002: LONGER, 240003: LONGER, 155901: ['server/src/core/opentakes.ts', 'export function rememberUndone('], 235101: ['openmw/files/data/scripts/mp/objects.lua', 'r.addr.net and r.obj.enabled == false'], 255801: WAITED, 255901: WAITED,
  216301: ['server/src/core/refusalheard.ts', 'export function noteRefused('] };
export const { ORDER, EXTRA } = inTree([240001, 240002, 240003, 155901, 235101, 255801, 255901, 216301], NEEDS);
export const LIMIT_MS = { 240001: 10 * 60_000, 240002: 10 * 60_000, 240003: 12 * 60_000, 155901: 9 * 60_000, 235101: 8 * 60_000, 255801: 14 * 60_000, 255901: 14 * 60_000, 216301: 12 * 60_000 };
export const timeoutMs = 91 * 60_000;

export const KINDS = 440;
export const POTION = 'p_restore_health_s', BUCKET = 'misc_com_bucket_01', OF_A = 3, OF_B = 2;

// ------------------------------------------------------------------------------------------------ counting
/** The view `charId` has of the chest in a cell's document: their own, else the common one. */
export const viewOf = (doc, key, charId) => { const row = doc?.containers?.[key]; return row ? listed(row.views?.[charId]?.items ?? row.items) : null; };
/** What a character's record still has on a companion (the living one's pack, or the body). */
export const onCompanion = (doc, ref) => listed(Object.entries(doc?.followerPacks ?? {}).filter(([k]) => k.startsWith(`c:${ref}:`)).flatMap(([, p]) => p.items ?? []));

/** The copies of the chest that other characters have: more than 16 of them, and each holds more than the chest itself, so that none is thrown away as one like it or as somebody's long gone. */
export const OTHERS = 40;
export const copiesOf = (ids) => Object.fromEntries(Array.from({ length: OTHERS }, (_, i) => [`s2380-other-${i}`, { items: [{ id: ids[i], n: i + 2 }, { id: ids[i + 1], n: 1 }], stateSeq: 1 }]));
/** Which of `copies` the chest's row does not hold as they were written. */
export const copiesGone = (row, copies) => Object.keys(copies).filter((id) => askew(listed(copies[id].items), listed(row?.views?.[id]?.items)) || row.views[id].items.length !== copies[id].items.length);

/** Opens a chest or a body; what the page shows in it. */
async function opened(ctx, c, what) {
  const key = await ask(c, `chest:adopt:${what}`, 'chestAdopted');
  if (key === 'none') throw new Unjudged(`${c.name} has no ${what} here`);
  await c.cmd('chest:open');
  await ctx.sleep(6_000); // the server's answer, and the watch
  const row = JSON.parse(await c.eval('window.omw.state.containerItems||"{}"'))[key];
  if (!row) throw new Unjudged(`the page of ${c.name} shows nothing of ${what}`);
  return Array.isArray(row) ? listed(row) : Object.fromEntries(Object.entries(row).map(([id, n]) => [id.toLowerCase(), Number(n)]));
}
const takeAll = (c) => ask(c, 'chesttake::**', 'chestTakeAll');

// ------------------------------------------------------------------------------------------------ the chest
/** KINDS ordinary things of the game: clothes, potions and ingredients, no script, no enchantment, and none a quest asks for (Danar's ring): the server binds those. */
export const GOODS = (records) => {
  const ids = new Set(), quests = newState();
  for (const r of records) {
    collect(quests, r);
    if (!['CLOT', 'ALCH', 'INGR'].includes(r.type) || sub(r, 'SCRI') || r.type === 'CLOT' && sub(r, 'ENAM')) continue;
    const id = zstr(sub(r, 'NAME')).toLowerCase();
    if (/^((common|expensive|extravagant|exquisite)_|p_|ingred_)/.test(id) && !/unique|cursed|quarra|heart|dae_|^ingred_(6th|gold)/.test(id)) ids.add(id);
  }
  const { questItems, rewardArtifacts = [] } = finish(quests);
  for (const id of [...questItems, ...rewardArtifacts]) ids.delete(id);
  return [...ids].sort().slice(0, KINDS);
};
let goods = null, copies = null;
const cellRow = (ctx, fn) => {
  const db = new DatabaseSync(join(ctx.serverDataDir, 'world', 'world.db'), { readOnly: !fn });
  try {
    db.exec('PRAGMA busy_timeout = 5000');
    const row = db.prepare('SELECT cellKey, doc FROM cells WHERE lower(cellKey) = ?').get(HOUSE.toLowerCase()), doc = row ? JSON.parse(row.doc) : null;
    if (!fn) return doc;
    const next = fn(doc ?? { placed: {}, deleted: [], moved: {}, locks: {}, doors: {}, containers: {} });
    db.prepare('INSERT OR REPLACE INTO cells (cellKey, doc) VALUES (?, ?)').run(row?.cellKey ?? HOUSE.toLowerCase(), JSON.stringify(next));
    return next;
  } finally { db.close(); }
};
/** Once in a run, before anybody is logged in. A character's own taking never empties it for the next one. */
async function filled(ctx) {
  if (goods) return;
  const all = GOODS(readRecords(join(ROOT, 'play', 'mwdata', 'Morrowind.esm')));
  if (all.length !== KINDS) throw new Unjudged(`the game has only ${all.length} such things`);
  const stops = srvEvents(ctx, 'server.stop', 1e9).length, back = ctx.serverRestart({ downMs: 12_000 });
  await until(ctx, () => srvEvents(ctx, 'server.stop', 1e9).length > stops, 60_000);
  await ctx.sleep(5_000); // its last writes
  cellRow(ctx, (doc) => { const items = all.map((id) => ({ id, n: 1 })); doc.containers[CHEST.key] = { items, origin: items.map((i) => ({ ...i })), stateSeq: 1, views: copies = copiesOf(all) }; return doc; });
  ctx.log(`SEAM: ${KINDS} kinds of things and the copies of ${OTHERS} other characters written into the closet in the world's file while the server was down`);
  await back;
  goods = Object.fromEntries(all.map((id) => [id, 1]));
}
const beChest = async (ctx, a) => {
  seam(ctx, a, 'beside the closet by PositionCell');
  await scriptMove(ctx, a, KEEPER, `Player->PositionCell ${BESIDE.x} ${BESIDE.y} ${BESIDE.z} 0 "${HOUSE}"`, /canodia/i, 'beside the closet');
};
/** `then`: what happens right after the click; it is over when the page is back in the world. */
async function fromTheChest(ctx, P, tag, then) {
  const { a, boot, had } = await P.setup('A before the full chest', async () => {
    await filled(ctx);
    const { cs: [c], boot: b } = await players(ctx, P, tag, HOUSE, 1);
    await beChest(ctx, c);
    const wrong = askew(goods, await opened(ctx, c, CHEST.id));
    if (wrong) throw new Error(`the chest is not full on the page: ${wrong}`);
    await heard(c);
    return { a: c, boot: b, had: together(goods, await packOf(c)) };
  });
  const want = together(goods, goods, had), me = String(await a.eval('window.omw.state.characterId||""'));
  await P.setup('A takes all of it', async () => {
    const said = await takeAll(a);
    if (said !== `*=${KINDS}/${KINDS}`) throw new Error(`the page took ${said}`);
    // The page looks into the chest and tells the takes a moment after the click: asked at once, `heard` was true with none of them told (240001 on 26 December).
    if (then) await then(a); else await a.waitFor('Number(window.omw.state.outboxDepth||0) > 0', 10_000, 'the page tells what it took');
  });
  const count = async (c, when) => {
    const page = await opened(ctx, c, CHEST.id), pack = await packOf(c), doc = await recordNow(ctx, c);
    // The chest's row may be written later than the pack.
    const row = () => viewOf(cellRow(ctx), CHEST.key, me);
    await until(ctx, async () => !askew(want, together(goods, listed(doc.inventory), row() ?? {})), 60_000, 2_000);
    const places = { 'the page: pack and chest': [want, together(goods, pack, page)], 'the page: the pack': [want, pack],
      'the record: pack and chest': [want, together(goods, listed(doc.inventory), row() ?? {})], 'the record: the pack': [want, listed(doc.inventory)] };
    for (const [where, [w, h]] of Object.entries(places)) { const off = askew(w, h); if (off) P.fault(`${when}, ${where}: ${off}`); }
    const hurt = copiesGone(cellRow(ctx)?.containers?.[CHEST.key], copies), stale = srvEvents(ctx, 'world.cell_text_stale', 1e9);
    if (hurt.length) P.fault(`${when}: the copies of ${hurt.length} other characters have changed (${hurt.slice(0, 3).join(', ')})`);
    if (stale.length) P.fault(`${when}: the server found an old text of a copy at ${JSON.stringify(stale.at(-1).where)}`);
  };
  await heard(a);
  await count(a, 'after it');
  P.off(a);
  await a.close();
  await ctx.sleep(3_000);
  const back = await P.setup('A logs in again', async () => { const c = await joinFresh(ctx, `${tag}-a`, boot); P.on(c); await beChest(ctx, c); return c; });
  await count(back, 'after a new login');
}
async function update(ctx, a) {
  const was = Number(await a.eval('window.omw.state.reconnectTotal||0'));
  await ctx.sleep(1_500);
  await ctx.serverRestart({ downMs: 4_000 });
  await a.waitFor(`Number(window.omw.state.reconnectTotal||0) > ${was}`, LONG, 'the page notices');
  await joined(a, 'the restart');
}

// ------------------------------------------------------------------------------------------------ the floor
export const FLOOR = 8, SEALED = 'bk_treasuryreport';
/** What the server had granted and not heard of again as it stopped. A thing somebody laid down is put into the record (`back`), one of the
 *  game's own goes back to its place (`undone`): the eight here are of the first kind. */
export const grantedAndOpen = (events) => events.flatMap((e) => [...(e.back ?? []), ...(e.undone ?? [])]);
async function asItStops(ctx, P) {
  const { a, boot, things, numbers } = await P.setup('eight things on the floor', async () => {
    const { cs: [c], boot: b } = await players(ctx, P, 's80floor', HOUSE, 1);
    const ids = GOODS(readRecords(join(ROOT, 'play', 'mwdata', 'Morrowind.esm'))).filter((id) => id.startsWith('ingred_')).slice(0, FLOOR), had = await packOf(c);
    if (ids.length < FLOOR || ids.some((id) => had[id])) throw new Error('not eight things A does not have');
    for (const id of ids) await give(ctx, c, id, 1);
    await ctx.sleep(3_000);
    for (const id of ids) await layDown(ctx, c, id);
    await heard(c);
    await ctx.sleep(3_000);
    const on = Object.entries(await loose(c));
    return { a: c, boot: b, things: ids, numbers: ids.map((id) => on.find(([, x]) => x === id)[0]) };
  });
  const want = Object.fromEntries(things.map((id) => [id, 1])), t0 = Date.now();
  await P.setup('A picks them up while the server stops', async () => {
    const was = Number(await a.eval('window.omw.state.reconnectTotal||0'));
    let back = null;
    for (const [i, n] of numbers.entries()) {
      if (i === 3) back = ctx.serverRestart({ downMs: 4_000 });
      a.cmd(`takenet:${n}`).catch(() => {});
      await ctx.sleep(120);
    }
    await back;
    await a.waitFor(`Number(window.omw.state.reconnectTotal||0) > ${was}`, LONG, 'the page notices');
    await joined(a, 'the restart');
    await ctx.sleep(15_000);
  });
  const undone = grantedAndOpen(srvEvents(ctx, 'state.open_takes_closed', 1e9).filter((e) => Date.parse(e.ts) >= t0));
  const count = async (c, when) => {
    const pack = await packOf(c), floor = listed(Object.values(await loose(c)).map((id) => ({ id, n: 1 }))), doc = await recordNow(ctx, c);
    ctx.log(`   ${when}: ${things.filter((id) => pack[id]).length} in the pack, ${things.filter((id) => floor[id]).length} on the floor`);
    for (const [where, off] of [['pack and floor', askew(want, together(want, pack, floor))], ['the record against the pack', askew(together(want, pack), listed(doc.inventory))]]) if (off) P.fault(`${when}, ${where}: ${off}`);
  };
  await count(a, 'after the restart');
  P.off(a);
  await a.close();
  await ctx.sleep(3_000);
  const again = await P.setup('A logs in again', async () => { const c = await joinFresh(ctx, 's80floor-a', boot); P.on(c); await ctx.sleep(8_000); return c; });
  await count(again, 'after a new login');
  ctx.log(`   granted and not yet heard of as the server stopped: ${undone.join(', ') || 'none'}`);
  if (!undone.length) throw new Unjudged('the server heard of every pickup it had granted before it stopped');
}
async function sealedScroll(ctx, P) {
  const { a, b, boot, no } = await P.setup('a sealed scroll laid down for a friend', async () => {
    const { cs: [x, y], boot: bt } = await players(ctx, P, 's80seal', HOUSE);
    await partyUp(ctx, x, [[y, 's80seal-b']]);
    await give(ctx, x, SEALED, 1);
    await ctx.sleep(4_000);
    await layDown(ctx, x, SEALED);
    if (await countOf(x, SEALED) || await countOf(y, SEALED)) throw new Error('somebody still has one');
    const n = await until(ctx, async () => Object.entries(await loose(y)).find(([, id]) => id === SEALED)?.[0], STEP);
    if (!n) throw new Error('B does not see it lying there');
    return { a: x, b: y, boot: bt, no: n };
  });
  await P.setup('B picks it up by its box', async () => {
    await b.cmd(`takenet:${no}`);
    const box = await until(ctx, async () => { const m = await bot(b, 'msgbox', { allowFail: true }); return m.ok && m.msgbox ? m : null; }, STEP, 1_000);
    if (!box) throw new Error('no box came up');
    const i = box.msgboxButtons.findIndex((x) => /pick up/i.test(x));
    if (i < 0) throw new Error(`the box offers ${JSON.stringify(box.msgboxButtons)}`);
    await bot(b, `msgbox:${i}`);
    if (await countUntil(ctx, b, SEALED, (n) => n > 0, STEP) !== 1) throw new Error('B did not get one');
  });
  const lies = async (c) => Object.values(await loose(c)).filter((id) => id === SEALED).length;
  await until(ctx, async () => !await lies(a) && !await lies(b), 20_000, 1_000);
  for (const [c, who] of [[a, 'A, who laid it down'], [b, 'B, who has it']]) if (await lies(c)) P.fault(`it still lies there for ${who}`);
  if (await countOf(b, SEALED) !== 1) P.fault(`B has ${await countOf(b, SEALED)} of it`);
  await heard(b);
  P.off(b);
  await b.close();
  await ctx.sleep(3_000);
  const again = await P.setup('B logs in again', async () => { const c = await joinFresh(ctx, 's80seal-b', boot); P.on(c); await ctx.sleep(8_000); return c; });
  if (await lies(again)) P.fault('after a new login it lies there again');
  if (await countOf(again, SEALED) !== 1) P.fault(`after a new login B has ${await countOf(again, SEALED)} of it`);
}

// ------------------------------------------------------------------------------------------------ the companion
const inTheCourtyard = (ctx, P, tag) => P.setup('two friends in the courtyard', async () => {
  if (!TRIBUNAL) throw new Unjudged('no Tribunal');
  const r = await players(ctx, P, tag, COURT);
  await strong(ctx, P, r.cs, 6);
  return r;
});
/** A has hired him, and B, in A's party, sees him. */
async function hired(ctx, a, b, tag) {
  await runLine(ctx, a, REC, `Player->AddItem ${GOLD} 400`);
  if (await countUntil(ctx, a, GOLD, (n) => n >= HIRE.price) < HIRE.price) throw new Error('A cannot pay him');
  await converse(ctx, a, REC, [{ topic: HIRE.topic, expectInfo: HIRE.offer }, { choice: HIRE.choice, expectInfo: HIRE.taken }]);
  const f = await aiProbeUntil(ctx, a, REC, (s) => /Follow/.test(s) && /player=true/.test(s), 60_000);
  if (!f.ok) throw new Error(`he does not follow A (${f.said})`);
  await partyUp(ctx, a, [[b, `${tag}-b`]]);
  await b.waitFor('JSON.parse(window.omw.state.phaseShift||"{}").viewing === "party"', LONG, "B stands in A's world");
  await b.waitFor(standingExpr(REC), LONG, `B sees A's ${REC}`);
}
/** Both beside him, 80 units off on either side. */
async function besideHim(ctx, a, b) {
  const at = await rowOf(a, REC);
  for (const [i, c] of [a, b].entries()) await c.cmd(`snapto:${Math.round(at.x + 80 - 160 * i)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
  await ctx.sleep(5_000);
}
async function fromTheBody(ctx, P, tag, waits) {
  const { cs: [a, b], boot } = await inTheCourtyard(ctx, P, tag);
  const want = await P.setup('A has hired him, and both have given him something', async () => {
    await hired(ctx, a, b, tag);
    await give(ctx, a, POTION, OF_A);
    await give(ctx, b, POTION, OF_B);
    await give(ctx, b, BUCKET, 1);
    const all = { [POTION]: await countOf(a, POTION) + await countOf(b, POTION), [BUCKET]: await countOf(a, BUCKET) + await countOf(b, BUCKET) };
    await besideHim(ctx, a, b);
    await shareHolds(ctx, a, REC, POTION, 0, { act: Array(OF_A).fill(`share:give:${POTION}`) });
    await shareHolds(ctx, b, REC, POTION, OF_A, { act: [...Array(OF_B).fill(`share:give:${POTION}`), `share:give:${BUCKET}`] });
    for (const [id, n] of [[POTION, OF_A + OF_B], [BUCKET, 1]]) { const on = await shareHolds(ctx, a, REC, id, n); if (on !== n) throw new Error(`he carries ${on} ${id}, not ${n}`); }
    return all;
  });
  await P.setup(waits ? 'he is told to wait, and dies' : 'he dies on the way', async () => {
    if (waits) {
      const t0 = Date.now();
      await converse(ctx, a, REC, [{ topic: PLAN.topic, expectInfo: PLAN.ask }, { choice: PLAN.wait.choice, expectInfo: PLAN.wait.info }]);
      if (!await until(ctx, () => srvEvents(ctx, 'phase.escort_end', 1e9).some((e) => Date.parse(e.ts) >= t0 && e.why === 'order_end'), STEP)) throw new Error('the server did not hear that he waits');
    }
    seam(ctx, a, 'the blows are hitn:');
    const k = await killUntil(ctx, a, REC, { dmg: 900, every: 3_000, budgetMs: 60_000 });
    if (k.how !== 'corpse') throw new Error(`his death: ${JSON.stringify(k)}`);
    await b.waitFor(`(JSON.parse(window.omw.state.actorProbe||"{}")[${JSON.stringify(REC)}]||{}).dead === true`, STEP, 'B sees the body');
    await ctx.sleep(5_000);
    const at = await rowOf(a, REC);
    for (const [i, c] of [a, b].entries()) await c.cmd(`snapto:${Math.round(at.x + 70 - 140 * i)},${Math.round(at.y)},${Math.round(at.z + 8)}`);
    await ctx.sleep(3_000);
  });
  const on = await P.setup('both open the body', () => Promise.all([a, b].map((c) => opened(ctx, c, `body:${REC}`))));
  ctx.log(`   on the body: ${on.map((o, i) => `${'AB'[i]} sees ${o[POTION] ?? 0} potions, ${o[BUCKET] ?? 0} bucket`).join('; ')}`);
  if ((on[0][POTION] ?? 0) !== OF_A + OF_B || (on[0][BUCKET] ?? 0) !== 1) P.fault(`A does not find on him all that was given: ${askew({ [POTION]: OF_A + OF_B, [BUCKET]: 1 }, on[0])}`);
  if ((on[1][POTION] ?? 0) !== OF_B || (on[1][BUCKET] ?? 0) !== 1) P.fault(`B does not find on him what is B's: ${askew({ [POTION]: OF_B, [BUCKET]: 1 }, on[1])}`);
  await P.setup('both take all at the same moment', async () => {
    const said = await Promise.all([a, b].map(takeAll));
    ctx.log(`   taken: ${said.join(' and ')}`);
    if (said.some((s) => !/^\*=[1-9]/.test(s))) throw new Error(`a page took nothing: ${said}`);
    await ctx.sleep(12_000); // what the server refuses is given back
    // B's two were gone a moment before A's five were asked for: the whole pile is refused, and A's own three lie there still (255801 on 26 December). A takes them with a second look.
    const left = await opened(ctx, a, `body:${REC}`);
    if (left[POTION] || left[BUCKET]) { ctx.log(`   still on him for A: ${left[POTION] ?? 0} potions, ${left[BUCKET] ?? 0} bucket; A takes all once more: ${await takeAll(a)}`); await ctx.sleep(6_000); }
  });
  const count = async (cs, when) => {
    const body = await Promise.all(cs.map((c) => opened(ctx, c, `body:${REC}`).catch((e) => { ctx.log(`   ${when}: the window on his body did not open for ${c.name}, so what it shows is not judged: ${first(e)}`); return null; }))), packs = await Promise.all(cs.map(packOf)), docs = [];
    for (const c of cs) docs.push(await recordNow(ctx, c));
    const inPacks = askew(want, together(want, ...packs)), recorded = askew(want, together(want, ...docs.map((d) => listed(d.inventory))));
    if (inPacks) P.fault(`${when}, both packs on the pages: ${inPacks}`);
    if (recorded) P.fault(`${when}, both packs in the record: ${recorded}`);
    for (const [i, c] of cs.entries()) {
      const no = { [POTION]: 0, [BUCKET]: 0 }, shown = body[i] && askew(no, body[i]), kept = askew(no, onCompanion(docs[i], REF)), own = askew(together(want, packs[i]), listed(docs[i].inventory));
      if (shown) P.fault(`${when}, the body as ${c.name} sees it still has ${shown}`);
      if (kept) P.fault(`${when}, the record of ${c.name} still has something on him: ${kept}`);
      if (own) P.fault(`${when}, the record and the page of ${c.name} differ: ${own}`);
    }
  };
  await count([a, b], 'after it');
  const again = [];
  for (const [i, c] of [a, b].entries()) {
    P.off(c);
    await c.close();
    await ctx.sleep(3_000);
    again.push(await P.setup(`${'AB'[i]} logs in again`, async () => { const x = await joinFresh(ctx, `${tag}-${'ab'[i]}`, boot); P.on(x); return x; }));
  }
  await count(again, 'after a new login');
}

/** What a page that hears nothing said (deafLine): '' when it told the take of `id` and its pack after it, or what is missing. */
export function tookAndTold(said, id) {
  const at = said.findIndex((x) => x.startsWith('ContainerOpRequest ') && x.toLowerCase().includes(id));
  return at < 0 ? 'the page of B never told the take' : said.slice(at).some((x) => x.startsWith('PlayerInventory ')) ? '' : 'the page of B told no pack after the take';
}
async function lastPiece(ctx, P) {
  const tag = 's80last', { cs: [a, b], boot } = await inTheCourtyard(ctx, P, tag);
  const seen = async (c, n, ms = STEP) => await until(ctx, async () => await shareCount(c, REC, POTION) === n, ms);
  await P.setup('one potion on him, and both have his pack open', async () => {
    await hired(ctx, a, b, tag);
    if (await countOf(a, POTION) || await countOf(b, POTION)) throw new Error(`somebody has a ${POTION} already`);
    await give(ctx, a, POTION, 1);
    await besideHim(ctx, a, b);
    await shareHolds(ctx, a, REC, POTION, 0, { act: [`share:give:${POTION}`] });
    if (await countOf(a, POTION)) throw new Error('A still has it');
    for (const c of [a, b]) await c.cmd(`svc:open:Companion:${REC}`);
    await ctx.sleep(3_000); // the window's own answer, not the row of the last time
    for (const c of [a, b]) if (!await seen(c, 1)) throw new Error(`${c.name} does not see one potion on him (${await shareCount(c, REC, POTION)})`);
  });
  await P.setup('A takes it, then B, who hears nothing any more', async () => {
    const was = await b.eval('String(window.omw.state.reconnectTotal||0)'), line = await b.eval(`(${deafLine})(window, 's2380said')`);
    if (line !== 'ok') throw new Error(line);
    seam(ctx, b, 'nothing the server says reaches the page any more; what the page says still goes out');
    const take = async (c, who) => {
      await c.cmd(`share:take:${POTION}`);
      await ctx.sleep(400);
      await c.cmd('svc:close:Companion'); // the close files the move
      if (await countUntil(ctx, c, POTION, (n) => n === 1, 15_000) !== 1) throw new Error(`the page of ${who} took nothing`);
    };
    await take(a, 'A');
    await heard(a); // the server has A's take, and B's comes after it
    await take(b, 'B');
    // A page that hears nothing for 12 s hangs up and asks again (net.lua LIVENESS_SECONDS): no fixed waits here. A change of the pack is told within two seconds.
    let why;
    await until(ctx, async () => { why = tookAndTold(JSON.parse(await b.eval("sessionStorage.getItem('s2380said')")), POTION); return !why; }, 4_000, 250);
    ctx.log(`   B has heard nothing for ${await b.eval('String(window.omw.state.silence||"?")')} s; ${why || 'the take and the pack are told'}`);
    if (why) throw new Error(why);
    if (await b.eval('String(window.omw.state.reconnectTotal||0)') !== was) throw new Error("B's line came back, so B has heard of it");
    if (await countOf(b, POTION) !== 1) throw new Error("the page of B put it back, so B has heard of it");
  });
  const again = await P.setup('B logs in again', async () => { P.off(b); await b.close(); await ctx.sleep(3_000); const c = await joinFresh(ctx, `${tag}-b`, boot); P.on(c); await ctx.sleep(8_000); return c; });
  if (await countOf(a, POTION) !== 1) throw new Unjudged(`A has ${await countOf(a, POTION)} of it now: who was first is not known`);
  const [da, db] = [await recordNow(ctx, a), await recordNow(ctx, again)], rec = (d) => listed(d.inventory)[POTION] ?? 0, page = await countOf(again, POTION);
  if (!db.inventory || !da.inventory) throw new Unjudged("one of the server's records was not found");
  const on = onCompanion(da, REF)[POTION] ?? 0;
  ctx.log(`   ${POTION}: A 1 on the page, ${rec(da)} in the record; B ${page} and ${rec(db)}; ${on} on him in A's record`);
  if (page) P.fault(`B, who came too late, has ${page} of it after the new login, and A has it as well`);
  if (rec(db)) P.fault(`the server's record of B has ${rec(db)} of it`);
  if (rec(da) !== 1) P.fault(`the server's record of A has ${rec(da)} of it, not 1`);
  if (on) P.fault(`the server still has ${on} on him`);
}

export const PARTS = {
  240001: (ctx, P) => fromTheChest(ctx, P, 's80full'),
  240002: (ctx, P) => fromTheChest(ctx, P, 's80line', (a) => lineGone(ctx, a)),
  240003: (ctx, P) => fromTheChest(ctx, P, 's80stop', (a) => update(ctx, a)),
  155901: asItStops,
  235101: sealedScroll,
  255801: (ctx, P) => fromTheBody(ctx, P, 's80walk', false),
  255901: (ctx, P) => fromTheBody(ctx, P, 's80wait', true),
  216301: lastPiece,
};
const CHESTS = [[], [], /container|outbox|inventory|rate/i], FLOORS = [[], [], /object\.|open_takes|inventory|world\.take/i], BODIES = [[], [REC], /container|phase\.escort|followerpack|inventory/i];
export const LOOKS = { 240001: CHESTS, 240002: CHESTS, 240003: CHESTS, 155901: FLOORS, 235101: FLOORS, 255801: BODIES, 255901: BODIES, 216301: BODIES };

export default (ctx) => runParts(ctx, '-2,2', { id: 's2380', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2380_ONLY);
