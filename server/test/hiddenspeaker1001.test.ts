// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// Finding 1001 (OT3-1063): ALMALEXIA STAYED HIDDEN FROM THE FRIEND FOR GOOD. Her own script hides her below
// TR_MazedBand 90 and never shows her again: Gavas Drin's "speak with her directly" does, a line that is no
// stage of any quest and that he says only below 100. The friend who stands by is credited with 90 and 100,
// so that line was gone and nobody else in the game brings her back: no Show of Power, no Blade, no Sotha Sil.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startServer } from '../src/server';
import { buildEffectTables } from '../src/phase/effectcheck';
import { gatedEnableRefs, missedGatedEnables } from '../src/phase/stageenable';
import { TestClient, tmpDataDir } from './helpers';
// @ts-expect-error a plain script without types
import { scan } from '../tools/scan-quests.mjs';

const CHAPEL = 'mournhold temple: high chapel', SCANNED = 'c:14405:0', ALMA = 'c:14405:1', PEER_PASS = 'peer-pass';
const REF = { __refnum: { index: 14405, contentFile: 1 } };
const REFS = { [CHAPEL]: { [SCANNED]: { id: 'almalexia', ops: ['disable', 'enable'], stages: ['tr_sothasil:70'] } } };
const hide = (line: number, when: unknown) => ({ op: 'disable', cmd: 'disable', args: [], source: 'script:almascript', site: `script:almascript:${line}`, when, implicit: true, target: 'almalexia' });
const EFFECTS = {
  stages: { 'tr_sothasil:70': [hide(13, [{ quest: 'tr_sothasil', cmp: 'ge', value: 70 }])] },
  unattributed: [
    hide(11, [{ quest: 'tr_mazedband', cmp: 'lt', value: 90 }]),
    { op: 'enable', cmd: 'enable', args: [], source: 'info:speak with her directly:6', site: 'info:speak with her directly:6:1', target: 'almalexia' },
  ],
};
const refsById = (id: string) => (id === 'almalexia' ? [{ cellKey: CHAPEL, refKey: ALMA, stages: ['tr_sothasil:70'] }] : []);
const at = (journal: Record<string, number>) => missedGatedEnables(buildEffectTables(EFFECTS), refsById, () => true, { journal }).map((r) => r.target);

test('her own gate opens at TR_MazedBand 90 and shuts for good at TR_SothaSil 70', () => {
  assert.deepEqual(at({ tr_mazedband: 80 }), []);
  assert.deepEqual(at({ tr_mazedband: 90 }), ['almalexia']);
  assert.deepEqual(at({ tr_mazedband: 100, tr_sothasil: 20 }), ['almalexia']);
  assert.deepEqual(at({ tr_mazedband: 100, tr_sothasil: 70 }), [], 'she has shown her true face: the chapel is empty');
  assert.deepEqual(at({ tr_mazedband: 100, tr_sothasil: 110 }), []);
});

test('a person no dialogue brings back is not given by the gate alone', () => {
  const t = buildEffectTables({ unattributed: EFFECTS.unattributed.slice(0, 1) });
  assert.deepEqual(gatedEnableRefs(t, refsById, () => true, 'tr_mazedband', { tr_mazedband: 90 }), []);
});

async function world(t: test.TestContext) {
  const dir = join(tmpDataDir(), 'phase-tables');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'phase-refs.json'), JSON.stringify(REFS));
  writeFileSync(join(dir, 'phase-ref-effects.json'), JSON.stringify(EFFECTS));
  writeFileSync(join(dir, 'phase-quests.json'), JSON.stringify({ tr_mazedband: { stages: [80, 90, 100] }, tr_sothasil: { stages: [10, 20, 70] } }));
  writeFileSync(join(dir, 'script-classes.json'), JSON.stringify({ almascript: { run: 'client', attachedTo: ['almalexia'] } }));
  const saved = process.env.OMW_PHASE_TABLES;
  process.env.OMW_PHASE_TABLES = dir;
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { server: { password: PEER_PASS }, limits: { harness: true }, time: { scale: 0 }, rules: { partyCredit: 'adjacent' } } as never });
  if (saved === undefined) delete process.env.OMW_PHASE_TABLES; else process.env.OMW_PHASE_TABLES = saved;
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, PEER_PASS);
  t.after(() => peer.close());
  // Her script on the sim peer, whose dummy player has no journal: hidden in the world's base.
  peer.sendEvent('ObjectEnabled', { ref: REF, cellKey: CHAPEL, enabled: false, script: 'almaScript' });
  const arrive = async (name: string) => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    await c.joinAsNew(name);
    c.sendCellChange(CHAPEL, 0, 0, 0);
    await c.waitUntil(() => server.roster.inWorld().some((p) => p.name === name && p.cellKey === CHAPEL), `${name} arrived`);
    const me = server.roster.inWorld().find((p) => p.name === name)!;
    me.lastInputAt = Date.now(); // at the keyboard: party credit asks for it
    return { c, me, stage: () => server.playerStore.getCached(me.charId)?.journal?.['TR_MazedBand'], alma: () => server.world.viewerFacts?.(me.charId, CHAPEL)?.[ALMA]?.t,
      write: (i: number) => c.sendEvent('JournalEntry', { questId: 'TR_MazedBand', index: i }) };
  };
  return { server, arrive };
}

for (const leads of ['the one who asks', 'the friend'] as const) {
  test(`wired: the friend who stood by has her too, in their own world (the party's leader: ${leads})`, async (t) => {
    const { server, arrive } = await world(t);
    const a = await arrive('Asker'), b = await arrive('Friend');
    const [lead, other] = leads === 'the friend' ? [b, a] : [a, b];
    assert.equal(server.social.partyInvite(lead.me, other.me.accountKey), 'ok');
    assert.equal(server.social.partyAccept(other.me, lead.me.accountKey), 'ok');
    for (const w of [a, b]) { w.write(80); await w.c.waitUntil(() => w.stage() === 80, '80'); }
    a.write(90); // Gavas: "she will speak with you"
    await b.c.waitUntil(() => b.stage() === 90, 'the friend is credited with 90');
    a.c.sendEvent('ObjectEnabled', { ref: REF, cellKey: CHAPEL, enabled: true, script: '@dialogue:gavas drin' });
    a.write(100); // Almalexia takes the band
    await b.c.waitUntil(() => b.stage() === 100, 'the friend is credited with 100');
    await new Promise((r) => setTimeout(r, 300));
    assert.deepEqual({ asker: a.alma(), friend: b.alma() }, { asker: 'enabled', friend: 'enabled' });
  });
}

const D = process.env.OMW_MWDATA ?? join(fileURLToPath(new URL('../../', import.meta.url)), 'play', 'mwdata');
const ESM = ['Morrowind.esm', 'Tribunal.esm', 'Bloodmoon.esm'].map((f) => join(D, f));
test('retail: she is the one person hidden by her own script whom only a line outside every stage brings back', { skip: !ESM.every((f) => existsSync(f)) && 'retail masters absent' }, () => {
  const s = scan(ESM);
  const t = buildEffectTables(s.refEffects, s.quests);
  const rows = [...t.gatedEnables.values()].flat().filter((g) => g.shownByLine);
  assert.deepEqual(rows.map((g) => [g.target, g.stage]), [['almalexia', 'tr_mazedband:90']]);
});
