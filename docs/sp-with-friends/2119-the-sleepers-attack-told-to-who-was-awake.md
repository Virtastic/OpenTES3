# 2119: the sleeper's attack was written for a friend who was awake

- **Where:** `server/src/server.ts` (`deathTakers`), `server/src/core/worldstate.ts` (`askedForSpawn`). The Dark Brotherhood's first attack (Tribunal).
- **What:** the assassin's own script writes the first stage when he dies (`db_assassinScript`, `OnDeath`: `Journal TR_DBAttack 10`, attacked in one's sleep). A party shares its kills, so that script also ran on the page of
  a friend who stood awake beside the sleeper. Findings 166 and 167 had closed the way through party credit only.
- **Reproduce:** two friends in a party; one sleeps until the assassin comes; both see him die; read the friend's journal.
- **Who:** friends in a party. **Severity:** medium: the friend's quest starts with an attack that never happened to them, and the guards talk to them about it. Their own attack still comes.
- **Live:** yes by reading (8093645c). There, with script classes off, every page that sees the fall reads it.
- **Root cause:** a death was given to everybody who shares the kill. This one is about whom the assassin was sent to.
- **Fix:** a death that writes a sleeper's own stage (`dreams` in `phase-quests.json`) goes to whoever's own script asked for the body: the one it was placed for, and a friend who slept at the same moment and was served by the same body (one body for a
  party whose scripts ask within five seconds). It no longer matters who struck him. The kill still counts for all of them.
- **Second half:** the kill counts for the friend, the stage does not, and finding 481 asked only for the kill. So the friend's own assassin, once lost (15 minutes, a logout), was taken for dead and did not stand again, and every attack makes the
  next one less likely (`attackonce`, ten points each). Such an assassin is now owed until his stage is written.
- **Proof:** `server/test/sleepersassassin2119.test.ts`, with script classes on and off; each half failed before. Seen right on `65b8c54f`, 24 December, 11:54 UTC (that run is red for two other beats): `s2060` plays the night with two friends in one party and says "finding 2119" if the awake one is told.
- **Needs:** server. **Ticket:** OT3-3211.
