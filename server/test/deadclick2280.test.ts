// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063 finding 2280: THE DOOR TO ALMALEXIA OPENED FOR ONE EVENING ONLY. chapeldoorScript lets the player through itself the
// first time (`set done to 1, Activate`) and returns before it asks OnActivate ever after. The engine gives a script that has
// once asked every click until it calls Activate (RefData::onActivate, activate, activateByScript). On a new page the script had
// asked before `done` was back, and then asked no more: nobody opened the door. The memory is there before the first frame now.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { groupWorld, contentRef, settle, GROUP_CELL } from './partygroup';
import { TestClient } from './helpers';
import { MW, ROOT } from './esmfacts';
import { copyWorld, frame, newWorld, nextMove, parse, rng, type Script, type World } from './scriptplay';
// @ts-ignore -- a plain .mjs tool, no types
import * as sq from '../tools/scan-quests.mjs';

const actsFromZero = sq.actsFromZero as (text: string) => { locals: string[] } | null;
const S = (body: string): string[] | undefined => actsFromZero(`begin x\nshort done\nshort state\n${body}\nend`)?.locals;

test('finding 2280: the scanner knows a script that leaves the click to the engine once it has done its part', () => {
  const both = ['done', 'state'];
  assert.deepEqual(S('if ( done == 1 )\nreturn\nendif\nif ( OnActivate == 1 )\nset done to 1\nActivate\nendif'), both, 'the chapel\'s doors');
  assert.deepEqual(S('if ( done == 0 )\nif ( OnActivate == 1 )\nset done to 1\nActivate\nendif\nendif'), both, 'the other way round');
  assert.equal(S('if ( done == 1 )\nreturn\nendif\nif ( OnActivate == 1 )\nset done to 1\nMessageBox "shut"\nendif'), undefined, 'it never opens: shut in the original too');
  assert.equal(S('if ( OnActivate == 1 )\nif ( done == 0 )\nset done to 1\nendif\nActivate\nendif'), undefined, 'it always asks');
});

/** The engine's click on one object: held from the first OnActivate a script asks until it calls Activate. */
class Clicks {
  held = false;
  asks = false;
  /** One frame; `click`: the player has clicked. True: the object did what it does (a door opened, a book was read). */
  frame(s: Script, own: Map<string, number>, w: World, click = false): boolean {
    if (click && !this.held) return true;
    const events = new Set(w.events), at = w.log.length;
    if (click) events.add('onactivate');
    this.asks = false;
    w.events = Object.assign(new Set(events), { has: (e: string) => { if (e === 'onactivate') this.asks = this.held = true; return events.has(e); } });
    frame(s, own, w);
    w.events = new Set();
    const through = w.log.slice(at).some((l) => /^activate\b/i.test(l.trim()));
    if (through) this.held = false;
    return through && click;
  }
}

const skip = MW && existsSync(join(MW, 'Bloodmoon.esm')) ? false : 'no retail Data Files';
type Scan = { scriptClasses: Record<string, { run: string; attachedTo?: string[]; analysis: Record<string, unknown> }>; clientLocals: Record<string, Record<string, string>>; quests: object; refEffects: object };
let loaded: Promise<{ s: Scan; texts: Map<string, string> }> | undefined;
const retail = () => loaded ??= (async () => {
  const { defaultContentList } = await import(join(ROOT, 'server', 'tools', 'content-args.mjs')) as { defaultContentList(d: string): string[] };
  const list = defaultContentList(MW!);
  return { s: (sq.scan as (f: string[]) => Scan)(list), texts: (sq.load as (f: string[]) => { scripts: Map<string, string> })(list).scripts };
})();

test('finding 2280 on the retail masters: nothing that opened on the old page is dead on a new one', { skip }, async () => {
  const { ContentTable } = await import('../src/core/content-table');
  const { s, texts } = await retail();
  const table = ContentTable.defaults();
  table.setClientLocalRefs(s.clientLocals);
  table.setScriptClasses(s.scriptClasses as never);
  const placed = new Map(Object.values(s.clientLocals).flatMap((o) => Object.entries(o)).map(([ref, id]) => [id, ref]));
  const dead: string[] = [];
  let played = 0;
  for (const [id, ref] of placed) {
    if (s.scriptClasses[id]?.run !== 'client' || !/^\s*activate\b/im.test(texts.get(id) ?? '')) continue;
    const script = parse(id, texts.get(id)!), early = table.memberRestoreOf(ref);
    played++;
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed * 7919), w = newWorld(), own = new Map<string, number>(), old = new Clicks();
      for (let i = 3 + Math.floor(r() * 14); i > 0; i--) {
        const m = nextMove(script, w, r, new Set());
        if (m.t === 'journal') w.journal.set(m.q, Math.max(m.v, w.journal.get(m.q) ?? 0));
        else if (m.t === 'input') w.inputs.set(m.k, m.v);
        for (let f = 0; f < 3; f++) old.frame(script, own, w, f === 0 && m.t === 'event' && m.e === 'onactivate');
      }
      for (let f = 0; f < 3; f++) old.frame(script, own, w);
      if (old.held) continue; // the script has the click, on this page and on the next
      const v = copyWorld(w), page = new Clicks(), now = new Map([...own].filter(([l]) => early?.has(l)));
      for (let f = 0; f < 2; f++) page.frame(script, now, v); // before the room's record
      for (const [l, x] of own) now.set(l, x);
      for (let f = 0; f < 3; f++) page.frame(script, now, v);
      if (page.held && !page.asks) { dead.push(id); break; }
    }
  }
  assert.ok(played > 60, `${played} scripts`);
  // Never met: a finished character's doors of the census office are opened for them (chargenseal.lua, OT3-742).
  assert.deepEqual(dead.sort(), []);
});

const ROOM = 'mournhold temple: reception area';
/** The scripts that leave the click to the engine once they have done their part, as the search over the retail masters found them:
 *  the four doors to the High Chapel, the door to Helseth's Chambers, the one to Gedna Relvel's tomb, and what can be read or picked up. */
const ONCE = ['chapeldoorscript', 'helsdoorscript', 'plaguestart', 'moonandstar', 'ringazurascript', 'oddfridfind', 'amayajournal', 'brownbookscript', 'redbookscript', 'yellowbookscript',
  'dmamiscript', 'eotscript', 'hgwcscript', 'secretsanimunculi', 'vamppapersscript', 'alen_note', 'irano_note', 'airshipjournalscript', 'ernanotescript', 'oddrumorscript', 'snowprincebook'];
type Vars = Record<string, Record<string, number>>;
type Visit = { opened: string[]; did: Map<string, string[]> };
/** What a script does that is not to be done twice, or left out. */
const DOES = /^(?:journal|startscript|"?player"?\s*->\s*(?:addspell|modreputation)|addtopic|pcjoinfaction|cast)\b/i;

/** A room with one object for each of the scripts, all on the server's own tables. */
async function rooms(t: TestContext, on: boolean, again?: string) {
  const { s, texts } = await retail();
  const w = await groupWorld(t, { sharing: { scriptClasses: on } }, { [GROUP_CELL]: { 'c:99:0': { id: 'other' } } },
    { 'script-classes.json': Object.fromEntries(ONCE.map((id) => [id, s.scriptClasses[id]])), 'client-local-refs.json': { [ROOM]: Object.fromEntries(ONCE.map((id, i) => [`c:${200 + i}:0`, id])) } }, again);
  const early = (c: TestClient): Vars => (c.inbox.events.filter((e) => e.name === 'PhaseView' && (e.value as { full?: boolean }).full === true).at(-1)?.value as { members?: Record<string, Vars> } | undefined)?.members?.[ROOM] ?? {};
  const files = (c: TestClient): boolean => on || c.inbox.events.some((e) => e.name === 'OwnScripts' && ONCE.some((id) => Object.values((e.value as { ids?: object }).ids ?? {}).includes(id)));
  /** Into the room on a page that has just logged in: every script runs some frames before the room's record is there, then with it, then each
   *  object is clicked once, by a player whose quests are far enough (`ready`) or not begun. */
  const visit = async (c: TestClient, ready = true): Promise<Visit> => {
    const first = early(c), keeps = files(c), out: Visit = { opened: [], did: new Map() };
    c.inbox.events.length = 0;
    c.sendCellChange(ROOM, 0, 0, 0);
    const things = ONCE.map((id, i) => {
      const script = parse(id, texts.get(id)!), own = new Map(Object.entries(first[`c:${200 + i}:1`] ?? {}).map(([k, v]) => [k.toLowerCase(), v])), world = newWorld(), click = new Clicks();
      world.inputs.set('getdistance player', 100);
      if (ready) { world.globals.set('pcwerewolf', 1); for (const [k, vs] of script.asks) if (/^getjournalindex /.test(k)) world.journal.set(k.replace(/"/g, '').slice(16), Math.max(...vs)); }
      for (let f = 0; f < 3; f++) click.frame(script, own, world);
      return { id, key: `c:${200 + i}:1`, index: 200 + i, script, own, world, click };
    });
    const room = (await c.waitEvent('WorldCellState', (v) => (v as { cellKey: string }).cellKey === ROOM)).value as { memberVars?: Vars };
    for (const o of things) {
      for (const [l, v] of Object.entries(room.memberVars?.[o.key] ?? {})) o.own.set(l.toLowerCase(), v);
      for (let f = 0; f < 3; f++) o.click.frame(o.script, o.own, o.world);
      let through = o.click.frame(o.script, o.own, o.world, true);
      for (let f = 0; f < 3; f++) through = o.click.frame(o.script, o.own, o.world) || through || o.world.log.some((l) => /^activate\b/i.test(l.trim()));
      if (through) out.opened.push(o.id);
      out.did.set(o.id, o.world.log.map((l) => l.trim().toLowerCase()).filter((l) => DOES.test(l)));
      if (keeps) for (const [name, value] of o.own) c.sendEvent('MemberVarUpdate', { ref: contentRef(o.index), cellKey: ROOM, name, value });
    }
    await settle();
    c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    await settle();
    return out;
  };
  const back = async (name: string, characterId?: string): Promise<TestClient> => {
    const c = await TestClient.connect(w.server.port);
    t.after(() => c.close());
    if (characterId === undefined) await c.joinExisting(name);
    else { c.hello(); await c.waitJson('SessionHelloOk'); c.login(name, 'hunter22', { characterId }); await c.waitJson('SessionWelcome'); c.sendJson({ t: 'SessionReady' }); }
    c.sendEvent('ChargenComplete', {});
    c.sendCellChange(GROUP_CELL, 4096, 4096, 0);
    await settle();
    return c;
  };
  const gone = async (c: TestClient): Promise<void> => { c.close(); await settle(400); };
  return { w, visit, back, gone };
}
const nothing = new Map(ONCE.map((id) => [id, [] as string[]]));

test('finding 2280 on the server: everything opens on the first evening, on the next, after a restart, for a second character and for a friend', { skip }, async (t) => {
  let r = await rooms(t, true);
  const a = await r.w.join('Avis'), b = await r.w.join('Brannoc');
  r.w.party(a, b);
  const first = await r.visit(a.c);
  assert.deepEqual(first.opened, ONCE, 'the first evening');
  assert.ok(first.did.get('vamppapersscript')!.length === 1 && first.did.get('secretsanimunculi')!.length === 1, 'each script does its part');
  assert.deepEqual((await r.visit(b.c)), first, 'the friend beside them, for the first time: opened, and nothing left out');
  await r.gone(a.c);
  let c = await r.back('Avis');
  const second = await r.visit(c);
  assert.deepEqual(second.opened, ONCE, 'a new login');
  assert.deepEqual(second.did, nothing, 'and nothing is done twice');
  await r.gone(c); await r.gone(b.c);
  await r.w.stop();
  r = await rooms(t, true, r.w.dataDir);
  for (const name of ['Avis', 'Brannoc']) {
    c = await r.back(name);
    const v = await r.visit(c);
    assert.deepEqual([v.opened, v.did], [ONCE, nothing], `${name} after a restart of the server`);
    await r.gone(c);
  }
  c = await TestClient.connect(r.w.server.port);
  c.hello(); await c.waitJson('SessionHelloOk'); c.login('Avis', 'hunter22'); await c.waitJson('SessionWelcome');
  c.sendJson({ t: 'CharacterCreate', name: 'Drelas Arano' });
  const slot = ((await c.waitJson('CharacterResult'))['characters'] as { id: string; name: string }[]).find((x) => x.name === 'Drelas Arano')!;
  await r.gone(c);
  c = await r.back('Avis', slot.id);
  assert.deepEqual(await r.visit(c), first, 'the second character of the same account begins from the beginning');
});

test('finding 2280 on the server: a door that is not to open yet stays shut, on every page, and opens when the quest says so', { skip }, async (t) => {
  const r = await rooms(t, true), a = await r.w.join('Avis');
  const early = await r.visit(a.c, false);
  for (const id of ['chapeldoorscript', 'helsdoorscript']) assert.ok(!early.opened.includes(id), `${id} before its quest`);
  await r.gone(a.c);
  let c = await r.back('Avis');
  const again = await r.visit(c, false);
  for (const id of ['chapeldoorscript', 'helsdoorscript']) assert.ok(!again.opened.includes(id), `${id} before its quest, a new login`);
  await r.gone(c);
  c = await r.back('Avis');
  const now = await r.visit(c);
  for (const id of ['chapeldoorscript', 'helsdoorscript']) assert.ok(now.opened.includes(id), `${id} when the quest is there`);
});

test('finding 2280 on the server: somebody who went through with script classes off, as live, and comes back with them on', { skip }, async (t) => {
  let r = await rooms(t, false);
  const a = await r.w.join('Avis');
  assert.deepEqual((await r.visit(a.c)).opened, ONCE, 'before the upgrade');
  await r.gone(a.c);
  let c = await r.back('Avis');
  assert.deepEqual((await r.visit(c)).opened, ONCE, 'before the upgrade, a new login');
  await r.gone(c);
  await r.w.stop();
  r = await rooms(t, true, r.w.dataDir);
  for (const evening of ['the first evening after the upgrade', 'the second', 'the third']) {
    c = await r.back('Avis');
    assert.deepEqual((await r.visit(c)).opened, ONCE, evening);
    await r.gone(c);
  }
});

test('finding 2280: what goes out at the login of a character who has everything filed', { skip }, async () => {
  const { ContentTable } = await import('../src/core/content-table');
  const { memberReplay, MAX_MEMBER_REPLAY } = await import('../src/phase/viewmirror');
  const { s, texts } = await retail();
  const table = ContentTable.defaults();
  table.setClientLocalRefs(s.clientLocals);
  table.setScriptClasses(s.scriptClasses as never);
  const own = Object.fromEntries(Object.entries(s.clientLocals).map(([cell, refs]) => [cell, Object.fromEntries(Object.entries(refs).map(([ref, id]) => [ref, Object.fromEntries(parse(id, texts.get(id) ?? '').locals.map((l) => [l, 1]))]))]));
  const out = memberReplay(own, (ref) => table.memberRestoreOf(ref), () => false, undefined);
  const objects = Object.values(out).reduce((n, c) => n + Object.keys(c).length, 0), values = Object.values(out).reduce((n, c) => n + Object.values(c).reduce((m, v) => m + Object.keys(v).length, 0), 0);
  console.log(`# ${objects} objects, ${values} values, ${Math.round(JSON.stringify(out).length / 1024)} KB`);
  assert.ok(values < MAX_MEMBER_REPLAY * 0.75, `${values} values of at most ${MAX_MEMBER_REPLAY}`);
});
