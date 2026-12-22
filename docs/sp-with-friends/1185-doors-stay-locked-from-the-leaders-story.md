# 1185: a door locked or opened in the leader's story stayed so on a friend's screen after they had left the party

- **Where:** server `src/core/worldstate.ts` (`refDeltaEvents`, `sendCellState`, both snapshots), `src/core/content-table.ts`
  (`phaseLockLevel`, new).
- **What:** a party member sees the leader's world. Quests lock and open doors: a rented room, the Velas and Sadri
  houses in Mournhold, Uryn's house at Raven Rock. When the friend left the party, or came to stand in somebody else's world,
  people and objects changed over, but a lock did not. A room the leader had rented still looked open, though the server has it locked for the friend. A house
  locked in the leader's quest stayed locked.
- **Cause:** the change sent "back to what it was" only when the server had a lock on file for the door. For a lock from the game's
  own files it logged `world.fact_delta_unrestorable` and sent nothing. Coming back later did not help: a cell state names only what
  differs from the files, and the friend's engine still had the leader's lock.
- **Who:** parties whose members stand at different stages of such a quest, or of whom one rents a room. Until the friend's
  next login. **Severity:** medium.
- **Fix (OT3-2539):** the image's `phase-locks.json` knows the lock of every door a quest touches, and that the others have none. The change
  now sends it. Each session's shown locks are kept, and a later cell state that does not name one says how the files have it.
- **Proof:** `server/test/partyswitch.test.ts`: the two door tests and the random orders (five friends with different stories change
  parties, leaders, places and log out; each screen is compared with the world its player stands in). All four orders failed on doors before; twelve pass now.
  The screens are models of what the page does with the messages. Not seen in a browser.
- **Ships with:** a peer image build (server only).
