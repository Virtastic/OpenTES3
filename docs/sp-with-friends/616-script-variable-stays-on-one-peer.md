# 616. A script variable changed on one sim peer never reached the other peers

- **Where:** `server/src/core/quests.ts`, the `GlobalVarUpdate` handler, a sim peer's write.
- **Who is affected:** nobody today. Only a world with several sim peers (`[simPeer.cluster]` or
  `[[simPeer.regions]]`), which is off on the live world.
- **Severity:** medium once the cluster is on.
- **Ticket:** OT3-2052.

## Cause

Every sim peer has its own copy of each global variable. A write that came from a player was sent to all
peers. A write that came from a script on a peer was stored and told to the player it belongs to, and to
no other peer. A script reading that variable in a town another peer runs kept the old value until that
peer restarted.

## Fix

A peer's accepted write is sent to every other peer, by the rules a player's write already follows: never a
`story` variable, and a per-character one only when it belongs to somebody. The writer is not told its own
value. It cannot loop: a peer files a received value before it writes it, so it does not report it back.
With one peer there is nobody else to tell, so nothing changes.

## Proof

`server/test/peercluster.test.ts`: two fake peers. The first writes a world variable and a player's; the
second hears both, once, and the first hears nothing back. It fails on the code before. No real engine has
run this yet.

Server only: no engine or peer rebake.
