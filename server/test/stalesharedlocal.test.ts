// OT3-1063 (finding 185): a client-class script's locals in a SHARED cell record are the sim peer's
// dummy run from before OT3-792 (filed live 2026-11-16..28). With script classes on (or the peer's
// client-class writes dropped) nobody refreshes them, so the cell snapshot leaves them out: a
// character with no own value starts from the script's default, not the dummy's (hircine2Script
// speech 11 polled a MessageBox that never opened). A character's own value still wins; world and
// both-class refs keep the shared value. Nothing is rewritten in the store.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cellStateBody } from '../src/core/worldstate';
import { emptyCellDoc } from '../src/persist/cellstore';
import { ContentTable } from '../src/core/content-table';
// @ts-ignore -- a plain .mjs tool, no types
import { clientLocalRefs } from '../tools/scan-quests.mjs';
import { srcMatch } from './srcassert';

const HERE = dirname(fileURLToPath(import.meta.url));
const docWith = () => {
  const doc = emptyCellDoc();
  doc.memberVars = { 'c:1:0': { speech: 11, messageon: 1 }, 'c:2:0': { timer: 5 } };
  return doc;
};

test('finding 185: a stale shared local of a client-class ref is left out of the snapshot, own value wins', () => {
  const stale = (ref: string) => ref === 'c:1:0';
  const shared = cellStateBody('hircine', docWith(), [], true, undefined, undefined, undefined, undefined, undefined, undefined, stale);
  assert.deepEqual(shared['memberVars'], { 'c:2:0': { timer: 5 } });
  const own = cellStateBody('hircine', docWith(), [], true, 'char1', { 'c:1:0': { speech: 3 } }, undefined, undefined, undefined, undefined, stale);
  assert.deepEqual(own['memberVars'], { 'c:1:0': { speech: 3 }, 'c:2:0': { timer: 5 } });
  // No filter (the operator's "observe" opt-out with classes off): as before.
  const before = cellStateBody('hircine', docWith(), [], true);
  assert.deepEqual(before['memberVars'], { 'c:1:0': { speech: 11, messageon: 1 }, 'c:2:0': { timer: 5 } });
});

test('finding 185: the scanner lists refs whose attached script is client class (or a day counter)', () => {
  const placed = new Map<string, { id: string; cell?: string }>([
    ['c:1:0', { id: 'hircine', cell: 'hircine cell' }], ['c:2:0', { id: 'guard', cell: 'hircine cell' }],
    ['c:3:0', { id: 'yagrum', cell: 'corprusarium' }], ['c:4:0', { id: 'hircine' }],
  ]);
  const classes = { hircine2script: { run: 'client', attachedTo: ['hircine'] }, guardscript: { run: 'world', attachedTo: ['guard'] },
    waitoneday: { run: 'world', why: ['day-counter'], attachedTo: ['yagrum'] } };
  assert.deepEqual(clientLocalRefs(placed, classes), { 'hircine cell': { 'c:1:0': 'hircine2script' }, corprusarium: { 'c:3:0': 'waitoneday' } });
  const t = ContentTable.defaults();
  t.setClientLocalRefs({ 'hircine cell': { 'c:1:0': 'Hircine2Script' } });
  assert.equal(t.clientLocalScriptOf('c:1:0'), 'hircine2script');
  assert.equal(t.clientLocalScriptOf('c:2:0'), undefined);
});

test('finding 185: the server filters only while peer client-class writes are not filed, and every shared send path passes it', () => {
  const server = readFileSync(join(HERE, '../src/server.ts'), 'utf8');
  srcMatch(server, /world\.staleSharedLocal = \(refKey\) => \{\s*if \(!config\.sharing\.scriptClasses && config\.sharing\.peerClientLocals === 'observe'\) return false;[\s\S]{0,160}censusClassOf\(script\) === 'client'/);
  const ws = readFileSync(join(HERE, '../src/core/worldstate.ts'), 'utf8');
  assert.equal(ws.match(/undefined, this\.staleSharedLocal, this\.sharedWaits\)/g)?.length, 2, 'sharedCellBase: both builds');
  srcMatch(ws, /opened, this\.staleSharedLocal, this\.sharedWaits\);/);
  const ct = readFileSync(join(HERE, '../src/core/content-table.ts'), 'utf8');
  srcMatch(ct, /client-local-refs\.json/);
});
