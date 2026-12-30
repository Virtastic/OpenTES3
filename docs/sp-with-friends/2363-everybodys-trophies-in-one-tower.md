# 2363: everybody who has the same stronghold sees the others' things on their shelves, and nobody can clear them away

- **Where:** server, dropped things in a player home (`world.ownedHome`; findings [330](330-stronghold-drops-shared.md) and [2360](2360-the-factors-estate-was-everybodys-floor.md)).
- **What:** the walls, the staff and the chests of a stronghold are each character's own. What is laid on a floor or a shelf is one object for the whole world. Two
  friends of the same House, and every stranger of it, stand in the same rooms and see each other's displays among their own. Since 330 only whoever laid a thing down can take it:
  the owner cannot pick up what a friend left there for them, nor what a passer-by threw down. It stays for good.
- **Who:** owners of a stronghold or the factor's estate; more with every week. Nothing is lost. **Severity:** low now, medium later (looks wrong).
- **Until then:** a gift for the owner goes by trade, or on the ground outside.
- **Proof:** played on the real server with models of the page (an owner, a guest, a passer-by): `not_yours` for both the gift and the junk, and both lie there at the next visit. No test is committed.
- **Fix:** built as designed below, behind `[rules] homeThingsApart`, off by default: `server/src/core/homethings.ts` (the rules), `worldstate.ts` (`roomFor`, `seesAtHome`, `tidyHome`,
  `homeWorlds`), `strongholds.ts` (`estateHost`), the record in `cellstore.ts` (`homes`).
- **Tests:** `homethings2363.test.ts` (rules and record), `homeroom2363.test.ts` (off, owner, guest, passer-by, old rows, both limits, the estate, a guest's page that reconnects, on, off and on again over restarts, more than 2000 things after switching off),
  `homeparty2363.test.ts` (a party that forms or parts inside or outside, both reaching for one thing as they part, a guest's things from their own world, in a third player's house, for a visitor, and for a guest who comes in alone). Not run yet.
- **Ships with:** a server rebuild only. **Status:** built, unproven (OT3-3346); the switch is the maintainer's to turn on.

## What was decided (the maintainer, 24 December 2026)

What is laid down in a player's home is seen only in the world it was laid down in: by the owner, and by whoever is there as their guest. What a guest lays
down may be taken by the host and by that guest, and the guest always goes on seeing it. What lies there now goes to the world of whoever laid it down. A passer-by lays things down in their own
world. The limit of 2000 counts for each world (and, from the review, for each account). Switching it on for players is asked separately.

## Design

**The switch.** `[rules] homeThingsApart`, off by default. Off is the rule of 330 and 2360, to the letter.

**Which world a player is in, for the things in a home** (`homeOf`): the host's when they are a guest, else their own. In a stronghold the guest is whoever 1566 and
OT3-198 say. The factor's estate has no guest view of its own; there the host is an online member of the party who has the estate (`co_estate` 50), and the
player has not. It is on purpose not the world of the party's leader: a factor who follows a friend would lose sight of their own shelves in their own house, and two
passers-by who part would lose what one of them laid down in the other's world.

**The record.** One row for each thing, as now. The room's record gets one list more, `homes`: for each thing the character whose world it lies in. It is written with the switch
off as well, and then names whoever laid the thing down, so that switching on later is exact. A thing that is not in the list (all there are today) names an account only: it is
seen in the world of every character of that account. Nothing stored is rewritten, so nothing has to be undone. What the simulator placed, and people and creatures, are nobody's
and are seen by all, as now. (A list beside the rows, not a field in them: an older build would send a field it does not know to every page.)

**One row, one lane, one taker.** The rows of a room are changed one after another. A thing may for a moment be on two screens while a party forms or parts; whoever asks
first and may see it by then gets it, the other hears `gone`. It cannot be taken twice, because there is one row, and it cannot be lost, because nothing but a take, its own script or its
layer's deletion removes a row.

**The state of a room** is built from the rows the player may see, before the size of the message is judged: otherwise a crowded room would cut off their own things
for the sake of others'. The shared copy of the message (OT3-452) is not used when something is hidden. The simulator gets every row, and no more than 2000 of them.

**Messages.** `ObjectPlace` goes to those who may see the thing. Deletions, moves and locks go to everybody in the room as now: a page that does not have the thing
ignores them (read in `objects.lua`), and one that still shows it must hear them.

**A party that forms or parts inside.** A page adds what a room's state names and never removes a thing the state leaves out. So the server remembers for each connection which
things of a home it has shown, and tells the page to take away those it may no longer see: when the party changes, and at every entry (the party may have parted
while they were outside). After a reconnect the page does it by itself (OT3-611).

**Taking.** Not seen: `gone`. In one's own world: everything there. As a guest: only what one laid down oneself (`not_yours`, `guest` as now).

**What a guest laid down** (the maintainer, 24 December, third answer; the second spoke of quest things only) the guest always sees, all of it, so that nothing is stuck with a host who
does not play any more: in their own world, and as the guest of any other player who has such a home. That second way matters more, for a guest has no such home and seldom a door into
one (below). The host it was given to sees it and may take it as before. The third player does not see it, nor do their other guests. Whoever visits the guest in a home they have built since
sees it and may not take it. It is one row: whoever asks first has it, wherever they stand, and the others see it go, at once in the room or at their next visit. `homesBy` names the guest.
It goes by the character who laid it down, not by the account. What lies there from before the list names an account only: each character of that account sees it, also as a guest, and no host
does, even where it was meant as a gift. What a guest lays down while the switch is off is their own in the same way. So a guest sees among the host's things whatever they left in that room
themselves. Two displays do not mix by this: whoever has such a home is never a guest in one (`hostIn`, `estateHost`).

**How a guest gets in** (read in the code and the scripts, the same with the switch on or off). The front door of a stronghold stands as soon as one's own `Stronghold` global is far enough (`Strong1_Complete`,
`Strong2_Complete`, `Strong3_Complete` and `Strong3` ask for the number, not for the House): whoever builds for one House finds the other two houses standing as well, and walks in as a passer-by. Whoever builds for none has a bare hill in their own
world, and gets in only beside a host: through the door the host's world shows them (finding 2380), or by the party's Follow. The estate's doors ask for one's own colony (finding 813). **A Mark set
inside works**, today as well: Recall puts them there by the name of the room, the server asks for no door between rooms, and the mark is kept over logins. Alone inside they are in their own world, with the switch
on among their own things only. Whoever signed out inside is there again too.

**The limits.** 2000 of what lies in the player's world, and 2000 of one account in the room, over all its characters and in whoever's homes it was laid down; "too cluttered" is the
answer to both. A guest's thing counts once in the host's world and once for the guest's account. Both limits count what is nobody's as well. Whoever walks into the room (people, creatures) is counted without the players' things.
A message holds 2000 things of a room, whoever looks sees their own account's first, and by the second limit there are no more of those: a guest never misses what they laid down elsewhere. What
a very full room leaves out are the newest of the host's things.
A second character of the same account can hear "too cluttered" because of the first one's things, which it does not see. Today it hears the same because of anybody's.

**On the day the switch goes on** a host no longer sees the old things a guest left there as a gift: they name only whoever laid them down. The giver sees them, and can pick them up and lay them down again as the host's guest;
from then on the host sees them.

**A character who is erased** is taken off the list when the room is next loaded: a gift in their house goes back to whoever laid it down, their own things to the other characters of the
account, as today.

**Off again, or an older image after a rollback.** Every thing is seen by all and taken by whoever laid it down, as today; nothing stored is lost and nothing doubled; the older build
keeps the lists it does not know. One difference: a room may by then hold more than 2000 things. Nobody can lay anything down there until there are fewer. This build sends no more
than 2000 of them, the player's own first. An older build sends them all and cuts a message that is too long, at some 2700 things: moved things first, then chests, then the values of
scripts. That is not only a matter of looks: the simulator gets the same shortened message, so a script in that room may begin anew there, and it is the simulator that carries scripts
out. Before such a rollback, count the rows of the homes.

**Known limits.** The record of a room grows with every owner: some 300 characters a thing, read and written as a whole. A hundred owners with a hundred things each are about 3 million
in one record. Past 1,000,000 the log says so once a run (`world.cell_record_large`): one full shelf of 2000 is some 600,000, so an ordinary room
never gets there. If it is ever seen, the rows of homes should get a table of their own.
A guest who has no stronghold of any House, no Mark inside and never again a host with that home does not get in, so what they left there stays there, today as with the switch. They are not given
back for now (24 December).
