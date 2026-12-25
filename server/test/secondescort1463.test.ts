// Finding 1463: with script classes off, an NPC who already leads you and is sent on by his own script minutes after
// the talk stayed at his first halt (Hroldar the Strange, CO_9a: his second AiEscort). The claim was refused for want
// of a conversation, though the escort was already this player's.
import test from 'node:test';
import assert from 'node:assert/strict';
import { questWorld, R, settle } from './questmpworld';

const CELL = '-22,17', N = 19420;
const FIRST = { x: -175218.828, y: 144654.516, z: 1005.164, duration: 0 }, SECOND = { x: -178127.469, y: 146951.734, z: 1025.39, duration: 0 };
type Copy = { follow?: number; escort?: { x: number } };

test('finding 1463: his script sends him on: the escort that is already yours takes the new destination', async (t) => {
  const w = await questWorld(t, { [N]: 'hroldar the strange_b' }, { cell: CELL,
    config: { sharing: { scriptClasses: false }, limits: { harness: true, maxConnsPerIp: 64, loginPerMinPerIp: 200 } } });
  const a = await w.join('Walker'), b = await w.join('Stranger');
  const lock = async (want: boolean): Promise<void> => { a.c.sendEvent('DialogueLock', { cellKey: CELL, ref: R(N), want }); await settle(300); };
  const order = async (c: typeof a, escort: typeof FIRST): Promise<void> => { c.c.sendEvent('ActorAI', { cellKey: CELL, epoch: 0, ref: R(N), follow: c.id, escort }); await settle(500); };
  const told = (): Copy[] => w.peer.inbox.events.filter((e) => e.name === 'WorldCellState')
    .flatMap((e) => ((e.value as { variants?: Copy[] } | undefined)?.variants ?? []));
  await lock(true); await lock(false);
  await order(a, FIRST);
  assert.equal(told().at(-1)?.escort?.x, FIRST.x, 'the first way is taken, right after his line');
  (w.server.world as unknown as { talkingTo: () => boolean }).talkingTo = () => false; // minutes later
  await order(a, SECOND);
  assert.equal(told().at(-1)?.escort?.x, SECOND.x, 'and the second, which his script orders at the halt');
  const n = told().length;
  await order(a, SECOND);
  assert.equal(told().length, n, 'the same way said again (a door, a reload) changes nothing');
  await order(a, undefined as unknown as typeof FIRST);
  assert.equal(told().length, n, 'nor does a plain follow without a talk');
  await order(b, FIRST);
  assert.equal(told().slice(n).some((v) => v.follow === b.id), false, 'a stranger who never talked to him gets no escort');
});
