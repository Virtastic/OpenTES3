# 3860: whoever logged in beside people their quest had calmed was attacked in the first moment

- **Where:** `openmw/apps/openmw/mwmp/puppets.cpp` (`setAvatarCalms`), `server/src/server.ts` (`pushCalms`).
- **What the player sees:** a Redoran whom Theldyn Virith sent to Shishi is welcome there (finding [620](620-shishi-odirniran-allies-attack.md)). They log out beside Brerama Selas and come
  back: she and Temis Romavel attack at once and do not stop. The same for the other people a conversation calms from afar: Odirniran, the Ministry of Truth, most of the Ald Daedroth.
- **Who:** whoever logs in, loads the page again or comes back after a restart of the simulator beside such people. **Severity:** high: a low character is dead in seconds, and killing the
  people the quest needs can break it.
- **How it was found:** s1872 (28 December): the login at 20:41:21, the body known to the simulator at 24.845, the attack at 24.856, the death at 30.9.
- **Cause, two gaps:**
  1. The simulator's engine dropped the calms of a body it did not know yet. Finding [676](676-marks-lost-before-the-body-registers.md) says them again once the body is known, but that is one
     frame later. The people there look at the body in the very frame, and a fight once begun is not called off by a calm.
  2. The server sent the list with its two-second pass, so somebody who came into a place already loaded could stand there for up to two seconds without it.
- **Fix:** the engine keeps the calms of a body it does not know yet. The server sends the list at the login itself and at every change of cell.
- **Proof:** `server/test/farcalm.test.ts` "finding 3860" (three logins in a row, the simulator knows it within 0.2 s; failed before). The engine side is read, not run: s1872 has to pass on the
  final build. Server and peer.
- **Ticket:** OT3-3859.
