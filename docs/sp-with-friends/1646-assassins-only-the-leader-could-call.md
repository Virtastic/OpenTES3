# 1646: the assassins in Sarethi Manor, called up by a friend who does not lead the party, were seen by nobody

- **Where:** `server/src/phase/effectcheck.ts` (`sharedEffect`), `server/tools/scan-quests.mjs` (the `unattributed` rows).
- **What:** Athyn Sarethi's greeting in `HR_GuardSarethi` stands two assassins up and ends the talk. Friends beside each other see the
  leader's world. Said to the friend who does not lead, the line stood the assassins up in that friend's own world only: nobody saw
  them, and the friend's page was put back to the leader's world, without them.
- **Who:** two friends at `HR_GuardSarethi` 10 of House Redoran, when the one who does not lead speaks to Athyn. It went on when the
  leader spoke to him as well, or when the two parted. The same rule covers the rat of `EB_Pest` (Audenian Valius's greeting).
  **Severity:** medium: a House quest seems broken, with a way round that nobody is told of.
- **How it was found:** the quest matrix with two friends in a party, played on the server without browsers (OT3-2809): blocked at 50
  whenever the speaker did not lead, passed when they did.
- **Root cause:** an effect is shared with a friend whose own quest has it too (findings 1182, 1183), and the tables knew that only for
  effects filed under a quest stage. A dialogue line that writes no stage was nobody's but the speaker's.
- **Fix:** the scanner writes the journal conditions of such a line beside the enable (`said`), and it is shared with a friend who has
  begun the quest and whose journal has the line said as well. Only what stands somebody up: what such a line takes away stays with who
  heard it, since the friend may still have to speak to them (finding 1183).
- **Proof:** `saidline1646.test.ts` (server with a party of four; the retail rows). Not played in a browser.
- **Needs:** a peer image rebuild (server and tables). **Ticket:** OT3-2905.
