# 2288: A friend whose Invisibility had ended while you were apart stayed invisible on your screen

- **Where:** `server/src/core/playerstate.ts` (`sendLooks`), `openmw/files/data/scripts/mp/global.lua` (`MP_AvatarActiveSpells`, `av.observedActives`).
- **What:** a spell's begin and end are told only to those who can see the player (OT3-509). Whoever comes into view is handed the whole set
  (finding 013), but only when it held something. A client keeps the set of a player who goes out of view and puts it on the next body. So what had
  ended meanwhile was never taken back: Invisibility and Chameleon (unseen), Levitate (hanging in the air), Light, Paralyze, a shield's glow.
- **Reproduce:** a friend casts Invisibility beside you and opens a door: the door ends the spell, and the end is told in the new room. They come back: you
  do not see them, until they cast something else in your sight or one of you signs in again.
- **Who:** two players who part and meet again. **Severity:** medium (a friend who is not there).
- **Live:** yes, 8093645c has it.
- **Fix:** the set is sent also when it is empty, for everybody who has had an effect in this session.
- **Proof:** `server/test/seenagain2288.test.ts`, on the real server, both ways round (the friend goes and comes, the viewer goes and comes): red before, green after.
  What the client does with an empty set is by reading. Not played in a running game.
- **Needs:** server rebuild only. **Ticket:** OT3-3324.
