# 046: A follower's script locals stayed filed in the cell it left: that cell's next state wound its script back

| | |
|---|---|
| Category | followers, scripts, persistence |
| Severity | medium: a follower's or escort's script state (a `companion` flag, a follow/wait state, a quest local) goes back to an older value on the peer or on a client; a character's own locals of it are not restored after a relog |
| Who | anyone whose companion or escort carries a local script, once it has followed them into another cell |
| Status | fixed, unbaked (f6f26f82b). Peer (server TS) |
| Ticket | OT3-1063 (pass 17, queue item 1) |

## Where

- `server/src/core/quests.ts` `memberVar`: a local is filed under the cell named with it, which is where the actor
  stands: the peer's writes in the shared row (`CellDoc.memberVars[ref]`), a character's own writes (their dialogue
  results, OT3-113) in their doc (`PlayerDoc.memberVars[cell][ref]`).
- `server/src/core/worldstate.ts` `cellStateBody`: a cell's state carries both rows (the character's own win).
- `openmw/files/data/scripts/mp/objects.lua` `WorldCellState.memberVars` and `quests.lua` `MP_MemberVarUpdate`: a
  row is applied to its ref **wherever the actor stands**; a replay skips the peer's claimed-cell check.

## How to reproduce (read from the code)

1. On the street (A), the follower's script sets a local (the peer's write: shared row in A), and A's dialogue sets
   another (the character's own row under A).
2. The follower follows its player indoors (B). Its script moves on there: new values are filed under B.
3. The street's state goes out again: to the peer at A's next grant, to a friend walking past, to the player coming
   back out. Every row in it is replayed onto the follower in B: its script is wound back to the street's values.
4. A relog indoors: B's state carries no own row for the follower (the character's row is under A), so the value the
   player set in dialogue is not restored there, and the peer-echo rule (`ownMemberVar`, keyed by cell) no longer sees
   it, so a peer write overrides it on their screen.

## Root cause

Locals are filed by cell and applied by ref, and nothing moved them when the actor moved (as with the inventory row,
finding 044).

## Fix

`ActorCellChange` (non-variant) moves the shared row (`rehomeMemberVars`, within the destination's cap) and each
online character's own row (`quests.ts rehomeCharMemberVars`, wired as `world.moveCharMemberVars`). The moving values
win over older ones already filed at the destination. Logged at debug as `world.member_vars_rehomed`.

## Not changed (noted)

- An offline character's own rows stay where they were until their next write of that local. A companion follows an
  online player, so its owner's rows always move.

## Proof

`server/test/membervarshome.test.ts`: the peer writes `state` and a player writes `companion` for the follower in
0,0; it crosses into 1,0; the player comes back to 0,0: 0,0's state has no row for it, 1,0's has both. On the old
code it fails with the street still replaying both; with only the shared half it fails on the character's row. quests,
questvars, questpeer, actor, followerreach, actorrowhome and snapshotleft pass; tsc clean.
