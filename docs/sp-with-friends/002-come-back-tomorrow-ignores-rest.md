# 002: "Come back tomorrow" ignores a character's rest (personalDayCounters was off)

| | |
|---|---|
| Category | quests; rest and time |
| Severity | high: the vanilla way to collect a smith's armour or the next Imperial Cult errand (sleep a day) does nothing. The player must wait for the shared clock, up to 48 real minutes |
| Who | everyone on the multiplayer server, solo or with friends. Each character has a personal calendar, but these counters ran on the shared one |
| Status | fixed in the code (a default flip of a flag proven by s977); needs a peer rebuild |
| Ticket | OT3-1063 (the flag is OT3-777, shipped with the default off) |

## Where

The day-counter scripts that the scanner marks `day-counter` (`server/tools/scan-quests.mjs`):
- `WaitOneDay` on Yagrum Bagarn, Synnolian Tunifus, Iulus Truptor and Kaye;
- `NarisaAdus` (Tribunal);
- `BolsIndalen` (Tribunal: the Mournhold smith who makes ebony, glass and adamantium armour from
  your raw ore "in a day");
- `BrynjolfrScript` (Bloodmoon: the Skaal smith's snow bear and snow wolf armour).

Each one bumps `localdaysPassed` when `Day` changes, and the NPC's "come back tomorrow" dialogue
reads that variable.

The code: `server/src/config.ts` `[sharing] personalDayCounters` (`server/config.default.toml`),
`server/src/core/content-table.ts` `setScriptClasses`, and `server/src/server.ts` OwnScripts.

## What

OT3-346 gave every character a personal clock: a rest moves only that character's calendar. With
`personalDayCounters = false`, the default until now, these seven scripts ran on the sim peer
against the **shared** clock. So a character who ordered armour from Bols Indalen and slept 24 hours
was told to come back tomorrow again, and so on until the shared world's day turned over. In single
player, a rest of one day is all it takes.

OT3-777 built the per-character path and proved it: s977, PASS at 0ed264dd. A's 24 h rest advanced
Kaye's counter for A only. B, who did not rest, was still told to wait. But the flag stayed off
"until a per-script decision after the beta".

## How to reproduce (before the fix)

1. In Mournhold, give Bols Indalen raw ebony and the gold for a cuirass ("come back in a day").
2. Rest 24 hours (T, "Rest until healed", or 24 h).
3. Talk to him again: still "not ready", until the shared clock's day changes.

s977 with `personalDayCounters = false` shows the same with Kaye (IC18 to IC19).

## Fix

`personalDayCounters` now defaults to **true**, in the loader, in `config.default.toml` and in
the configcheck "ships" value. With it on:
- each character's client runs these scripts on its own calendar;
- their locals are filed on the character (ownLocalScripts with the class table off);
- the peer's copy's writes are dropped (`peerClientLocals = "drop"`).

A character who does not rest still advances with the shared clock, because their calendar is the
shared one plus their offset.

A live `config.toml` that sets `personalDayCounters = false` explicitly keeps the old behaviour.
The config checker reports it as `product.changed` (INFO).

## Proof

- `server/test/personaldaycounters.test.ts`: the loader's default is now true. This test fails
  on the old default. The OwnScripts and content-table tests pass. `configcheck.test.ts`: the
  ships value matches the loader's default.
- s977 (PASS at 0ed264dd with the flag set by the scenario) is the end-to-end proof of the
  mechanism. **To prove the default:** run s977 with its `serverRules` line removed, and run s1163
  or a Bols Indalen armour order with a rest.

Needs a **peer (tier2) rebuild** (server TS and config). No engine change.
