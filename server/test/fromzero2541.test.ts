// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2541: A PAGE LOADED ANEW INSIDE A ROOM. Finding 1390 sends what the scripts remember with the login. At a resume (the
// page loaded anew within the window) the room the player stood in was left out, and its state came after the word that lets the scripts go.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TestClient } from './helpers';
import { GROUP_CELL, groupWorld, settle, until } from './partygroup';

const analysis = { readsPlayer: ['journal'], globalsRead: [], globalsWritten: [], refWrites: [], onActivate: false, onDeath: false };
const ROOM = 'the chapel door', NEXT = '1,0', FAR = '9,9';
const TABLES = {
  'script-classes.json': { doorscript: { run: 'client', why: ['reads-player'], attachedTo: ['door'], analysis: { ...analysis, actsFromZero: ['done'] } },
    plainscript: { run: 'client', why: ['reads-player'], attachedTo: ['plain'], analysis } },
  'client-local-refs.json': { [ROOM]: { 'c:20:0': 'doorscript', 'c:21:0': 'plainscript' }, [NEXT]: { 'c:22:0': 'doorscript' }, [FAR]: { 'c:23:0': 'doorscript' } },
};
type View = { full?: boolean; members?: Record<string, Record<string, Record<string, number>>> };

for (const at of [ROOM, GROUP_CELL]) {
  test(`finding 2541: the page loaded anew ${at === ROOM ? 'inside the room' : 'beside it, in the open'}: what its scripts remember is there before they are let go`, async (t) => {
    const w = await groupWorld(t, { sharing: { scriptClasses: true } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } }, TABLES);
    const c = await TestClient.connect(w.server.port);
    t.after(() => c.close());
    const { welcome } = await c.joinAsNew('Avis');
    const charId = String(welcome['characterId']);
    c.sendEvent('ChargenComplete', {});
    c.sendCellChange(at, at === ROOM ? 0 : 4096, at === ROOM ? 0 : 4096, 0);
    await until(() => w.server.playerStore.getCached(charId)?.position?.cellKey === at, 'they stand there');
    w.server.playerStore.update(charId, (d) => { d.memberVars = { [ROOM]: { 'c:20:1': { done: 1 }, 'c:21:1': { doOnce: 1 } }, [NEXT]: { 'c:22:1': { done: 1 } }, [FAR]: { 'c:23:1': { done: 1 } } }; });
    c.close();
    await c.closed;
    await settle(300);
    const back = await TestClient.connect(w.server.port);
    t.after(() => back.close());
    back.hello();
    await back.waitJson('SessionHelloOk');
    back.sendJson({ t: 'SessionResume', token: welcome['sessionToken'] });
    await back.waitJson('SessionWelcome');
    back.sendJson({ t: 'SessionReady' });
    await back.waitUntil(() => back.inbox.events.some((e) => e.name === 'RestoreDone'), 'the end of what is owed');
    const names = back.inbox.events.map((e) => e.name), i = back.inbox.events.findIndex((e) => e.name === 'PhaseView' && (e.value as View).full === true);
    assert.ok(i >= 0 && i < names.indexOf('RestoreDone'), names.join(' '));
    assert.deepEqual((back.inbox.events[i]!.value as View).members, { [ROOM]: { 'c:20:1': { done: 1 } }, [NEXT]: { 'c:22:1': { done: 1 } }, [FAR]: { 'c:23:1': { done: 1 } } });
  });
}
