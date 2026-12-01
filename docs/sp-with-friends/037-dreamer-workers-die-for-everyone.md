# 037: One character's Heart (or anyone's Dagoth Ur kill) killed Akulakhan's dreamer workers for everyone

| | |
|---|---|
| Category | sim peer, endgame, per-character world |
| Severity | low: three NPCs in Akulakhan's Chamber; world consistency for a friend still on the way in |
| Who | a party at the end of the main quest; every player after the first Dagoth Ur kill |
| Status | fixed, unbaked: f28b1f69f. Peer (config default, server TS) |
| Ticket | OT3-1063 (pass 13, queue item "the Corprus and Dagoth Ur endgame for two players") |

## Where

`dreamerWorkerScript` (Morrowind.esm; on the three "dreamer worker" in Akulakhan's Chamber):

```
if ( HeartDestroyed == 1 )                SetHealth 0
if ( GetDeadCount "dagoth_ur_2" > 0 )     SetHealth 0
if ( DestroyBlight == -1 )                Disable
```

With `[sharing] scriptClasses` off the sim peer runs it:
- HeartDestroyed there is the destroying character's value (`quests.ts` notePeerStory).
- GetDeadCount is the whole world's tally.

## What happened

- A strikes the Heart, and the shared workers die in front of B, who is still fighting toward it.
- After anyone's Dagoth Ur kill, they die on every load of the chamber, for every later player.
- This is the same shape as OT3-901, where EndGame on the peer killed the shared Dagoth Ur.

## Fix (f28b1f69f)

- `dreamerworkerscript` joins the default `[sharing] peerClientScripts` (`config.default.toml`,
  `DEFAULT_PEER_CLIENT_SCRIPTS`). The peer takes it as client-class and skips it. Each client runs its own copy
  against its own character, as before.
- configcheck's WARN for a list that drops a shipped name names it too.
- **Operator note:** a live config that sets `peerClientScripts` with the old four names now gets that WARN. Add
  `"dreamerworkerscript"` to it.

## Proof

- `peer-endgame-skipped.test.ts`: the default names it, the peer skips it, and LorkhanHeart still runs there.
  This fails on the old default.
- `configcheck.test.ts`: the old four-name list is a WARN that names it.
- tsc clean.
