# 024: Every relog of a custom-class character is logged as an appearance tamper

| | |
|---|---|
| Category | anti-cheat false positive; character creation; persistence |
| Severity | low (logs and the wireChecks metric; it would matter if appearance refusals ever counted against an account) |
| Who | every character with a custom class (made with "Create a class" in character creation), on every join |
| Status | fixed, unbaked: 78c2aeb7d (branch ot3-fan-sp1063i). Peer image (server) |
| Ticket | OT3-1063 (live log of release 3c) |

## Where

`server/src/core/playerstate.ts` `freezeAppearance`: after creation, race, sex, birthsign, class, classSpec,
head, hair and name are the stored ones; a different value is logged as `state.appearance_frozen` and counted
`wireChecks{check=appearance,result=refused}`.

## What happened live

`state.appearance_frozen` `fields:"class"` for SaintVeloth at 11:05, 11:21 and 11:22 UTC on 2026-12-01: each of
that character's joins, and nobody else's in the last 30 hours. Only the class differed, never the race, head or
hair.

## Root cause

A custom class's id is a record the engine minted (`Generated:0x<n>`). The doc carries the class's content
(`classSpec`), and every restore rebuilds the record from it (identity.lua -> `mp.applyChargen`) under a new mint.
So the client's class id differs on every session while the class is the same. `freezeAppearance` compared the
id.

## Fix (78c2aeb7d)

A minted id with the stored spec is the stored class: the stored id is kept, nothing logged. Another spec, or a
content class in its place, is still a change and is put back, as before.

## Proof

- `server/test/appearancefrozen.test.ts` 7/0: "finding 024": the same spec under a new mint logs nothing and keeps
  the stored id; another spec is logged `class,classSpec` and put back; a content class in its place is a change.
  It fails on the old code. persistence 17/0, tsc clean.
