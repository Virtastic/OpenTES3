# 1566: the friend's manor stayed on the guest's screen when its owner had gone

- **Where:** server `src/server.ts` (`refreshParty`, `houseShifts` new), `src/core/worldstate.ts` (`sendView`, new).
- **What happened:** whoever visits a friend's stronghold is their guest and sees the owner's copy of the rooms. The owner logs off for the
  night, or leaves the party, while the guest is still inside. From then on the server takes the guest to be in their own world, but the screen
  stayed the owner's until the next load: people stood there who do not answer, others whom they could have met were missing, doors were
  locked the wrong way round. The other way too: the owner comes online or into the party, and the guest went on seeing their own rooms.
- **Cause:** a change of world is told by the party's rules (`partyphase.ts`), which know who leads and who follows. Whose house it is, is
  asked anew for every act and was told to nobody when the answer changed.
- **When:** always while the guest led the party. With the owner leading, only when the party began inside the manor or the owner came
  online; their logging off was told already ([1187](1187-leader-logs-out-their-world-stays.md)).
- **Who:** two friends in a stronghold. **Severity:** low to medium: nothing is lost, and leaving the room and coming back helped. Chests were
  never wrong: opening one always shows the server's own list.
- **Fix (OT3-3247):** for everybody inside a stronghold the server remembers whose rooms they were shown, and sends the whole cell again,
  once, when that changes. No load screen.
- **Proof:** `server/test/strongholdguest1566.test.ts`, seven cases: four of the first six were red before (the seventh, the owner coming online, was
  written after the fix and also checks that it is told once). The screens are models of what the page does with the messages. Not played.
- **Ships with:** a peer image build (server only). The live build has the fault.
