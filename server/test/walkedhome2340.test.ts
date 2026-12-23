import test from 'node:test';
import assert from 'node:assert/strict';
import { contentRef, groupWorld, settle, until, GROUP_CELL, type Body, type Friend } from './partygroup';

const GUIDE = 50, K = `c:${GUIDE}:1`, SHOP = 'vivec, the bookshop';
const PEOPLE = Number(process.env.PEOPLE ?? 24);

test('finding 2340: whom two dozen have walked to the same shop: everybody can talk to theirs, and a place left is taken by who waits', async (t) => {
  const w = await groupWorld(t, { limits: { harness: true, maxConnsPerIp: 200, loginPerMinPerIp: 6000 } }, { [GROUP_CELL]: { [`c:${GUIDE}:0`]: { id: 'the guide', ops: ['enable', 'disable'], stages: [] } } });
  const { server, peer } = w;
  server.world.peerHolds = () => true;
  const folk: Friend[] = [], talk = async (f: Friend): Promise<Body> => {
    f.c.inbox.events = f.c.inbox.events.filter((e) => e.name !== 'DialogueLockResult');
    f.c.sendEvent('DialogueLock', { ref: contentRef(GUIDE), cellKey: SHOP, want: true });
    return (await f.c.waitEvent('DialogueLockResult')).value as Body;
  };
  peer.sendCellChange(SHOP, 0, 0, 0);
  for (let i = 0; i < PEOPLE; i++) {
    const f = await w.join(`Folk${String.fromCharCode(97 + Math.floor(i / 26))}${String.fromCharCode(97 + (i % 26))}`);
    server.phaseFacts.set(f.charId, GROUP_CELL, K, { t: 'moved', cell: SHOP, pos: [100 + i * 3, 50, 0], rot: [0, 0, 0] });
    await w.walk(f, SHOP);
    folk.push(f);
  }
  await settle(3000);
  const see = async (when: string): Promise<string[]> => {
    const rows: string[] = [];
    for (const [i, f] of folk.entries()) {
      if (f.c.isClosed) continue;
      const key = server.phases.keyOf(f.charId, SHOP), v = key === undefined ? undefined : server.world.variants.get(SHOP, K, key), r = await talk(f);
      rows.push(`${i} ${key ? 'place' : 'NO PLACE'} ${v ? 'copy' : 'NO COPY'} ${r['granted'] === true ? 'talks' : `REFUSED ${String(r['reason'])}`} there=${String(server.world.refPresentFor(f.me, SHOP, K))}`);
    }
    console.log(`# ${when}\n${rows.map((r) => `#   ${r}`).join('\n')}`);
    return rows;
  };
  const first = await see('all there');
  for (const f of folk.slice(0, 3)) await w.walk(f, GROUP_CELL);
  const from = Date.now(), copies = (f: Friend): boolean => { const k = server.phases.keyOf(f.charId, SHOP); return k !== undefined && server.world.variants.get(SHOP, K, k) !== undefined; };
  assert.equal(folk.filter(copies).length <= 16, true);
  await until(() => folk.slice(3).filter(copies).length >= 16, 'the three places are taken again', 100_000);
  console.log(`# after three left: ${Date.now() - from} ms`);
  const then = await see('three gone');
  for (const r of [...first, ...then.slice(3)]) assert.match(r, / talks there=true/);
});
