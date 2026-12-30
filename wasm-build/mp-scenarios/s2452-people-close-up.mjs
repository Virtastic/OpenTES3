// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: GPL-3.0-or-later | part of opentes3
// s2452: PEOPLE CLOSE UP (PICTURES 10a, 10b, 10d). Each part has its own players; S2452_ONLY=2871 plays only that one.
//   2871  a talk (OT3-2871), one page: Arrille at arm's length says one line, then the same with a torch in the player's hand. WANTED: his mouth moves while the voice is heard; the torch does not turn his face white.
//         The control: the same face without a voice must be still, the engine must say that he speaks, his head must be in the piece that is judged (he is taken away at the end, and the piece changes), what moves
//         must be his mouth and not his whole head, and the torch must light his face; else NOT JUDGED. S2452_QUERY=&peoplecap=0 shows the burnt face of before.
//   3559  the same friend twice (OT3-3559), two pages: A is dressed piece by piece as a Dark Elf, a Khajiit and an Argonian; A's own third person, and B from the place of A's camera. WANTED: each piece changes both
//         pictures. The control: three pictures before and three after, all GAP_MS apart, and the smallest difference across must be above the largest within either side. A page that is restless by itself, a friend who
//         is not in the picture (it is held against the same place without A), or a page of A's own on which nothing at all shows: NOT JUDGED. So an own page that shows no clothing
//         at all is not found here. The same person, thing for thing: for the eye, side by side. The face: B from the front, A in the inventory window.
//   3681  a werewolf from the side (OT3-3681), two pages: noon, and in the night beside B's torch (nobody's lamp can be stood under there without witnesses); B on high, then on low. WANTED: B's page has the wolf in the
//         picture where the person was, by the same measure; the empty place is photographed first, in each light. Whether the head is as dark as the body is for the eye, against the same run on the build before (12 to 15 % lighter there).
// LOOK: harness-out/s2452/<renderer>-<tier>/<part>.html; <part>-*-1to1.png is cut out point by point. S2452_TIER=high|mid|low for 2871 and 3559.
// SEAMS (logged): snapto:, face:, equip:, unequip:, mwscript: (Say, SayDone, Disable at the end of the talk, BecomeWerewolf), cam:3p, and A's race written into the record while the server is down: what one looks like is fixed after the beginning (s222).
// ASSUMPTIONS ONLY A REAL RUN CAN CONFIRM: Arrille turns to whoever stands before him; his mouth is within 20 units of 122 above his feet; the place of A's camera can be stood on.
// Retail ids are pinned by server/test/s2452plan.test.ts. RETAIL DATA + managed peer + TEST_HOOKS. Unrun at commit time.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { film, filmSheet } from '../film.mjs';
import { boxAt, gridsOf, stirOf } from '../film-light.mjs';
import { compareImages, decodePng, encodePng } from '../image-diff.mjs';
import { GUI_CELL } from '../webgpu-accept.mjs';
import { closeWindows, poseOf, snapTo } from './_dayone.mjs';
import { forceWeather } from './_fixedpose.mjs';
import { hasExpr, mirror, pick, rejoinedAfter } from './_journey.mjs';
import { Unjudged, runParts, until } from './_parts.mjs';
import { BOOT, SEYDA, goneExpr, rowOf, srvEvents } from './_phase.mjs';
import { RENDERER, RULES, SHORE, TIERS, flat, hour, look, noCrab, players, shape, stand } from './_shore.mjs';
import { MARK, runLine, seam } from './_trib.mjs';
import { piece } from './s2451-one-screen-after-another.mjs';

export const managedPeer = true;
export const bootTimeoutMs = 420_000;
export const windowSize = '1280,720';
export const serverRules = RULES;
/** A shop's wall and a window can fill most of a picture. */
export const allowFlatPictures = 'a dark shop, and the inventory window';
export const CLAIMS = {
  2871: "somebody's mouth moves while they speak, and a torch does not burn their face white",
  3559: "a friend's page shows each thing that is put on, whatever the race",
  3681: 'a werewolf is on the page of a friend, by day and by a torch',
};
export const ORDER = [2871, 3559, 3681], EXTRA = [], NEEDS = {};
/** Pages open at the same time. */
export const PAGES = { 2871: 1, 3559: 2, 3681: 2 };
export const LIMIT_MS = { 2871: 11 * 60_000, 3559: 32 * 60_000, 3681: 18 * 60_000 };
export const timeoutMs = 64 * 60_000;
export const LOOKS = { 2871: [[], [], /never/], 3559: [[], [], /appearance|equip/], 3681: [[], [], /werewolf/] };

export const HOST = 'arrille', SPOT = { x: -240, y: -86, z: 129 }, MOUTH = 122, VOICE = 'Vo/h/m/Hlo_HM023.mp3', TORCH = 'torch', LEFT = 17;
/** A face that is still: its liveliest squares change by less than this from picture to picture; one that speaks: by STIR at least, and MORE times the still one. */
export const STILL = 10, STIR = 5, MORE = 2.5, WHITE_MAY = 0.15;
/** The upper part of his face, and the part his mouth is in (from the top, 0, to the bottom, 1, of the piece aimed at the mouth); the share of the piece that changes when he is taken away; how much brighter a torch makes a face (of 255). */
export const BROW = [0, 0.4], LIPS = [0.4, 0.85], HEAD = 0.3, LIGHTS = 5;
export const PIECES = { bonemold: ['bonemold_cuirass', 1], shoulder: ['bonemold_pauldron_r', 4], helm: ['daedric_helm_clavicusvile', 0], robe: ['extravagant_robe_01', 11] };
/** The first is what the character is; a beast wears no closed helm. */
export const RACES = [
  { name: 'dark elf', wears: ['bonemold', 'shoulder', 'helm', 'robe'] },
  { name: 'khajiit', head: 'b_n_khajiit_m_head_01', hair: 'b_n_khajiit_m_hair01', wears: ['bonemold', 'shoulder', 'robe'] },
  { name: 'argonian', head: 'b_n_argonian_m_head_01', hair: 'b_n_argonian_m_hair01', wears: ['bonemold', 'shoulder', 'robe'] },
];
/** A piece shows when the picture changes by this share, and by more than it ever does by itself; a person fills at least PERSON of the piece they stand in. */
export const SHOWS = 0.01, PERSON = 0.08;
/** Where A waits while the empty place is photographed: beside or behind B in both parts. */
export const ASIDE = { x: 900, y: -300 };
/** From picture to picture, before a change, over it and after it. */
export const GAP_MS = 8_000, WOLF_GAP_MS = 10_000;
const A_MARK = 2452;
const TIER = TIERS.includes(process.env.S2452_TIER ?? '') ? process.env.S2452_TIER : 'high', QUERY = process.env.S2452_QUERY ?? '';
const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'harness-out', 's2452', `${RENDERER}-${TIER}`);

/** Did he speak on this screen? `head`: the share of the piece that is he; `silent`, `speaking`: the liveliest squares of the whole piece; `lips` and `brow` = { silent, speaking } of its parts. { wrong: null or what }, or { unjudged }. */
export function mouthSays({ head, silent, speaking, lips, brow }) {
  if (!(head >= HEAD)) return { unjudged: `his head is not in the piece that is judged: only ${Math.round((head ?? 0) * 100)} % of it change when he is gone` };
  if ([silent, speaking, lips.silent, lips.speaking, brow.silent, brow.speaking].some((x) => x === null)) return { unjudged: 'too few pictures' };
  if (silent > STILL) return { unjudged: `the face was not still without a voice (${silent.toFixed(1)})` };
  const lively = (p) => p.speaking >= STIR && p.speaking >= MORE * p.silent;
  if (lively(brow)) return { unjudged: `the upper half of the face moved as well with the voice (${brow.speaking.toFixed(1)} against ${brow.silent.toFixed(1)}): that is the head and not the mouth` };
  if (lively(lips)) return { wrong: null };
  if (lively({ silent, speaking })) return { unjudged: `something moved with the voice, but not where the mouth should be (${speaking.toFixed(1)} against ${silent.toFixed(1)})` };
  return { wrong: `the voice was heard and the mouth stayed shut (${lips.speaking.toFixed(1)} against ${lips.silent.toFixed(1)} without a voice)` };
}
/** Pictures before and after a change, `apart(a, b)` = how much two of them differ. -> { within: the most that two of one side differ, across: the least that one before and one after do } */
export function spread(before, after, apart) {
  const pairs = (xs) => xs.flatMap((x, i) => xs.slice(i + 1).map((y) => apart(x, y)));
  return { within: Math.max(...pairs(before), ...pairs(after)), across: Math.min(...before.flatMap((x) => after.map((y) => apart(x, y)))) };
}
/** What one page's pictures say of a change: 'seen', 'unseen' (and it was calm enough to see it), 'restless' or 'empty' (`there` = false: nobody was in the picture). */
export const stateOf = ({ within, across, there = true }, least = SHOWS) => (!there ? 'empty' : across >= least && across > within ? 'seen' : within >= least ? 'restless' : 'unseen');
/** One piece of clothing on both pages: null, what is wrong, or `unjudged` when a page cannot say or it showed on neither. */
export function pieceSays(what, { own, friend }) {
  const s = { "A's own page": stateOf(own), "the friend's page": stateOf(friend) }, odd = Object.entries(s).filter(([, v]) => v === 'restless' || v === 'empty');
  if (odd.length) return { unjudged: `${what}: ${odd.map(([p, v]) => `${p} ${v === 'empty' ? 'does not show A at all' : 'changes as much by itself'}`).join(', ')}` };
  const on = Object.entries(s).filter(([, v]) => v === 'seen').map(([p]) => p), off = Object.keys(s).filter((p) => !on.includes(p));
  if (!on.length) return { unjudged: `${what} changed neither picture` };
  return { wrong: off.length ? `${what} shows on ${on[0]} and not on ${off[0]}` : null };
}

const png = async (c, name) => { const file = `${name}.png`; await c.screenshot(join(OUT, file)); return { file, img: decodePng(readFileSync(join(OUT, file))) }; };
const cut = (img, b) => piece(img, b.x + b.w / 2, b.y + b.h / 2, Math.round(img.width * b.w), Math.round(img.height * b.h));
const oneToOne = (name, img, b) => writeFileSync(join(OUT, `${name}-1to1.png`), encodePng(cut(img, b)));
const pause = async (ctx, due) => ctx.sleep(Math.max(0, due - Date.now()));
/** The same place without `a`, who then stands there again. `take` photographs it. */
async function without(ctx, a, me, take) {
  await snapTo(ctx, a, { x: me.x + ASIDE.x, y: me.y + ASIDE.y, z: me.z + 60 }, { within: 250, what: 'the side' });
  await ctx.sleep(4_000);
  const empty = await take();
  const back = await stand(ctx, a, me, me, 'the middle again');
  if (flat(back, me) > 15) throw new Error(`${a.name} came back ${Math.round(flat(back, me))} units beside the old place`);
  await look(a, { ...me, y: me.y + 1_000 }, 100);
  await ctx.sleep(4_000);
  return empty;
}
const sheets = {};
function show(n, ...films) { (sheets[n] ??= []).push(...films); writeFileSync(join(OUT, `${n}.html`), filmSheet(`s2452 ${n}, ${RENDERER}, ${TIER}: ${CLAIMS[n]}`, sheets[n])); }
const wear = async (ctx, c, [id, slot]) => {
  await c.cmd(`equip:${id}:${slot}`);
  await c.waitFor(`(window.omw.state.equippedIds||"").toLowerCase().indexOf(${JSON.stringify(id)}) >= 0`, 20_000, `${c.name} wears ${id}`);
};

// ---------------------------------------------------------------------------------------------------------------- a talk
async function talk(ctx, P) {
  mkdirSync(OUT, { recursive: true });
  const [c] = await players(ctx, P, 's52talk', ['a'], { tier: TIER, steps: 0, cell: GUI_CELL, query: QUERY });
  const speaks = async () => { // the engine's own word, through a global: 5 = not asked yet
    await c.cmd(`gvar:${MARK}:5`);
    await c.waitFor(hasExpr('globalVars', MARK, 5), 10_000, 'the global is set');
    await runLine(ctx, c, HOST, `set ${MARK} to ( SayDone )`);
    return await until(ctx, async () => { const v = Number(pick(await mirror(c, 'globalVars'), MARK)); return v === 5 ? undefined : { now: v === 0 }; }, 5_000, 250);
  };
  const say = () => runLine(ctx, c, HOST, `Say "${VOICE}" ""`);
  const box = await P.setup('before him', async () => {
    await stand(ctx, c, SPOT, null, 'before the counter');
    await c.cmd('stance:none');
    await c.evalGesture(`(function(){ if (typeof window.__omwResumeAudio === 'function') window.__omwResumeAudio(); return 'asked'; })()`);
    const audio = await c.eval('JSON.stringify((window.__omwAudioCtxs||[]).map(function(x){return x.state;}))');
    if (!/running/.test(audio)) throw new Error(`the page plays no sound (${audio}), and the mouth goes by the sound`);
    seam(ctx, c, `${VOICE} said by a script line on ${HOST}`);
    await say(); // once unseen: the voice has to come over the line the first time, and he turns round
    if (!(await speaks())?.now) throw new Error(`${HOST} does not speak`);
    if (!await until(ctx, async () => (await speaks())?.now === false, 30_000, 1_000)) throw new Error('he never stopped');
    const r = await rowOf(c, HOST), me = await poseOf(c);
    if (!r || flat(r, me) > 260) throw new Error(`${HOST} is not here (${JSON.stringify(r)})`);
    await look(c, r, MOUTH);
    await ctx.sleep(2_000);
    ctx.log(`   ${HOST} stands ${Math.round(flat(r, me))} units away`);
    return boxAt(flat(r, me), 18, 22, await shape(c));
  });
  const face = async (name, what, wanted, act) => {
    const reel = await film(c, OUT, { name: `2871-${name}`, what, look: wanted, everyMs: 100, fromMs: 0, maxWidth: 1280, maxHeight: 720 });
    await act();
    await ctx.sleep(5_000);
    const f = await reel.stop(), grids = await gridsOf(c, OUT, f, box), { img } = await png(c, `2871-${name}`), mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    show(2871, f);
    oneToOne(`2871-${name}`, img, boxAt(100, 40, 40, await shape(c)));
    return { img, stir: stirOf(grids), lips: stirOf(grids, 2_000, LIPS), brow: stirOf(grids, 2_000, BROW), light: mean(grids.map((g) => mean(g.grid))), white: grids.reduce((a, g) => a + g.grid.filter((v) => v >= 250).length / g.grid.length, 0) / Math.max(1, grids.length) };
  };
  const line = async () => { await say(); if (!(await speaks())?.now) throw new Unjudged(`${HOST} did not speak in this film`); };
  const silent = await face('1-silent', 'He says nothing.', 'The mouth is shut; now and then he blinks.', async () => {});
  const speaking = await face('2-speaking', 'He says one line.', 'The mouth opens and shuts with the voice.', line);
  await P.setup('a torch in the hand', async () => { await wear(ctx, c, [TORCH, LEFT]); await ctx.sleep(3_000); });
  const torch = await face('3-torch', 'The same line, a torch in the player\'s own hand.', 'His skin keeps its colour; warmer light, no white face.', line);
  // Was it his head at all? Without him the same piece must be another picture.
  const head = await P.setup('the place without him', async () => {
    await c.cmd(`unequip:${LEFT}`);
    await runLine(ctx, c, HOST, 'Disable');
    await c.waitFor(goneExpr(HOST), 20_000, `${HOST} is gone from this page`);
    await ctx.sleep(4_000);
    const empty = await png(c, '2871-4-without-him');
    return compareImages(cut(silent.img, box), cut(empty.img, box)).diffShare;
  });
  const all = [silent, speaking, torch], said = mouthSays({ head, silent: silent.stir, speaking: speaking.stir, lips: { silent: silent.lips, speaking: speaking.lips }, brow: { silent: silent.brow, speaking: speaking.brow } });
  ctx.log(`   ${Math.round(head * 100)} % of the piece are he. Silent, speaking, speaking by the torch: the liveliest squares ${all.map((x) => x.stir?.toFixed(1) ?? '?').join(', ')}; the mouth ${all.map((x) => x.lips?.toFixed(1) ?? '?').join(', ')}; the upper face ${all.map((x) => x.brow?.toFixed(1) ?? '?').join(', ')}; brightness ${all.map((x) => x.light.toFixed(0)).join(', ')}; burnt out to white ${all.map((x) => `${Math.round(x.white * 100)} %`).join(', ')}`);
  if (!(head >= HEAD)) throw new Unjudged(said.unjudged);
  if (torch.white > speaking.white + WHITE_MAY) P.fault(`with a torch in the hand ${Math.round(torch.white * 100)} % of his face are white, without one ${Math.round(speaking.white * 100)} %`);
  if (said.wrong) P.fault(said.wrong);
  if (said.unjudged) throw new Unjudged(said.unjudged);
  if (torch.light < speaking.light + LIGHTS) throw new Unjudged(`the torch did not light his face (${torch.light.toFixed(0)} against ${speaking.light.toFixed(0)}): whether it burns it white is not told`);
}

// ------------------------------------------------------------------------------------------------------ the same friend
/** A's look, written into the record while the server is down, and A back on a new page. B stays and comes back by itself. */
async function reborn(ctx, P, a, b, race) {
  return P.setup(`A as ${race.name}`, async () => {
    P.off(a);
    await a.close();
    await ctx.sleep(4_000);
    const stops = srvEvents(ctx, 'server.stop', 1e9).length, before = await b.eval('Number(window.omw.state.reconnectTotal||0)'), back = ctx.serverRestart({ downMs: 25_000 });
    back.catch(() => {});
    try {
      if (!await until(ctx, () => srvEvents(ctx, 'server.stop', 1e9).length > stops, 60_000)) throw new Error('the server did not stop in the ordinary way');
      await ctx.sleep(5_000); // its last writes
      const { DatabaseSync } = await import('node:sqlite'), db = new DatabaseSync(join(ctx.serverDataDir, 'players.db'));
      try {
        const rows = db.prepare('SELECT key, doc FROM players').all().map((r) => ({ key: r.key, doc: JSON.parse(r.doc) })).filter((r) => pick(r.doc.globals ?? {}, MARK) === A_MARK);
        if (rows.length !== 1 || !rows[0].doc.appearance) throw new Error(`${rows.length} records are A's`);
        Object.assign(rows[0].doc.appearance, { race: race.name, head: race.head, hair: race.hair, isMale: true });
        db.prepare('UPDATE players SET doc = ? WHERE key = ?').run(JSON.stringify(rows[0].doc), rows[0].key);
      } finally { db.close(); }
      seam(ctx, a, `${race.name}, written into the record while the server was down`);
    } finally { await back; }
    const n = await ctx.launchClient('s52same-a', `&tier=${TIER}${QUERY}`, { ...BOOT, startCell: SEYDA });
    P.on(n);
    await n.waitFor('window.omw.state.restored === "1"', 120_000, 'A is as the record says');
    await n.waitFor('Number(window.omw.state.puppetedActors||0) > 0', 300_000, 'A sees the people of the cell');
    await rejoinedAfter(ctx, b, before, 'restart');
    await n.dismissTour().catch(() => {});
    await n.eval('if (window.omw.state) window.omw.state.whoami = null; 1');
    await n.cmd('whoami');
    await n.waitFor("typeof window.omw.state.whoami === 'string'", 15_000, 'whoami answered');
    const who = JSON.parse(await n.eval('window.omw.state.whoami'));
    if (String(who.race).toLowerCase() !== race.name) throw new Error(`A came back as ${who.race}`);
    for (const c of [n, b]) { await forceWeather(ctx, c, ['Bitter Coast Region'], 0); await hour(ctx, c, 'noon'); } // a server that starts again makes its own weather
    return n;
  });
}
async function same(ctx, P) {
  mkdirSync(OUT, { recursive: true });
  let [a, b] = await players(ctx, P, 's52same', ['a', 'b'], { tier: TIER, steps: 0, at: 'noon', query: QUERY });
  await noCrab(ctx, P, b);
  await P.setup("A's mark on the record", async () => { await a.cmd(`gvar:${MARK}:${A_MARK}`); await a.waitFor(hasExpr('globalVars', MARK, A_MARK), 20_000, 'the mark is set'); await ctx.sleep(8_000); });
  const doubts = [];
  for (const race of RACES) {
    if (race.head) a = await reborn(ctx, P, a, b, race);
    const at = await P.setup(`${race.name} on the shore`, async () => {
      for (const [, slot] of Object.values(PIECES)) await a.cmd(`unequip:${slot}`);
      const me = await stand(ctx, a, SHORE);
      await look(a, { ...me, y: me.y + 1_000 }, 100);
      await a.cmd('cam:3p');
      await ctx.sleep(4_000);
      const cam = (await poseOf(a)).cam;
      if (cam?.mode !== 'ThirdPerson' || !(cam.dist > 60) || !Number.isFinite(cam.x)) throw new Error(`A's camera is not behind A: ${JSON.stringify(cam)}`);
      const pb = await stand(ctx, b, { x: cam.x, y: cam.y, z: me.z + 40 }, me, "the place of A's camera");
      await look(b, me, 66);
      await b.waitFor(`!!JSON.parse(window.omw.state.puppets||"{}")[${JSON.stringify(String(await a.eval('window.omw.state.playerId')))}]`, 30_000, 'B sees A');
      await ctx.sleep(3_000);
      return { me, d: flat(pb, me) };
    });
    const tag = race.name.replace(/ /g, '-'), box = boxAt(at.d, 45, 75, await shape(b));
    const empty = await P.setup('the place without A', () => without(ctx, a, at.me, async () => cut((await png(b, `3559-${tag}-empty-friend`)).img, box)));
    const sides = { own: [a, boxAt(at.d, 60, 100, await shape(a))], friend: [b, box] };
    const shots = { own: [], friend: [] }, says = [];
    let due = Date.now();
    /** Three pictures of each page, GAP_MS apart, and the first as long after the last one of before. -> { own: [3], friend: [3], late } */
    const three = async (step) => {
      const got = { own: [], friend: [], late: false };
      for (let k = 1; k <= 3; k++) {
        await pause(ctx, due);
        if (Date.now() > due + 2_000) got.late = true;
        await Promise.all(Object.entries(sides).map(async ([who, [c, b1]]) => {
          const name = `3559-${tag}-${step}-${who}${k < 3 ? `-${k}` : ''}`, s = await png(c, name);
          got[who].push(cut(s.img, b1));
          if (k === 3) { shots[who].push(s.file); oneToOne(name, s.img, b1); }
        }));
        due += GAP_MS;
      }
      return got;
    };
    const apart = (x, y) => compareImages(x, y).diffShare;
    due = Date.now() + 1_000;
    let before = await three('0-bare');
    for (const [i, name] of race.wears.entries()) {
      const what = `${race.name}: ${PIECES[name][0]}`;
      await P.setup(`${race.name} puts on ${PIECES[name][0]}`, () => wear(ctx, a, PIECES[name]));
      const hurried = Date.now() > due - 3_000; // over the line, and dressed
      if (hurried) due = Date.now() + 4_000;
      const after = await three(`${i + 1}-${name}`);
      const r = { own: spread(before.own, after.own, apart), friend: { ...spread(before.friend, after.friend, apart), there: [...before.friend, ...after.friend].every((x) => apart(x, empty) >= PERSON) } };
      ctx.log(`   ${what}: ${Object.entries(r).map(([w, p]) => `${w} ${(p.across * 100).toFixed(1)} % changed at least, by itself ${(p.within * 100).toFixed(1)} % at most: ${stateOf(p)}`).join('; ')}`);
      if (hurried || before.late || after.late) doubts.push(`${what}: the pictures are not equally far apart`); else says.push([what, r]);
      before = after;
    }
    // A's own camera goes where A goes, so there is no empty place on that page: A is in the picture when anything that is put on shows there.
    if (says.length && !says.some(([, r]) => stateOf(r.own) === 'seen')) doubts.push(`${race.name}: nothing that was put on shows on A's own page: is A in the piece at all?`);
    else for (const [what, r] of says) { const s = pieceSays(what, r); if (s.wrong) P.fault(s.wrong); else if (s.unjudged) doubts.push(s.unjudged); }
    const kept = (who) => shots[who].map((file, i) => ({ file, ms: i }));
    show(3559, { name: `${race.name}, A's own page`, what: 'bare, then piece by piece', look: 'The same person as below, thing for thing.', frames: kept('own') }, { name: `${race.name}, the friend's page`, what: "from the place of A's camera", look: 'The same person as above: height, tail, each piece, its glow.', frames: kept('friend') });
    // The face: on B's page from the front, on A's in the figure of the inventory.
    await P.setup('the face', async () => {
      await look(a, { ...at.me, y: at.me.y - 1_000 }, 100);
      await ctx.sleep(3_000);
      const front = await png(b, `3559-${tag}-face-friend`);
      await a.cmd('ui:Interface');
      await a.waitFor('window.omw.state.uiMode === "Interface"', 20_000, 'the inventory is open');
      await ctx.sleep(3_000);
      const own = await png(a, `3559-${tag}-face-own`);
      await closeWindows(ctx, a);
      show(3559, { name: `${race.name}, the face`, what: "the friend's page, then A's own inventory", look: 'The same face, hair and size of head.', frames: [front, own].map((f, i) => ({ file: f.file, ms: i })) });
    });
  }
  if (doubts.length) throw new Unjudged(doubts.join('; '));
}

// ---------------------------------------------------------------------------------------------------------------- a wolf
async function wolf(ctx, P) {
  mkdirSync(OUT, { recursive: true });
  const [a] = await players(ctx, P, 's52wolf', ['a'], { tier: 'high', steps: 1, at: 'noon' });
  await noCrab(ctx, P, a);
  const me = await P.setup('A on the shore', async () => { const p = await stand(ctx, a, SHORE); await look(a, { ...p, y: p.y + 1_000 }, 100); return p; });
  const id = JSON.stringify(String(await a.eval('window.omw.state.playerId'))), pictures = [];
  let turned = false;
  try { for (const tier of ['high', 'low']) {
    const [b] = await players(ctx, P, `s52wolf${tier}`, ['b'], { tier, steps: 0, at: 'noon', query: QUERY });
    const box = await P.setup('B at the side', async () => {
      const pb = await stand(ctx, b, { ...SHORE, x: SHORE.x + 220 }, me);
      await look(b, me, 60);
      await b.waitFor(`!!JSON.parse(window.omw.state.puppets||"{}")[${id}]`, 30_000, 'B sees A');
      await ctx.sleep(4_000);
      return boxAt(flat(pb, me), 70, 75, await shape(b));
    });
    let due = 0;
    const take = async (name) => { const s = await png(b, `3681-${tier}-${name}`); oneToOne(`3681-${tier}-${name}`, s.img, box); pictures.push({ file: s.file, ms: pictures.length }); return cut(s.img, box); };
    const three = async (name) => { const got = []; for (let k = 1; k <= 3; k++) { await pause(ctx, due); if (Date.now() > due + 2_000) throw new Unjudged('the pictures are not equally far apart'); got.push(await take(`${name}-${k}`)); due += WOLF_GAP_MS; } return got; };
    const apart = (x, y) => compareImages(x, y).diffShare, there = (what, shown, empty) => { const least = Math.min(...shown.map((x) => apart(x, empty))); ctx.log(`   ${tier}, ${what}: ${(least * 100).toFixed(1)} % differ from the empty place`); if (least < PERSON) throw new Unjudged(`${tier}, ${what}: B's page shows nobody where A stands`); };
    const nobody = (light) => P.setup(`the place without A, ${light}`, () => without(ctx, a, me, () => take(`${light}-empty`)));
    const empty = await nobody('noon');
    if (!turned) {
      due = Date.now() + 1_000;
      const person = await three('person');
      seam(ctx, a, 'BecomeWerewolf by a script line');
      await P.setup('A turns', () => runLine(ctx, a, 'fargoth', 'Player->BecomeWerewolf'));
      if (!await b.waitFor(`(JSON.parse(window.omw.state.puppets||"{}")[${id}]||{}).were === true`, 30_000, 'the wolf').then(() => true, () => false)) throw new Error("B's page never made a wolf of A");
      turned = true;
      if (Date.now() > due - 3_000) throw new Unjudged('A turned too slowly: the pictures are not equally far apart');
      const beast = await three('noon'), s = spread(person, beast, apart), state = stateOf(s, 5 * SHOWS);
      ctx.log(`   the picture changed by ${(s.across * 100).toFixed(1)} % at least, by itself ${(s.within * 100).toFixed(1)} % at most: ${state}`);
      there('the person', person, empty);
      there('the wolf', beast, empty);
      if (state === 'restless') throw new Unjudged("B's page changes as much by itself");
      if (state === 'unseen') P.fault("A is a wolf for B's page and the picture is the one of the person");
    } else {
      await P.setup('B sees the wolf', () => b.waitFor(`(JSON.parse(window.omw.state.puppets||"{}")[${id}]||{}).were === true`, 60_000, 'the wolf'));
      await ctx.sleep(4_000);
      there('the wolf', [await take('noon')], empty);
    }
    await P.setup('the night, by a torch', async () => { await hour(ctx, b, 'night'); await wear(ctx, b, [TORCH, LEFT]); await look(b, me, 60); await ctx.sleep(4_000); });
    const dark = await nobody('torch');
    there('the wolf by a torch', [await take('torch')], dark);
    P.off(b);
    await b.close();
  }
  } finally { if (pictures.length) show(3681, { name: 'the wolf from the side', what: 'high: the empty place, a person, the wolf at noon, the empty place and the wolf by a torch; low: the same without the person', look: 'The head is as dark as the body and has no pale rim (the 1to1 pictures). Before the mend it is lighter.', frames: pictures }); }
}

export const PARTS = { 2871: talk, 3559: same, 3681: wolf };
export default (ctx) => runParts(ctx, SEYDA, { id: 's2452', PARTS, CLAIMS, LIMIT_MS, LOOKS, ORDER, EXTRA, NEEDS }, process.env.S2452_ONLY);
