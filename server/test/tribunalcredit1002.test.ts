// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1002 (OT3-2307) at the two places of the Tribunal main quest that hang on it (s1941 on 2e333f582): the friend
// who stood by when Sotha Sil's body was found (TR_SothaSil 50) and when the weather machine got its power (TR_ShowPower
// 90). Both stages leave a local on an object that the friend's own scripts read; without it Almalexia never comes and
// the levers stay dead. Retail tables, and the content order of a real world: builtin.omwscripts first, then the masters
// (the scanner counts the masters alone, so a key written by hand in its order proves nothing). The second half of 1002, the
// friend's script and the server undoing each other about 17 times a second, was ended by finding 812: the test in the middle.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error a plain script without types
import { load, scan } from '../tools/scan-quests.mjs';

const D = process.env.OMW_MWDATA ?? join(fileURLToPath(new URL('../../', import.meta.url)), 'play', 'mwdata');
const MASTERS = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'];
const skip = !MASTERS.every((f) => existsSync(join(D, f))) && 'retail masters absent';
const LIST = ['builtin.omwscripts', ...MASTERS].map((name, idx) => ({ name, size: 10 + idx, idx }));
const PEER_PASS = 'peer-pass';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

let retail: { s: any; at: (id: string) => { ref: { __refnum: { index: number; contentFile: number } }; key: string; cell: string } } | undefined;
const data = () => (retail ??= (() => {
  const files = MASTERS.map((f) => join(D, f)), placed = [...(load(files) as any).placed.entries()] as [string, { id: string; cell: string }][];
  return { s: scan(files) as any, at: (id: string) => {
    const [k, p] = placed.find(([, x]) => x.id.toLowerCase() === id)!;
    const [, index, file] = k.split(':').map(Number); // the scanner's key: the masters alone
    return { ref: { __refnum: { index: index!, contentFile: file! + 1 } }, key: `c:${index}:${file! + 1}`, cell: p.cell.toLowerCase() };
  } };
})());

async function world(t: test.TestContext, cell: string, quest: string, before: number) {
  const { s } = data();
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  const put = (f: string, v: unknown): void => writeFileSync(join(dir, f), JSON.stringify(v));
  put('phase-load-order.json', MASTERS); put('phase-refs.json', s.refs); put('phase-ref-effects.json', s.refEffects);
  put('phase-quests.json', s.quests); put('script-classes.json', s.scriptClasses);
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, rules: { partyCredit: 'adjacent' } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(() => server.close());
  const peer = await TestClient.connect(server.port);
  t.after(() => peer.close());
  peer.system = true; peer.serverPassword = PEER_PASS;
  await peer.joinAsNew('simpeer-world', undefined, LIST);
  const arrive = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name, undefined, LIST);
    c.sendCellChange(cell, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === cell), `${name} arrived`);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    me.lastInputAt = Date.now(); // at the keyboard: party credit asks for it
    const stage = (): number | undefined => Object.entries(server.playerStore.getCached(me.charId)?.journal ?? {}).find(([q]) => q.toLowerCase() === quest)?.[1];
    const write = async (i: number): Promise<void> => { c.sendEvent('JournalEntry', { questId: quest, index: i }); await c.waitUntil(() => stage() === i, `${name} at ${i}`); };
    return { c, me, stage, write };
  };
  const a = await arrive('Finder'), b = await arrive('Friend');
  assert.equal(server.social.partyInvite(a.me, b.me.accountKey), 'ok');
  assert.equal(server.social.partyAccept(b.me, a.me.accountKey), 'ok');
  for (const w of [a, b]) await w.write(before);
  return { server, a, b };
}

/** The Dome of Sotha Sil: both at 20, both engines run Sotha_Alma, she is hidden for both. */
async function dome(t: test.TestContext) {
  const { at } = data(), body = at('in_sotha_sil00'), alma = at('almalexia_warrior');
  const { server, a, b } = await world(t, body.cell, 'tr_sothasil', 20);
  const fact = (w: typeof a) => server.playerStore.getCached(w.me.charId)?.facts?.[alma.cell]?.[alma.key]?.t;
  /** Sotha_Alma on one engine: gone while "in_sotha_sil00".state is 0, there once its player is near. A held ref
   *  (`own`) stands as the server says and the script changes `own` alone (finding 812, mwmp/viewhold.hpp). */
  const engine = (w: typeof a) => {
    const e = { state: 0, near: false, shown: true, own: undefined as boolean | undefined, flips: 0, reports: 0 };
    const timer = setInterval(() => {
      for (const m of w.c.inbox.events.splice(0)) {
        const v = m.value as { ref?: { __refnum?: { index?: number } }; name?: string; value?: number; enabled?: boolean; own?: boolean };
        if (m.name === 'MemberVarUpdate' && v.ref?.__refnum?.index === body.ref.__refnum.index && v.name?.toLowerCase() === 'state') e.state = v.value!;
        if (m.name !== 'ObjectEnabled' || v.ref?.__refnum?.index !== alma.ref.__refnum.index) continue;
        e.own = v.own === undefined ? undefined : e.own ?? v.own;
        if (e.shown !== (v.enabled !== false)) { e.shown = v.enabled !== false; e.flips++; }
      }
      const wants = e.state === 0 ? false : e.near ? true : undefined;
      if (wants === undefined || (e.own ?? e.shown) === wants) return;
      const held = e.own !== undefined;
      if (held) e.own = wants; else { e.shown = wants; e.flips++; }
      e.reports++;
      w.c.sendEvent('ObjectEnabled', { ref: alma.ref, cellKey: alma.cell, enabled: wants, script: 'Sotha_Alma', ...(held ? { held: true } : {}) });
    }, 16);
    t.after(() => clearInterval(timer));
    return e;
  };
  const A = engine(a), B = engine(b);
  await a.c.waitUntil(() => fact(a) === 'disabled' && fact(b) === 'disabled', 'she is hidden for both');
  return { a, b, A, B, fact, body };
}

test("TR_SothaSil 50: the friend's own Almalexia comes for them, and nobody takes her away again", { skip }, async (t) => {
  const { a, b, A, B, fact, body } = await dome(t);
  A.state = 1; // Sotha_SothaSil: Journal 50, set state to 1, reported from the activation's watch
  await a.write(50);
  a.c.sendEvent('MemberVarUpdate', { ref: body.ref, name: 'state', value: 1, cellKey: body.cell });
  await b.c.waitUntil(() => b.stage() === 50, 'the friend is credited with 50');
  await wait(300);
  assert.equal(B.state, 1, "the friend's Sotha Sil still reads state 0: their Almalexia never comes");

  const flips = B.flips, reports = B.reports;
  A.near = true; // the speech begins for the finder, the friend stands further off
  await a.c.waitUntil(() => fact(a) !== 'disabled', 'she stands before the finder');
  await wait(700);
  assert.deepEqual([A.shown, B.shown], [true, true], 'both see her');
  B.near = true;
  await wait(700);
  assert.deepEqual([fact(a), fact(b), B.shown, B.own], [undefined, undefined, true, undefined], "she stands in the friend's own world too, and nothing is held");
  assert.deepEqual([B.flips - flips, B.reports - reports], [1, 1], 'she appeared once, and their script said so once');
});

test("a friend who is not credited (away from the keyboard) sees the finder's Almalexia, against their own script, without a flicker", { skip }, async (t) => {
  const { a, b, A, B, fact } = await dome(t);
  b.me.lastInputAt = b.me.lastActivityAt = Date.now() - 3_600_000;
  A.state = 1;
  await a.write(50);
  A.near = true;
  await a.c.waitUntil(() => fact(a) !== 'disabled', 'she stands before the finder');
  const flips = B.flips, reports = B.reports;
  await wait(1500);
  assert.deepEqual([b.stage(), B.state, fact(b)], [20, 0, 'disabled'], 'their own story has not come that far');
  assert.deepEqual([B.shown, B.own], [true, false], "they see the finder's world, held against their own script");
  assert.ok(B.flips - flips <= 1 && B.reports === reports, `changed ${B.flips - flips} times and reported ${B.reports - reports} times in 1.5 s`);
});

test("TR_ShowPower 90: the friend's levers of the weather machine have power", { skip }, async (t) => {
  const { at } = data(), box = at('act_dwe_powerbox00');
  const { a, b } = await world(t, box.cell, 'tr_showpower', 80);
  await a.write(90);
  a.c.sendEvent('MemberVarUpdate', { ref: box.ref, name: 'PowerOn', value: 1, cellKey: box.cell });
  await b.c.waitUntil(() => b.stage() === 90, 'the friend is credited with 90');
  const got = await b.c.waitEvent('MemberVarUpdate', (v) => (v as { name?: string }).name?.toLowerCase() === 'poweron', 2000).catch(() => undefined);
  const v = got?.value as { value?: number; ref?: unknown } | undefined;
  assert.equal(v?.value, 1, 'their own power box still reads PowerOn 0: "cannot be used until the machine is powered on"');
});
