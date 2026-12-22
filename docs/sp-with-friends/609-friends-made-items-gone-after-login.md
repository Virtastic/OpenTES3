# 609: A potion or enchanted item made by another player was gone from its holder's pack at the next login

| | |
|---|---|
| Category | relog, items, crafting, parties, persistence |
| Severity | high: the item is lost for good |
| Who | anyone holding a potion, scroll, weapon, ring or piece of armour that another player brewed or enchanted; also anyone whose own brew, enchantment or spell is identical to one another player made first |
| Ticket | OT3-2225 |
| Status | fixed, unbaked (server rebuild) |

## What the player sees

A friend gives you a potion they brewed, or a sword they enchanted. It works for the whole session. You log in again
the next day, the login takes up to eight seconds longer than usual, and the item is not in the pack.

## Cause

A made thing is a custom record with a server id (`mp_potion_12`). Since OT3-81 a joiner is sent only the records its
own account made (`m7.ts` `onJoinWorld`); any other record travels ahead of the first *event* that names it
(`deliverRecords`). The character's stored record is part of the Welcome, which is not an event, so nothing sent the
records it names.

The client then waits up to 8 s for the record (`global.lua` `restoreTick`), gives up, and `createObject` fails on the
unknown id. The next declaration of the pack does not list the item, and the server stores the pack without it.

Identical records are shared (same content, same id), so a player's own brew can be stored under another account's
name. That one was not sent either.

## Fix

`onJoinWorld` also sends the records that the joiner's stored inventory, equipment, spells, quick keys, selection and
running effects name, whoever made them, an item's enchantment first as before. Records nobody in the pack names are
still not sent.

Items lost before this fix do not come back.

## Proof

Scenario s2053 covers it in the browser (not run yet). `server/test/heldrecords.test.ts`: a second player holds a potion the first one made (and brews the same one), leaves,
and logs in again; the record arrives with the login, and a potion they do not hold does not. It failed before the fix:
no record was sent at all. The loss on the client side is from reading the code; no browser run was made.
