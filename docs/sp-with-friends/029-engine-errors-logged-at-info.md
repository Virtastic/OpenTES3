# 029: A client's engine errors were logged at info: the broken anti-aliasing (026) reached no warn/error scan

| | |
|---|---|
| Category | observability; live log |
| Severity | medium (operations): a release-wide client error stayed invisible to every level-based scan and to the clientErrors metric |
| Who | the operator; every client error whose words lack "error", "fatal" or "ABORT" |
| Status | fixed, unbaked: cb7dfc804 (branch ot3-fan-sp1063k). Peer image (server) |
| Ticket | OT3-1063 (pass 11) |

## Where

`server/src/core/clientquirks.ts` `clientLogLevel` (what `/clientlog` logs a forwarded client line at).

## What happened

`[14:05:26.723 E] Failed parsing technique 'edgeaa' Line 1 Col 0. unexpected token </>` (finding 026), from every
live client on every boot of release 3c, was logged `level: info`: the level came from the words alone, and the
engine's own `E` was ignored.

## Fix (cb7dfc804)

The engine's prefix decides first: `E` -> error, `W` -> warn; I, D and untagged lines as before. The two kinds of
line the new rule would raise, checked against the data and made known quirks (debug), as OT3-1091 did for its three:

- Bloodmoon.esm `OutsideBanner` (its rewrite of the waving-banner script) has a stray `endif` at line 38 after its
  last block: OpenMW skips it, the banner animates as in Morrowind (live: 11:29, one per Bloodmoon boot that loads a
  banner cell).
- The Example Suite demo (`?nomw`) has no ashcloud/blightcloud/snow/blizzard meshes; the engine puts marker_error in
  their place at start, as a desktop OpenMW does with the template game.

## Proof

`clientquirks.test.ts` 4/0: the E/W case and the new quirks fail on the old code; http-bounds, saypath, preflight,
gatewaybadrequest pass; tsc clean.
