# 1957: a thief with more than 256 different stolen things lost the rest for good at an arrest

- **Where:** `server/src/server.ts` `wasStolen`, `server/src/core/playerstate.ts` `noteLeft`, `handleStolen`; what finding 1536 left open.
- **What the player notices:** in the original an arrest moves every stolen thing into the evidence chest of the nearest prison, where a thief can break
  in and take it back. Whoever had more than 256 different stolen things in the pack found 256 of them there. The others were in no chest and in no pack.
- **Who:** thieves with a long career. 1,446 kinds of things lie about with an owner in the three content files. Alone or with friends.
  **Severity:** medium: lost for good, but few carry that much.
- **Root cause, two limits on one road:**
  1. The list of stolen marks that goes to the server holds 256. The engine moves whatever it knows to be stolen, the server files only what the list names
     and refused the rest (`not_stolen`), after the engine had already taken it out of the pack.
  2. When the pack is declared without the goods before the message about the arrest comes, the server knows for five seconds what has just left it: 256 kinds.
- **Fix:** while the list of marks is full, or was within the last two minutes, it cannot say that a thing was not stolen, so the server does not refuse for that.
  All the other checks stand: the chest must be an evidence chest, the goods must be held, and they come off the character's own pack into
  their own view of the chest. What has just left the pack is kept for as many kinds as a pack can hold.
- **Not changed:** after a new login the engine gets back 256 marks at most; a thing beyond them is no longer taken for stolen. That is to the thief's good.
- **Proof:** `server/test/confiscate.test.ts` "finding 1957": 300 kinds; without the fix not all are in the chest, with it they are. A second test: with a full list nobody can file a
  thing twice, one they do not hold, or into another chest. Both red without the fix. Run on the real server with a bot. **Not played.**
- **Status:** fixed (OT3-3388). Server rebuild only. The live build (8093645c) has the fault.
