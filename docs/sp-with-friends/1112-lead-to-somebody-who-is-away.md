# 1112: a party leader who left handed the lead to a member who is offline

- **Where:** `server/src/core/social.ts` (`partyLeave`).
- **What:** when the leader leaves a party, the next member by join order leads, whether they are playing or not. If they
  are away (a friend who has not played for weeks is still a member), the ones who go on together have a leader who is not
  there: for two minutes nobody can invite, remove or Sync Up, and each of them drops back to their own world, so a quest
  they share stands differently for each. Then the lead passes to somebody online and the party's world comes together again.
- **How to reproduce:** A leads B, C and D; B is offline. A leaves the party. C and D see B as their leader.
- **Who:** parties of three or more with an absent member. **Severity:** low (it heals itself after two minutes).
- **Root cause:** the rule for a leader who goes *offline* asks who is online (`sweepAwayLeads`); the rule for one who
  *leaves* took the first of the list.
- **Fix (OT3-2299):** the longest-present member who is online leads at once. By join order alone only when nobody is online.
- **Proof:** `party.test.ts` ("a leader who leaves for good ...", failing before).
- **Ships with:** the server image. No engine rebake.

## Read or tested with it, no defect

- A server restart with everybody online keeps party, leader, synced member and the ids the clients compare
  (`partyrestart.test.ts`, OT3-536). The two minutes start again at a restart, which only delays a hand-over.
- A member who comes back a day later is still in the party and is sent it at the join; the party finder flag, the invites
  and the members are stored, not kept in memory.
- A simulator restart does not touch parties: they live in the server.
- Lost at a server restart: a Follow offer that nobody had answered yet (it is good for one minute and kept in memory). The
  friend takes the same strider, or is invited. Left as it is.
