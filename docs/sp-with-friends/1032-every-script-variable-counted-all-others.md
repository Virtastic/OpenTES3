# 1032. Each script variable a page filed made the server count all the character had ever filed

- **Where:** `server/src/core/quests.ts`, `storeCharMemberVar`.
- **Who is affected:** everybody, more with script classes on: then the page files the variables of its own scripts, some of
  which change every second.
- **Severity:** low.
- **Ticket:** OT3-2779.

## Cause

A character may keep 4,000 such values, so the server counted them, at every write. Only a new name can pass the limit. And a value that
had not changed still marked the character as changed, so all of it was written to disk again within 1.5 s.

## Fix

Counted for a new name only. The same value again changes nothing and saves nothing.

## Proof

`server/test/classtable1031.test.ts`: 50 changes of one variable count nothing (51 counts on the old code), the same value again
is no write, and number 4,001 is still refused. Server rebuild.
