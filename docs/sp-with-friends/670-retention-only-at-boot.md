# 670: old character snapshots, chat lines and reports went only when the server restarted

- **Status:** fixed on `ot3-fan-bl-longsession`, needs a server (peer image) rebuild
- **Ticket:** OT3-1977
- **Severity:** medium (privacy: text players wrote outlived the stated limit; slow disk growth)
- **Where:** `server/src/persist/playerstore.ts`, `server/src/core/moderation.ts`

## What happened

Four deletes ran once, when the process started: character snapshots (7 days), erased-character marks (90 days), chat
lines and player reports (`[moderation] retentionDays`). A world stays up for weeks between deploys. The live one had been
up 13 days on 2026-12-22, so nothing had been trimmed since 2026-12-09.

## Size

Measured on the live box on 2026-12-22, read only: `players.db` is 4.4 MB and `moderation.db` 74 KB after those 13 days. At
today's number of players this is a promise not kept, not a disk problem. It grows with hours played: one snapshot per
character per 10 minutes of play.

## Fix

The same deletes run once an hour. Nothing still in use can go: these are the rows any restart already deleted.

## Proof

`server/test/longrun-retention.test.ts` runs the real stores through 20 days (snapshots) and 10 days (chat, reports) with
no restart. Before: 72 rows more every day, 1440 on day 20; the oldest chat line 9.8 days old with a 3-day limit. After: at
most 510 rows, and a restore to six days back still works.
