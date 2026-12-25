// Copyright (C) 2025-2026 Virtastic - https://virtastic.app
// SPDX-License-Identifier: AGPL-3.0-or-later | part of opentes3
// OT3-1063: THE HARBOUR ON THE FIRST EVENING: findings 2240, 2241 and 2290 together on the real server. Fifty-six newcomers, more than a page shows (50),
// make a character at the same moment, three of them friends of one party. Judged on every page, which keeps bodies by the rules of global.lua: on the
// dock nobody is a statue and the friends are shown however far off; in the ship and the Census office everybody is alone but for their party; a line
// that drops and a page that is reloaded in the middle change nothing; outside everybody sees and is seen. The village: newcomersfifty.test.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import { startServer } from '../src/server';
import { cellsVisible } from '../src/core/movement';
import { TOWN_LANDING } from '../src/core/arrivals';
import { TestClient, tmpDataDir } from './helpers';

const N = Number(process.env.OMW_COUNT ?? 56), CAP = 50, FRIENDS = [0, N >> 1, N - 1], DROPS = 10, RELOADS = 11;
const OFFICE = 'seyda neen, census and excise office', SHIP = 'imperial prison ship', DOCK = '-1,-9', TOWN = '-2,-9';
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const nameOf = (i: number) => `P${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + i % 26)}`;
type V = { id: number; cellKey: string; x: number; y: number };

/** One newcomer and what their page holds, from what the server sent it, in the order it was sent. */
class Page {
  c!: TestClient; id = 0; token = ''; cell = ''; x = 0; y = 0;
  bodies = new Map<number, { x: number; y: number }>();
  looks = new Set<number>();
  private cellOf = new Map<number, string>();
  private log: ({ e: { name: string; value: unknown } } | { b: { entries: { id: number; pose: { x: number; y: number } }[] } })[] = [];
  constructor(readonly i: number) {}
  open(c: TestClient): void {
    this.c = c; this.bodies.clear(); this.looks.clear(); this.cellOf.clear(); this.log = [];
    const { events, batches } = c.inbox, pushE = events.push.bind(events), pushB = batches.push.bind(batches);
    events.push = (...m) => { for (const e of m) this.log.push({ e }); return pushE(...m); };
    batches.push = (...m) => { for (const b of m) this.log.push({ b }); return pushB(...m); };
  }
  read(): this {
    for (const m of this.log.splice(0)) {
      if ('b' in m) for (const { id, pose } of m.b.entries) {
        const known = this.cellOf.get(id);
        if (id !== this.id && (this.bodies.has(id) || known === undefined || cellsVisible(this.cell, known))) this.bodies.set(id, { x: pose.x, y: pose.y });
      } else {
        const v = m.e.value as V;
        if (m.e.name === 'PlayerAppearance') this.looks.add(v.id);
        if (m.e.name === 'PlayerLeaveView') { this.bodies.delete(v.id); this.cellOf.delete(v.id); }
        if (m.e.name === 'PlayerCellChange' && v.id !== this.id) {
          this.cellOf.set(v.id, v.cellKey);
          if (cellsVisible(this.cell, v.cellKey)) this.bodies.set(v.id, { x: v.x, y: v.y }); else this.bodies.delete(v.id);
        }
      }
    }
    return this;
  }
  go(cell: string, x: number, y: number, z = 100): void {
    this.read(); // (what came for the old place)
    this.cell = cell; this.x = x; this.y = y;
    for (const [id, k] of this.cellOf) if (!cellsVisible(cell, k)) this.bodies.delete(id); else if (!this.bodies.has(id)) this.bodies.set(id, { x: NaN, y: NaN }); // refreshVisibility
    this.c.sendCellChange(cell, x, y, z);
  }
  step(dy: number, z = 100): void { this.y += dy; this.c.sendMove({ x: this.x, y: this.y, z }); }
}

test('fifty-six newcomers and a party of three make their characters at the same moment, one line drops and one page is reloaded', async (t) => {
  const server = await startServer({ requireGameData: false, dataDir: tmpDataDir(), port: 0, host: '127.0.0.1',
    configOverride: { login: { allowHarnessAuth: true }, server: { password: 'peer-secret-1' }, limits: { harness: true, maxConnsPerIp: 300, loginPerMinPerIp: 100_000, maxVisiblePlayers: CAP } as never } });
  t.after(() => server.close());
  const peer = await TestClient.simPeer(server.port, 'peer-secret-1');
  t.after(() => peer.close());
  peer.sendCellChange('0,0', 0, 0, 0);
  const pages = Array.from({ length: N }, (_, i) => new Page(i)), of = (id: number): Page => pages.find((p) => p.id === id)!;
  const me = (p: Page) => server.roster.get(p.id)!, friend = (p: Page): number[] => FRIENDS.includes(p.i) ? FRIENDS.filter((i) => i !== p.i) : [];
  let ids = 0;
  const come = async (p: Page, how: 'register' | 'login' | 'resume', creating = true): Promise<void> => {
    const c = await TestClient.connect(server.port);
    t.after(() => c.close());
    p.open(c);
    c.hello(); await c.waitJson('SessionHelloOk');
    const as = creating ? { characterId: `c${String(++ids).padStart(24, '0')}` } : {}; // as the launcher does: an id no character has yet
    if (how === 'resume') c.sendJson({ t: 'SessionResume', token: p.token }); else if (how === 'login') c.login(nameOf(p.i), 'hunter22', as); else c.register(nameOf(p.i), 'hunter22', as);
    const w = await c.waitJson('SessionWelcome', 30_000);
    p.id = c.playerId = w['playerId'] as number; p.token = w['sessionToken'] as string;
    c.sendJson({ t: 'SessionReady' });
    await c.waitEvent('PlayerList');
    if (how !== 'resume') c.sendEvent('PlayerAppearance', { name: nameOf(p.i), race: 'dark elf', isMale: true, head: 'b_n_dark elf_m_head_01', hair: 'b_n_dark elf_m_hair_01', class: 'warrior', birthsign: '' });
    if (!creating) c.sendEvent('ChargenComplete', {});
  };
  /** Waits until every page is right, and says which is not. */
  const all = async (what: string, wrong: (p: Page) => string | undefined, who = pages): Promise<void> => {
    let bad: string[] = [];
    for (const t0 = Date.now(); Date.now() - t0 < 8000;) { bad = who.map((p) => { const w = wrong(p.read()); return w && `${nameOf(p.i)}: ${w}`; }).filter((x): x is string => !!x); if (!bad.length) return; await wait(50); }
    assert.fail(`${what}: ${bad.length} of ${who.length} pages: ${bad.slice(0, 4).join('; ')}`);
  };
  const party = (p: Page): string | undefined => friend(p).filter((i) => pages[i]!.cell === p.cell && !p.bodies.has(pages[i]!.id)).map((i) => `does not see their friend ${nameOf(i)}`)[0];
  const alone = (p: Page): string | undefined => { const s = [...p.bodies.keys()].filter((id) => !friend(p).some((i) => pages[i]!.id === id)); return s.length ? `${s.length} strangers in their own room` : party(p); };
  const crowd = (p: Page): string | undefined => {
    if (p.bodies.size !== Math.min(CAP, N - 1)) return `${p.bodies.size} bodies`;
    for (const [id, b] of p.bodies) { const o = of(id); if (!(Math.abs(b.x - o.x) < 2 && Math.abs(b.y - o.y) < 2)) return `the body of ${nameOf(o.i)} stands at ${b.x},${b.y}, they are at ${o.x},${o.y}`; if (!p.looks.has(id)) return `${nameOf(o.i)} has no face`; }
    return party(p);
  };

  // The three are friends from an earlier character; now each makes a new one, at the same moment as everybody else.
  const [a, b, d] = FRIENDS.map((i) => pages[i]!) as [Page, Page, Page], acct = (p: Page) => me(p).accountKey;
  for (const p of [a, b, d]) await come(p, 'register', false);
  for (const p of [b, d]) { a.c.sendEvent('PartyInvite', { acct: acct(p) }); await wait(200); p.c.sendEvent('PartyAccept', { acct: acct(a) }); await wait(200); }
  for (const p of [a, b, d]) p.c.close();
  await wait(300);
  await Promise.all(pages.map((p) => come(p, FRIENDS.includes(p.i) ? 'login' : 'register')));
  for (const p of pages) assert.equal(me(p).inChargen, true, nameOf(p.i));

  for (const p of pages) p.go(SHIP, 60, -120);
  await wait(300);
  await all('on the ship', alone);
  // The dock: a row of 56, the friends at both ends and in the middle.
  for (const p of pages) p.go(DOCK, -8000 + p.i * 20, -73_000);
  await wait(300);
  for (const p of pages) p.step(40);
  await all('on the dock, after a step', crowd);

  // Everybody goes in at once, and two of them fall out in the middle of it.
  for (const p of pages) p.go(OFFICE, 100 + p.i, 100);
  await wait(300);
  for (const p of pages) p.step(20);
  await wait(300);
  await all('in the office', alone);
  const drops = pages[DROPS]!, reloads = pages[RELOADS]!;
  drops.c.ws.terminate(); reloads.c.close();
  await wait(300);
  await Promise.all([come(drops, 'resume'), come(reloads, 'login')]); // (a line that comes back, and a page opened anew: that one starts on the ship)
  drops.go(OFFICE, 110, 120);
  reloads.go(SHIP, 60, -120); await wait(150); reloads.go(DOCK, -8000, -73_000); await wait(150); reloads.go(OFFICE, 111, 100);
  await wait(300);
  for (const p of pages) p.step(20);
  await wait(300);
  for (const p of [drops, reloads]) assert.equal(me(p).inChargen, true, 'still in creation');
  await all('in the office, after one dropped and one was reloaded', alone);

  // What is laid down there: during creation as before, afterwards it is given back (finding 2240).
  const lay = async (p: Page): Promise<string> => {
    const mine = () => p.c.inbox.events.find((e) => /^ObjectSpawn(Ack|Refused)$/.test(e.name));
    p.c.inbox.events.length = 0;
    p.c.sendEvent('ObjectSpawnRequest', { tempId: ++ids, recordId: 'iron longsword', cellKey: OFFICE, x: p.x, y: p.y, z: 100, rotZ: 0, count: 1, fromInventory: true });
    await p.c.waitUntil(() => mine() !== undefined, 'an answer to the drop');
    return mine()!.name;
  };
  // Five finish and look round the office for a moment: they see each other, those in creation see none of them.
  const five = pages.slice(20, 25);
  for (const p of [drops, ...five]) p.c.sendEvent('PlayerInventory', { items: [{ id: 'iron longsword', n: 1 }], isrc: 1 } as never);
  assert.equal(await lay(drops), 'ObjectSpawnAck');
  for (const p of five) p.c.sendEvent('ChargenComplete', {});
  await all('the five who have finished', (p) => p.bodies.size === 4 && five.every((o) => o === p || p.bodies.has(o.id)) ? undefined : `${p.bodies.size} bodies, not the other four`, five);
  await all('those still in creation', alone, pages.filter((p) => !five.includes(p)));
  assert.deepEqual(await Promise.all(five.map(lay)), five.map(() => 'ObjectSpawnRefused'));

  // Everybody steps out at the same moment, and nobody moves before they are seen.
  for (const p of pages) { if (!five.includes(p)) p.c.sendEvent('ChargenComplete', {}); p.go(TOWN, TOWN_LANDING.x, TOWN_LANDING.y, TOWN_LANDING.z); }
  await wait(500);
  for (const p of pages) { const to = p.c.inbox.events.filter((e) => e.name === 'AdminTeleport').at(-1)?.value as V | undefined; if (to) { p.x = to.x; p.y = to.y; } }
  await all('outside, before anybody moves', (p) => p.bodies.size === Math.min(CAP, N - 1) ? party(p) : `${p.bodies.size} bodies`);
  for (const p of pages) p.step(10, TOWN_LANDING.z);
  await all('outside, after a step', crowd);
  const seen = new Set(pages.flatMap((p) => [...p.bodies.keys()]));
  assert.deepEqual(pages.filter((p) => !seen.has(p.id)).map((p) => nameOf(p.i)), [], 'nobody is seen by nobody');
  t.diagnostic(`${N} pages, ${CAP} shown at most; the one whose line dropped is on ${pages.filter((p) => p.bodies.has(drops.id)).length} pages, the one who reloaded on ${pages.filter((p) => p.bodies.has(reloads.id)).length}`);
});
