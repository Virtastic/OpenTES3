# 041: A long-time crafter's new potion is refused at the record quota and lost at relog

| | |
|---|---|
| Category | anti-cheat false positive, crafting (alchemy, enchanting, spellmaking), persistence |
| Severity | medium: silent loss of crafted items for the most invested crafters; no message the player sees |
| Who | an account that has authored 1,000 custom records over its life (a long alchemy career, an enchanter, a spellmaker), whether or not it still holds any of them |
| Status | fixed, unbaked (c50e49da0: peer) |
| Ticket | OT3-1063 (pass 14, queue item 2: rate and quota rules that normal play can trip; "mass alchemy") |

## Where

- `server/src/core/m7.ts` `recordCreate`. `MAX_RECORDS_PER_ACCOUNT` (1,000, OT3-81) refused a new record once
  `records.countBy(account)` reached it.
- `countBy` counts every record the account ever authored that the store still holds.
- The store frees records only near its own ceiling. `evictIfDue` runs at `EVICT_AT`, which is 45,000 of the
  deployment's 50,000 (OT3-377).
- So in practice an account's count only ever grew.

## What happens

- An alchemist mints a new record at nearly every skill point. Potion magnitudes and durations follow the
  effective skill (skill, Intelligence, Luck, apparatus), and only identical brews dedupe (`findByContent`).
- The same goes for every enchanted item (an enchantment plus an item record) and every custom spell.
- A career of brewing, drinking and selling reaches 1,000 even though almost none of those records are held by
  anyone any more.
- From then on, every new distinct potion, enchantment or spell is refused with `record quota reached`.
- The client (`world.lua` `MP_RecordCreateRefused`) forgets the pending id and only prints a console line.
  - The item stays in the local engine under its local id. It is never declared (`pendingAcquired` is
    cleared), so it is gone at the next login.
  - The gold and ingredients spent on it are declared normally, so they are really gone.
- In single player nothing limits this.

## How to reproduce

1. Author 1,000 distinct potions on one account (or seed `records.db` as the test does).
2. Drink or sell them all.
3. Brew a new kind of potion. The console shows `[mp] record refused: record quota reached`. Relog: the
   potion is gone, and so are the ingredients.

## Root cause

The quota is meant to stop one account from filling the shared store. But it counted dead records (records
no document names) the same as live ones, and nothing freed an account's own dead records until the whole
deployment was nearly full.

## Fix (c50e49da0)

- `recordCreate` first calls `WorldM7.evictAccountIfDue(account)` when the account is at its quota.
  - It runs `evictUnreferenced` scoped to that account (`recordevict.ts` `EvictOptions.account`), after
    `flushAll` on the player and cell stores.
  - It frees records oldest first, down to 800 (`ACCOUNT_EVICT_TO`).
  - It keeps the account's newest 50 (`ACCOUNT_PROTECT_NEWEST`), since their items may still be on their way
    to a document.
  - It runs at most once per account per 10 minutes, because the scan reads every stored document.
- A record that any players, cells, trades or social row names is never freed, and neither is another
  account's record.
- The quota still refuses an account whose 1,000 records are all held.
- A record freed and brewed again later is minted with a new id (ids are never reused, OT3-377).

## Proof

- `server/test/recordslazy.test.ts` "finding 041":
  - 1,000 records are authored and 100 of them held.
  - The 1,001st is minted, and 801 are left. The held records and the newest 50 stay, and another account's
    record is untouched.
  - On the old code it is refused: `{"tempId":5,"reason":"record quota reached"}`.
- The quota test now holds its 1,000 records and is still refused. `recordevict.test.ts` passes, and tsc is
  clean.

## Left alone

- The client still loses a refused record without telling the player (only a console line). With this fix
  that only happens at the true ceilings: all 1,000 records held, or the deployment full. Telling the player
  would add a message, and the HUD rules keep that for the maintainer.
