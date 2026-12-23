# 1856: a friend's quest was moved onto the writer's other road, and their own ending was gone

- **Where:** `server/src/core/quests.ts` (`creditParty`, rule 12a), `server/tools/scan-quests.mjs` (`otherRoads`; `phase-quests.json` `roads`),
  `server/src/phase/effectcheck.ts`.
- **What:** party credit moves a friend forward by number. Many quests have two roads whose numbers run through each other. A friend who was further along than
  the writer was moved to the writer's later number, even when it belongs to the other road:

| quest | the friend had | the writer, setting out later | what the friend lost |
|---|---|---|---|
| MS_Hannat | brought Hannat home (60) | lost him on the way (110) | his father's gifts (70) |
| BM_Missionary | Mirisa safe at the shrine (100) | she died (120) | Jeleen's 300 gold |
| CO_1, CO_9 | the miners safe (30), the report in time (50) | dead, too late | the pay and the standing of the Company |
| MV_WanderingPilgrim, MV_RichPilgrim, MV_PoorPilgrim | arrived (90, 95, 90) | dead or too late | the pilgrim's thanks |
| MV_RunawaySlave | at the mission (97) | at the slave market (103) | Im-Kilaya's thanks and 10 with the Twin Lamps |
| CO_2 | killed Hroldar (60) | beat him (50), then 70 | Falco's and Carnius's words on what they did |
| MV_InnocentAshlanders | refused the hides (80) | brought them back (105) | their own answer |

- **How many:** 39 quests of the retail files have such pairs. In 18 of them a friend was really moved; in the others an older rule already refused it.
- **How to reproduce:** two friends take Hannat's quest. One brings him home and has not yet been to his father. The other sets out, the first comes along, and
  Hannat dies on that walk. Both journals say he died.
- **In the original:** one player alone who has brought Hannat home cannot come to 110 from there.
- **Who:** friends in a party on the same quest at different steps, or who chose differently. **Severity:** high (an ending and its reward, for good).
- **Since when:** mostly since finding 471, which is not live. Before it, the end of the friend's own road, which lies between the two numbers, refused the jump.
  Where nothing lies between (CO_2 60 and 70, MV_VictimRomance 100 and 105) the live build has it too, by reading.
- **Fix (OT3-3130):** the scanner follows, for every stage, where the game can lead from there (dialogue filters, menus, the journal tests of scripts). A stage is
  of another road when nothing leads to it from the friend's stage and it closes something the friend's road still leads to: a line that gives something, or, for who
  has answered a choice, an ending. Credit leaves such a stage alone; the friend gets the helper's gold and takes their own road to its end.
  Whatever a line or script asks beyond the quest's own journal counts as open, so the list is rather too short than too long.
- **Can the friend still end their own road?** All 35 pairs that were really moved were looked at. In two the writer's road kills the one person the friend's road needs,
  and he is dead for the friend too (tried on the real server): Falco Galenus (CO_12 100 and 200) and Tul (MV_FakeSlave 55 and 90; at 55 his death writes nothing, in the
  original either). There credit still hands on the writer's end (`ROAD_NEEDS_THE_DEAD`). In the other 33 the friend's next word is somebody else's, or the person lives on for them:
  Nevrasa Dralor (MV_WanderingPilgrim 90) stands at the shrine in the friend's story; Jeleen (BM_Missionary 100) kills himself in the writer's alone; Tul dead at 60 writes 80
  for the friend, who then gets Sterdecan's ring.
- **Not touched:** a friend at the writer's own stage is on the writer's road. A friend who went wrong (finding 1851) is still taken along by one who did not. Two roads
  that end the same (FG_CorprusStalker 1 and 10) are still shared. (EB_Bone 50 was named here too, wrongly: finding [2294](2294-seen-for-two.md).)
- **Proof:** `server/test/roads1856.test.ts` on the retail files, through the server's credit code: every row is moved without the table and stays with it; who goes
  together still does. All of them read against their journal texts. Not played.
- **Not repaired:** a character already moved keeps the stage.
- **Ships with:** a peer image build (server and tables). No engine rebake.

## Open: the dead friend of the friend's road (OT3-3176, Backlog)

For Falco (CO_12 100) and Tul (MV_FakeSlave 55) the better answer is that the person lives on for the friend, as Nevrasa does. **Cure:** in `storyGoesOnWith`, a death that writes only a stage of another
road than the friend's (`roads` in `phase-quests.json`) is no use to them, so they keep the person; then take the two out of `ROAD_NEEDS_THE_DEAD`. It changes the kill rule, so not before the release.
The probe that showed the present state, on the real server with a stand-in for the simulator (it printed and held nothing; a test for the cure asserts that the friend's fact is not `dead`):

```ts
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { groupWorld, settle, contentRef, GROUP_CELL as CELL } from './partygroup';
const D = '<scanner output>/', J = (f: string) => JSON.parse(readFileSync(D + f, 'utf8'));
const X = 'c:50:1';
const tables = Object.fromEntries(['phase-ref-effects.json', 'phase-quests.json', 'story-kills.json', 'story-talk.json'].map((f) => [f, J(f)]));
test('falco', async (t) => {
  const who = 'falco galenus', q = 'co_12';
  const w = await groupWorld(t, {}, { [CELL]: { 'c:50:0': { id: who, stages: [`${q}:10`] } } }, tables);
  const b = await w.join('Writer'), a = await w.join('Friend');
  for (const [p, n] of [[b, 20], [a, 100]] as [typeof a, number][]) {
    w.server.playerStore.update(p.charId, (d) => { (d.journal ??= {})[q] = n; }, 'soon');
    w.server.phaseFacts.set(p.charId, CELL, X, { t: 'moved', cell: CELL, pos: [4000, 4000, 0], rot: [0, 0, 0] }); // the same without
  }
  w.party(b, a);
  await settle(2600);
  w.server.world.onOrderedFight?.('c:77:1', who, b.id); // the same without
  const v = w.server.world.variants.inCell(CELL).filter((x) => x.refKey === X && x.state === 'live');
  w.peer.sendEvent('ActorDeath', { cellKey: CELL, epoch: w.epoch, ref: contentRef(50), ...(v[0] ? { vphase: v[0].phase } : {}), deathNo: 1, killedRecordId: who });
  await settle(1500);
  // read w.server.playerStore.getCached(a.charId).facts[CELL][X] and .kills[who]; then w.walk(a, '6,6'), settle(3000), and again
});
// Tul (writer 45, friend 55): instead of onOrderedFight `w.server.world.onEscortOrder?.(b.me, CELL, CELL, X)`, settle(2300), then ActorDeath with the copy's vphase.
```
